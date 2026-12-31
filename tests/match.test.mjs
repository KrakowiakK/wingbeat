// Matching of two shapes (match in src/morph.js): both ends stay exact, and on the way nothing tangles, collapses or turns without a reason: node tests/match.test.mjs
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const file = process.env.MOTION ? pathToFileURL(`${process.env.MOTION}/morph.js`) : new URL('../src/morph.js', import.meta.url);
const { match } = await import(file);

/** A path of M, L, Q, C and Z (absolute) as match() wants it. */
function shape(d) {
    const parts = [];
    let [x, y] = [0, 0];
    const line = (u, v) => [x, y, x + (u - x) / 3, y + (v - y) / 3, x + (u - x) * 2 / 3, y + (v - y) * 2 / 3, u, v];
    const add = (c) => { parts.at(-1).curves.push(...c); [x, y] = c.slice(-2); };
    for (const [, letter, list] of d.matchAll(/([MLQCZ])([^A-Z]*)/g)) {
        const n = (list.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
        const size = { M: 2, L: 2, Q: 4, C: 6, Z: 1 }[letter];
        if (letter === 'M') { parts.push({ closed: false, curves: [] }); [x, y] = n.splice(0, 2); }
        for (let i = 0; i < n.length; i += size) {
            const [a, b, u, v] = n.slice(i, i + size);
            if (letter === 'C') add([x, y, ...n.slice(i, i + 6)]);
            else if (letter === 'Q') add([x, y, x + (a - x) * 2 / 3, y + (b - y) * 2 / 3, u + (a - u) * 2 / 3, v + (b - v) * 2 / 3, u, v]);
            else add(line(a, b));
        }
        if (letter === 'Z') {
            const { curves: [u, v] } = Object.assign(parts.at(-1), { closed: true });
            if (u === undefined) add(line(x, y));
            else if (x !== u || y !== v) add(line(u, v));
        }
    }
    return { kin: d.replace(/[^A-Z]+/g, s => '.'.repeat(s.trim().split(/[\s,]+/).length)), parts };
}
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const poly = (points, end = 'Z') => `M${points.map(p => p.map(v => +v.toFixed(4)).join(' ')).join('L')}${end}`;
/** A star or a polygon (inner: the radius of every other corner). */
const star = (n, r, inner = 0, turn = -90, cx = 12, cy = 12) => poly(list(inner ? 2 * n : n, (i) => {
    const [a, q] = [(turn + 360 * i / (inner ? 2 * n : n)) * Math.PI / 180, inner && i % 2 ? inner : r];
    return [cx + q * Math.cos(a), cy + q * Math.sin(a)];
}));
const K = .5522847;
/** A circle that starts on the left; way: -1 the other way round. */
const circle = (x = 12, y = 12, r = 10, way = 1) => {
    const [k, w] = [K * r, r * way];
    return `M${x - r} ${y}C${x - r} ${y - k * way} ${x - k} ${y - w} ${x} ${y - w}C${x + k} ${y - w} ${x + r} ${y - k * way} ${x + r} ${y}C${x + r} ${y + k * way} ${x + k} ${y + w} ${x} ${y + w}C${x - k} ${y + w} ${x - r} ${y + k * way} ${x - r} ${y}Z`;
};
const box = (x, y, w, h) => `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`;
const chart = (n, seed, end = '') => poly(list(n, i => [2 + 20 * i / (n - 1), 12 + 7 * Math.sin(i * seed) * Math.cos(i * seed * 2.3)]), end);

// Outlines that do not cross themselves
const ONE = {
    play: 'M6 4L19 12L6 20Z',
    square: box(3, 3, 18, 18),
    circle: circle(),
    circleBack: circle(12, 12, 10, -1),
    star: star(5, 10, 4.2),
    burst: star(12, 10, 7.5),
    hexagon: star(6, 10),
    triangle: star(3, 10),
    diamond: star(4, 10),
    heart: 'M12 21C5 15.5 2 12 2 8C2 5 4.2 3 7 3C9 3 11 4 12 6C13 4 15 3 17 3C19.8 3 22 5 22 8C22 12 19 15.5 12 21Z',
    moon: 'M14 2C8 3 4 7.5 4 12.5C4 18 8.5 22 14 22C17 22 20 20.5 21.5 18.5C14 19 9 14.5 9 9.5C9 6.5 11 3.5 14 2Z',
    drop: 'M12 2C15 7 19 10.5 19 15C19 19 16 22 12 22C8 22 5 19 5 15C5 10.5 9 7 12 2Z',
    leaf: 'M3 21Q3 3 21 3Q21 21 3 21Z',
    bubble: 'M4 3L20 3Q22 3 22 5L22 15Q22 17 20 17L11 17L6 22L6 17L4 17Q2 17 2 15L2 5Q2 3 4 3Z',
    bolt: 'M13 2L4 14L11 14L10 22L20 9L13 9Z',
    house: 'M12 3L2 12L5 12L5 21L10 21L10 14L14 14L14 21L19 21L19 12L22 12Z',
    arrow: 'M3 9L12 9L12 4L21 12L12 20L12 15L3 15Z',
    check: 'M3 12L5 10L9.5 14.5L19 5L21 7L9.5 18.5Z',
};
const MORE = {
    pause: box(5, 4, 5, 16) + box(14, 4, 5, 16),
    ring: circle(12, 12, 10) + circle(12, 12, 5, -1),
    A: 'M9.5 3L14.5 3L21 21L16.5 21L15.2 17L8.8 17L7.5 21L3 21ZM12 7L9.9 13.5L14.1 13.5Z',
    B: 'M5 3L13 3Q19 3 19 7.5Q19 10.5 16.5 11.5Q20 12.5 20 16Q20 21 13.5 21L5 21ZM9 6.5L9 10L12.5 10Q14.8 10 14.8 8.2Q14.8 6.5 12.5 6.5ZM9 13.3L9 17.5L13 17.5Q15.7 17.5 15.7 15.4Q15.7 13.3 13 13.3Z',
    O: `${circle(12, 12, 9.5)}M12 6.5Q7.5 6.5 7.5 12Q7.5 17.5 12 17.5Q16.5 17.5 16.5 12Q16.5 6.5 12 6.5Z`,
    dots: circle(5, 12, 2) + circle(12, 12, 2) + circle(19, 12, 2),
    sun: circle(12, 12, 5) + list(8, i => star(4, 1.2, 0, i * 45, 12 + 9 * Math.cos(i * Math.PI / 4), 12 + 9 * Math.sin(i * Math.PI / 4))).join(''),
    menu: 'M4 6L20 6M4 12L20 12M4 18L20 18',
    cross: 'M5 5L19 19M19 5L5 19',
    tick: 'M4 12L10 18L20 6',
    line: 'M3 12L21 12',
    wave: 'M3 12C6 2 9 2 12 12C15 22 18 22 21 12',
    chart: chart(8, 1.3),
    long: chart(25, 2.1),
};
const S = Object.fromEntries(Object.entries({ ...ONE, ...MORE }).map(([name, d]) => [name, shape(d)]));
const NAMES = Object.keys(S);

/** Points on the curves, a few on each: [[x, y], ...]. */
const trace = (c, each) => list(c.length / 8 * each + 1, (i) => {
    const o = Math.min(Math.floor(i / each), c.length / 8 - 1) * 8;
    const [t, u] = [i / each - o / 8, 1 - i / each + o / 8];
    return [0, 1].map(k => u ** 3 * c[o + k] + 3 * u * u * t * c[o + 2 + k] + 3 * u * t * t * c[o + 4 + k] + t ** 3 * c[o + 6 + k]);
});
/** The largest distance of the points from the line. */
const away = (points, line) => Math.max(...points.map(([x, y]) => {
    let least = Infinity;
    for (let i = 1; i < line.length; i += 1) {
        const [[a, b], [c, d]] = [line[i - 1], line[i]];
        const t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2 || 1)));
        least = Math.min(least, (x - a - t * (c - a)) ** 2 + (y - b - t * (d - b)) ** 2);
    }
    return Math.sqrt(least);
}));
const hausdorff = (c, d) => Math.max(away(trace(c, 7), trace(d, 100)), away(trace(d, 7), trace(c, 100)));
const part = (curves, { at, count }) => curves.slice(at * 8, (at + count) * 8);
const between = ({ from, to }, t) => from.map((v, i) => v + (to[i] - v) * t);
const area = points => points.reduce((sum, [x, y], i) => { const [a, b] = points.at(i - 1); return sum + (a * y - x * b) / 2; }, 0);
/** The area of the largest loop in an outline that should not have any. */
function loop(points) {
    const side = ([a, b], [c, d], [x, y]) => Math.sign((c - a) * (y - b) - (d - b) * (x - a));
    let most = 0;
    for (let i = 1; i < points.length; i += 1) for (let j = i + 2; j < points.length; j += 1) {
        const [a, b, c, d] = [points[i - 1], points[i], points[j - 1], points[j]];
        if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) most = Math.max(most, Math.min(...[points.slice(i, j), [...points.slice(j), ...points.slice(0, i)]].map(p => Math.abs(area(p)))));
    }
    return most;
}
/** What has to hold for any two shapes. */
function sound(a, b, m, name) {
    assert.ok(m.from instanceof Float32Array && m.to instanceof Float32Array && m.from.length === m.to.length, name);
    assert.ok(m.from.every(Number.isFinite) && m.to.every(Number.isFinite), `${name}: a number is missing`);
    let at = 0;
    for (const p of m.parts) {
        assert.ok(p.at === at && p.count > 0, `${name}: the parts follow one another`);
        at += p.count;
        for (const curves of [m.from, m.to]) {
            const c = part(curves, p);
            for (let i = 8; i < c.length; i += 8) assert.ok(c[i] === c[i - 2] && c[i + 1] === c[i - 1], `${name}: a gap between two curves`);
            if (p.closed) assert.ok(Math.abs(c[0] - c.at(-2)) + Math.abs(c[1] - c.at(-1)) < 1e-4, `${name}: a closed part does not close`);
        }
    }
    assert.equal(at * 8, m.from.length, name);
    // Every subpath is there exactly once: the traced lines are those of the shape
    for (const [curves, { parts }, lone] of [[m.from, a, 1], [m.to, b, -1]]) {
        const mine = m.parts.filter(p => p.lone !== lone).map(p => part(curves, p));
        const real = parts.filter(p => p.curves.length);
        assert.equal(mine.length, real.length, `${name}: every subpath once`);
        for (const { curves: c } of real) {
            const k = mine.findIndex(d => d.length && hausdorff(c, d) < .002);
            assert.ok(k >= 0, `${name}: an end is not exact`);
            mine[k] = [];
        }
        for (const p of m.parts.filter(q => q.lone === lone)) assert.ok(part(curves, p).every((v, i, all) => v === all[i % 2]), `${name}: a part left over is a point at one end`);
    }
}

