/*
 * The glass lens, an effect added to the engine from outside: <circle data-move="lens" …> or <rect rx="…" data-move="lens" …> refracts whatever lies
 * under it in the same picture, also what moves there. This file is for the page; lens-paint.js paints, in the worker, and is downloaded only when
 * a picture has a lens.
 */
import { addEffect } from '../wingbeat.js';

export const file = () => import('./lens-paint.js'); // nobody calls it: it lets bundlers and import maps find the file

/** Half of the shorter side is the limit, as in SVG, and rx alone means both. In units of the element. */
function corners(el, { width, height }) {
    if (el.localName !== 'rect') return Math.min(width, height) / 2;
    const css = getComputedStyle(el);
    const [rx, ry] = ['rx', 'ry'].map(name => parseFloat(css[name] || el.getAttribute(name)));
    return Math.min(rx || ry || 0, width / 2, height / 2);
}

addEffect('lens', {
    file: new URL('./lens-paint.js', import.meta.url).href,
    knows: 'by zoom rim split blur shine shadow light colors*',
    read(el, { zone: [x0, , x1], blur = 0 }) {
        const box = el.getBBox();
        const scale = (x1 - x0) / box.width;
        // The canvas covers only what the pieces can reach, so with the shadow, also when a group enlarges the lens.
        return { round: corners(el, box) * scale, blur: blur * scale, spare: Math.min(box.width, box.height) * scale * .2 + 6 };
    },
});
