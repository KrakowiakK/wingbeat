// Scene -> a .riv file, without the Rive editor. The format is public (https://rive.app/docs/runtimes/advanced-topic/format), and the numbers of types and
// fields come from the open code of their runtime (rive-runtime/include/rive/generated/*_base.hpp).
import { keyframes, vertices } from './lottie.mjs';

const T = { backboard: 23, artboard: 1, node: 2, shape: 3, ellipse: 4, straight: 5, cubic: 6, rectangle: 7, pointsPath: 16, radial: 17, solid: 18, stop: 19, fill: 20, linear: 22, stroke: 24, trim: 47, ease: 28, animation: 31, keyedObject: 25, keyedProperty: 26, keyframe: 30 };
// field: [number, kind]; u = integer, f = float, k = colour, b = yes/no, s = string
const P = {
    name: [4, 's'], parentId: [5, 'u'], w: [7, 'f'], h: [8, 'f'], x: [13, 'f'], y: [14, 'f'], turn: [15, 'f'], sx: [16, 'f'], sy: [17, 'f'], alpha: [18, 'f'], width: [20, 'f'], height: [21, 'f'], vx: [24, 'f'], vy: [25, 'f'], corners: [31, 'f'], closed: [32, 'b'],
    gy1: [33, 'f'], gx2: [34, 'f'], gy2: [35, 'f'], gx1: [42, 'f'], colour: [37, 'k'], stopColour: [38, 'k'], stopAt: [39, 'f'], thickness: [47, 'f'], cap: [48, 'u'], join: [49, 'u'], object: [51, 'u'], field: [53, 'u'], animationName: [55, 's'], fps: [56, 'u'], length: [57, 'u'], loop: [59, 'u'],
    x1: [63, 'f'], y1: [64, 'f'], x2: [65, 'f'], y2: [66, 'f'], frame: [67, 'u'], kind: [68, 'u'], easeId: [69, 'u'], value: [70, 'f'], inTurn: [84, 'f'], inLength: [85, 'f'], outTurn: [86, 'f'], outLength: [87, 'f'], trimStart: [114, 'f'], trimEnd: [115, 'f'], trimMode: [117, 'u'],
};
const varuint = (n) => { const o = []; do { let b = n & 127; n = Math.floor(n / 128); if (n) b |= 128; o.push(b); } while (n); return o; };
const f32 = (v) => { const b = Buffer.alloc(4); b.writeFloatLE(v); return [...b]; };
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return [...b]; };
const argb = (c, a = 1) => ((Math.round(a * 255) << 24) | parseInt(c.slice(1), 16)) >>> 0;
const FPS = 1000; // frames are whole numbers, so there are many of them: an accuracy of 1 ms

