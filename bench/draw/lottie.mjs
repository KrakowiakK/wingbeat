// Scene -> Lottie JSON (60 frames per second). Every element of the top level is a separate layer, as from After Effects; nested motions are groups.
import { ease, steps } from '../motion.mjs';

const FPS = 60;
const n = (v, k = 4) => +(+v).toFixed(k);
const rgb = c => [1, 3, 5].map(i => n(parseInt(c.slice(i, i + 2), 16) / 255));
const fixed = k => ({ a: 0, k });
const slope = u => 6 * u * (1 - u);
/**
 * The keyframes for the whole length of the scene. A motion with a phase starts in the middle of a step. A part of the curve x²(3−2x) is still a Bézier curve
 * with handles at 1/3 and 2/3 of the time, so the cut is exact, not approximate.
 */
export function keyframes(motion, every, value) {
    const { every: period, phase = 0 } = motion;
    const out = [], all = steps(motion);
    const from = ((phase / period) % 1 + 1) % 1, times = every / period;
    for (let k = 0; k <= Math.ceil(times); k += 1) for (const [a, b, x, y] of all) {
        const [p, q] = [Math.max(k + a, from), Math.min(k + b, from + times)];
        if (q - p < 1e-9) continue;
        const [u, v] = [(p - k - a) / (b - a), (q - k - a) / (b - a)], [f, g] = [ease(u), ease(v)];
        const [s, e] = [f, g].map(w => value(x, y, w)), t = n((p - from) * period * FPS, 3);
        const same = JSON.stringify(s) === JSON.stringify(e);
        out.push(same ? { t, s, h: 1 } : { t, s, o: { x: .333333, y: n(slope(u) * (v - u) / 3 / (g - f), 6) }, i: { x: .666667, y: n(1 - slope(v) * (v - u) / 3 / (g - f), 6) }, end: e });
    }
    // two pauses in a row are one; the last keyframe closes the scene
    const joined = out.filter((k, i) => !(i && k.h && out[i - 1].h && JSON.stringify(k.s) === JSON.stringify(out[i - 1].s)));
    const last = joined.at(-1);
    const list = joined.map(({ end, ...k }) => k);
    list.push({ t: every * FPS, s: last.end || last.s });
    return list.every(k => JSON.stringify(k.s) === JSON.stringify(list[0].s)) ? fixed(list[0].s) : { a: 1, k: list };
}
const mix = (a, b, u) => a + (b - a) * u;
/** Position, rotation, scale and opacity, composed in the same order as in the SVG. */
const placed = (motion, every) => {
    if (!motion) return { p: fixed([0, 0]), a: fixed([0, 0]), s: fixed([100, 100]), r: fixed(0), o: fixed(100) };
    const [ox, oy] = motion.origin, has = (...k) => k.some(q => motion.keys.some(([, w]) => q in w));
    return {
        p: has('x', 'y') ? keyframes(motion, every, (a, b, u) => [n(ox + mix(a.x ?? 0, b.x ?? 0, u)), n(oy + mix(a.y ?? 0, b.y ?? 0, u))]) : fixed([ox, oy]),
        a: fixed([ox, oy]),
        s: has('s', 'sx', 'sy') ? keyframes(motion, every, (a, b, u) => ['sx', 'sy'].map(k => n(100 * mix(a.s ?? 1, b.s ?? 1, u) * mix(a[k] ?? 1, b[k] ?? 1, u)))) : fixed([100, 100]),
        r: has('turn') ? keyframes(motion, every, (a, b, u) => [n(mix(a.turn, b.turn, u))]) : fixed(0),
        o: has('alpha') ? keyframes(motion, every, (a, b, u) => [n(100 * mix(a.alpha, b.alpha, u))]) : fixed(100),
    };
};

