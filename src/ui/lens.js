/*
 * The glass lens, an effect added to the engine from outside: <circle data-move="lens" …> or <rect rx="…" data-move="lens" …> refracts whatever lies
 * under it in the same picture, also what moves there. A page loads this file for it, and that brings the engine too. lens-paint.js paints, in the
 * worker, and is downloaded only when a picture has a lens.
 * The element of Wingbeat UI, a picture with a piece of glass that a hand moves about, is lens-box.js; it brings this file when it needs it.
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
    read(el, { zone: [x0, , x1], blur = 0, by = 1, zoom = 1, rim = .52, split = .18 }) {
        const box = el.getBBox();
        const scale = (x1 - x0) / box.width;
        const [short, long] = [Math.min(box.width, box.height), Math.max(box.width, box.height)].map(v => v * scale / 2);
        // The canvas covers only what the pieces can reach, so with the shadow, also when a group enlarges the lens and the shadow falls further away,
        // and with what the glass shows from beyond its edge: when it bends light strongly (see profile in lens-paint.js) or makes things smaller.
        const spare = short * Math.max(.5, .85 * Math.abs(by) * rim * (1 + Math.abs(split))) + long * (1 / Math.max(.5, Math.min(1, zoom)) - 1) + 6;
        return { round: corners(el, box) * scale, blur: blur * scale, spare };
    },
});
