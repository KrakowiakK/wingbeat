// The kernel of an add-on without a fixed place in memory (src/ui/lens-paint.js): it works wherever JS puts it, also twice in one memory, paints only
// inside the clip, and the same pixels no matter into how many pieces the image is cut.
//   node tests/addon.test.mjs [seed] [rounds]
const src = file => (process.env.MOTION ? `file://${process.env.MOTION}/${file}` : new URL(`../src/${file}`, import.meta.url).href);
const { readFileSync } = await import('node:fs');
const text = file => readFileSync(new URL(src(file)), 'utf8');
/** The kernel from a string in the source of pixels.js, which cannot be imported for it, and from an add-on. */
const bytes = (code) => Uint8Array.from(code, c => 123 - c.charCodeAt(0));
const core = bytes(new Function(`return ${text('pixels.js').match(/KERNEL = ('[^\n]*');/)[1]}`)());
const { KERNEL, ROOM } = await import(src('ui/lens-paint.js'));
const fail = (what) => { throw new Error(what); };

let seed = Number(process.argv[2] || 7);
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const real = (a, b) => a + rnd() * (b - a);
const int = (a, b) => Math.floor(real(a, b + 1));

const memory = new WebAssembly.Memory({ initial: 40 });
const { target, clip } = (await WebAssembly.instantiate(core, { env: { memory } })).instance.exports;
const place = async (at) => (await WebAssembly.instantiate(bytes(KERNEL), { env: { memory, __memory_base: at, __table_base: 0, __stack_pointer: new WebAssembly.Global({ value: 'i32', mutable: true }, at + ROOM) } })).instance.exports;
const [FIRST, SECOND] = [73728, 73728 + 5 * 4096 + 16]; // two copies, as in two add-ons
const kernels = [await place(FIRST), await place(SECOND)];
const [BACK, IMAGE, TABLE, LINE, GLASS, MIST] = [131072, 700000, 1300000, 1500000, 1600000, 1700000];
const [heap, words, floats] = [new Uint8Array(memory.buffer), new Uint32Array(memory.buffer), new Float32Array(memory.buffer)];
const GUARD = 0x5a;

for (let round = 0; round < Number(process.argv[3] || 300); round += 1) {
    const from = seed;
    const [W, H] = [int(8, 300), int(8, 200)];
    const [wide, high] = [real(1, 160), real(1, 120)];
    const [x, y, round_] = [real(-60, W + 60), real(-60, H + 60), Math.min(wide, high) * rnd()];
    const calm = Math.max(1, round_ * rnd());
    const [outer, count] = [int(2, 14), 0];
    const n = count || Math.ceil((calm + outer) * 4) + 1;
    heap.fill(GUARD, BACK - 64, TABLE - 64);
    for (let i = 0; i < W * H; i += 1) words[BACK / 4 + i] = (0xff000000 | Math.floor(rnd() * 2 ** 24)) >>> 0;
    const table = new Int16Array(memory.buffer, TABLE, n * 8 + 8);
    for (let i = 0; i < table.length; i += 1) table[i] = i % 8 === 0 ? int(-2000, 6000) : i % 8 === 1 ? int(0, 900) : int(0, 32767);
    const matt = rnd() < .3;
    const size = [1, 2, 4, 8][int(0, 3)];
    const [cw, ch] = [int(3, 60), int(3, 40)];
    const [soft, fall, haze] = [real(1, 30), real(0, 20), real(1, 20)];
    const reach = Math.max(outer, soft + fall, 2 * haze);
    const box = [Math.floor(x - wide - reach), Math.floor(y - high - reach), Math.ceil(x + wide + reach), Math.ceil(y + high + reach)];
    const paint = (kernel, pieces) => {
        for (let i = 0; i < W * H; i += 1) words[IMAGE / 4 + i] = words[BACK / 4 + i];
        target(IMAGE, BACK, W, H);
        if (matt) kernel.frost(MIST, int(-3, 3), int(-3, 3), cw, ch, size, 2, LINE);
        floats.set([x, y, wide, high, round_, calm, 1 / real(1, 1.0001), .6, -.8, -fall * .6, fall, soft, .4, haze * .6, haze * .8, haze, .4, outer], GLASS / 4);
        words.set([n, TABLE, matt ? MIST : BACK, matt ? cw : W], GLASS / 4 + 18);
        floats.set(matt ? [1 / size, .5, .5, cw - 1.01, ch - 1.01] : [1, -.5, -.5, W - 1.01, H - 1.01], GLASS / 4 + 22);
        words.set([0xfff0f8ff, 0xff201008, ...box], GLASS / 4 + 27);
        for (const [x0, y0, x1, y1] of pieces) { clip(x0, y0, x1, y1); kernel.lens(GLASS, LINE); }
        return words.slice(IMAGE / 4, IMAGE / 4 + W * H);
    };
    const name = `seed ${from} (${W}×${H}, ${matt ? `frost ${size}` : 'clear'})`;
    const start = seed; // both copies get the same draws
    const whole = paint(kernels[0], [[0, 0, W, H]]);
    for (const [at, end, what] of [[BACK - 64, BACK, 'before the picture'], [BACK + W * H * 4, IMAGE, 'before the image'], [IMAGE + W * H * 4, TABLE - 64, 'after the image']]) for (let i = at; i < end; i += 1) if (heap[i] !== GUARD) fail(`${name}: wrote ${what}, at ${i - at}`);
    if (whole.some(v => v >>> 24 !== 255)) fail(`${name}: a hole in the image`);
    const cuts = (to, step) => { const list = [0]; while (list.at(-1) < to) list.push(Math.min(to, list.at(-1) + step())); return list; };
    const [xs, ys] = [cuts(W, () => 1 + int(0, 70)), cuts(H, () => 1 + int(0, 40))];
    const pieces = ys.slice(1).flatMap((y1, r) => xs.slice(1).map((x1, c) => [xs[c], ys[r], x1, y1]));
    seed = start;
    const parts = paint(kernels[1], pieces);
    const bad = whole.findIndex((v, i) => v !== parts[i]);
    if (bad >= 0) fail(`${name}: pixel (${bad % W}, ${Math.floor(bad / W)}) is different when painted in ${pieces.length} pieces by the other copy`);
    seed = (start + round) >>> 0;
}
console.log('✓ the kernel of the lens: anywhere in memory, in any pieces, only inside the clip');
