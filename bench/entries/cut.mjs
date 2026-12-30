/** The beginning of a path, as long as the given part of it. PixiJS has neither dashes nor trimming, so the curve is cut here. g: moveTo, bezierCurveTo. */
export const cutter = (d) => {
    const pieces = [];
    let p = d[0].slice(1), sum = 0;
    const at = (q, t) => [0, 1].map((i) => { const u = 1 - t; return u * u * u * p[i] + 3 * u * u * t * q[i] + 3 * u * t * t * q[i + 2] + t * t * t * q[i + 4]; });
    for (const [, ...q] of d.slice(1)) {
        const table = [0];
        let a = p;
        for (let i = 1; i <= 64; i += 1) { const b = at(q, i / 64); table.push(table[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); a = b; }
        pieces.push({ p, q, table, from: sum });
        sum += table[64];
        p = q.slice(-2);
    }
    return (g, part) => {
        const goal = sum * part;
        g.moveTo(...d[0].slice(1));
        for (const { p: [x, y], q, table, from } of pieces) {
            if (from >= goal) return;
            if (from + table[64] <= goal) { g.bezierCurveTo(...q); continue; }
            let i = 0;
            while (table[i + 1] < goal - from) i += 1;
            const t = (i + (goal - from - table[i]) / (table[i + 1] - table[i])) / 64, m = (a, b) => a + (b - a) * t;
            const [a, b, c, e, f, h] = q, [x1, y1, x2, y2, x3, y3] = [m(x, a), m(y, b), m(a, c), m(b, e), m(c, f), m(e, h)], [u1, v1, u2, v2] = [m(x1, x2), m(y1, y2), m(x2, x3), m(y2, y3)];
            g.bezierCurveTo(x1, y1, u1, v1, m(u1, u2), m(v1, v2));
        }
    };
};
