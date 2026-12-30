// Scene -> HTML layers: every moving part is an empty div with an animation of transform, and in it <img> pictures made of SVG. Strokes that draw
// themselves and changing outlines stay in SVG.
import { box, parts } from './parts.mjs';
import { cssAnimation, cssKeyframes, element, paints } from './svg.mjs';

const px = v => `${+(+v).toFixed(3)}px`;
export function html(scene) {
    const style = [];
    const inSvg = d => d.motion.keys.some(([, k]) => 'draw' in k || k.outline);
    let count = 0;
    /** The box of a part with everything inside. The div gets its real size instead of 0×0, because by it the browser decides whether to hand the motion to the compositor. */
    const whole = (c) => {
        if (c.image) return [c.image.x, c.image.y, c.image.x + c.image.w, c.image.y + c.image.h];
        if (c.element) return box(c.element);
        const p = c.children.map(whole);
        return [0, 1].map(i => Math.floor(Math.min(...p.map(q => q[i])))).concat([2, 3].map(i => Math.ceil(Math.max(...p.map(q => q[i])))));
    };
    const part = (c, [X, Y]) => {
        if (c.image) {
            const { svg, x, y, w, h } = c.image;
            return `<img alt="" src="data:image/svg+xml,${encodeURIComponent(svg)}" width="${w}" height="${h}" style="left:${x - X}px;top:${y - Y}px">`;
        }
        count += 1;
        const m = c.motion, k = `k${count}`;
        style.push(cssKeyframes(k, m));
        if (c.element) { // a stroke or an outline: a small SVG of its own, cut to its box
            const d = c.element;
            const boxes = m.keys.map(([, q]) => box(q.outline ? { ...d, path: q.outline } : d));
            const [a, b] = [0, 1].map(i => Math.floor(Math.min(...boxes.map(q => q[i])) - 2));
            const [e, f] = [2, 3].map(i => Math.ceil(Math.max(...boxes.map(q => q[i])) + 2));
            const { paint, defs } = paints(`h${count}_`), draws = 'draw' in m.keys[0][1];
            style.push(`.r${count}{${draws ? 'stroke-dasharray:100 200;' : ''}${cssAnimation(k, m)}}`);
            const shape = element(d, paint, ` class="r${count}"${draws ? ' pathLength="100"' : ''}`);
            return `<svg viewBox="${a} ${b} ${e - a} ${f - b}" width="${e - a}" height="${f - b}" style="left:${a - X}px;top:${b - Y}px"><defs>${defs.join('')}</defs>${shape}</svg>`;
        }
        const changes = new Set(m.keys.flatMap(([, q]) => Object.keys(q)).map(q => (q === 'alpha' ? 'opacity' : 'transform')));
        const [x, y, x2, y2] = whole(c);
        style.push(`.r${count}{left:${x - X}px;top:${y - Y}px;width:${x2 - x}px;height:${y2 - y}px;transform-origin:${px(m.origin[0] - x)} ${px(m.origin[1] - y)};will-change:${[...changes].join(',')};${cssAnimation(k, m)}}`);
        return `<div class="r${count}">${c.children.map(q => part(q, [x, y])).join('')}</div>`;
    };
    const body = parts(scene, inSvg).map(q => part(q, [0, 0])).join('\n');
    return { css: `.scene{position:relative;width:${scene.w}px;height:${scene.h}px;overflow:hidden;contain:strict}.scene div,.scene img,.scene svg{position:absolute;display:block}${style.join('')}`, body: `<div class="scene">\n${body}\n</div>` };
}
