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
    knows: 'by zoom rim split blur shine shadow light colors* lead*',
    read(el, { zone: [x0, , x1], blur = 0 }) {
        const { lead } = el.dataset;
        if (lead && lead !== 'cursor') throw new Error(`data-lead="${lead}": expected cursor`);
        const box = el.getBBox();
        const scale = (x1 - x0) / box.width;
        // The canvas covers only what the pieces can reach: the shadow, also when a group enlarges the lens, and with a cursor the whole picture.
        const svg = el.closest('svg[data-motion]');
        const [seen, view] = [svg.getBoundingClientRect(), svg.viewBox.baseVal];
        const spare = lead ? Math.max(view?.width || seen.width, view?.height || seen.height) : Math.min(box.width, box.height) * scale * .2 + 6;
        return { round: corners(el, box) * scale, blur: blur * scale, follows: !!lead, spare };
    },
});

/**
 * The engine follows a mouse and leaves fingers to scrolling. On a picture whose lens is led by the cursor a finger leads it too, sideways at once and
 * in any direction with touch-action: none in the styles of the page.
 */
const tell = (x, y) => window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerType: 'mouse' }));
for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) addEventListener(name, (e) => {
    if (e.pointerType !== 'touch' || !e.target.closest?.('svg[data-motion]')?.querySelector('[data-move~="lens"][data-lead]')) return;
    if (name === 'pointerup' || name === 'pointercancel') tell(-1e5, -1e5); else tell(e.clientX, e.clientY);
}, { passive: true });
