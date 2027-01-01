// The WASM kernel under fire: random parameters, absurd ones included. We check three things:
//   - nothing goes outside its own memory or makes a hole in the image;
//   - an image painted piece by piece (tiles, bands) is identical, bit for bit, to one painted at once;
//   - the engine's shortcuts do not lie: a tile considered unchanged or covered really is.
//
//   node tests/kernel.test.mjs [seed] [start of the name] [strict]; strict: the kernel without swapped instructions, as in Safari
//   MOTION=directory checks another copy of the engine
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { filled, stroked } from './shapes.mjs';

/** The kernel pasted into the given file, just as the browser gets it. */
const kernel = (file) => {
    const text = readFileSync(process.env.MOTION ? pathToFileURL(`${process.env.MOTION}/${file}`) : new URL(`../src/${file}`, import.meta.url), 'utf8');
    const wasm = Buffer.from(Function(`return ${text.match(/const KERNEL = ('[^']+')/)[1]}`)(), 'latin1').map(byte => 123 - byte);
    if (process.argv[4] === 'strict') return wasm;
    let at = 0;
    for (const step of JSON.parse(text.match(/const LOOSE ?= ?(\[[^\]]+\])/)[1])) { at += step; wasm.set([{ 0x82: 0x91, 0xf8: 0x81 }[wasm[at]], 2], at); }
    if (!WebAssembly.validate(wasm)) throw new Error(`${file}: the kernel does not compile after swapping the instructions`);
    return wasm;
};
let seed = Number(process.argv[2] || 7);
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const int = (a, b) => Math.floor(a + rnd() * (b - a + 1));
const pick = (list) => list[int(0, list.length - 1)];
const real = (a, b) => a + rnd() * (b - a);

const memory = new WebAssembly.Memory({ initial: 800 });
// All kernels on one memory. Every function comes from one file.
const K = {};
for (const name of ['pixels', 'fields', 'effects', 'swarm', 'fluid', 'water', 'globe', 'relief', 'snowflake', 'morph']) {
    const { instance } = await WebAssembly.instantiate(kernel(name + '.js'), { env: { memory } });
    for (const [key, fn] of Object.entries(instance.exports)) {
        if (key in K) throw new Error(`${name}: repeated function ${key}`);
        K[key] = fn;
    }
}
const { match, reshape } = await import(process.env.MOTION ? pathToFileURL(`${process.env.MOTION}/morph.js`) : '../src/morph.js');
const bytes = new Uint8Array(memory.buffer);
const GUARD = 4096;
const zones = [];
const FREE = 73728; // below: the constants and stacks of the kernels, see kernel/build.sh
let top = FREE;
// Every buffer has a guard of 0xA5 on both sides. Past the end there are 64 B to spare for a vector reaching beyond the last element, as in the
// engine's alloc().
const alloc = (n) => { const at = (top + GUARD + 15) & ~15; bytes.fill(0xa5, top, at); top = at + n + 64; bytes.fill(0, at + n, top); zones.push([at - GUARD, at], [top, top + GUARD]); bytes.fill(0xa5, top, top + GUARD); top += GUARD; return at; };
const check = (what) => {
    for (const [a, b] of zones) for (let i = a; i < b; i += 1) if (bytes[i] !== 0xa5) throw new Error(`${what}: a write outside the buffer, offset ${i - a} in zone ${a}`);
};
const f32 = (at, n) => new Float32Array(memory.buffer, at, n);
const i32 = (at, n) => new Int32Array(memory.buffer, at, n);
const u8 = (at, n) => new Uint8Array(memory.buffer, at, n);
const floats = (v) => { const at = alloc(v.length * 4); f32(at, v.length).set(v); return at; };
const reset = () => { zones.length = 0; top = FREE; };

const TABLE = Array.from({ length: 1025 }, (_, i) => Math.sin(i / 1024 * 2 * Math.PI));
let W; let H; let fb; let back; let cols; let rows; let tiles;
function scene() {
    reset();
    K.setup(floats(TABLE));
    K.weights();
    [W, H] = [int(8, 220), int(8, 160)];
    [cols, rows] = [Math.ceil(W / 64), Math.ceil(H / 16)];
    tiles = cols * rows;
    fb = alloc(W * H * 4);
    back = alloc(W * H * 4);
    const px = new Uint32Array(memory.buffer, back, W * H);
    for (let i = 0; i < px.length; i += 1) px[i] = (rnd() * 0xffffff) | 0xff000000;
    clean();
}
const clean = () => { K.target(fb, back, W, H); K.restore(); };
const shot = () => new Uint32Array(memory.buffer, fb, W * H).slice();
const paper = (v) => { new Uint32Array(memory.buffer, back, W * H).fill(v); clean(); };
const solid = (what) => { const px = new Uint32Array(memory.buffer, fb, W * H); for (let i = 0; i < px.length; i += 1) if (px[i] >>> 24 !== 255) throw new Error(`${what}: a hole in the image (${i % W}, ${Math.floor(i / W)})`); };
const same = (a, b, what) => { for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) throw new Error(`${what}: pixel ${i % W},${Math.floor(i / W)} is ${(a[i] >>> 0).toString(16)}, but should be ${(b[i] >>> 0).toString(16)}`); };
const far = (a, b) => Math.max(...[0, 8, 16].map(s => Math.abs((a >>> s & 255) - (b >>> s & 255))));
/** Divides the image into random rectangles. */
function cuts() {
    const edges = (n) => [0, ...Array.from({ length: int(0, 4) }, () => int(0, n)), n].sort((a, b) => a - b);
    const [xs, ys] = [edges(W), edges(H)];
    const out = [];
    for (let j = 1; j < ys.length; j += 1) for (let i = 1; i < xs.length; i += 1) out.push([xs[i - 1], ys[j - 1], xs[i], ys[j]]);
    return out.sort(() => rnd() - .5);
}
/** Paints at once, and then piece by piece: the result has to be identical. Every piece also has to stay in its own rectangle. */
function pieces(draw) {
    clean();
    draw();
    const want = shot();
    clean();
    for (const q of cuts()) { K.clip(...q); draw(); }
    same(shot(), want, 'in pieces differently than at once');
    clean();
    const before = shot();
    const q = cuts()[0];
    K.clip(...q);
    draw();
    shot().forEach((v, i) => { const [x, y] = [i % W, Math.floor(i / W)]; if (v !== before[i] && (x < q[0] || x >= q[2] || y < q[1] || y >= q[3])) throw new Error(`paints outside the clip: ${x},${y} at ${q}`); });
    clean();
    draw();
}
function bitmap(w, h, density = rnd(), plain = rnd() < .4) {
    const at = alloc(w * h * 4);
    const px = u8(at, w * h * 4);
    const ink = Array.from({ length: 3 }, () => [int(0, 255), int(0, 255), int(0, 255)]);
    for (let y = 1; y < h - 1; y += 1) for (let x = 1; x < w - 1; x += 1) {
        const a = plain ? (x + y * 3 < (w + h) * density * 2 ? 255 : 0) : rnd() < density ? (rnd() < .6 ? 255 : int(0, 255)) : 0;
        px.set([...(plain ? ink[Math.floor(x / 30) % 3] : [int(0, 255), int(0, 255), int(0, 255)]), a], (y * w + x) * 4);
    }
    K.premultiply(at, w * h);
    for (let i = 0; i < w * h; i += 1) if (Math.max(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) > px[i * 4 + 3]) throw new Error('premultiply: a colour larger than alpha');
    return at;
}
/** Every fifth bitmap is pure light: colour without opacity. */
const beam = (at, n) => { if (rnd() < .2) u8(at, n * 4).forEach((_, i, a) => { if (i % 4 === 3) a[i] = 0; }); return at; };
function sprite(w, h, ...rest) {
    const at = beam(bitmap(w, h, ...rest), w * h);
    return { at, w, h, ...mapped([[at, w, 0, 0, w, h]], h) };
}
/** A table of islands as in the engine: [address, row width, rectangle], and the runs of the rows. */
function mapped(lands, h) {
    const parts = alloc(lands.length * 16);
    lands.forEach(([at, wide, x0, y0, x1, y1], k) => { new Uint32Array(memory.buffer, parts + k * 16, 2).set([at - (y0 * wide + x0) * 4, wide]); new Int16Array(memory.buffer, parts + k * 16 + 8, 4).set([x0, y0, x1, y1]); });
    const first = alloc((h + 1) * 4);
    const n = K.map_runs(parts, lands.length, h, 0, 0);
    const runs = alloc(n * 8);
    if (K.map_runs(parts, lands.length, h, first, runs) !== n) throw new Error('map_runs: a different number of runs');
    return { parts, first, runs, n };
}
const box = () => { const [a, c] = [int(0, W), int(0, H)]; return [a, c, int(a, W), int(c, H)]; };
const grid = (b, step) => { const [gw, gh] = [Math.ceil((b[2] - b[0]) / step) + 1, Math.ceil((b[3] - b[1]) / step) + 1]; return { gw, gh, n: gw * gh, at: alloc(gw * gh * 16), spare: alloc(gw * gh * 16) }; };
/** A soft field in exactly the memory layout that the engine makes. */
function field() {
    const zoom = int(1, 2);
    const b = box().map((v, i) => (i < 2 ? v & ~(zoom - 1) : v));
    const [sx, sy] = [zoom * 4 * 2 ** int(0, 2), zoom * 4 * 2 ** int(0, 2)];
    const [gw, gh] = [Math.ceil((b[2] - b[0]) / sx) + 1, Math.ceil((b[3] - b[1]) / sy) + 1];
    const n = gw * gh;
    const wide = Math.ceil((b[2] - b[0]) / zoom / 4) * 4;
    const f = { b, zoom, sx, sy, gw, gh, n, wide, grid: alloc(n * 16), now: alloc(n * 8), was: alloc(n * 8), line: alloc((gw + 3) * 8), strip: alloc((gw + 1) * sx / zoom * 4), cache: alloc(wide * Math.ceil((b[3] - b[1]) / zoom) * 4) };
    const from = rnd() < .5 ? int(0, gh) : 0; // some of the rows are empty
    f.fill = (to, soft) => {
        f32(f.grid, n * 4).forEach((_, i, a) => { a[i] = Math.floor(i / 4 / gw) < from ? 0 : rnd() < .1 ? real(0, 2) : real(0, 1); if (i % 4 === 3) for (let c = 1; c < 4; c += 1) a[i - c] = Math.min(a[i - c], a[i]); });
        if (soft) f32(f.grid, n * 4).forEach((v, i, a) => { a[i] = Math.max(0, f.last[i] + (v ? real(-soft, soft) : 0)); });
        f.last = f32(f.grid, n * 4).slice();
        K.pack(f.grid, n, to);
    };
    f.fill(f.now);
    f.draw = (mode, fresh = 0, from_ = f.now) => K.spread(from_, gw, gh, ...b, sx, sy, zoom, mode, f.line, f.strip, f.cache, wide, fresh);
    return f;
}
const [OVER, ADD, KEEP] = [0, 1, 2];

