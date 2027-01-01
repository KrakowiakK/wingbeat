"""Pastes a compiled kernel into a JS module and checks that the instructions with a faster, "relaxed" counterpart can be found in it.

WebAssembly guarantees the same result on every processor, so on Intel and AMD the browser adds corrections to some
instructions for edge cases that the kernel never triggers: a rounding multiplication then takes six instructions
instead of one.
Relaxed SIMD (Chrome 114+, Firefox 146+) has counterparts without the corrections, and of the same length in the file.
So instead of a separate kernel it is enough to swap two bytes at a time when the browser knows them; the others get
the original. pixels.js looks for them as three bytes in a row. Somewhere a number or a constant could hold the same
three, so here the kernel is read instruction by instruction, and one in which that happens is refused.

python3 embed.py kernel.wasm pixels.js 8192
python3 embed.py kernel.wasm ui/lens-paint.js 2048 addon    a kernel without a fixed place; 2048: its stack
"""
import re
import sys

SWAP = {0x82, 0xF8}  # i16x8.q15mulr_sat_s and i32x4.trunc_sat_f32x4_s; pixels.js knows what to swap them for


def leb(w, i):
    value = shift = 0
    while True:
        byte = w[i]
        i += 1
        value |= (byte & 127) << shift
        shift += 7
        if byte < 128:
            return value, i


def skip(w, i, count=1):
    for _ in range(count):
        i = leb(w, i)[1]
    return i


def walk(w, i, end, found):
    """Goes instruction by instruction, so it does not mistake a number or a constant for the bytes it looks for."""
    while i < end:
        op, at = w[i], i
        i += 1
        if op in (0x02, 0x03, 0x04):
            i = i + 1 if w[i] in (0x40, 0x7F, 0x7E, 0x7D, 0x7C, 0x7B) else skip(w, i)
        elif op in (0x0C, 0x0D, 0x10, 0x20, 0x21, 0x22, 0x23, 0x24, 0x3F, 0x40, 0x41, 0x42):
            i = skip(w, i)
        elif op == 0x0E:
            count, i = leb(w, i)
            i = skip(w, i, count + 1)
        elif op == 0x11 or 0x28 <= op <= 0x3E:
            i = skip(w, i, 2)
        elif op == 0x43:
            i += 4
        elif op == 0x44:
            i += 8
        elif op == 0xFC:
            sub, i = leb(w, i)
            i = skip(w, i, {8: 2, 9: 1, 10: 2, 11: 1}.get(sub, 0))
        elif op == 0xFD:
            sub, i = leb(w, i)
            if sub in SWAP:
                found.append(at + 1)
            if sub <= 11 or sub in (92, 93):
                i = skip(w, i, 2)
            elif sub in (12, 13):
                i += 16
            elif 21 <= sub <= 34:
                i += 1
            elif 84 <= sub <= 91:
                i = skip(w, i, 2) + 1
        elif not (op in (0x00, 0x01, 0x05, 0x0B, 0x0F, 0x1A, 0x1B) or 0x45 <= op <= 0xC4):
            raise ValueError('unknown instruction %02x at %d' % (op, at))
    assert i == end, 'an instruction reaches beyond the function'


def spots(w, limit):
    found = []
    i = 8
    while i < len(w):
        section = w[i]
        size, i = leb(w, i + 1)
        if section == 6:  # wasm-ld places the stack pointer after the kernel's data and stack
            count, k = leb(w, i)
            assert count == 1 and w[k:k + 3] == bytes([0x7f, 1, 0x41]), 'unknown layout of global variables'
            assert leb(w, k + 3)[0] <= limit, 'the kernel stack goes beyond %d' % limit
        if section == 10:
            count, k = leb(w, i)
            for _ in range(count):
                length, k = leb(w, k)
                groups, j = leb(w, k)
                for _ in range(groups):
                    j = skip(w, j) + 1
                walk(w, j, k + length, found)
                k += length
        i += size
    return found


def alike(w):
    """Where a plain search finds them, as kernel() in pixels.js does."""
    return [i + 1 for i in range(len(w) - 2) if w[i] == 0xFD and w[i + 1] in SWAP and w[i + 2] == 1]


def room(w, stack):
    """How much memory the constants and the stack of a relocatable kernel take. wasm-ld says it in its first section, dylink.0."""
    size, i = leb(w, 9)
    name, i = leb(w, i)
    assert w[8] == 0 and w[i:i + name] == b'dylink.0', 'not a relocatable kernel'
    i += name
    assert w[i] == 1, 'the size of the memory has to come first'
    return (leb(w, leb(w, i + 1)[1])[0] + stack + 15) & ~15


def quote(w):
    """A byte = one character of the string. Base64 breaks up repetitions, so after gzip such a kernel weighed a third more.

    The character is 123 - byte: a character above 127 takes two bytes in the file, and most of the bytes that a kernel is made of come out below it
    this way. Of all a*byte + b it packs the best: pixels.js is 0.3 kB smaller than with the bytes as they are. pixels.js counts back.
    """
    w = bytes(123 - b & 255 for b in w)
    plain = {0: r'\x00', 10: r'\n', 13: r'\r', 39: r'\x27', 92: r'\\'}
    # In JS no digit may follow a short \0.
    return ''.join(r'\0' if b == 0 and not w[i+1:i+2].isdigit() else plain.get(b) or chr(b) for i, b in enumerate(w))


if __name__ == '__main__':
    wasm = open(sys.argv[1], 'rb').read()
    where = spots(wasm, int(sys.argv[3]))
    assert where == alike(wasm), 'a number or a constant looks like an instruction to swap: write it in another way in kernel.c'
    text = open(sys.argv[2], encoding='utf-8', newline='').read()
    values = [("KERNEL = '[^']*'", "KERNEL = '%s'" % quote(wasm))]
    if len(sys.argv) > 4:
        values.append((r'ROOM = \d+', 'ROOM = %d' % room(wasm, int(sys.argv[3]))))
    for name, value in values:
        text, n = re.subn('const %s;' % name, lambda _: 'const %s;' % value, text)
        assert n == 1, 'no place for %s in %s' % (name, sys.argv[2])
    open(sys.argv[2], 'w', encoding='utf-8', newline='').write(text)
    print('%s: %d B wasm, %d places to swap' % (sys.argv[2].split('/')[-1], len(wasm), len(where)))
