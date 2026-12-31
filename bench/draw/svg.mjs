// Scene -> SVG. as: 'model' (still, the pose at the moment t from the formula in motion.mjs), 'wingbeat' (data-motion), 'css' (@keyframes on the SVG elements).
import { pose } from '../motion.mjs';

const n = v => String(+(+v).toFixed(4));
export const pathData = d => d.map(([k, ...v]) => k + v.map(n).join(' ')).join('');
export const CSS_EASE = 'cubic-bezier(.33333333,0,.66666667,1)'; // exactly x²(3−2x)

/** Collects the gradients and gives the value of fill. */
export const paints = (prefix = 'g') => {
    const defs = [], known = new Map();
    const paint = (w) => {
        if (typeof w === 'string') return w;
        const key = JSON.stringify(w);
        if (known.has(key)) return known.get(key);
        const id = prefix + defs.length;
        const stops = w.stops.map(([at, colour, a]) => `<stop offset="${n(at)}" stop-color="${colour}"${a < 1 ? ` stop-opacity="${n(a)}"` : ''}/>`).join('');
        defs.push(w.linear ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(w.linear[0])}" y1="${n(w.linear[1])}" x2="${n(w.linear[2])}" y2="${n(w.linear[3])}">${stops}</linearGradient>`
            : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${n(w.radial[0])}" cy="${n(w.radial[1])}" r="${n(w.radial[2])}">${stops}</radialGradient>`);
        known.set(key, `url(#${id})`);
        return `url(#${id})`;
    };
    return { paint, defs };
};

const strokeOf = s => (s ? ` stroke="${s.colour}" stroke-width="${n(s.width)}" stroke-linecap="round" stroke-linejoin="round"` : '');
export const element = (d, paint, extra = '', outline = null) => {
    const look = ` fill="${d.fill ? paint(d.fill) : 'none'}"${strokeOf(d.stroke)}${extra}`;
    if (d.ellipse) {
        const [cx, cy, rx, ry] = d.ellipse.map(n);
        return rx === ry ? `<circle cx="${cx}" cy="${cy}" r="${rx}"${look}/>` : `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"${look}/>`;
    }
    if (d.rect) {
        const [x, y, w, h, r] = d.rect.map(n);
        return `<rect x="${x}" y="${y}" width="${w}" height="${h}"${+r ? ` rx="${r}"` : ''}${look}/>`;
    }
    return `<path d="${pathData(outline || d.path)}"${look}/>`;
};

/** A pose as a transform. The same composition for everybody: to the origin, turn, scale, back. */
export const transform = (q, [ox, oy]) => {
    const sx = (q.sx ?? 1) * (q.s ?? 1), sy = (q.sy ?? 1) * (q.s ?? 1);
    return `translate(${n(ox + (q.x || 0))} ${n(oy + (q.y || 0))})rotate(${n(q.turn || 0)})scale(${n(sx)} ${n(sy)})translate(${n(-ox)} ${n(-oy)})`;
};
const draws = motion => motion.keys.some(([, k]) => 'draw' in k);

/**
 * Wingbeat has the same names of values as the scenes. Only an outline is written apart, as a <path> that waits in <defs> (outlines: its data -> its id), and a
 * keyframe without one has the element's own.
 */
const wingbeatMotion = (m, own, outlines) => {
    const outline = (d) => { const data = pathData(d); if (data === pathData(own)) return ''; if (!outlines.has(data)) outlines.set(data, `shape${outlines.size}`); return `shape:#${outlines.get(data)}`; };
    const value = ([name, v]) => (name === 'outline' ? outline(v) : `${name}:${n(v)}`);
    const keys = m.keys.map(([p, k]) => [n(p), ...Object.entries(k).map(value).filter(Boolean)].join(' ')).join('; ');
    return ` data-move="keys" data-every="${n(m.every)}"${m.phase ? ` data-delay="${n(m.phase)}"` : ''} data-origin="${m.origin.map(n).join(' ')}"${draws(m) ? ' data-draw' : ''} data-keys="${keys}"`;
};

/** The @keyframes of one motion, in px, because CSS counts that way both in SVG and in HTML. */
export const cssKeyframes = (name, m) => {
    const fields = new Set(m.keys.flatMap(([, k]) => Object.keys(k)));
    const rules = m.keys.map(([p, k]) => {
        const w = [];
        if (fields.has('outline')) w.push(`d:path("${pathData(k.outline)}")`);
        if (fields.has('draw')) w.push(`stroke-dashoffset:${n(100 - (k.draw ?? 100))}`);
        if (fields.has('alpha')) w.push(`opacity:${n(k.alpha ?? 1)}`);
        const t = [];
        if (fields.has('x') || fields.has('y')) t.push(`translate(${n(k.x || 0)}px,${n(k.y || 0)}px)`);
        if (fields.has('turn')) t.push(`rotate(${n(k.turn || 0)}deg)`);
        if (fields.has('s') || fields.has('sy') || fields.has('sx')) t.push(`scale(${n((k.s ?? 1) * (k.sx ?? 1))},${n((k.s ?? 1) * (k.sy ?? 1))})`);
        if (t.length) w.push(`transform:${t.join(' ')}`);
        return `${n(p)}%{${w.join(';')}}`;
    }).join('');
    return `@keyframes ${name}{${rules}}`;
};
export const cssAnimation = (name, m) => `animation:${name} ${n(m.every)}s ${CSS_EASE} ${m.phase ? `-${n(m.phase)}s ` : ''}infinite`;

export function svg(scene, { as = 'model', t = 0, prefix = 'g' } = {}) {
    const { paint, defs } = paints(prefix), outlines = new Map();
    const style = [];
    let count = 0;
    const one = (d) => {
        const m = d.motion;
        let extra = '', outline = null;
        if (m && as === 'wingbeat') extra = wingbeatMotion(m, d.path, outlines);
        if (m && as === 'css') {
            count += 1;
            style.push(cssKeyframes(`k${count}`, m), `.r${count}{${draws(m) ? 'stroke-dasharray:100 200;' : ''}transform-origin:${m.origin.map(v => `${n(v)}px`).join(' ')};${cssAnimation(`k${count}`, m)}}`);
            extra = ` class="r${count}"${draws(m) ? ' pathLength="100"' : ''}`;
        }
        if (m && as === 'model') {
            const q = pose(m, t);
            if (q.outline) outline = q.outline;
            if (q.draw !== undefined) extra = q.draw > 0 ? ` pathLength="100" stroke-dasharray="${n(q.draw)} 200"` : ' visibility="hidden"';
            if (['x', 'y', 'turn', 's', 'sx', 'sy'].some(k => k in q)) extra += ` transform="${transform(q, m.origin)}"`;
            if ('alpha' in q) extra += ` opacity="${n(q.alpha)}"`;
        }
        return d.children ? `<g${extra}>${d.children.map(one).join('')}</g>` : element(d, paint, extra, outline);
    };
    const body = scene.children.map(one).join('\n');
    for (const [data, id] of outlines) defs.push(`<path id="${id}" d="${data}"/>`);
    return `<svg xmlns="http://www.w3.org/2000/svg"${as === 'wingbeat' ? ' data-motion' : ''} viewBox="0 0 ${scene.w} ${scene.h}" width="${scene.w}" height="${scene.h}">${style.length ? `<style>${style.join('')}</style>` : ''}${defs.length ? `<defs>${defs.join('')}</defs>` : ''}\n${body}\n</svg>`;
}