const CASES = {
    sprite() {
        const [w, h] = [int(3, 90), int(3, 90)];
        const s = sprite(w, h);
        const shift = alloc(h * 4);
        i32(shift, h).forEach((_, i, a) => { a[i] = int(-9000, 9000); });
        const args = [s.parts, h, s.first, s.runs, int(-120, W + 40) * 256 + int(0, 255), int(-120, H + 40) * 256 + int(0, 255), int(0, 1) ? 256 : int(1, 255), int(0, 1) ? shift : 0];
        pieces(() => K.sprite(...args));
    },
    // A sparse sprite holds only its islands: it has to draw and mark tiles exactly as a whole one does.
    islands() {
        const [w, h] = [int(80, 300), int(60, 160)];
        const at = bitmap(w, h, 0);
        const px = new Uint32Array(memory.buffer, at, w * h).fill(0);
        const lands = [];
        for (let y = 0; y + 24 < h; y += 24 + int(0, 20)) for (let x = 0; x + 30 < w; x += 30 + int(0, 40)) if (rnd() < .6) lands.push([x, y, x + int(6, 30), y + int(6, 24)]);
        if (!lands.length) return;
        for (const [x0, y0, x1, y1] of lands) for (let y = y0 + 1; y < y1 - 1; y += 1) for (let x = x0 + 1; x < x1 - 1; x += 1) if (rnd() < .8) px[y * w + x] = rnd() < .5 ? 0xff306090 : 0x80203040;
        const one = mapped([[at, w, 0, 0, w, h]], h);
        const many = mapped(lands.sort((a, b) => a[0] - b[0]).map(([x0, y0, x1, y1]) => {
            const [bw, bh] = [x1 - x0, y1 - y0];
            const to = alloc(bw * bh * 4);
            for (let y = 0; y < bh; y += 1) new Uint32Array(memory.buffer, to + y * bw * 4, bw).set(px.subarray((y0 + y) * w + x0, (y0 + y) * w + x1));
            return [to, bw, x0, y0, x1, y1];
        }), h);
        const [x, y, alpha] = [int(-120, W) * 256 + int(0, 255), int(-80, H) * 256 + int(0, 255), int(0, 1) ? 256 : int(1, 255)];
        const [m1, m2] = [alloc(tiles), alloc(tiles)];
        u8(m1, tiles).fill(0); u8(m2, tiles).fill(0);
        const draw = (s) => { clean(); K.sprite(s.parts, h, s.first, s.runs, x, y, alpha, 0); return shot(); };
        same(draw(many), draw(one), 'islands');
        K.touch(one.first, one.runs, h, x, y, 0, m1, cols, rows, 0, rows); K.touch(many.first, many.runs, h, x, y, 0, m2, cols, rows, 0, rows);
        for (let i = 0; i < tiles; i += 1) if (u8(m2, tiles)[i] !== u8(m1, tiles)[i]) throw new Error('islands mark other tiles than the whole sprite');
        clean();
        pieces(() => K.sprite(many.parts, h, many.first, many.runs, x, y, alpha, 0));
    },
    // The map of runs must not lose anything: the result has to equal drawing pixel by pixel.
    runs() {
        const [w, h] = [int(4, 120), int(4, 60)];
        const s = sprite(w, h);
        const [x, y] = [int(0, Math.max(0, W - 4)), int(0, Math.max(0, H - 4))];
        const plain = u8(fb, W * H * 4).slice();
        K.sprite(s.parts, h, s.first, s.runs, x * 256, y * 256, 256, 0);
        const [src, got] = [u8(s.at, w * h * 4), u8(fb, W * H * 4)];
        for (let j = 1; j < h && y + j < H; j += 1) for (let i = 1; i < w && x + i < W; i += 1) {
            const [a, d] = [(j * w + i) * 4, ((y + j) * W + x + i) * 4];
            for (let c = 0; c < 3; c += 1) {
                const want = Math.min(255, src[a + c] + Math.round(plain[d + c] * (255 - src[a + 3]) / 255));
                if (Math.abs(want - got[d + c]) > 1) throw new Error(`pixel ${i},${j} channel ${c}: ${got[d + c]} instead of ${want}`);
            }
        }
    },
    // A window: where nothing shows, the old image stays, where everything shows, the new one, and at the edge the blend from the formula.
    pane() {
        const [w, h] = [int(3, 150), int(3, 90)];
        const s = sprite(w, h);
        const [tile, cover] = [new Uint32Array(memory.buffer, alloc(tiles * 4), tiles), alloc(4 * 1024)];
        u8(cover, 4 * 1024).forEach((_, i, a) => { a[i] = pick([0, 255, int(0, 255)]); });
        const ways = tile.map((_, i, a) => (a[i] = pick([0, 1, cover + int(0, 3) * 1024])));
        const kept = alloc(W * H * 4);
        const [x, y] = [int(-120, W) * 256 + int(0, 255), int(-60, H) * 256 + int(0, 255)];
        const draw = () => K.sprite(s.parts, h, s.first, s.runs, x, y, 256, 0);
        const was = shot();
        draw();
        const now = shot();
        pieces(() => { K.pane(tile.byteOffset, kept, cols, 0); draw(); K.pane(tile.byteOffset, kept, cols, 1); });
        shot().forEach((v, i) => {
            const [px, py] = [i % W, Math.floor(i / W)];
            const way = ways[(py >> 4) * cols + (px >> 6)];
            const a = way < 2 ? way * 255 : u8(way + (py & 15) * 64 + (px & 63), 1)[0];
            const want = [0, 8, 16].reduce((sum, c) => sum | Math.round((was[i] >>> c & 255) + ((now[i] >>> c & 255) - (was[i] >>> c & 255)) * a / 255) << c, 0);
            if (far(v, want) > (a % 255 ? 1 : 0)) throw new Error(`(${px}, ${py}) opacity ${a}: ${(v >>> 0).toString(16)} instead of ${want.toString(16)}`);
        });
    },
    // The engine repaints only the tiles pointed to by touch: a sprite must not draw anywhere else.
    touch() {
        const [w, h] = [int(3, 150), int(3, 90)];
        const s = sprite(w, h, rnd() ** 3);
        const shift = alloc(h * 4);
        i32(shift, h).forEach((_, i, a) => { a[i] = int(-5000, 5000); });
        const [x, y, bend] = [int(-120, W + 40) * 256 + int(0, 255), int(-90, H + 20) * 256 + int(0, 255), int(0, 1) ? shift : 0];
        const mask = alloc(tiles); u8(mask, tiles).fill(0);
        const mid = int(-2, rows + 2);
        K.touch(s.first, s.runs, h, x, y, bend, mask, cols, rows, -3, mid);
        K.touch(s.first, s.runs, h, x, y, bend, mask, cols, rows, mid, rows + 5);
        const before = shot();
        K.sprite(s.parts, h, s.first, s.runs, x, y, 256, bend);
        shot().forEach((v, i) => { const [px, py] = [i % W, Math.floor(i / W)]; if (v !== before[i] && !u8(mask, tiles)[(py >> 4) * cols + (px >> 6)]) throw new Error(`draws in an unmarked tile (${px}, ${py})`); });
    },
    // Under a tile considered covered the background is not painted, so nothing of it may show through.
    shadow() {
        const [w, h] = [int(20, 330), int(18, 200)];
        const s = sprite(w, h, real(.6, 1.4), rnd() < .8);
        const [x, y] = [int(-120, 60) * 256 + int(0, 255), int(-60, 30) * 256 + int(0, 255)];
        const map = alloc(tiles);
        K.shadow(s.first, s.runs, h, x, y, map, cols, rows);
        const draw = () => { K.sprite(s.parts, h, s.first, s.runs, x, y, 256, 0); return shot(); };
        paper(0xff000000); const a = draw();
        paper(0xffffffff); const b = draw();
        const list = u8(map, tiles);
        let missed = 0;
        for (let k = 0; k < tiles; k += 1) {
            let clear = true;
            for (let j = (k / cols | 0) * 16; j < Math.min(H, (k / cols | 0) * 16 + 16); j += 1) for (let i = k % cols * 64; i < Math.min(W, k % cols * 64 + 64); i += 1) if (a[j * W + i] !== b[j * W + i]) clear = false;
            if (list[k] && !clear) throw new Error(`tile ${k} shows through`);
            if (!list[k] && clear) missed += 1;
        }
        count.hidden = (count.hidden || 0) + list.reduce((n, v) => n + v, 0); count.missed = (count.missed || 0) + missed;
    },
    gaps() {
        const [w, h] = [int(3, 90), int(3, 90)];
        const at = bitmap(w, h, rnd() ** 6, false);
        const [cols_, rows_] = [(w >> 2) + 1, (h >> 2) + 1];
        const out = alloc(cols_ * rows_);
        K.gaps(at, w, h, out);
        const px = new Uint32Array(memory.buffer, at, w * h);
        const full = [];
        for (let r = 0; r < rows_; r += 1) for (let c = 0; c < cols_; c += 1) { let any = 0; for (let y = r * 4; y <= r * 4 + 4 && y < h; y += 1) for (let x = c * 4; x <= c * 4 + 4 && x < w; x += 1) any |= px[y * w + x]; if (any) full.push([c, r]); }
        u8(out, cols_ * rows_).forEach((v, i) => { const [c, r] = [i % cols_, Math.floor(i / cols_)]; const want = Math.min(255, ...full.map(([p, q]) => Math.max(Math.abs(p - c), Math.abs(q - r)))); if (v !== want) throw new Error(`map of emptiness at (${c}, ${r}): ${v} instead of ${want}`); });
    },
    contrast() {
        const [w, h, spare] = [int(1, 40), int(1, 20), int(0, 5)]; // spare: columns of the neighbouring sprite, which must not be taken into account
        const wide = w + spare;
        const at = alloc(wide * h * 4);
        const px = u8(at, wide * h * 4).fill(int(0, 255));
        for (let n = int(0, 3); n > 0; n -= 1) px[(int(0, h - 1) * wide + int(0, w - 1)) * 4 + int(0, 3)] = int(0, 255);
        for (let y = 0; y < h; y += 1) for (let i = w * 4; i < wide * 4; i += 1) px[y * wide * 4 + i] = int(0, 255);
        let want = 0;
        for (let y = 0; y + 1 < h; y += 1) for (let i = (y * wide) * 4; i < (y * wide + w - 1) * 4; i += 1) want = Math.max(want, Math.abs(px[i] - px[i + 4]), Math.abs(px[i] - px[i + wide * 4]));
        const got = K.contrast(at, w, h, wide);
        if (got !== want) throw new Error(`largest jump ${got} instead of ${want} (${w} × ${h})`);
    },
    affine() {
        const [w, h] = [int(3, 90), int(3, 90)];
        const [x0, y0, x1, y1] = box();
        const k = () => (rnd() < .2 ? 0 : rnd() < .5 ? real(-3, 3) : real(-.2, .2));
        const near = () => (rnd() < .5 ? real(.8, 1.2) : k()); // a small rotation takes a shorter route
        const at = beam(bitmap(w, h), w * h);
        if (rnd() < .7) for (let n = int(1, 12); n > 0; n -= 1) { // large holes worth jumping over
            const [p, q, r, s] = [int(0, w), int(0, h), int(3, 60), int(3, 60)];
            for (let y = q; y < Math.min(h, q + s); y += 1) u8(at + (y * w + p) * 4, Math.min(w - p, r) * 4).fill(0);
        }
        const [gc, gr] = [(w >> 2) + 1, (h >> 2) + 1];
        const gaps = alloc(gc * gr);
        K.gaps(at, w, h, gaps);
        const m = [near(), k(), k(), near(), real(-60, 60), real(-60, 60)];
        const alpha = int(0, 1) ? 256 : int(1, 255);
        const draw = (flat, empty) => K.affine(at, w, h, x0, y0, x1, y1, ...m, alpha, flat, empty);
        pieces(() => draw(0, gaps));
        const slow = shot();
        clean();
        draw(0, 0);
        same(shot(), slow, 'a jump over emptiness');
        clean();
        draw(1, gaps);
        same(shot(), slow, 'the shortcut for patches of one colour');
        // Agreement with ordinary floating-point bilinear sampling.
        const [src, bg, got] = [u8(at, w * h * 4), u8(back, W * H * 4), u8(fb, W * H * 4)];
        for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) {
            const [u, v] = [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
            if (u < .1 || v < .1 || u > w - 1.1 || v > h - 1.1) continue;
            const [i, j] = [Math.floor(u), Math.floor(v)];
            const s = (c) => { const p = (a, b) => src[((j + b) * w + i + a) * 4 + c]; const top_ = p(0, 0) + (p(1, 0) - p(0, 0)) * (u - i); return (top_ + (p(0, 1) + (p(1, 1) - p(0, 1)) * (u - i) - top_) * (v - j)) * alpha / 256; };
            for (let c = 0; c < 3; c += 1) { const want = Math.min(255, s(c) + bg[(y * W + x) * 4 + c] * (1 - s(3) / 255)); const is = got[(y * W + x) * 4 + c]; if (Math.abs(want - is) > 4) throw new Error(`pixel ${x},${y} channel ${c}: is ${is}, should be ${want.toFixed(1)}`); }
        }
    },
    columns() {
        const [w, h] = [int(3, 90), int(3, 60)];
        const shift = alloc(w * 4); const light = alloc(w * 2);
        i32(shift, w).forEach((_, i, a) => { a[i] = int(-12000, 12000); });
        new Int16Array(memory.buffer, light, w).fill(int(100, 256));
        const [x, y, alpha] = [int(-100, W + 20) * 256 + pick([0, int(0, 255)]), int(-100, H + 20) * 256 + int(0, 255), int(1, 256)];
        const [px, tall] = [beam(bitmap(w, h), w * h), alloc(w * h * 4)].map(at => new Uint32Array(memory.buffer, at, w * h));
        px.forEach((v, i) => { tall[(i % w) * h + Math.floor(i / w)] = v; }); // the columns lie in memory like rows
        clean();
        const bg = u8(fb, W * H * 4).slice();
        pieces(() => K.columns(tall.byteOffset, w, h, x, y, alpha, shift, light));
        const [got, src, by, dim] = [u8(fb, W * H * 4), new Uint8Array(memory.buffer, px.byteOffset, w * h * 4), i32(shift, w), new Int16Array(memory.buffer, light, w)];
        const [X, fx] = [x >> 8, (x & 255) / 256];
        for (let u = 1; u < w; u += 3) for (let row = 0; row < H; row += 1) {
            if (X + u < 0 || X + u >= W) continue;
            const v = row - (y + by[u] + ((by[u - 1] - by[u]) * (x & 255) >> 8)) / 256;
            if (v < 1 || v > h - 1) continue;
            const [j, f] = [Math.floor(v), v % 1];
            for (let c = 0; c < 4; c += 1) {
                const p = (a, b) => (j + b < h ? src[((j + b) * w + u + a) * 4 + c] : 0);
                const s = ((p(0, 0) * (1 - fx) + p(-1, 0) * fx) * (1 - f) + (p(0, 1) * (1 - fx) + p(-1, 1) * fx) * f) * alpha / 256;
                const cover = ((src[(j * w + u) * 4 + 3] * (1 - fx) + src[(j * w + u - 1) * 4 + 3] * fx) * (1 - f) + (j + 1 < h ? src[((j + 1) * w + u) * 4 + 3] * (1 - fx) + src[((j + 1) * w + u - 1) * 4 + 3] * fx : 0) * f) * alpha / 65280;
                const want = Math.min(255, s * (c < 3 ? dim[u] / 256 : 1) + bg[(row * W + X + u) * 4 + c] * (1 - cover));
                if (Math.abs(got[(row * W + X + u) * 4 + c] - want) > 5) throw new Error(`pixel ${X + u},${row} channel ${c}: is ${got[(row * W + X + u) * 4 + c]}, should be ${want.toFixed(1)}`);
            }
        }
    },
    // Drawing and wiping a line (data-draw): the opacity depends only on the progress, not on the steps taken to reach it.
    reveal() {
        const [w, h] = [int(3, 90), int(3, 60)];
        const [src, soft, across] = [bitmap(w, h, real(.2, 1)), int(100, 9000), w + 15 >> 4];
        const px = new Uint32Array(memory.buffer, src, w * h);
        const list = [...px.keys()].filter(i => px[i]).map(i => [int(0, 65535), i]).sort((a, b) => a[0] - b[0]);
        const [spot, ink, time, changed] = [alloc(list.length * 4), alloc(list.length * 4), alloc(list.length * 2), alloc(across * (h + 15 >> 4))];
        i32(spot, list.length).set(list.map(([, i]) => Math.floor(i / w) << 16 | i % w));
        i32(ink, list.length).set(list.map(([, i]) => px[i]));
        new Uint16Array(memory.buffer, time, list.length).set(list.map(([t]) => t));
        u8(changed, across * (h + 15 >> 4)).fill(0);
        const full = px.slice(); px.fill(0);
        const [head, tail] = [real(0, 65535 + soft), rnd() < .5 ? 0 : real(0, 65535 + soft)];
        const half = int(0, list.length);
        for (const [a, b] of [[0, half], [half, list.length]]) K.reveal(src, w, spot, ink, time, a, b, head, tail, soft, changed, across);
        const marks = new Set();
        for (const [t, i] of list) {
            const share = Math.max(0, Math.min(1, (head - t) / soft, 1 - (tail - t) / soft));
            marks.add((Math.floor(i / w) >> 4) * across + (i % w >> 4));
            for (const s of [0, 8, 16, 24]) if (Math.abs((full[i] >>> s & 255) * share - (px[i] >>> s & 255)) > 1.6) throw new Error(`pixel ${i}: ${px[i] >>> s & 255} instead of ${(full[i] >>> s & 255) * share}`);
        }
        u8(changed, across * (h + 15 >> 4)).forEach((v, f) => { if (!v !== !marks.has(f)) throw new Error(`field ${f}: change ${v}`); });
    },
    spread() {
        const f = field(); const mode = int(0, 1);
        pieces(() => f.draw(mode));
        const want = shot();
        // The background taken straight from the lower layer instead of being copied beforehand.
        new Uint32Array(memory.buffer, fb, W * H).fill(0xff123456);
        for (const [x0, y0, x1, y1] of cuts()) {
            const q = [Math.max(x0, f.b[0]), Math.max(y0, f.b[1]), Math.min(x1, f.b[2]), Math.min(y1, f.b[3])];
            K.clip(x0, y0, x1, y1); K.restore();
            if (q[0] < q[2] && q[1] < q[3]) { for (let y = q[1]; y < q[3]; y += 1) new Uint32Array(memory.buffer, fb + (y * W + q[0]) * 4, q[2] - q[0]).fill(0xff123456); K.clip(...q); f.draw(mode, 1); }
        }
        same(shot(), want, 'with the background from the lower layer');
        // A store refreshed piece by piece and pasted.
        u8(f.cache, f.wide * Math.ceil((f.b[3] - f.b[1]) / f.zoom) * 4).fill(0x55);
        for (const q of cuts()) { K.clip(...q); f.draw(KEEP); }
        for (const fresh of [0, 1]) { clean(); K.blit(f.cache, f.wide, ...f.b, f.zoom, mode, fresh); same(shot(), want, 'from the store'); }
        clean();
        for (const q of cuts()) { K.clip(...q); K.blit(f.cache, f.wide, ...f.b, f.zoom, mode, int(0, 1)); }
        same(shot(), want, 'from the store, piece by piece');
    },
    // Lazy painting rests on this: the change given for a tile is never smaller than the real one.
    stir() {
        const f = field(); const [rate, acc, mask] = [alloc(tiles * 4), alloc(tiles * 4), alloc(tiles)];
        f32(rate, tiles).fill(0); f32(acc, tiles).fill(0); u8(mask, tiles).fill(0);
        paper(0xff000000);
        f.draw(ADD);
        const before = shot();
        f.fill(f.was, rnd() < .5 ? real(.001, .1) : 0);
        const most = K.stir(f.was, f.now, f.gw, f.gh, f.sx, f.sy, ...f.b, rate, cols);
        clean();
        f.draw(ADD, 0, f.was);
        const r = f32(rate, tiles);
        if (Math.abs(Math.max(0, ...r) - most) > 1e-4) throw new Error('wrong largest change');
        shot().forEach((v, i) => { const k = (Math.floor(i / W) >> 4) * cols + (i % W >> 6); if (far(v, before[i]) > r[k] + 1.001) throw new Error(`tile ${k}: change ${far(v, before[i])}, given ${r[k]}`); });
        const limit = real(.1, 3);
        K.pile(acc, rate, tiles, .5, limit, mask);
        const n = K.pile(acc, rate, tiles, .5, limit, mask);
        const over = r.map(v => (v > limit * 1.0001 ? 1 : 0));
        over.forEach((v, i) => { if (v && !u8(mask, tiles)[i]) throw new Error('pile: a tile got lost'); });
        if (n && n !== u8(mask, tiles).reduce((a, b) => a + b, 0)) throw new Error('pile: wrong number');
        K.settle(mask, acc, tiles);
        f32(acc, tiles).forEach((v, i) => { if (u8(mask, tiles)[i] ? v !== 0 : Math.abs(v - r[i]) > .01) throw new Error('settle'); });
    },
    // A frame between keyframes must not escape what lies between them.
    between() {
        const n = int(1, 300) * 2; const [a, b, out] = [alloc(n * 8), alloc(n * 8), alloc(n * 8)]; const u = rnd() < .1 ? int(0, 1) : rnd();
        const view = (at) => new Int16Array(memory.buffer, at, n * 4);
        for (const at of [a, b]) view(at).forEach((_, i, v) => { v[i] = int(0, 16320); });
        const light = pick([0, 1, rnd()]);
        K.between(a, b, n, u, light, out);
        view(out).forEach((v, i) => { const want = (view(a)[i] + (view(b)[i] - view(a)[i]) * u) * light; if (Math.abs(v - want) > 3) throw new Error(`${v} instead of ${want}`); }); // two multiplications, each truncating by up to 1.5
    },
    lists() {
        const [a, b, c] = Array.from({ length: 3 }, () => { const at = alloc(tiles); u8(at, tiles).forEach((_, i, v) => { v[i] = int(0, 1); }); return at; });
        const list = (at) => [...u8(at, tiles)];
        const expect = (at, want, what) => { if (list(at).join() !== want.join()) throw new Error(what); };
        let [x, y] = [list(a), list(b)];
        K.hush(a, b, tiles); expect(a, x.map((v, i) => v & ~y[i]), 'hush');
        x = list(a); K.merge(a, b, tiles); expect(a, x.map((v, i) => v | y[i]), 'merge');
        x = list(a); K.both(a, b, c, tiles); expect(c, x.map((v, i) => v & y[i]), 'both');
        x = list(a); K.wipe(b, a, tiles); expect(a, x.map((v, i) => (y[i] ? 0 : v)), 'wipe');
        x = list(a); y = list(b); K.queue(a, b, tiles); expect(a, x.map((v, i) => v | y[i]), 'queue'); expect(b, x.map(() => 0), 'queue: zeroing');
    },
    aurora() {
        const b = box(); const f = grid(b, int(2, 9));
        K.aurora(f.at, f.spare, f.gw, f.gh, real(0, 5000), int(1, 4), floats([.2, 1, .6, 0]), floats([.6, .2, 1, 0]), real(0, 1));
        K.smooth(f.at, f.gw, f.gh, f.spare);
        K.expose(f.at, f.n, real(.1, 4));
        for (const v of f32(f.at, f.n * 4)) if (!(v >= 0 && v < 1.2)) throw new Error(`value ${v}`);
    },
    fog() {
        const f = grid(box(), int(4, 16));
        const noise = alloc(65536 * 4); f32(noise, 65536).forEach((_, i, a) => { a[i] = rnd(); });
        K.fog(f.at, f.gw, f.gh, noise, real(0, 90000), real(.1, 5), floats([1, 1, 1, 1]), real(0, 1), int(0, 2));
        for (const v of f32(f.at, f.n * 4)) if (!(v >= 0 && v <= 1)) throw new Error(`value ${v}`);
    },
    water() {
        if (W < 16) return;
        const [x0, , x1] = box(); const y0 = int(0, H - 1); const y1 = int(y0, H);
        const cell = int(1, 2) * 4;
        const [gw, gh] = [4 * Math.ceil((x1 - x0) / cell / 4 + 2) + 2, Math.ceil((y1 - y0) / cell) + 4];
        let [a, b] = [alloc(gw * gh * 4), alloc(gw * gh * 4)]; const busy = alloc(gh * 4);
        f32(busy, gh).fill(0); f32(b, gw * gh).fill(0);
        const wild = rnd() < .5 ? 3 : 0;
        f32(a, gw * gh).forEach((_, i, v) => { const [x, y] = [i % gw, Math.floor(i / gw)]; v[i] = x && y && x < gw - 1 && y < gh - 1 ? real(-wild, wild) : 0; });
        for (let i = int(1, 4); i; i -= 1) { K.pond(a, b, gw, gh, .98, busy); [a, b] = [b, a]; }
        for (let y = 1; y < gh - 1; y += 1) { const row = f32(a, gw * gh).slice(y * gw, (y + 1) * gw); if (Math.max(...row.map(Math.abs)) > f32(busy, gh)[y] + 1e-5) throw new Error(`pond: row ${y} waves more than given`); }
        const args = [x0, y0, x1, y1, real(0, 9000), real(1, 2), real(0, 30), real(.3, 3), floats([.1, .2, .3, .2]), .7, a, busy, gw, gh, cell, real(0, 2)];
        pieces(() => K.water(...args));
        const want = shot();
        bytes.fill(0, back - GUARD, back);
        clean();
        K.water(...args);
        bytes.fill(0xa5, back - GUARD, back);
        same(shot(), want, 'the reflection reads from outside the image');
    },
    swarm() {
        const n = int(1, 150) * 4; const at = alloc(n * 60);
        f32(at, n * 15).forEach((_, i, a) => { const k = i % 60; a[i] = k >= 44 ? (k % 4 === 3 ? 0 : rnd()) : k >= 28 ? real(-50, 50) : k >= 24 ? rnd() : real(-1.4, 1.4); });
        const b = box(); const cell = int(4, 16); const f = grid(b, cell); f32(f.at, f.n * 4).fill(0);
        const wide = int(2, 3); const [trail, under, own, mask] = [alloc(n * 4), alloc(n * (wide === 3 ? 48 : 16)), alloc(tiles), alloc(tiles)];
        u8(mask, tiles).fill(0);
        const line = rnd() < .8 ? trail : 0;
        const clear = shot();
        for (let i = 0; i < 4; i += 1) {
            K.clip(0, int(0, 40), W, int(H - 40, H));
            const put = K.swarm(at, n, real(-50, W + 50), real(-50, H + 50), real(1, 300), rnd(), rnd(), rnd(), rnd(), rnd(), real(0, 900), real(0, .1), rnd() < .2 ? -1e6 : real(0, W), real(0, H), 90, wide === 3 ? 1.05 : 1, real(0, 3), W / 2, H / 2, real(0, 60), rnd() < .8 ? f.at : 0, f.gw, f.gh, ...b, cell, line, under, own, mask, cols);
            if (!line) continue;
            const dirty = shot();
            dirty.forEach((v, k) => { if (v !== clear[k] && !u8(mask, tiles)[(Math.floor(k / W) >> 4) * cols + (k % W >> 6)]) throw new Error('a point outside the marked tile'); });
            u8(mask, tiles).fill(0);
            K.rub(trail, under, put, wide, own, mask, cols);
            shot().forEach((v, k) => { if (v !== dirty[k] && !u8(mask, tiles)[(Math.floor(k / W) >> 4) * cols + (k % W >> 6)]) throw new Error('rub outside the marked tile'); });
            same(shot(), clear, 'rub did not give the background back');
        }
        for (const v of f32(at, n * 15)) if (!Number.isFinite(v)) throw new Error('a point escaped to infinity');
    },
    globe() {
        const [tw, th, size] = [int(1, 64) * 4, int(2, 64), int(1, 60) * 2];
        const wide = 2 * tw + 1;
        const tex = alloc(wide * (2 * th - 1) * 3);
        K.dense(bitmap(tw, th, 1), tw, th, tex);
        const [place, light, cover, rim] = [alloc(size * size * 4), alloc(size * size * 2), alloc(size * size * 2), alloc(size * 8)];
        new Uint32Array(memory.buffer, place, size * size).forEach((_, i, a) => { a[i] = (int(0, 2 * th - 2) * wide + int(0, tw)) * 3; });
        const strips = Math.ceil(size / 16);
        const seams = alloc(size * strips * 4);
        const seam = new Int16Array(memory.buffer, seams, size * strips * 2).fill(-1).map((v, i) => (i % 2 ? v : 9999));
        new Uint32Array(memory.buffer, place, size * size).forEach((v, i) => { const q = (Math.floor(i / size) * strips + (i % size >> 4)) * 2; seam[q] = Math.min(seam[q], v / 3 % wide); seam[q + 1] = Math.max(seam[q + 1], v / 3 % wide); });
        new Int16Array(memory.buffer, seams, seam.length).set(seam);
        new Uint16Array(memory.buffer, light, size * size).forEach((_, i, a) => { a[i] = int(0, 256); });
        for (let y = 0; y < size; y += 1) {
            const e = [0, 0, 0, 0].map(() => int(0, size)).sort((a, b) => a - b); const r = [e[0], e[3], e[1], e[2]];
            new Int16Array(memory.buffer, rim + y * 8, 4).set(r);
            new Uint16Array(memory.buffer, cover + y * size * 2, size).forEach((_, i, a) => { a[i] = i >= r[2] && i < r[3] ? 256 : i >= r[0] && i < r[1] ? int(0, 255) : 0; });
        }
        const args = [tex, place, seams, 2 * tw, light, cover, rim, size, int(-100, W + 10), int(-100, H + 10), int(0, 2 * tw - 1), int(0, 255), int(0, 1) ? 256 : int(1, 256)];
        pieces(() => K.globe(...args));
        // The formula: a column of the map with wrapping, without strips and shortcuts. Checks the middle of the circle, where there is no blending
        // with the background.
        clean(); K.globe(...args); const got = shot();
        const [X, Y, spin, f, alpha] = args.slice(8);
        const [map, li, ri] = [u8(tex, wide * (2 * th - 1) * 3), new Uint16Array(memory.buffer, light, size * size), new Int16Array(memory.buffer, rim, size * 4)];
        const pl = new Uint32Array(memory.buffer, place, size * size);
        if (alpha === 256) for (let j = 0; j < size; j += 1) for (let i = Math.max(ri[j * 4], ri[j * 4 + 2]); i < Math.min(ri[j * 4 + 1], ri[j * 4 + 3]); i += 1) {
            if (X + i < 0 || Y + j < 0 || X + i >= W || Y + j >= H) continue;
            const k = j * size + i;
            const [r, u] = [Math.floor(pl[k] / 3 / wide), pl[k] / 3 % wide];
            const [p, q] = [(r * wide + (u + spin) % (2 * tw)) * 3, (r * wide + (u + spin + 1) % (2 * tw)) * 3];
            for (let c = 0; c < 3; c += 1) { const want = (map[p + c] + (map[q + c] - map[p + c]) * f / 256) * li[k] / 256; const is = got[(Y + j) * W + X + i] >>> (c * 8) & 255; if (Math.abs(want - is) > 1.6) throw new Error(`planet ${i},${j}: ${is} instead of ${want.toFixed(1)}`); }
        }
    },
    relief() {
        const [w, h] = [int(3, 200), int(3, 120)];
        const r = bumpy(w, h);
        const args = [int(-100, W), int(-90, H), real(-500, 500), real(-500, 500), real(1, 200), floats([1.5, 1.3, 1.1, 0]), real(0, 1), real(0, 3), real(10, 900), int(0, 1) ? 256 : int(1, 255), r.ray];
        pieces(() => K.relief(r.at, r.normal, r.cells, w, h, ...args));
    },
    'relief: light from the formula'() {
        // The kernel computes the direction of the light every 8 pixels, in 16-bit numbers. The result should match the full formula; on the steep
        // slope of the gloss (16th power) it may stray by 16/255.
        const [w, h] = [int(16, 200), int(16, 60)];
        const r = bumpy(w, h, rnd() < .4 ? 0 : real(.5, 8), 1);
        const px = u8(r.at, w * h * 4); const normal = new Int8Array(memory.buffer, r.normal, w * h * 3);
        const [x0, y0, lx, ly, lz, ambient, gloss, reach, color] = [int(-40, W), int(-20, H), real(-200, 400), real(-200, 400), real(90, 200), real(.1, .6), real(0, 1), real(300, 900), [1.5, 1.38, 1.2]];
        K.relief(r.at, r.normal, r.cells, w, h, x0, y0, lx, ly, lz, floats([...color, 0]), ambient, gloss, reach, 256, r.ray);
        const out = u8(fb, W * H * 4);
        for (let j = Math.max(0, -y0); j < Math.min(h, H - y0); j += 1) for (let i = Math.max(0, -x0); i < Math.min(w, W - x0); i += 1) {
            const [dx, dy] = [lx - x0 - i, ly - y0 - j]; const d2 = dx * dx + dy * dy; const inv = 1 / Math.sqrt(d2 + lz * lz);
            const [nx, ny, nz] = [0, 1, 2].map(k => normal[(j * 3 + k) * w + i] * 258 / 32768);
            const near = 1 / (1 + d2 / reach ** 2);
            const dot = Math.max(0, nx * dx * inv + ny * dy * inv + nz * lz * inv);
            const spec = Math.min(1, Math.max(0, 2 * dot * nz - lz * inv)) ** 16 * near * gloss;
            for (let c = 0; c < 3; c += 1) {
                const want = Math.min(255, px[(j * w + i) * 4 + c] * (ambient + (dot * near + spec * 2.2) * color[c]) + spec * color[c] * 26);
                const got = out[((y0 + j) * W + x0 + i) * 4 + c];
                worst.relief = Math.max(worst.relief || 0, Math.abs(want - got));
                if (Math.abs(want - got) > 16) throw new Error(`pixel ${i},${j} channel ${c}: is ${got}, should be ${want.toFixed(1)} (lz ${lz.toFixed(0)}, gloss ${gloss.toFixed(2)})`);
            }
        }
    },
    // The relief paints only the tiles in which, according to sweep, the light may have changed: that estimate must not be too low.
    'relief: estimate of the changes'() {
        if (W < 16 || H < 16) return;
        [W, H] = [W & ~15, H & ~15]; [cols, rows] = [Math.ceil(W / 64), H / 16]; tiles = cols * rows;
        const [w, h] = [Math.ceil(W / 64) * 64, H];
        const r = bumpy(w, h, rnd() < .3 ? 0 : real(.5, 16), rnd() < .5 ? 1 : .6);
        const [lz, gloss, reach, ambient, color] = [real(90, 180), real(0, 1), real(400, 900), real(.1, .5), floats([1.5, 1.38, 1.2, 0])];
        const [shade, nodes, acc, mask] = [alloc(tiles * 2), alloc((cols + 1) * (rows + 1) * 48), alloc(tiles * 4), alloc(tiles)];
        const cells = u8(r.cells, Math.ceil(w / 16) * Math.ceil(h / 16) * 2);
        for (let k = 0; k < tiles; k += 1) { let [a, b] = [0, 0]; for (let q = 0; q < 4; q += 1) { const c = ((k / cols | 0) * (w / 16) + k % cols * 4 + q) * 2; if (cells[c]) { a = Math.max(a, cells[c]); b = Math.max(b, cells[c + 1]); } } u8(shade, tiles * 2).set([a, b], k * 2); }
        const [x, y, step] = [real(-200, 400), real(-200, 400), real(0, 12)];
        const at = (lx, ly) => { f32(acc, tiles).fill(0); K.sweep(shade, nodes, cols, rows, lx, ly, lz, color, gloss, reach, acc, 1e9, mask); K.target(fb, back, W, H); K.restore(); K.relief(r.at, r.normal, r.cells, w, h, 0, 0, lx, ly, lz, color, ambient, gloss, reach, 256, r.ray); return shot(); };
        const a = at(x, y); const o = rnd() * 7; const b = at(x + Math.cos(o) * step, y + Math.sin(o) * step);
        const told = f32(acc, tiles);
        const real_ = new Float32Array(tiles);
        a.forEach((v, i) => { const k = (Math.floor(i / W) >> 4) * cols + (i % W >> 6); real_[k] = Math.max(real_[k], far(v, b[i])); });
        real_.forEach((v, k) => { worst.sweep = Math.max(worst.sweep || 0, v - told[k]); if (v > told[k] * 1.15 + 3) throw new Error(`tile ${k}: the light changed by ${v}, estimate ${told[k].toFixed(2)} (step ${step.toFixed(1)} px)`); });
    },
    // The crystal against the plainest program there is: a whole hexagonal grid, one cell after another. Its shape shows in the colours.
    snowflake() {
        const [rho, t1, t2, t3, mu] = rnd() < .5 ? pick(KINDS) : [int(900, 1023), int(1500, 4000), int(1500, 4000), int(500, 2000), int(0, 6000)];
        const [f, size, ice] = [alloc(K.flake()), 260, 8192];
        const steps = 8 * int(1, 45);
        const beside = [1, -1, size, -size, size - 1, 1 - size];
        let [wet, next] = [new Int32Array(size * size).fill(rho), new Int32Array(size * size).fill(rho)];
        const mass = new Int32Array(size * size);
        const middle = size * size / 2 + size / 2;
        wet[middle] = ice;
        for (let step = 0, reach = 2; step < steps; step += 1, reach = Math.min(size / 2 - 1, reach + 1)) {
            const round = [0, 4, 2, 6, 1, 5, 3, 7][step % 8];
            for (let y = -reach; y <= reach; y += 1) for (let x = Math.max(-reach, -reach - y); x <= Math.min(reach, reach - y); x += 1) {
                const at = middle + y * size + x;
                if (wet[at] === ice) { next[at] = ice; continue; }
                let [near, sum] = [0, 2 * wet[at] + round];
                for (const k of beside) if (wet[at + k] === ice) { near += 1; sum += wet[at]; } else sum += wet[at + k];
                next[at] = sum >> 3;
                if (!near) continue;
                const all = mass[at] + next[at];
                next[at] = all >= [0, t1, t2, t3, 0, 0, 0][near] ? ice : (all * mu + 16384) >> 15;
                mass[at] = next[at] === ice ? all : all - next[at];
            }
            [wet, next] = [next, wet];
        }
        K.plant(f, rho, t1, t2, t3, mu);
        for (let done = 0; done < steps;) K.grow(f, done = Math.min(steps, done + 8 * int(1, 20)));
        const stale = alloc(9);
        K.colour(f, steps, 8192, floats(Array(8).fill(1)), 2, 20, 20, .02, stale, 3);
        const look = looks(f);
        for (let y = -120; y <= 120; y += 1) for (let x = -120; x <= 120; x += 1) if (Math.abs(x + y) <= 120) {
            const [is, want] = [look[(462 + y) * 926 + 462 + x] > 0, wet[middle + y * size + x] === ice];
            if (is !== want) throw new Error(`cell ${x},${y} after ${steps} steps: ${is ? 'ice' : 'none'}, but should be ${want ? 'ice' : 'none'}`);
        }
    },
    // Whatever way the crystal came to a moment, it has to look the same, and only the tiles it marks may change.
    'snowflake: painted in steps'() {
        const kind = pick(KINDS);
        const [scale, now] = [2 ** real(-6, 1.5), 16 * int(1, rnd() < .1 ? 561 : 80)];
        const [hx, hy] = [1, .8660254].map(k => Math.ceil(Math.min(462, 40 + now / 14) * k * scale) + 3);
        const [w, h] = [Math.min(400, 2 * hx), Math.min(300, 2 * hy)];
        const spot = [w / 2 + rnd(), h / 2 + rnd(), scale];
        const [across, down] = [Math.ceil(w / 16), Math.ceil(h / 16)];
        // A cut crystal would mark fields outside the bitmap; the engine always gives it a whole one.
        if (w < 2 * hx || h < 2 * hy) return;
        const [X, Y] = [W, H].map(size => int(-6, size >> 4) * 4096 + pick([0, int(0, 4095)]) + int(0, 255)); // often fields side by side with the tiles
        const [fine, crisp, colors] = [Math.min(16, Math.ceil(.95 / scale)), Math.max(1, scale / 1.15), int(2, 6)];
        const tones = floats(Array.from({ length: colors * 4 }, (_, i) => (i % 4 === 3 ? 0 : rnd())));
        const [gw, gh, step] = [int(8, 30), int(8, 30), real(.2, 1)];
        const [near, far] = [floats([rnd(), rnd(), rnd(), 0]), floats([rnd(), rnd(), rnd(), 0])];
        const light = [gw, gh, gw / 2, gh / 2, (Math.min(gw, gh) / 2 - 2) / 462 * step, near, far];
        const make = () => {
            const s = { f: alloc(K.flake()), art: alloc(w * h * 4), stale: alloc(across * down), held: alloc(across * down), mask: alloc(tiles), first: alloc(h * 4 + 4), runs: alloc(h * Math.ceil(across / 2) * 8), lamp: alloc(gw * gh * 16), out: alloc(gw * gh * 16) };
            for (const [at, size] of [[s.art, w * h * 4], [s.stale, across * down], [s.held, across * down], [s.lamp, gw * gh * 16]]) u8(at, size).fill(0);
            K.plant(s.f, ...kind);
            s.ice = 0;
            s.go = (to) => {
                s.ice = K.grow(s.f, Math.min(to, 8192));
                K.shine(s.f, to, s.lamp, s.out, ...light);
                K.colour(s.f, to, 8192, tones, colors, ...spot, s.stale, across);
                u8(s.mask, tiles).fill(0);
                K.etch(s.f, s.art, w, h, ...spot, fine, crisp, s.stale, s.held, s.mask, cols, rows, X, Y);
                K.ribs(s.held, w, h, s.first, s.runs);
                const part = alloc(16);
                new Uint32Array(memory.buffer, part, 2).set([s.art, w]); new Int16Array(memory.buffer, part + 8, 4).set([0, 0, w, h]);
                s.draw = () => K.sprite(part, h, s.first, s.runs, X, Y, 256, 0);
            };
            return s;
        };
        const [once, steps] = [make(), make()];
        once.go(now);
        let was = shot();
        for (let to = 0; to < now;) {
            steps.go(to = Math.min(now, to + 16 * int(1, 30)));
            clean(); steps.draw();
            const is = shot();
            is.forEach((v, i) => { if (v !== was[i] && !u8(steps.mask, tiles)[Math.floor(i / W / 16) * cols + (i % W >> 6)]) throw new Error(`step ${to}: pixel ${i % W},${Math.floor(i / W)} has changed in an unmarked tile`); });
            was = is;
            if (once.ice >= 24000) throw new Error('more ice than the list can hold');
        }
        const equal = (a, b, n, what) => { const [p, q] = [i32(a, n), i32(b, n)]; for (let i = 0; i < n; i += 1) if (p[i] !== q[i]) throw new Error(`${what} at ${i} depends on the steps`); };
        equal(steps.art, once.art, w * h, 'the bitmap');
        equal(steps.out, once.out, gw * gh * 4, 'the light');
        const [all, spare, held] = [alloc(w * h * 4), alloc(across * down), alloc(across * down)];
        u8(all, w * h * 4).fill(0); u8(spare, across * down).fill(1); u8(held, across * down).fill(0);
        K.etch(once.f, all, w, h, ...spot, fine, crisp, spare, held, once.mask, cols, rows, X, Y);
        equal(all, once.art, w * h, 'a field that nobody marked, the bitmap');
        // Outside its runs the bitmap has to be empty, and also at its edge, where the sprite takes samples from the neighbours.
        const px = i32(once.art, w * h);
        const [first, runs] = [i32(once.first, h + 1), new Int16Array(memory.buffer, once.runs, i32(once.first, h + 1)[h] * 4)];
        for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
            if (!px[y * w + x]) continue;
            if (!x || !y || x === w - 1 || y === h - 1) throw new Error(`ice at the very edge of the bitmap: ${x},${y}`);
            let within = false;
            for (let k = first[y]; k < first[y + 1]; k += 1) within ||= x >= runs[k * 4] && x < runs[k * 4 + 1];
            if (!within) throw new Error(`pixel ${x},${y} lies outside the runs`);
        }
        const [wide, high, x, y] = [int(2, 40), int(2, 40), real(-35, 40), real(-35, 40)];
        const to = alloc(wide * high * 16);
        K.drift(once.out, gw, gh, to, wide, high, x, y, .5);
        const got = f32(to, wide * high * 4), from = f32(once.out, gw * gh * 4);
        const at = (i, j) => (i < 0 || j < 0 || i >= gw || j >= gh ? 0 : from[(j * gw + i) * 4]);
        for (let j = 0; j < high; j += 1) for (let i = 0; i < wide; i += 1) {
            const [a, b] = [Math.floor(i - x), Math.floor(j - y)], [p, q] = [i - x - a, j - y - b];
            const want = .5 * ((at(a, b) * (1 - p) + at(a + 1, b) * p) * (1 - q) + (at(a, b + 1) * (1 - p) + at(a + 1, b + 1) * p) * q);
            if (Math.abs(got[(j * wide + i) * 4] - want) > 1e-3 * (1 + want)) throw new Error(`light moved by ${x},${y}: ${got[(j * wide + i) * 4]} instead of ${want}`);
        }
        clean();
        pieces(once.draw);
    },
    // Nothing guards the edges of the grid in the kernel, so every kind has to finish before it reaches them.
    'snowflake: all kinds to the end'() {
        const f = alloc(K.flake());
        const kind = KINDS[Math.floor(whole++ / 100)];
        if (whole % 100 !== 1) return; // four full crystals are enough
        K.plant(f, ...kind);
        const ice = K.grow(f, 8192);
        const [w, h] = [Math.ceil(926 / 16), Math.ceil(802 / 16)];
        const stale = alloc(w * h);
        K.colour(f, 8192 + 784, 8192, floats(Array(8).fill(.5)), 2, 463, 401, 1, stale, w);
        const look = looks(f);
        let far = 0;
        look.forEach((v, i) => { if (v) far = Math.max(far, Math.abs(i % 926 - 462), Math.abs(Math.floor(i / 926) - 462), Math.abs(i % 926 + Math.floor(i / 926) - 924)); });
        if (ice > 24000 || far < 455 || far > 460) throw new Error(`${ice} cells of ice in the wedge, arms of ${far}`);
        // A sixth of a turn takes the cell (x, y) to (-y, x + y).
        for (let y = -461; y <= 461; y += 1) for (let x = -461; x <= 461; x += 1) if (Math.abs(x + y) <= 461 && look[(462 + y) * 926 + 462 + x] > 0 !== look[(462 + x + y) * 926 + 462 - y] > 0) throw new Error(`no symmetry at ${x},${y}`);
    },
    fluid() {
        const [w, h] = [int(3, 60), int(3, 40)];
        const a = Array.from({ length: 6 }, () => alloc(w * h * 4)); const [d, e] = [alloc(w * h * 16), alloc(w * h * 16)];
        a.forEach(p => f32(p, w * h).fill(0)); f32(d, w * h * 4).fill(0); f32(e, w * h * 4).fill(0);
        for (let i = 0; i < 12; i += 1) {
            K.pour(a[0], a[1], i % 2 ? e : d, w, h, real(-30, w + 30), real(-30, h + 30), real(.5, 6), real(-60, 60), real(-60, 60), floats([1, .5, .2, 0]), real(0, 3));
            K.fluid(...a, i % 2 ? e : d, i % 2 ? d : e, w, h, .5, .99, 1.2);
        }
        for (const v of f32(d, w * h * 4)) if (!Number.isFinite(v) || Math.abs(v) > 1e4) throw new Error('the simulation diverged');
    },
    'fluid: a step from the formula'() {
        const [w, h] = [int(10, 60), int(5, 40)];
        const a = Array.from({ length: 6 }, () => alloc(w * h * 4)); const [d, e] = [alloc(w * h * 16), alloc(w * h * 16)];
        const n = w * h; const show = alloc(n * 16);
        const [dt, keep, swirl] = [real(.1, .8), real(.9, 1), real(0, 2)];
        const inner = (v) => (_, i, q) => { const [x, y] = [i % w, Math.floor(i / w)]; q[i] = x && y && x < w - 1 && y < h - 1 ? v(x, y) : 0; };
        const speed = real(0, 6);
        f32(a[0], n).forEach(inner((x, y) => speed * Math.sin(x * .4 + y * .2))); f32(a[1], n).forEach(inner((x, y) => speed * Math.cos(x * .3 - y * .5)));
        for (let k = 2; k < 6; k += 1) f32(a[k], n).fill(0);
        f32(d, n * 4).forEach((_, i, q) => { q[i] = rnd(); }); f32(e, n * 4).fill(0);
        let [vx, vy, p, dye] = [Array.from(f32(a[0], n)), Array.from(f32(a[1], n)), Array(n).fill(0), Array.from(f32(d, n * 4))];
        const all = (from, f) => { for (let y = from; y < h - from; y += 1) for (let x = from; x < w - from; x += 1) f(y * w + x, x, y); };
        const spot = (x, y, i) => { const [px, py] = [Math.min(Math.max(x - dt * vx[i], .5), w - 1.5), Math.min(Math.max(y - dt * vy[i], .5), h - 1.5)]; return [Math.floor(py) * w + Math.floor(px), px % 1, py % 1]; };
        const mix = (v, [i, x, y], c = 1, o = 0) => { const at = (k) => v[k * c + o]; return (at(i) * (1 - x) + at(i + 1) * x) * (1 - y) + (at(i + w) * (1 - x) + at(i + w + 1) * x) * y; };
        for (let step = 0; step < 3; step += 1) {
            K.fluid(...a, step % 2 ? e : d, step % 2 ? d : e, w, h, dt, keep, swirl);
            const div = Array(n).fill(0);
            all(1, (i) => { div[i] = (vy[i + 1] - vy[i - 1] - vx[i + w] + vx[i - w]) * .5; });
            all(2, (i) => { const [gx, gy] = [Math.abs(div[i + 1]) - Math.abs(div[i - 1]), Math.abs(div[i + w]) - Math.abs(div[i - w])]; const l = dt * swirl * div[i] / (Math.hypot(gx, gy) + 1e-4); vx[i] += gy * l; vy[i] -= gx * l; });
            const [tx, ty, out] = [Array(n).fill(0), Array(n).fill(0), Array(n * 4).fill(0)];
            all(1, (i, x, y) => { const q = spot(x, y, i); tx[i] = .995 * mix(vx, q); ty[i] = .995 * mix(vy, q); });
            all(1, (i) => { div[i] = -.5 * (tx[i + 1] - tx[i - 1] + ty[i + w] - ty[i - w]); });
            for (let pass = 0; pass < 14; pass += 1) all(1, (i, x, y) => { if ((x + y + pass) % 2) p[i] = (p[i - 1] + p[i + 1] + p[i - w] + p[i + w] + div[i]) / 4; });
            all(1, (i) => { vx[i] = tx[i] - .5 * (p[i + 1] - p[i - 1]); vy[i] = ty[i] - .5 * (p[i + w] - p[i - w]); });
            all(1, (i, x, y) => { const q = spot(x, y, i); for (let c = 0; c < 4; c += 1) out[i * 4 + c] = keep * mix(dye, q, 4, c); });
            const near = (at, want, what, size) => f32(at, want.length).forEach((v, i) => { worst.fluid = Math.max(worst.fluid || 0, Math.abs(v - want[i]) / size); if (Math.abs(v - want[i]) > size * .004) throw new Error(`${what} in step ${step}, cell ${i % w}: ${v} instead of ${want[i]}`); });
            near(a[0], vx, 'velocity x', speed + 1); near(a[1], vy, 'velocity y', speed + 1);
            dye = out;
            const [current, spare] = step % 2 ? [d, e] : [e, d];
            near(current, dye, 'dye', 1);
            // As in fluid.js, blurring the copy borrows the result buffer of the next step.
            bytes.copyWithin(show, current, current + n * 16);
            K.smooth(show, w, h, spare);
        }
    },
    // An outline that does not cross itself, as most of them: here every pixel at the edge counts.
    'shape: a smooth outline and its stroke from the formula': () => {
        const [w, h, n, turn] = [int(30, 140), int(30, 120), int(3, 7), real(0, 6)];
        const size = Math.min(w, h) / 2 - 4;
        const dots = Array.from({ length: n }, (_, i) => { const [a, r] = [turn + i / n * 2 * Math.PI, size * real(.6, .95)]; return [w / 2 + r * Math.cos(a), h / 2 + r * Math.sin(a)]; });
        const at = i => dots[(i + n) % n];
        const curves = dots.flatMap((p, i) => [p, p.map((v, k) => v + (at(i + 1)[k] - at(i - 1)[k]) / 6), at(i + 1).map((v, k) => v - (at(i + 2)[k] - p[k]) / 6), at(i + 1)].flat());
        const line = rnd() < .6 ? { half: pick([.25, .5, 1, 2, 3]), join: pick(['miter', 'round', 'bevel']), cap: 'butt', miter: 4 } : null;
        const part = [{ closed: rnd() < .5 || !line, curves }];
        formula(shape(w, h, [part], { line }), line ? stroked(part, w, h, line) : filled(part, w, h, 'nonzero'), 'smooth', line ? 4 : 2, line ? 255 : 15); // on the inside of a tight bend two edges meet in one pixel too
    },
    // Anything: in a pixel through which two edges pass, the sum of their areas is not the area of the sum, so here only the average counts.
    'shape: a fill from the formula': () => {
        const [w, h, rule] = [int(12, 140), int(12, 120), pick(['nonzero', 'evenodd'])];
        const parts = Array.from({ length: int(1, 3) }, () => outline(w, h, int(1, 6), rnd() < .8, .3));
        formula(shape(w, h, [parts], { rule }), filled(parts, w, h, rule), 'fill', 30);
    },
    'shape: a stroke from the formula': () => {
        const [w, h] = [int(12, 140), int(12, 120)];
        const line = { half: pick([.25, .5, 1, 2, 4.5, 8]), join: pick(['miter', 'round', 'bevel']), cap: pick(['butt', 'round', 'square']), miter: pick([1, 2, 4, 10]) };
        const parts = Array.from({ length: int(1, 2) }, () => outline(w, h, int(1, 5), rnd() < .5, .1));
        formula(shape(w, h, [parts], { line }), stroked(parts, w, h, line), 'stroke', 255); // a mitre exactly at its limit is there or not, and a curve folded onto itself counts twice
    },
    // What random shapes hardly ever hit: a line that turns straight back, many turns in one place, a line much wider than the bend it takes.
    'shape: turns and folds': () => {
        const pen = (half, join = 'miter', cap = 'butt') => ({ half, join, cap, miter: 4 });
        const back = [path([[8, 10], [40, 10], [20, 10]])];
        const cross = [path([[48, 20], [48, 76], [48, 48], [20, 48], [76, 48]])]; // the plus of an icon in one line
        const [fold, slope] = [[30, 8, 30, 24, 30, 24, 30, 8], [30, 8, 29.9, 24, 30.1, 24, 30, 8]].map(curves => [{ closed: false, curves }]);
        const ring = r => [{ closed: true, curves: [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0]].flatMap(([a, b, c, d]) => [a, b, a + .5523 * c, b + .5523 * d, c + .5523 * a, d + .5523 * b, c, d].map(v => 60 + r * v)) }];
        const square = path([[10, 10], [50, 10], [50, 50], [10, 50], [10, 10]], true);
        const shuttle = [path(Array.from({ length: 70 }, (_, i) => [i % 2 ? 60 : 10, 40]))];
        for (const [name, parts, line] of [
            ...['miter', 'bevel', 'round'].flatMap(join => [[`there and back, ${join}`, back, pen(4, join)], [`a line closed onto itself, ${join}`, [path([[8, 10], [40, 10], [8, 10]], true)], pen(4, join)]]),
            ['the same aslant', [path([[8, 10], [51, 32], [8, 10]], true)], pen(4)], // its edges lie on each other, and each may count only once
            ['a plus in one line', cross, pen(6, 'round', 'round')], ['a curve that folds back', fold, pen(3)], ['a curve that almost folds back', slope, pen(3)],
            ['a ring wider than its own hole', ring(12), pen(40)], ['a tiny ring', ring(.5), pen(30)],
            ['32 squares in one place', Array(32).fill(square)], ['64 squares in one place', Array(64).fill(square)], ['a line that goes to and fro 69 times', shuttle, pen(5)],
        ]) {
            const s = shape(120, 120, [parts], { line, k: 1 });
            const want = line ? stroked(parts, 120, 120, line) : filled(parts, 120, 120, 'nonzero');
            s.veil.show({ form: 0 }, true);
            const off = Array.from(s.px, (v, i) => Math.abs((v >>> 24) - want[i])).filter(v => v > 60).length;
            if (off) throw new Error(`${name}: ${off} pixels are wrong`);
        }
    },
    // An edge that is none of the curves moves too: the line that closes an open fill, and a stroke that gets wider in its place.
    'shape: an edge that is not a curve': () => {
        const dot = [120, 60].map(v => path([[v, 30], [v, 30]]));
        for (const [name, forms, line] of [
            ['the line that closes a fill', [[path([[20, 100], [20, 20], [90, 20]])], [path([[20, 100], [20, 20], [30, 20]])]]],
            ['a dot that grows', [[path([[10, 90], [140, 90]])], [path([[10, 90], [140, 90]]), dot[0]]], { half: 12, join: 'round', cap: 'round', miter: 4 }],
            ['a dot that vanishes', [dot, [dot[0]]], { half: 12, join: 'round', cap: 'square', miter: 4 }],
        ]) {
            const [s, fresh] = [0, 0].map(() => shape(150, 120, forms, { line, rule: 'evenodd', mixed: true, k: 1 }));
            for (const form of [.1, .5, .9]) s.veil.show({ form, part: 0 }, false);
            fresh.veil.show({ form: .9, part: 0 }, true);
            const off = Array.from(s.px, (v, i) => Math.abs((v >>> 24) - (fresh.px[i] >>> 24))).filter(v => v > 8).length;
            if (off) throw new Error(`${name}: ${off} pixels are left behind`);
        }
    },
    'shape: a curve with hardly any direction looks the same whatever was drawn before': () => {
        const spot = [{ closed: false, curves: [40, 40, 40.00012, 40, 40.00008, 40, 40.000095, 40] }];
        const s = shape(96, 96, [spot, [path([[40, 40], [70, 40]])], [path([[40, 40], [40, 70]])]], { line: { half: 8, join: 'miter', cap: 'square', miter: 4 }, k: 1 });
        const [one, two] = [1, 2].map((form) => { s.veil.show({ form }, true); s.veil.show({ form: 0 }, true); return s.px.slice(); });
        same(one, two, 'pixels differ');
    },
    // Between two shapes of different kinds: matched, with subpaths left over, and in a stroke the way the outline is wound never makes a hole.
    'shape: on the way from the formula': () => {
        const [w, h, rule, u] = [int(40, 140), int(40, 120), pick(['nonzero', 'evenodd']), real(.1, .9)];
        const line = rnd() < .5 ? null : { half: pick([1, 2, 4]), join: 'round', cap: 'round', miter: 4 };
        const n = int(1, 3);
        const forms = [n, line ? n : int(1, 3)].map(count => Array.from({ length: count }, () => outline(w, h, int(2, 6), true, 0)));
        const { forms: [a, b] } = plan(forms, { rule, line, k: 1 }); // the very same numbers: a tie between two ways of matching may be settled by the last digit
        const { from, to, parts } = match(a, b, rule);
        const now = parts.map(({ at, count, closed }) => ({ closed, curves: Array.from({ length: count * 8 }, (_, i) => from[at * 8 + i] + (to[at * 8 + i] - from[at * 8 + i]) * u - 7) }));
        if (line && parts.some(p => p.lone)) return; // a line that grows is thinner
        formula(shape(w, h, forms, { rule, line, k: 1 }), line ? stroked(now, w, h, line) : filled(now, w, h, rule), 'on the way', 30, 255, u);
    },
    // From pose to pose the kernel only corrects the bitmap and marks the tiles in which something changed. Whatever it did before, an exact pose is the
    // one that a new sprite shows, the rest is close to it, and an image repainted only in the marked tiles is the whole image.
    'shape: a change leaves nothing behind': () => {
        const kind = rnd();
        const [w, h, rule] = [kind < .05 ? int(500, 800) : int(12, 200), int(12, 150), pick(['nonzero', 'evenodd'])];
        const line = rnd() < .5 ? null : { half: real(.3, 12), join: pick(['miter', 'round', 'bevel']), cap: pick(['butt', 'round', 'square']), miter: 4 };
        const sizes = Array.from({ length: int(1, 3) }, () => [int(1, 5), rnd() < .8]);
        const forms = Array.from({ length: int(2, 4) }, () => sizes.map(([n, closed]) => outline(w, h, n, closed, .3, rnd() < .15)));
        if (kind < .05) forms.forEach((_, i) => { forms[i] = [comb(w, h)]; }); // more row segments than one row may have
        else if (kind < .4) for (let i = 1; i < forms.length; i += 1) { // only one curve moves
            forms[i] = structuredClone(forms[i - 1]);
            const { curves } = pick(forms[i]);
            const at = 8 * int(0, curves.length / 8 - 1);
            for (let k = 2; k < 6; k += 1) curves[at + k] = real(0, k % 2 ? h : w);
        }
        const mixed = kind > .8;
        if (mixed) forms.forEach((_, i) => { forms[i] = Array.from({ length: int(0, 3) }, () => outline(w, h, int(1, 5), rnd() < .8, .3, rnd() < .15)); });
        const how = { rule, line, paint: pick(PAINTS)(), k: pick([1, 2, .37]), mixed };
        const s = shape(w, h, forms, how);
        const [x, y] = [int(-w / 2, W) * 256 + pick([0, int(0, 255)]), int(-h / 2, H) * 256 + pick([0, int(0, 255)])];
        const draw = (from = s) => { K.restore(h, from.veil.first, from.veil.runs, x, y); K.sprite(s.parts, h, from.veil.first, from.veil.runs, x, y, 256, 0); };
        const mask = alloc(tiles);
        const fresh = (pose) => { const other = shape(w, h, forms, how); other.veil.show(pose, true); return other; };
        clean();
        let form = real(-.1, forms.length - .9);
        for (let step = 0; step < 6; step += 1) {
            form = rnd() < .3 ? int(0, forms.length - 1) : rnd() < .7 ? form + real(-.05, .05) : real(-.1, forms.length - .9); // sometimes beyond the ends, like the curve back
            const pose = { form, part: Math.max(0, Math.min(forms.length - 2, Math.floor(form))) };
            const exact = rnd() < .4;
            const own = rnd() < .3;
            u8(mask, tiles).fill(0);
            const before = s.px.slice();
            const list = s.veil.show(pose, exact, own ? undefined : [mask, cols, rows, x, y]);
            if (own) { // the list of fields: everything outside them is as it was
                const seen = new Set(list.map(q => q.join()));
                s.px.forEach((v, i) => { if (v !== before[i] && !seen.has([i % w & ~15, Math.floor(i / w) & ~15].join())) throw new Error(`pixel ${i % w},${Math.floor(i / w)} changed outside the fields`); });
                u8(mask, tiles).fill(1);
            } else if (list.length) throw new Error('a list although the tiles are marked');
            u8(mask, tiles).slice().forEach((v, i) => { if (!v) return; const [l, t] = [i % cols * 64, Math.floor(i / cols) * 16]; K.clip(l, t, l + 64, t + 16); draw(); });
            const lazy = shot();
            K.clip(0, 0, W, H);
            draw();
            same(shot(), lazy, 'an unmarked tile changed');
            const pure = fresh(pose);
            K.clip(0, 0, W, H);
            clean();
            const count = mapped([[s.at, w, 0, 0, w, h]], h); // the row segments counted from the bitmap itself
            K.sprite(count.parts, h, count.first, count.runs, x, y, 256, 0);
            same(shot(), lazy, 'the row segments do not say the truth');
            if (exact || Number.isInteger(form)) s.px.forEach((v, i) => { if (v !== pure.px[i]) throw new Error(`pixel ${i % w},${Math.floor(i / w)} of an exact pose is ${v.toString(16)} instead of ${pure.px[i].toString(16)}`); });
        }
    },
};
/** The kinds of crystals from the engine, and the colours of a crystal, which open its structure: 0 = no ice. */
const KINDS = Object.values(Function(`return ${readFileSync(process.env.MOTION ? pathToFileURL(`${process.env.MOTION}/snowflake.js`) : new URL('../src/snowflake.js', import.meta.url), 'utf8').match(/const KINDS ?= ?(\{[^}]+\})/)[1]}`)());
const looks = (f) => new Uint32Array(memory.buffer, f, 926 * 926);
let whole = 0;
/** A random subpath, in part outside w × h by as much as `out` of its size. seed: all of it in one point. */
function outline(w, h, n, closed, out, seed = false) {
    const point = () => [real(-out, 1 + out) * w, real(-out, 1 + out) * h];
    const [start, curves] = [point(), []];
    let from = start;
    for (let i = 0; i < n; i += 1) {
        const to = seed || (closed && i === n - 1) ? start : point();
        const [a, b] = seed ? [start, start] : rnd() < .4 ? [1 / 3, 2 / 3].map(u => [0, 1].map(k => from[k] + (to[k] - from[k]) * u)) : [point(), point()];
        curves.push(...from, ...a, ...b, ...to);
        from = to;
    }
    return { closed, curves };
}
/** A subpath of straight lines through the points. */
const path = (dots, closed = false) => ({ closed, curves: dots.slice(1).flatMap((q, i) => [0, 1 / 3, 2 / 3, 1].flatMap(t => q.map((v, k) => dots[i][k] + (v - dots[i][k]) * t))) });
/** A comb of thin teeth, 12 px apart. */
function comb(w, h) {
    const dots = Array.from({ length: w / 12 | 0 }, (_, i) => [[i * 12 + 2, h], [i * 12 + 6 + real(-2, 2), real(0, h / 2)], [i * 12 + 9, h]]).flat();
    return { closed: true, curves: dots.flatMap(([x, y], i) => { const [u, v] = dots[(i + 1) % dots.length]; return [x, y, x + (u - x) / 3, y + (v - y) / 3, x + (u - x) * 2 / 3, y + (v - y) * 2 / 3, u, v]; }) };
}
const PAINTS = [() => { const v = int(0, 0xffffff) | 0xff000000; return () => v; }, () => () => 0x40302010, () => (x, y) => x * 3 & 255 | (y * 5 & 255) << 8 | 0xff800000, () => (x, y) => (x + y & 8 ? 0 : 0x80402040)];
/** The plan of a piece, on a scale of its own. k: the side of a pixel in the coordinates of the piece; mixed: the shapes have to be matched. */
const plan = (forms, { rule, line, k, mixed = true }) => ({ node: 0, rule, line: line && { ...line, half: line.half * k }, steps: forms.map((_, i) => i), forms: forms.map((parts, i) => ({ kin: mixed ? `${i}` : '', parts: parts.map(({ closed, curves }) => ({ closed, curves: curves.map(v => v * k + 7) })) })) });
/** A sprite with paint cut out by a shape, the way pixels.js builds it. */
function shape(w, h, forms, { rule = 'nonzero', line = null, paint = () => 0xffffffff, k = pick([1, 2, .37]), mixed } = {}) {
    const zeroed = (n) => { const to = alloc(n); bytes.fill(0, to, to + n); return to; }; // as in the engine
    const at = zeroed(w * h * 4);
    const px = new Uint32Array(memory.buffer, at, w * h);
    for (let i = 0; i < px.length; i += 1) if (i % w && i % w < w - 1 && i >= w && i < px.length - w) px[i] = paint(i % w, Math.floor(i / w));
    const whole = mapped([[at, w, 0, 0, w, h]], h);
    return { at, px, w, ...whole, veil: reshape(px, w, h, plan(forms, { rule, line, k, mixed }), [7, 7, k, k, .1], { K, memory: { buffer: memory.buffer }, alloc: zeroed, at, runs: true }) };
}
/** Coverage against the definition: how many levels of 255 it is off at the edges, on average (mean) and in one pixel (most). */
function formula(s, want, name, mean, most = 255, form = 0) {
    s.veil.show({ form }, true);
    let [sum, n] = [0, 0];
    s.px.forEach((v, i) => {
        const x = i % s.w;
        if (!x || x === s.w - 1 || i < s.w || i >= want.length - s.w) { if (v) throw new Error(`pixel ${x},${Math.floor(i / s.w)} lies in the margin, which is always empty`); return; }
        const d = Math.abs((v >>> 24) - want[i]);
        if (d > most) throw new Error(`pixel ${x},${Math.floor(i / s.w)}: ${v >>> 24} instead of ${want[i].toFixed(0)}`);
        if (want[i] > .5 && want[i] < 254.5 || d > 1) { sum += d; n += 1; }
    });
    if (n < 30) return;
    if (sum / n > mean) throw new Error(`${(sum / n).toFixed(1)} levels off on average`);
    (worst[name] ||= []).push(sum / n);
}
/** A relief the way the engine builds it: the picture, the normals in three planes, the map of 16×16 fields. */
function bumpy(w, h, steep = real(0, 40), density = rnd()) {
    const height = alloc(w * h * 4);
    const [p, q] = [real(.02, .4), real(.02, .4)];
    f32(height, w * h).forEach((_, i, a) => { a[i] = steep > 16 ? rnd() : .5 + .5 * Math.sin(i % w * p) * Math.sin(Math.floor(i / w) * q); });
    const normal = alloc(w * h * 3);
    K.normals(height, w, h, steep, normal, 0, h);
    const at = density === 1 ? alloc(w * h * 4) : bitmap(w, h, density);
    if (density === 1) u8(at, w * h * 4).forEach((_, i, a) => { a[i] = i % 4 === 3 ? 255 : int(0, 255); });
    const span = Math.ceil(w / 16) * Math.ceil(h / 16);
    const [cells, full] = [alloc(span * 2), alloc(span)];
    K.survey(at, normal, w, h, cells, full);
    const px = new Uint32Array(memory.buffer, at, w * h);
    u8(full, span).forEach((v, k) => { if (!v) return; const [x, y] = [k % Math.ceil(w / 16) * 16, Math.floor(k / Math.ceil(w / 16)) * 16]; for (let j = y; j < Math.min(h, y + 16); j += 1) for (let i = x; i < Math.min(w, x + 16); i += 1) if (px[j * w + i] >>> 24 !== 255) throw new Error('survey: a field considered full has a hole'); });
    return { at, normal, cells, full, ray: alloc(((w >> 3) + 10) * 32) };
}