test('both ends are exact, for every kind of a pair', () => {
    for (const [i, name] of NAMES.entries()) for (const step of [1, 5, 12, 21]) {
        const other = NAMES[(i + step) % NAMES.length];
        for (const rule of ['nonzero', 'evenodd']) sound(S[name], S[other], match(S[name], S[other], rule), `${name} > ${other} (${rule})`);
    }
});

test('shapes of the same kin are left as they are', () => {
    const [a, b] = [shape('M0 0L10 0L10 10ZM3 3Q4 4 5 5'), shape('M50 9L1 7L-3 2ZM1 2Q3 4 9 9')];
    const m = match(a, b);
    assert.deepEqual([...m.from], a.parts.flatMap(p => p.curves).map(Math.fround));
    assert.deepEqual([...m.to], b.parts.flatMap(p => p.curves).map(Math.fround));
    assert.deepEqual(m.parts, [{ at: 0, count: 3, closed: true, lone: 0 }, { at: 3, count: 1, closed: false, lone: 0 }]);
    // An arc may come in as another number of curves though the letters are the same
    const [short, long] = [1, 3].map(n => ({ kin: 'MA', parts: [{ closed: false, curves: shape(circle()).parts[0].curves.slice(0, n * 8) }] }));
    sound(short, long, match(short, long), 'arcs');
});