export function riv(scene) {
    const objects = [], motions = []; // the objects of the artboard in the order of their numbers; motions: { id, field, k }
    const add = (type, fields) => objects.push([type, fields]) - 1;
    add(T.artboard, { name: scene.name, w: scene.w, h: scene.h });
    const eases = new Map();
    const paint = (parent, w) => {
        if (typeof w === 'string') { add(T.solid, { parentId: parent, colour: argb(w) }); return; }
        const q = w.linear || [w.radial[0], w.radial[1], w.radial[0] + w.radial[2], w.radial[1]];
        const g = add(w.linear ? T.linear : T.radial, { parentId: parent, gx1: q[0], gy1: q[1], gx2: q[2], gy2: q[3] });
        for (const [at, c, a] of w.stops) add(T.stop, { parentId: g, stopColour: argb(c, a), stopAt: at });
    };
    const { every } = scene, polar = ([a, b]) => [Math.atan2(b, a), Math.hypot(a, b)];
    /** The keyframes of one number: the same as in Lottie, converted to the frame numbers of Rive. */
    const track = (id, field, motion, f) => { const k = keyframes(motion, every, (a, b, u) => [f(a, b, u)]); if (k.a) motions.push({ id, field, k: k.k }); else objects[id][1][field] = k.k[0]; };
    const m = (a, b, u) => a + (b - a) * u;
    /** A node at the origin of the motion; what is inside is moved back. */
    const node = (parent, r) => {
        const [ox, oy] = r.origin, has = q => r.keys.some(([, w]) => q in w), id = add(T.node, { parentId: parent, x: ox, y: oy });
        if (has('x')) track(id, 'x', r, (a, b, u) => ox + m(a.x, b.x, u));
        if (has('y')) track(id, 'y', r, (a, b, u) => oy + m(a.y, b.y, u));
        if (has('turn')) track(id, 'turn', r, (a, b, u) => m(a.turn, b.turn, u) * Math.PI / 180);
        for (const s of ['sx', 'sy']) if (has('s') || has(s)) track(id, s, r, (a, b, u) => m(a.s ?? 1, b.s ?? 1, u) * m(a[s] ?? 1, b[s] ?? 1, u));
        if (has('alpha')) track(id, 'alpha', r, (a, b, u) => m(a.alpha, b.alpha, u));
        return add(T.node, { parentId: id, x: -ox, y: -oy });
    };
    /**
     * In Rive a handle is an angle and a length, for the others a shift x, y. For the shapes in between to be the same, every step has 8 additional keyframes.
     */
    const handles = (v, i, r, at) => {
        for (const [side, turn, length] of [['i', 'inTurn', 'inLength'], ['o', 'outTurn', 'outLength']]) {
            const line = r.keys.slice(1).flatMap(([to, b], n) => Array.from({ length: 8 }, (_, j) => {
                const [from, a] = r.keys[n], u = j / 8, [k, l] = polar(at(a, b, u * u * (3 - 2 * u))[side][i]);
                return [from + (to - from) * u, k, l];
            }));
            line.push([100, ...line[0].slice(1)]);
            let was = null;
            for (const q of line) {
                if (was !== null) { while (q[1] - was > Math.PI) q[1] -= 2 * Math.PI; while (was - q[1] > Math.PI) q[1] += 2 * Math.PI; }
                [, was] = q;
            }
            motions.push({ id: v, field: turn, line: line.map(q => [q[0], q[1]]), r }, { id: v, field: length, line: line.map(q => [q[0], q[2]]), r });
        }
    };
    const shape = (parent, d) => {
        const r = d.motion, draws = r && 'draw' in r.keys[0][1], morphs = r?.keys[0][1].outline, s = add(T.shape, { parentId: parent });
        if (d.ellipse) add(T.ellipse, { parentId: s, x: d.ellipse[0], y: d.ellipse[1], width: d.ellipse[2] * 2, height: d.ellipse[3] * 2 });
        else if (d.rect) { const [x, y, w, h, q] = d.rect; add(T.rectangle, { parentId: s, x: x + w / 2, y: y + h / 2, width: w, height: h, ...(q && { corners: Math.min(q, w / 2, h / 2) }) }); } else {
            const o = vertices(d.path), p = add(T.pointsPath, { parentId: s, closed: o.c });
            const at = (a, b, u) => vertices(a.outline.map((q, n) => q.map((z, k) => (typeof z === 'number' ? m(z, b.outline[n][k], u) : z))));
            o.v.forEach(([x, y], i) => {
                const [a, b] = [polar(o.i[i]), polar(o.o[i])], straight = !a[1] && !b[1] && !morphs;
                const v = add(straight ? T.straight : T.cubic, { parentId: p, vx: x, vy: y, ...(!straight && { inTurn: a[0], inLength: a[1], outTurn: b[0], outLength: b[1] }) });
                if (!morphs) return;
                track(v, 'vx', r, (a1, b1, u) => at(a1, b1, u).v[i][0]);
                track(v, 'vy', r, (a1, b1, u) => at(a1, b1, u).v[i][1]);
                handles(v, i, r, at);
            });
        }
        if (d.fill) paint(add(T.fill, { parentId: s }), d.fill);
        if (d.stroke) {
            const k = add(T.stroke, { parentId: s, thickness: d.stroke.width, cap: 1, join: 1 });
            paint(k, d.stroke.colour);
            if (draws) { const t = add(T.trim, { parentId: k, trimStart: 0, trimEnd: 1, trimMode: 1 }); track(t, 'trimEnd', r, (a, b, u) => m(a.draw, b.draw, u) / 100); }
        }
    };
    const moves = r => r && r.keys.some(([, k]) => Object.keys(k).some(q => q !== 'draw' && q !== 'outline'));
    // In Rive what comes earlier in the list lies on top, so from the end
    const list = (parent, children) => { for (const d of [...children].reverse()) { const r = moves(d.motion) ? node(parent, d.motion) : parent; if (d.children) list(r, d.children); else shape(r, d); } };
    list(0, scene.children);

    const easeId = ([a, b, c, e]) => { const k = [a, b, c, e].join(); if (!eases.has(k)) eases.set(k, add(T.ease, { x1: a, y1: b, x2: c, y2: e })); return eases.get(k); };
    const animation = [[T.animation, { animationName: 'a', fps: FPS, length: every * FPS, loop: 1 }]];
    const frame = (t, v, k = {}) => animation.push([T.keyframe, { frame: Math.round(t), value: v, ...k }]);
    let last = -1;
    for (const { id, field, k, line, r } of motions) {
        if (id !== last) animation.push([T.keyedObject, { object: id }]);
        last = id;
        animation.push([T.keyedProperty, { field: P[field][0] }]);
        if (k) k.forEach((q, i) => { const o = k[i + 1] && q.o ? { kind: 2, easeId: easeId([q.o.x, q.o.y, q.i.x, q.i.y]) } : { kind: 0 }; frame(q.t / 60 * FPS, q.s[0], o); });
        else {
            const period = r.every * 1000, phase = (((r.phase || 0) % r.every) + r.every) % r.every * 1000, all = [];
            for (let n = 0; n <= every / r.every; n += 1) for (const [p, v] of line.slice(0, -1)) all.push([(n * 100 + p) / 100 * period - phase, v]);
            const at = (t) => { let i = 0; while (all[i + 1] && all[i + 1][0] <= t) i += 1; const [a, b] = [all[i], all[i + 1] || all[i]]; return b[0] > a[0] ? m(a[1], b[1], (t - a[0]) / (b[0] - a[0])) : a[1]; };
            const end = every * 1000, middle = all.filter(q => q[0] > .5 && q[0] < end - .5);
            for (const [t, v] of [[0, at(0)], ...middle, [end, at(end)]]) frame(t, v, { kind: 1 });
        }
    }
    const encode = ([type, fields]) => [...varuint(type), ...Object.entries(fields).flatMap(([name, v]) => {
        const [number, kind] = P[name];
        return [...varuint(number), ...(kind === 'f' ? f32(v) : kind === 'k' ? u32(v) : kind === 's' ? [...varuint(Buffer.byteLength(v)), ...Buffer.from(v)] : varuint(+v))];
    }), 0];
    return Buffer.from([...Buffer.from('RIVE'), ...varuint(7), ...varuint(0), ...varuint(1), 0, ...[[T.backboard, {}], ...objects, ...animation].flatMap(encode)]);
}
