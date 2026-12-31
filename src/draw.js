/*
 * Drawing bit by bit (data-draw): the map of moments. It lies separately, because only pages that use it download it.
 * painter.js loads this file, in a worker, so nothing may be imported here.
 */
const hash = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
const snap = (x) => x * x * (3 - 2 * x);
const GRAIN = Float32Array.from({ length: 1024 }, (_, i) => hash(i, 21));
const first = new Uint32Array(65537); // how many pixels have each moment; one for all the pieces, because it takes 256 KB
// Separate, because the browser compiles such a short loop quickly, while inside a huge function it computes slowly for a long time.
const pile = (list) => { for (let i = 1; i < list.length; i += 1) list[i] += list[i - 1]; };
const speckle = (x, y) => {
    const k = Math.floor(x) + 57 * Math.floor(y);
    const [u, v] = [snap(x - Math.floor(x)), snap(y - Math.floor(y))];
    return (GRAIN[k & 1023] * (1 - u) + GRAIN[(k + 1) & 1023] * u) * (1 - v) + (GRAIN[(k + 57) & 1023] * (1 - u) + GRAIN[(k + 58) & 1023] * u) * v;
};
/**
 * Every non-empty pixel of a sprite has a moment at which it appears: its position along the drawn line, its distance from an edge, or a patch of
 * noise. The bitmap starts empty, and in a frame only the pixels between the previous and the current progress change, sorted once in advance. The
 * rest is an ordinary sprite.
 * px: w × h pixels as a Uint32Array; the plan from motion.js: { node, by, box } or { node, by, lines, glow }, where node is the motion that leads it
 * and by the guide; x0, y0, kx, ky: the corner of the bitmap and the side of a pixel in the coordinates of the piece.
 * kernel: { K, memory, alloc, at }, when the bitmap lies at the address at in the kernel's memory; without it (a plain canvas) the opacity is kept
 * separately from the colour.
 */