test('nothing crosses itself on the way and nothing collapses', () => {
    const names = Object.keys(ONE);
    const bad = [];
    for (const a of names) for (const b of names) {
        if (S[a].kin === S[b].kin) continue;
        const m = match(S[a], S[b]);
        const full = [0, 1].map(t => Math.abs(area(trace(between(m, t), 4))));
        for (const t of [.25, .5, .75]) {
            const points = trace(between(m, t), 4);
            if (loop(points) > .1) bad.push(`${a} > ${b} has a loop at ${t}`); // a sharp tail may get thinner than a hair, and nobody sees that
            if (Math.abs(area(points)) < .6 * Math.min(...full)) bad.push(`${a} > ${b} collapses at ${t}`);
        }
    }
    assert.deepEqual(bad, []);
});

test('the direction and the starting point of an outline do not matter', () => {
    const travel = m => Math.sqrt(m.from.reduce((sum, v, i) => sum + (v - m.to[i]) ** 2, 0) / m.from.length * 2);
    const corners = [[3, 3], [21, 3], [21, 21], [3, 21]];
    for (let k = 0; k < 4; k += 1) for (const points of [corners, corners.toReversed()]) {
        const m = match(S.circle, shape(poly([...points.slice(k), ...points.slice(0, k)])));
        assert.ok(travel(m) < 3.5, `started at ${k}: ${travel(m)}`);
        assert.equal(m.parts[0].count, 8, 'four quarters and four corners between them');
    }
    // The same circle from another place and the other way round hardly moves
    const m = match(S.circle, { ...shape(circle(12, 12, 10, -1)), kin: 'other' });
    assert.ok(travel(m) < .01 && m.parts[0].count === 4);
});

