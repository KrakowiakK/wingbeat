// The box of a shape, and a scene divided into still images and moving parts: shared by HTML and PixiJS, which put together ready-made bitmaps.
import { pose } from '../motion.mjs';
import { svg } from './svg.mjs';

const bezier = (a, b, c, d, t) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
/** [left, top, right, bottom] */
export const box = (d) => {
    const z = (d.stroke?.width || 0) / 2;
    if (d.ellipse) { const [x, y, a, b] = d.ellipse; return [x - a - z, y - b - z, x + a + z, y + b + z]; }
    if (d.rect) { const [x, y, w, h] = d.rect; return [x - z, y - z, x + w + z, y + h + z]; }
    const xs = [], ys = [];
    let p = [0, 0];
    for (const [k, ...v] of d.path) {
        if (k === 'Z') continue;
        if (k === 'C') for (let i = 1; i < 32; i += 1) { xs.push(bezier(p[0], v[0], v[2], v[4], i / 32)); ys.push(bezier(p[1], v[1], v[3], v[5], i / 32)); }
        p = v.slice(-2);
        xs.push(p[0]); ys.push(p[1]);
    }
    return [Math.min(...xs) - z, Math.min(...ys) - z, Math.max(...xs) + z, Math.max(...ys) + z];
};

/**
 * A list of { image: { svg, x, y, w, h } } and { motion, children | element }. Still shapes next to each other make one image.
 * alone: which moving shapes stay an element, to be drawn again in every frame.
 */
export function parts(scene, alone = () => false) {
    let count = 0;
    const image = (shapes) => {
        const boxes = shapes.map(box);
        const [a, b] = [0, 1].map(i => Math.floor(Math.min(...boxes.map(q => q[i])) - 1)), [c, d] = [2, 3].map(i => Math.ceil(Math.max(...boxes.map(q => q[i])) + 1));
        // Only the background is cut to the frame; parts that travel out of it are drawn whole.
        const background = shapes.length === 1 && shapes[0].rect?.[2] === scene.w;
        const [l, t, r, e] = background ? [Math.max(a, 0), Math.max(b, 0), Math.min(c, scene.w), Math.min(d, scene.h)] : [a, b, c, d];
        count += 1;
        const text = svg({ w: r - l, h: e - t, children: shapes }, { prefix: `t${count}_` }).replace(/viewBox="[^"]*"/, `viewBox="${l} ${t} ${r - l} ${e - t}"`).replaceAll('\n', '');
        return { image: { svg: text, x: l, y: t, w: r - l, h: e - t } };
    };
    const list = (children) => {
        const out = [];
        let still = [];
        const close = () => { if (still.length) out.push(image(still)); still = []; };
        for (const d of children) {
            if (!d.motion) { still.push(d); continue; }
            close();
            const { motion, ...rest } = d;
            out.push(alone(d) ? { motion, element: rest } : { motion, children: d.children ? list(d.children) : [image([rest])] });
        }
        close();
        return out;
    };
    return list(scene.children);
}

/** Where the moving things are during the whole period: [x, y, x2, y2] in whole pixels, with 2 px to spare, within the scene. */
export function reach(scene, children) {
    const out = [Infinity, Infinity, -Infinity, -Infinity];
    const walk = (list, outer, t) => {
        for (const d of list) {
            let inner = outer;
            if (d.motion) {
                const q = pose(d.motion, t), k = (q.turn || 0) * Math.PI / 180;
                const [sx, sy] = [(q.sx ?? 1) * (q.s ?? 1), (q.sy ?? 1) * (q.s ?? 1)], [ox, oy] = d.motion.origin;
                inner = (x, y) => { const [u, v] = [(x - ox) * sx, (y - oy) * sy]; return outer(ox + (q.x || 0) + u * Math.cos(k) - v * Math.sin(k), oy + (q.y || 0) + u * Math.sin(k) + v * Math.cos(k)); };
            }
            if (d.children) { walk(d.children, inner, t); continue; }
            const [a, b, c, e] = box(d);
            for (const [x, y] of [[a, b], [c, b], [c, e], [a, e]].map(q => inner(...q))) { out[0] = Math.min(out[0], x); out[1] = Math.min(out[1], y); out[2] = Math.max(out[2], x); out[3] = Math.max(out[3], y); }
        }
    };
    for (let i = 0; i < 240; i += 1) walk(children, (x, y) => [x, y], i / 240 * scene.every);
    return [Math.max(0, Math.floor(out[0]) - 2), Math.max(0, Math.floor(out[1]) - 2), Math.min(scene.w, Math.ceil(out[2]) + 2), Math.min(scene.h, Math.ceil(out[3]) + 2)];
}

/**
 * The scene divided the way somebody who knows canvas libraries would do it: what stands still at the bottom is a plain SVG of the page, and only the rest
 * is on a transparent canvas as large as the motion.
 */
export function split(scene) {
    const i = scene.children.findIndex(d => d.motion);
    const [x, y, X, Y] = reach(scene, scene.children.slice(i));
    const p = ([a, b]) => [a - x, b - y];
    const paint = w => (typeof w === 'string' || !w ? w : w.linear ? { ...w, linear: [...p(w.linear), ...p(w.linear.slice(2))] } : { ...w, radial: [...p(w.radial), w.radial[2]] });
    const path = d => d.map(([k, ...v]) => [k, ...v.map((q, n) => q - (n % 2 ? y : x))]);
    const move = d => ({
        ...d,
        ...(d.children && { children: d.children.map(move) }),
        ...(d.ellipse && { ellipse: [...p(d.ellipse), ...d.ellipse.slice(2)] }),
        ...(d.rect && { rect: [...p(d.rect), ...d.rect.slice(2)] }),
        ...(d.path && { path: path(d.path) }),
        ...(d.fill && { fill: paint(d.fill) }),
        ...(d.motion && { motion: { ...d.motion, origin: p(d.motion.origin), keys: d.motion.keys.map(([at, k]) => [at, k.outline ? { ...k, outline: path(k.outline) } : k]) } }),
    });
    return { at: [x, y], background: { ...scene, children: scene.children.slice(0, i) }, moving: { ...scene, w: X - x, h: Y - y, children: scene.children.slice(i).map(move) } };
}