const SLOW = ['fog', 'fluid', 'fluid: a step from the formula', 'snowflake', 'snowflake: painted in steps'];
const ONCE = ['shape: turns and folds', 'shape: an edge that is not a curve', 'shape: a curve with hardly any direction looks the same whatever was drawn before']; // nothing in them is random
const [count, worst] = [{}, {}];
let failed = 0;
const only = process.argv[3];
for (const [name, run] of Object.entries(CASES)) {
    if (only && !name.startsWith(only)) continue;
    const rounds = ONCE.includes(name) ? 1 : SLOW.includes(name) ? 60 : /^shape: .* formula$/.test(name) ? 150 : 400;
    let i = 0;
    let from = seed;
    try { for (; i < rounds; i += 1) { from = seed; scene(); run(); check(name); solid(name); } console.log(`✓ ${name} (${rounds})`); } catch (e) { failed += 1; console.log(`✗ ${name}, trial ${i}, seed ${from}: ${e.message}`); }
}
if (count.hidden) console.log(`covered tiles: found ${count.hidden}, missed ${count.missed}`);
if (worst.fluid) console.log(`fluid: largest difference from the formula ${(worst.fluid * 100).toFixed(3)}%`);
for (const [name, most, rare] of [['smooth', 1.2, 4], ['fill', 2.5, 12], ['stroke', 4, 18]]) if (worst[name]) { // half of the random shapes at least have to be better than most, and nine in ten better than rare
    const list = worst[name].sort((a, b) => a - b);
    const [half, nine] = [list[list.length >> 1], list[Math.floor(list.length * .9)]];
    console.log(`coverage of a shape, ${name}: ${half.toFixed(2)} levels of 255 off at the edges, one in ten more than ${nine.toFixed(1)}, at worst ${list.at(-1).toFixed(1)}`);
    if (half > most || nine > rare) { failed += 1; console.log('✗ too much'); }
}
if (worst.relief) console.log(`relief: largest difference from the formula ${worst.relief.toFixed(1)}/255, change underestimated by ${worst.sweep?.toFixed(1)}`);
process.exit(failed ? 1 : 0);
