// Reads and writes PNG without dependencies: 8 bits a channel, RGB or RGBA, not interlaced, as browsers save screenshots.
import { crc32, deflateSync, inflateSync } from 'node:zlib';

/** base64 -> { w, h, px }: three bytes a pixel, without the alpha. */
export function decode(base64) {
    const file = Buffer.from(base64, 'base64');
    let [w, h, bits, type] = [0, 0, 0, 0];
    const parts = [];
    for (let at = 8; at < file.length;) {
        const size = file.readUInt32BE(at), name = file.toString('latin1', at + 4, at + 8), data = file.subarray(at + 8, at + 8 + size);
        if (name === 'IHDR') [w, h, bits, type] = [data.readUInt32BE(0), data.readUInt32BE(4), data[8], data[9]];
        if (name === 'IDAT') parts.push(data);
        at += size + 12;
    }
    if (bits !== 8 || (type !== 2 && type !== 6)) throw new Error(`a PNG with ${bits} bits and colour type ${type}`);
    const raw = inflateSync(Buffer.concat(parts)), n = type === 6 ? 4 : 3, line = w * n;
    const all = new Uint8Array(line * h), px = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y += 1) {
        const [filter, from, to] = [raw[y * (line + 1)], y * (line + 1) + 1, y * line];
        for (let x = 0; x < line; x += 1) {
            const left = x >= n ? all[to + x - n] : 0, up = y ? all[to + x - line] : 0, corner = x >= n && y ? all[to + x - line - n] : 0;
            let guess = 0;
            if (filter === 1) guess = left; else if (filter === 2) guess = up; else if (filter === 3) guess = (left + up) >> 1;
            else if (filter === 4) { const p = left + up - corner, [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)]; guess = a <= b && a <= c ? left : b <= c ? up : corner; }
            all[to + x] = raw[from + x] + guess;
        }
        for (let x = 0; x < w; x += 1) for (let k = 0; k < 3; k += 1) px[(y * w + x) * 3 + k] = all[to + x * n + k];
    }
    return { w, h, px };
}

/** { w, h, px } with three bytes a pixel -> the bytes of a file. */
export function encode({ w, h, px }) {
    const raw = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y += 1) raw.set(px.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
    const chunk = (name, data) => {
        const out = Buffer.alloc(data.length + 12);
        out.writeUInt32BE(data.length, 0); out.write(name, 4, 'latin1'); out.set(data, 8);
        out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8);
        return out;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2], 8);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const DIGITS = ['75557', '26227', '71747', '71717', '55711', '74717', '74757', '71111', '75757', '75717']; // three by five dots: a row of dots in every sign, as a number of three bits
/** Pictures one after another in rows, each enlarged zoom times without smoothing (zoom may be a fraction), with its time (ms) or its number under it. */
export function sheet(list, { zoom = 1, wide = 1600, gap = 6 } = {}) {
    const size = v => Math.max(1, Math.round(v * zoom)); // whole pixels, also when size times zoom is not
    const [cw, ch] = [size(Math.max(...list.map(p => p.w))) + gap, size(Math.max(...list.map(p => p.h))) + gap + 14];
    const columns = Math.max(1, Math.min(list.length, Math.floor(wide / cw)));
    const [w, h] = [columns * cw + gap, Math.ceil(list.length / columns) * ch + gap];
    const px = new Uint8Array(w * h * 3).fill(128);
    const dot = (x, y, r, g, b) => { if (x < w && y < h) px.set([r, g, b], (y * w + x) * 3); };
    list.forEach((p, i) => {
        const [x0, y0] = [gap + (i % columns) * cw, gap + Math.floor(i / columns) * ch];
        const from = (v, all) => Math.min(all - 1, Math.floor(v / zoom));
        for (let y = 0; y < size(p.h); y += 1) for (let x = 0; x < size(p.w); x += 1) { const at = (from(y, p.h) * p.w + from(x, p.w)) * 3; dot(x0 + x, y0 + y, p.px[at], p.px[at + 1], p.px[at + 2]); }
        String(Math.max(0, Math.round(p.ms ?? i))).split('').forEach((sign, k) => {
            for (let r = 0; r < 10; r += 1) for (let c = 0; c < 6; c += 1) if (Number(DIGITS[sign][r >> 1]) >> (2 - (c >> 1)) & 1) dot(x0 + k * 8 + c, y0 + size(p.h) + 3 + r, 255, 255, 255);
        });
    });
    return { w, h, px };
}