test('corners go to corners', () => {
    const corners = d => [...d.matchAll(/[ML](\S+) ([^MLZ]+)/g)].map(p => [+p[1], +p[2]]);
    for (const [a, b, least] of [['triangle', 'hexagon', 3], ['square', 'hexagon', 4], ['square', 'star', 4], ['star', 'burst', 10], ['house', 'burst', 11], ['hexagon', 'bolt', 6], ['arrow', 'house', 6]]) {
        const m = match(S[a], S[b]);
        const joins = list(m.from.length / 8, i => [m.from, m.to].map(c => [c[i * 8], c[i * 8 + 1]]));
        const [few, many] = [a, b].map(name => corners(ONE[name]));
        const met = few.filter(([x, y]) => joins.some(([[u, v], [z, w]]) => Math.hypot(x - u, y - v) < .01 && many.some(p => Math.hypot(p[0] - z, p[1] - w) < .01)));
        assert.ok(met.length >= least, `${a} > ${b}: ${met.length} of ${few.length}`);
    }
});

test('two symmetrical shapes stay symmetrical', () => {
    for (const [a, b] of [['star', 'heart'], ['house', 'heart'], ['drop', 'square'], ['triangle', 'square'], ['heart', 'circle'], ['burst', 'house']]) {
        const points = trace(between(match(S[a], S[b]), .5), 8);
        const off = away(points.map(([x, y]) => [24 - x, y]), points);
        assert.ok(off < .15, `${a} > ${b}: ${off}`);
    }
});

test('the points of a chart only go up and down, also under a filled one', () => {
    const base = d => shape(`${d}L22 24L2 24Z`);
    for (const [a, b] of [[S.chart, S.long], [S.line, S.chart], [base(MORE.chart), base(MORE.long)]]) {
        const m = match(a, b);
        for (let i = 0; i < m.from.length; i += 2) {
            const x = a === S.line ? 2 + (m.from[i] - 3) * 20 / 18 : m.from[i]; // the line is shorter than the chart
            assert.ok(Math.abs(x - m.to[i]) < .02, `${m.from[i]} > ${m.to[i]}`);
        }
    }
});

