/*
 * The glass lens, twice.
 * As an effect added to the engine from outside: <circle data-move="lens" …> or <rect rx="…" data-move="lens" …> refracts whatever lies under it in
 * the same picture, also what moves there. A page may load this file alone for it. lens-paint.js paints, in the worker, and is downloaded only when a
 * picture has a lens.
 * And as an element of Wingbeat UI, a picture with a lens that a finger moves about:
 *
 *   <figure data-ui="lens"><img src="/photos/hills.webp" width="800" height="500" alt="Green hills at dusk"></figure>
 *
 * The element is not finished: for now the picture as it is.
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

/** The interface of an element is described at the top of ui.js. */
export default () => ({
    update() {},
    release() {},
});
