// Shapes straight from the definition, slowly and exactly: what the coverage computed by morph.js is compared with.
// A part is { closed, curves }, 8 numbers per cubic, as in the plan of a piece.
const SIDE = 16; // samples of a pixel in both directions

/** A curve as points, evenly in its parameter. */
const points = (curves, i, n) => Array.from({ length: n + 1 }, (_, k) => { const [t, u] = [k / n, 1 - k / n]; return [0, 1].map(c => u ** 3 * curves[i + c] + 3 * t * u * u * curves[i + 2 + c] + 3 * t * t * u * curves[i + 4 + c] + t ** 3 * curves[i + 6 + c]); });
const curved = (parts, n) => parts.map(({ curves }) => Array.from({ length: curves.length / 8 }, (_, k) => points(curves, k * 8, n)));

/** What a fill covers, 0..255 for every pixel: exactly along x, in SIDE lines along y. */
export function filled(parts, w, h, rule) {
    const out = new Float64Array(w * h);
    const edges = curved(parts, 150).flatMap((lines) => { const p = lines.flat(); return p.map((a, i) => [a, p[(i + 1) % p.length]]).filter(([a, b]) => a[1] !== b[1]).map(([a, b]) => (a[1] < b[1] ? [a, b, 1] : [b, a, -1])); });
    for (let j = 0; j < h * SIDE; j += 1) {
        const y = (j + .5) / SIDE;
        const row = Math.floor(j / SIDE) * w;
        const hits = edges.filter(([a, b]) => a[1] <= y && b[1] > y).map(([a, b, way]) => [a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), way]).sort((p, q) => p[0] - q[0]);
        let sum = 0;
        for (let i = 0; i + 1 < hits.length; i += 1) {
            sum += hits[i][1];
            if (rule === 'evenodd' ? !(sum & 1) : !sum) continue;
            const [a, b] = [Math.max(0, hits[i][0]), Math.min(w, hits[i + 1][0])];
            for (let x = Math.floor(a); x < b; x += 1) out[row + x] += Math.max(0, Math.min(b, x + 1) - Math.max(a, x)) / SIDE * 255;
        }
    }
    return out;
}

/** What a stroke covers: the union of the rectangles of its pieces, its joins and its caps. */
export function stroked(parts, w, h, { half, join, cap, miter }) {
    const shapes = curved(parts, 120).flatMap((all, k) => {
        const out = [];
        const lines = all.map(line => line.filter((p, i, l) => !i || Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) > 1e-9)).filter(line => line.length > 1);
        const way = (p, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) / half; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; }; // as long as half the width
        const aside = ([x, y], [u, v], s) => [x - s * v, y + s * u];
        const wedge = (p, a, b, s) => [p, aside(p, a, s), aside(p, b, s)];
        const disc = ([x, y]) => ({ x, y, r: half });
        if (!lines.length) { // a dot: the caps are all there is of it
            if (parts[k].closed) return out; // that is a circle with r="0", and it shows nothing
            const p = all[0][0];
            if (cap === 'round') out.push(disc(p));
            if (cap === 'square') out.push([[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, y]) => [p[0] + x * half, p[1] + y * half]));
            return out;
        }
        for (const line of lines) for (let i = 1; i < line.length; i += 1) {
            const [p, q] = [line[i - 1], line[i]];
            const d = way(p, q);
            out.push([aside(p, d, 1), aside(q, d, 1), aside(q, d, -1), aside(p, d, -1)]);
            if (i > 1) { const c = way(line[i - 2], p); if (c[0] * d[0] + c[1] * d[1] < .9 * half * half) out.push(disc(p)); else out.push(wedge(p, c, d, 1), wedge(p, c, d, -1)); } // a cusp is round
        }
        const corner = (a, b) => {
            const [p, c, d] = [b[0], way(a.at(-2), a.at(-1)), way(b[0], b[1])];
            if (join === 'round') { out.push(disc(p)); return; }
            const s = c[0] * d[1] - c[1] * d[0] > 0 ? -1 : 1;
            const dot = (c[0] * d[0] + c[1] * d[1]) / half / half;
            const shape = wedge(p, c, d, s);
            if (join === 'miter' && 2 <= miter * miter * (1 + dot)) shape.splice(2, 0, aside(p, [c[0] + d[0], c[1] + d[1]], s / (1 + dot)));
            out.push(shape);
        };
        for (let i = 1; i < lines.length; i += 1) corner(lines[i - 1], lines[i]);
        if (parts[k].closed) corner(lines.at(-1), lines[0]);
        else for (const line of [lines[0], lines.at(-1).toReversed()]) {
            const [p, d] = [line[0], way(line[1], line[0])];
            const further = q => [q[0] + d[0], q[1] + d[1]];
            if (cap === 'round') out.push(disc(p));
            if (cap === 'square') out.push([aside(p, d, 1), further(aside(p, d, 1)), further(aside(p, d, -1)), aside(p, d, -1)]);
        }
        return out;
    });
    const grid = new Uint8Array(w * SIDE * h * SIDE);
    for (const s of shapes) {
        const ys = s.r ? [s.y - s.r, s.y + s.r] : [Math.min(...s.map(p => p[1])), Math.max(...s.map(p => p[1]))];
        for (let j = Math.max(0, Math.ceil(ys[0] * SIDE - .5)); j < h * SIDE && (j + .5) / SIDE <= ys[1]; j += 1) {
            const y = (j + .5) / SIDE;
            const xs = s.r ? [-1, 1].map(k => s.x + k * Math.sqrt(Math.max(0, s.r * s.r - (y - s.y) ** 2))) : s.map((p, i) => [p, s[(i + 1) % s.length]]).filter(([p, q]) => (p[1] <= y) !== (q[1] <= y)).map(([p, q]) => p[0] + (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]));
            grid.fill(1, j * w * SIDE + Math.max(0, Math.min(w * SIDE, Math.ceil(Math.min(...xs) * SIDE - .5))), j * w * SIDE + Math.max(0, Math.min(w * SIDE, Math.ceil(Math.max(...xs) * SIDE - .5))));
        }
    }
    const out = new Float64Array(w * h);
    grid.forEach((v, i) => { if (v) out[Math.floor(i / w / SIDE / SIDE) * w + Math.floor(i % (w * SIDE) / SIDE)] += 255 / SIDE / SIDE; });
    return out;
}