test('a hole goes with a hole and stays in the body', () => {
    const turns = (m, k) => Math.sign(area(trace(part(m.from, m.parts[k]), 4))) * Math.sign(area(trace(part(m.to, m.parts[k]), 4)));
    for (const [a, b] of [['A', 'O'], ['B', 'O'], ['ring', 'A'], ['A', 'B']]) for (const rule of ['nonzero', 'evenodd']) {
        const m = match(S[a], S[b], rule);
        for (const [k, p] of m.parts.entries()) if (!p.lone) assert.equal(turns(m, k), 1, `${a} > ${b}: a part turns inside out`);
        for (const t of [.2, .5, .8]) {
            const [body, ...holes] = m.parts.map(p => trace(part(between(m, t), p), 6));
            const inside = ([x, y]) => body.reduce((odd, [u, v], i) => { const [s, w] = body.at(i - 1); return odd ^ (v > y !== w > y && x < (s - u) * (y - v) / (w - v) + u); }, 0);
            for (const hole of holes) assert.ok(hole.every(inside), `${a} > ${b}: a hole leaves the body at ${t}`);
        }
    }
    // A disc in the very place of the hole is still no partner for it: the hole closes and the disc grows
    const two = match(S.ring, shape(circle(12, 12, 5) + box(24, 2, 20, 20)));
    assert.deepEqual(two.parts.map(p => p.lone), [0, -1, 1]);
    // A hole that the other shape does not have closes in its own centre
    const m = match(S.ring, S.square);
    const [x, y] = part(m.to, m.parts.find(p => p.lone));
    assert.deepEqual([m.parts.map(p => p.lone), Math.round(x), Math.round(y)], [[0, -1], 12, 12]);
});

test('subpaths are paired by place, whatever their order', () => {
    const spots = [[2, 2], [14, 2], [2, 14], [14, 14]];
    const m = match(shape(spots.map(p => box(...p, 8, 8)).join('')), shape([2, 0, 3, 1].map(k => circle(spots[k][0] + 4, spots[k][1] + 4, 4)).join('')));
    assert.equal(m.parts.length, 4);
    for (const p of m.parts) assert.ok(Math.hypot(...[0, 1].map(k => [m.from, m.to].map(c => { const v = [...part(c, p)].filter((_, i) => i % 2 === k); return (Math.min(...v) + Math.max(...v)) / 2; }).reduce((a, b) => a - b))) < .01);
    // One dot becomes three: it stays where it is, and the others come out of points
    const three = match(shape(circle(5, 12, 2.5)), S.dots);
    assert.deepEqual(three.parts.map(p => p.lone), [0, 1, 1]);
    assert.ok(three.from.every((v, i) => i % 2 || Math.abs(v - 5) < 2.51 || i >= three.parts[1].at * 8) && Math.abs(three.to[0] - 5) < 2.01);
    // Of the lines of a menu the outer ones make the cross
    const cross = match(S.menu, S.cross);
    assert.deepEqual(cross.parts.map(p => [p.lone, cross.from[p.at * 8 + 1]]), [[0, 6], [0, 18], [-1, 12]]);
});

test('an open line and a closed one: the closed one opens, and not at a corner', () => {
    for (const a of ['line', 'wave', 'tick']) for (const b of ['circle', 'square', 'star', 'heart', 'hexagon']) {
        for (const [m, closed] of [[match(S[a], S[b]), 'to'], [match(S[b], S[a]), 'from']]) {
            assert.deepEqual(m.parts.map(p => p.closed), [false], `${a} and ${b}`);
            const c = m[closed];
            assert.ok(Math.hypot(c[0] - c.at(-2), c[1] - c.at(-1)) < 1e-4, `${a} and ${b}: the closed one goes all the way round`);
            const [[x, y], [u, v]] = [[c[2] - c[0], c[3] - c[1]], [c.at(-2) - c.at(-4), c.at(-1) - c.at(-3)]];
            assert.ok(Math.abs(Math.atan2(x * v - y * u, x * u + y * v)) < .1, `${a} and ${b}: opened at a corner`);
        }
    }
    assert.deepEqual(match(S.line, S.tick).parts.map(p => p.closed), [false]);
    assert.deepEqual(match(S.circle, S.square).parts.map(p => p.closed), [true]);
});

test('shapes of any size and in any place are matched alike', () => {
    const moved = ({ kin, parts }, size, off) => ({ kin, parts: parts.map(p => ({ ...p, curves: p.curves.map(v => v * size + off) })) });
    for (const [a, b] of [['star', 'heart'], ['B', 'A'], ['sun', 'moon'], ['wave', 'circle']]) for (const [size, off] of [[100, 0], [.05, 0], [1, 5000]]) {
        const [m, n] = [match(S[a], S[b]), match(moved(S[a], size, off), moved(S[b], size, off))];
        assert.equal(m.from.length, n.from.length, `${a} > ${b} times ${size}`);
        for (const end of ['from', 'to']) assert.ok(m[end].every((v, i) => Math.abs(v - (n[end][i] - off) / size) < .01), `${a} > ${b} times ${size}`);
    }
});