/** A path: vertices and their handles, relative to them. */
export const vertices = (d) => {
    const v = [], i = [], o = [];
    let c = false;
    for (const [k, ...q] of d) {
        if (k === 'Z') {
            c = true;
            const m = v.length - 1;
            if (m > 0 && Math.hypot(v[0][0] - v[m][0], v[0][1] - v[m][1]) < 1e-6) { i[0] = i[m]; v.pop(); i.pop(); o.pop(); }
            continue;
        }
        const [x, y] = q.slice(-2);
        if (k === 'C') { const m = v.length - 1; o[m] = [n(q[0] - v[m][0]), n(q[1] - v[m][1])]; i.push([n(q[2] - x), n(q[3] - y)]); } else i.push([0, 0]);
        v.push([n(x), n(y)]); o.push([0, 0]);
    }
    return { c, v, i, o };
};
const gradient = (w) => {
    const solid = w.stops.every(([, , a]) => a === 1);
    const k = [...w.stops.flatMap(([at, c]) => [n(at), ...rgb(c)]), ...(solid ? [] : w.stops.flatMap(([at, , a]) => [n(at), n(a)]))];
    const [s, e] = w.linear ? [w.linear.slice(0, 2), w.linear.slice(2)] : [w.radial.slice(0, 2), [w.radial[0] + w.radial[2], w.radial[1]]];
    return { ty: 'gf', o: fixed(100), r: 1, bm: 0, g: { p: w.stops.length, k: fixed(k) }, s: fixed(s), e: fixed(e), t: w.linear ? 1 : 2, ...(w.linear ? {} : { h: fixed(0), a: fixed(0) }) };
};
const identity = { ty: 'tr', p: fixed([0, 0]), a: fixed([0, 0]), s: fixed([100, 100]), r: fixed(0), o: fixed(100) };
const group = (it, tr) => ({ ty: 'gr', it: [...it, tr] });
const shapes = (d, every) => {
    const morphs = d.motion?.keys[0][1].outline, draws = d.motion && 'draw' in d.motion.keys[0][1], it = [];
    if (d.ellipse) it.push({ ty: 'el', d: 1, p: fixed(d.ellipse.slice(0, 2)), s: fixed([d.ellipse[2] * 2, d.ellipse[3] * 2]) });
    else if (d.rect) { const [x, y, w, h, r] = d.rect; it.push({ ty: 'rc', d: 1, p: fixed([x + w / 2, y + h / 2]), s: fixed([w, h]), r: fixed(r) }); } else it.push({ ty: 'sh', ks: morphs ? keyframes(d.motion, every, (a, b, u) => [vertices(a.outline.map((s, i) => s.map((v, k) => (typeof v === 'number' ? mix(v, b.outline[i][k], u) : v))))]) : fixed(vertices(d.path)) });
    if (draws) it.push({ ty: 'tm', s: fixed(0), e: keyframes(d.motion, every, (a, b, u) => [n(mix(a.draw, b.draw, u))]), o: fixed(0), m: 1 });
    if (d.fill) it.push(typeof d.fill === 'string' ? { ty: 'fl', c: fixed([...rgb(d.fill), 1]), o: fixed(100), r: 1, bm: 0 } : gradient(d.fill));
    if (d.stroke) it.push({ ty: 'st', c: fixed([...rgb(d.stroke.colour), 1]), o: fixed(100), w: fixed(d.stroke.width), lc: 2, lj: 2, bm: 0 });
    return it;
};
/** A group: children from the topmost, because Lottie draws the first element on top. */
const node = (d, every, still = false) => {
    const tr = still || !d.motion ? identity : { ty: 'tr', ...placed(d.motion, every) };
    return d.children ? group([...d.children].reverse().map(x => node(x, every)), tr) : group(shapes(d, every), tr);
};
export function lottie(scene) {
    const { every } = scene, op = every * FPS, layers = [];
    const layer = (list, ks) => layers.push({ ddd: 0, ind: layers.length + 1, ty: 4, sr: 1, ks, ao: 0, shapes: list, ip: 0, op, st: 0, bm: 0 });
    let still = [];
    const close = () => { if (still.length) layer([...still].reverse().map(d => node(d, every)), placed(null, every)); still = []; };
    for (const d of scene.children) {
        if (!d.motion) { still.push(d); continue; }
        close();
        layer(d.children ? [...d.children].reverse().map(x => node(x, every)) : [node(d, every, true)], placed(d.motion, every));
    }
    close();
    layers.reverse();
    layers.forEach((l, i) => { l.ind = i + 1; });
    return { v: '5.12.2', fr: FPS, ip: 0, op, w: scene.w, h: scene.h, nm: scene.name, ddd: 0, assets: [], layers, markers: [] };
}