export function unfold(px, w, h, { node, by, box, lines, glow }, [x0, y0, kx, ky], kernel) {
    let when = new Float32Array(w * h).fill(-1); // -1: not known yet
    let all = 1; // the moment at which everything is visible
    let soft = .15; // the width of the soft edge, in the same units
    const each = (f) => { for (let y = 0, i = 0; y < h; y += 1) for (let x = 0; x < w; x += 1, i += 1) if (px[i]) f(i, x, y); };
    if (lines) {
        const bars = []; // the line cut into straight segments: start, direction, length, distance to it, and whether it begins a new stroke
        const zoom = Math.sqrt(kx * ky);
        let head; // the first segment of a stroke
        all = 0;
        for (const { half, round, curves } of lines) for (const c of curves) {
            const [xa, ya, xb, yb, xc, yc, xd, yd] = c.map((v, i) => (i % 2 ? (v - y0) / ky : (v - x0) / kx));
            const r = half / zoom;
            const end = bars.at(-1);
            const fresh = !end || Math.hypot(end.x + end.dx * end.long - xa, end.y + end.dy * end.long - ya) > .01;
            const way = Math.hypot(xb - xa, yb - ya) + Math.hypot(xc - xb, yc - yb) + Math.hypot(xd - xc, yd - yc);
            const n = Math.ceil(3 * Math.sqrt(Math.max(0, way - Math.hypot(xd - xa, yd - ya))) + way / (16 + 8 * r)) || 1; // arcs more densely than straight lines
            for (let i = 1, x = xa, y = ya; i <= n; i += 1) {
                const [t, u] = [i / n, 1 - i / n];
                const mix = (a, b, e, f) => u * u * u * a + 3 * t * u * u * b + 3 * t * t * u * e + t * t * t * f;
                const [p, q] = [mix(xa, xb, xc, xd), mix(ya, yb, yc, yd)];
                const long = Math.hypot(p - x, q - y);
                bars.push({ x, y, dx: long ? (p - x) / long : 1, dy: long ? (q - y) / long : 0, long, at: all, r, round, first: i < 2 && fresh });
                if (i < 2 && fresh) head = bars.at(-1);
                all += long;
                if (Math.hypot(p - head.x, q - head.y) < .01) head.shut = all; // a closed shape: the corner at the start belongs to the end
                [x, y] = [p, q];
            }
        }
        // Right under the line the first pass of the pen counts: at a crossing, what is already drawn does not wait for the second pass. The spare
        // past the end of a segment seals the gaps in bends.
        for (const { x, y, dx, dy, long, at, r, round } of bars) {
            const [xe, ye] = [x + dx * long, y + dy * long];
            const [left, right, end] = [Math.max(0, Math.floor(Math.min(x, xe) - r)), Math.min(w, Math.max(x, xe) + r), Math.min(h, Math.max(y, ye) + r)];
            for (let j = Math.max(0, Math.floor(Math.min(y, ye) - r)); j < end; j += 1) for (let i = left; i < right; i += 1) {
                const off = (i + .5 - x) * dy - (j + .5 - y) * dx;
                if (off > r || off < -r) continue;
                const along = (i + .5 - x) * dx + (j + .5 - y) * dy;
                const lead = round ? Math.sqrt(r * r - off * off) : 0; // a round cap runs this far ahead of the centre of the pen
                const [k, t] = [j * w + i, at + Math.max(0, along - lead)];
                if (along - lead < long + .7 && along + lead >= 0 && (when[k] < 0 || t < when[k])) when[k] = t;
            }
        }
        // Away from the line (a glow, a fill, letters beside the guide) the nearest segment counts. We look for it on a grid of every 4 pixels and
        // refine it in the pixel.
        const [gw, gh] = [Math.ceil(w / 4), Math.ceil(h / 4)];
        // The nearest segment and how far it lies.
        const [near, far] = [new Int32Array(gw * gh).fill(-1), new Float64Array(gw * gh).fill(Infinity)];
        const gap = ({ x, y, dx, dy, long }, i, j) => { const s = Math.max(0, Math.min(long, (i - x) * dx + (j - y) * dy)); return (i - x - s * dx) ** 2 + (j - y - s * dy) ** 2; };
        const offer = (g, k) => { if (k < 0 || k === near[g]) return; const v = gap(bars[k], g % gw * 4 + 2, Math.floor(g / gw) * 4 + 2); if (v < far[g]) [near[g], far[g]] = [k, v]; };
        const cell = (v, n) => Math.max(0, Math.min(n - 1, Math.floor(v / 4)));
        bars.forEach(({ x, y, dx, dy, long }, k) => { for (let s = 0; s <= long; s += 4) offer(cell(y + dy * s, gh) * gw + cell(x + dx * s, gw), k); });
        for (const step of [1, -1]) for (let i = 0; i < near.length; i += 1) {
            const g = step > 0 ? i : near.length - 1 - i;
            const [c, up] = [g % gw, g - gw * step];
            if (c - step >= 0 && c - step < gw) offer(g, near[g - step]);
            if (up >= 0 && up < near.length) for (const side of [-1, 0, 1]) if (c + side >= 0 && c + side < gw) offer(g, near[up + side]);
        }
        let last = all;
        each((i, x, y) => {
            if (when[i] >= 0) return;
            let k = near[(y >> 2) * gw + (x >> 2)];
            for (const step of [1, -1]) while (bars[k + step] && gap(bars[k + step], x + .5, y + .5) < gap(bars[k], x + .5, y + .5)) k += step;
            const b = bars[k];
            const along = (x + .5 - b.x) * b.dx + (y + .5 - b.y) * b.dy;
            // Past both ends of a stroke the moment goes on growing along the pen, so that a part the guide does not reach does not pop out all at
            // once. The way to the side does not count: a single pixel of a wide pen would delay everything else.
            const past = along < 0 ? b.first : along > b.long && (bars[k + 1]?.first ?? true);
            when[i] = along < 0 && b.shut || b.at + (past ? Math.abs(along) : Math.max(0, Math.min(b.long, along)));
            last = Math.max(last, when[i]);
        });
        soft = 1.5 + glow / zoom;
        all = (by ? last : all) || 1;
    } else {
        const [bx, by_, bw, bh] = box;
        const part = 14 / Math.max(bw, bh);
        const from = {
            left: x => x / bw, right: x => 1 - x / bw, top: (x, y) => y / bh, bottom: (x, y) => 1 - y / bh, center: (x, y) => Math.hypot(x - bw / 2, y - bh / 2) / Math.hypot(bw / 2, bh / 2),
            noise: (x, y) => speckle(x * part, y * part) * .7 + speckle(x * part * 3 + 9, y * part * 3) * .3,
        }[by];
        each((i, x, y) => { when[i] = Math.max(0, from((x + .5) * kx + x0 - bx, (y + .5) * ky + y0 - by_)); });
    }
    // A counting sort, with moments as 0..65535. We store a pixel as y << 16 | x, because both the address and the field come out of that most
    // cheaply.
    first.fill(0);
    each((i) => { when[i] = Math.min(65535, Math.round(when[i] / all * 65535)); first[when[i] + 1] += 1; });
    pile(first);
    const n = first[65536];
    let [spot, ink, time] = [new Int32Array(n), new Int32Array(n), new Uint16Array(n)];
    each((i, x, y) => {
        const k = first[when[i]];
        first[when[i]] += 1;
        spot[k] = y << 16 | x;
        ink[k] = px[i];
        time[k] = by === 'noise' ? k / n * 65535 : when[i]; // noise has mostly middle values, yet it should disappear at an even pace
    });
    when = when.buffer.transfer?.(0); // show() below lives as long as the picture and would keep the whole map: the memory goes back at once
    px.fill(0);
    soft *= 65535 / all;
    const across = Math.ceil(w / 16);
    let changed = new Uint8Array(across * Math.ceil(h / 16));
    const { K, memory, alloc, at } = kernel || {};
    const held = K && [spot, ink, time, changed].map((list) => { const to = alloc(list.byteLength); new Uint8Array(memory.buffer, to).set(new Uint8Array(list.buffer)); return to; }); // the kernel has its own copies
    if (K) spot = ink = null;
    const state = [0, 0]; // how far the beginning (draw) and the end (wipe) of what is visible reach
    const search = (v) => { let [a, b] = [0, n]; while (a < b) { const m = (a + b) >> 1; if (time[m] < v) a = m + 1; else b = m; } return a; };
    return {
        node,
        bytes: 10 * n, // only on a plain canvas: in the kernel alloc counts them
        full: false, // everything is visible: the sprite is again just as in the bitmap
        /**
         * The new progress in per cent. Returns the 16×16 fields of the bitmap that changed because of it: [x, y]. A change below one level of 255
         * waits, unless it is the last one.
         */
        show({ draw = 100, wipe = 0 }, exact) {
            const end = 65535 + soft;
            const next = [draw, wipe].map(v => Math.max(0, Math.min(1, v / 100)) * end);
            const list = [];
            if (next.every((v, i) => v === state[i] || (!exact && v && v < end && Math.abs(v - state[i]) * 255 < soft))) return list;
            if (K) { // the kernel's memory may have grown, so the views are always new
                time = new Uint16Array(memory.buffer, held[2], n);
                changed = new Uint8Array(memory.buffer, held[3], changed.length);
            }
            const spans = next.map((v, i) => [search(Math.min(v, state[i]) - soft), search(Math.max(v, state[i]))]);
            const [head, tail] = Object.assign(state, next);
            for (const [from, to] of spans) if (K) K.reveal(at, w, ...held.slice(0, 3), from, to, head, tail, soft, held[3], across); else for (let k = from, last = -1, share = 0; k < to; k += 1) {
                const v = time[k];
                if (v !== last) share = Math.round(256 * Math.max(0, Math.min(1, (head - v) / soft, 1 - (tail - v) / soft)));
                last = v;
                const x = spot[k] & 65535;
                const y = spot[k] >> 16;
                px[y * w + x] = ink[k] & 0xffffff | (ink[k] >>> 24) * share >> 8 << 24;
                changed[(y >> 4) * across + (x >> 4)] = 1;
            }
            for (let f = changed.indexOf(1); f >= 0; f = changed.indexOf(1, f + 1)) list.push([f % across * 16, Math.floor(f / across) * 16]);
            changed.fill(0);
            this.full = head >= end && !tail;
            return list;
        },
    };
}