test('empty and broken shapes', () => {
    const none = { kin: '', parts: [] };
    const point = shape('M12 12L12 12');
    const dot = shape('M12 12Z');
    const flat = shape('M3 12L21 12L3 12Z');
    const still = shape('M4 4L4 4L20 4L20 4L20 4L20 20L20 20L4 20Z'); // curves that go nowhere between those that do
    const hollow = { kin: 'M', parts: [{ closed: false, curves: [] }] };
    const twice = shape(ONE.square + ONE.square);
    const odd = { none, point, dot, flat, still, hollow, twice };
    for (const [a, first] of Object.entries(odd)) for (const [b, second] of Object.entries({ ...odd, circle: S.circle, B: S.B, wave: S.wave })) for (const rule of ['nonzero', 'evenodd']) {
        if (first.kin === second.kin && a !== b) continue;
        for (const pair of [[first, second], [second, first]]) sound(...pair, match(...pair, rule), `${a} and ${b} (${rule})`);
    }
    assert.deepEqual(match(none, none).parts, []);
    assert.deepEqual(match(still, S.circle), match(shape('M4 4L20 4L20 20L4 20Z'), S.circle), 'curves that go nowhere change nothing');
    // From nothing: everything grows out of its own centre
    const m = match(none, S.circle);
    assert.deepEqual([m.parts, Math.round(m.from[0]), Math.round(m.from[1])], [[{ at: 0, count: 4, closed: true, lone: 1 }], 12, 12]);
});

test('the same input gives the same output and stays as it was', () => {
    const before = JSON.stringify(S);
    for (const [a, b] of [['star', 'heart'], ['B', 'A'], ['sun', 'moon'], ['menu', 'cross'], ['wave', 'circle']]) assert.deepEqual(match(S[a], S[b]), match(S[a], S[b]));
    assert.equal(JSON.stringify(S), before);
});

test('one subpath against ten, and thousands of curves', () => {
    const many = (n, f) => shape(list(n, i => f(3 * (i % 40), 3 * Math.floor(i / 40))).join(''));
    const ten = many(10, (x, y) => circle(x, y, 1));
    const m = match(S.circle, ten);
    sound(S.circle, ten, m, 'one > ten');
    assert.deepEqual(m.parts.map(p => p.lone), [0, ...Array(9).fill(1)]);
    const round = (n, r, wave) => shape(star(n, r, r * wave));
    // Limits far above what it takes (20 to 150 ms), because the computer may be busy
    for (const [name, a, b, limit] of [
        ['1000 curves > 800', round(500, 10, .9), round(400, 10, .8), 1000],
        ['6000 curves > 4000', round(3000, 10, .9), round(2000, 10, .8), 3000],
        ['1000 squares > 600 circles', many(1000, (x, y) => box(x, y, 2, 2)), many(600, (x, y) => circle(x, y, 1)), 5000],
    ]) {
        const began = performance.now();
        const { from, to, parts } = match(a, b);
        const took = performance.now() - began;
        assert.ok(from.length === to.length && from.every(Number.isFinite) && to.every(Number.isFinite), name);
        assert.equal(parts.length, Math.max(a.parts.length, b.parts.length), name);
        assert.ok(took < limit, `${name}: ${took.toFixed(0)} ms`);
    }
});

test('a pair of icons takes a few milliseconds', () => {
    const took = [['star', 'heart'], ['B', 'A'], ['sun', 'moon'], ['bubble', 'house']].map(([a, b]) => Math.min(...list(15, () => { const began = performance.now(); match(S[a], S[b]); return performance.now() - began; })));
    assert.ok(Math.max(...took) < 15, `${took.map(t => t.toFixed(1)).join(', ')} ms`);
});

test('the code can run in a worker and has no imports', () => {
    const code = readFileSync(file, 'utf8').replace(/^export const KERNEL.*$/m, '').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    assert.ok(!/\b(?:import|document|window|require)\b/.test(code));
});
