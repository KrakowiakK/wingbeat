/*
 * The glass lens, twice.
 * As an effect added to the engine from outside: <circle data-move="lens" …> or <rect rx="…" data-move="lens" …> refracts whatever lies under it in
 * the same picture, also what moves there. A page may load this file alone for it. lens-paint.js paints, in the worker, and is downloaded only when a
 * picture has a lens.
 * And as an element of Wingbeat UI, a picture with a piece of glass that a mouse or a finger moves about:
 *
 *   <figure data-ui="lens"><img src="/photos/hills.webp" width="800" height="500" alt="Green hills at dusk"></figure>
 *   <figure data-ui="lens" data-follow><svg viewBox="0 0 800 500" role="img" aria-label="Green hills at dusk">…</svg></figure>
 *
 *   data-size=".4"      the diameter, as a part of the shorter side of the picture
 *   data-at=".5 .5"     where it lies: across and down, 0..1
 *   data-follow         it follows a mouse over the picture without pressing, and goes back when the mouse leaves
 *   data-by, data-zoom, data-blur, data-shadow     the glass itself, as in the effect
 *
 * The picture stays the author's: an <img> lies untouched under ours, which shows the same file, and in an <svg> the glass is one group at its end. The
 * first element of the <svg> has to be an opaque background. The glass is decoration, without a role and out of the way of the keys; two ranges in the
 * box, across and down, give it both.
 */
import { addEffect, lead, refresh, scan } from '../wingbeat.js';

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
        // The canvas covers only what the pieces can reach, so with the shadow, also when a group enlarges the lens and the shadow falls further away.
        return { round: corners(el, box) * scale, blur: blur * scale, spare: Math.min(box.width, box.height) * scale * .25 + 6 };
    },
});

const OPTICS = ['by', 'zoom', 'rim', 'split', 'blur', 'shine', 'shadow', 'light', 'colors']; // what goes on to the glass as it is written
const REST = .8; // the number that lifts the glass: 0 = it is not there yet, REST = it lies on the picture, 1 = somebody holds it
const RAW = 'onpointerrawupdate' in window ? 'pointerrawupdate' : 'pointermove'; // in Chrome the second one is a frame late
const between = (v, a, b) => (a > b ? (a + b) / 2 : Math.max(a, Math.min(b, v)));

/** The interface of an element is described at the top of ui.js. */
export default (box, options, { signal }) => {
    const photo = box.querySelector('img, svg');
    if (!photo) throw new Error('data-ui="lens" needs an <img> or an <svg> with the picture');
    const ranges = [...box.querySelectorAll('input[type="range"]')].slice(0, 2);
    box.insertAdjacentHTML('beforeend', '<div class="wing-own" aria-hidden="true"><i></i></div>');
    const own = box.lastElementChild;
    const grip = own.firstElementChild; // what the pointer takes hold of: it lies where the glass does
    const on = (el, type, work) => el.addEventListener(type, work, { signal });
    // In units of the picture: the corners of what is seen of it, the radius, how far the middle may go; and where the middle was drawn, lies when
    // nobody holds it, and goes now.
    let svg, seen, r, field, drawn, home, now;
    let reach; // how far the numbers can take the glass from where it was drawn
    let held = null; // the pointer that holds it
    let away; // where the middle lies from that pointer
    let calm = 0; // when it will have caught up with the pointer
    let carried = false; // it follows a mouse, see data-follow
    let wanted = false; // somebody has been near: the scene may be built

    const lift = (to, time) => lead(svg, { 'wing-up': to }, { time });
    const go = (to, time) => { now = to; const [x, y] = to.map((v, i) => .5 + (v - drawn[i]) / reach / 2); lead(svg, { 'wing-x': x, 'wing-y': y }, { time }); };
    /** A place in the window, in units of the picture. */
    const unit = (x, y) => { const at = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM().inverse()); return [at.x, at.y]; };
    const inside = to => to.map((v, i) => between(v, field[0][i], field[1][i]));
    const part = (to, [a, z]) => to.map((v, i) => (v - a[i]) / (z[i] - a[i] || 1));
    const place = (parts, [a, z]) => parts.map((v, i) => a[i] + v * (z[i] - a[i]));
    /** False when the picture is hidden. */
    const measure = () => {
        const area = svg.getBoundingClientRect();
        if (!area.width || !area.height) return false;
        seen = [unit(area.left, area.top), unit(area.right, area.bottom)];
        r = (box.dataset.size || .4) * Math.min(...seen[1].map((v, i) => v - seen[0][i])) / 2;
        field = seen.map((corner, i) => corner.map(v => v + (i ? -1.1 : 1.1) * r));
        return true;
    };
    /** The grip moves only when the glass comes to rest: until then the pointer is captured. */
    const settle = () => {
        const [x, y] = part(now, seen);
        Object.assign(grip.style, { left: `${100 * x}%`, top: `${100 * y}%`, width: `${200 * r / (seen[1][0] - seen[0][0])}%` });
    };
    const drop = (to, time) => { home = to; go(to, time); lift(REST, .3); calm = performance.now() + time * 1000; settle(); };

    // The ranges say the same as the place of the glass. The one across runs the other way on a page from right to left.
    const turned = i => !i && getComputedStyle(ranges[0]).direction === 'rtl';
    const read = () => place(ranges.map((el, i) => { const v = (el.value - el.min) / ((el.max || 100) - el.min); return turned(i) ? 1 - v : v; }), field);
    const write = () => part(inside(now), field).forEach((v, i) => {
        const el = ranges[i], was = el?.value;
        if (!el) return;
        el.value = Number(el.min) + (turned(i) ? 1 - v : v) * ((el.max || 100) - el.min);
        if (el.value !== was) el.dispatchEvent(new Event('input', { bubbles: true }));
    });

    function make() {
        if (signal.aborted) return;
        if (photo.localName === 'img') {
            const [w, h] = [photo.clientWidth, photo.clientHeight];
            const css = getComputedStyle(photo);
            own.querySelector('svg')?.remove();
            own.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><image width="${w}" height="${h}" preserveAspectRatio="${css.objectFit === 'cover' ? 'xMidYMid slice' : 'none'}"/></svg>`);
            svg = own.firstElementChild;
            svg.firstElementChild.setAttribute('href', photo.currentSrc);
            svg.style.borderRadius = css.borderRadius;
        } else svg = photo;
        for (const old of svg.querySelectorAll('.wing-own')) old.remove(); // also in a box copied with innerHTML
        if (!measure()) return;
        drawn = ranges[1] ? read() : inside(place((box.dataset.at || '.5 .5').trim().split(/\s+/), seen));
        reach = 2 * Math.max(...seen[1].map((v, i) => v - seen[0][i]));
        const [x, y] = drawn;
        const led = (name, keys) => `<g data-move="keys" data-lead="wing-${name}" data-origin="${x} ${y}" data-keys="${keys}">`;
        svg.insertAdjacentHTML('beforeend', `<g class="wing-own" aria-hidden="true">${led('x', `0 x:${-reach}; 100 x:${reach}`)}${led('y', `0 y:${-reach}; 100 y:${reach}`)}${led('up', `0 alpha:0 s:.6; ${100 * REST}; 100 s:1.05`)}<circle data-move="lens" cx="${x}" cy="${y}" r="${r}" fill="none" style="display:none"/></g></g></g></g>`);
        const glass = svg.lastElementChild.querySelector('circle');
        for (const name of OPTICS) if (box.dataset[name]) glass.dataset[name] = box.dataset[name];
        // The first frame is the picture as it was, and then the glass grows out of it.
        go(home = drawn, 0);
        lift(0, 0);
        settle();
        const rise = () => lift(REST, .7);
        if (svg.matches('.is-motion')) setTimeout(rise, 400); else svg.addEventListener('motion:ready', rise, { once: true, signal }); // a scene built again does not announce itself
        svg.dataset.motion ??= '';
        refresh(svg);
        scan();
    }
    if (photo.localName !== 'img') make(); // the engine itself waits with the scene until somebody comes near

    const size = new ResizeObserver(() => { if (field && measure()) { go(home = inside(home), 0); settle(); } else if (svg) requestAnimationFrame(make); });
    size.observe(photo);
    on(photo, 'load', () => { // another file: of srcset, of <picture>, or of a script
        if (!wanted || svg === photo || svg?.firstElementChild.getAttribute('href') === photo.currentSrc) return;
        held = null;
        make();
    });

    /** Under the pointer at once, unless the glass is still on its way to it. Beyond the frame it goes a third of the way, and then less and less. */
    const pull = (e) => {
        const to = unit(e.clientX, e.clientY).map((v, i) => v + away[i]);
        go(inside(to).map((v, i) => { const more = to[i] - v; return v + more * r / (3 * r + 2 * Math.abs(more)); }), Math.max(0, calm - e.timeStamp) / 1000);
        write();
    };
    on(grip, 'mousedown', e => e.preventDefault()); // otherwise it takes the focus away from the ranges
    on(grip, 'pointerdown', (e) => {
        if (e.button || held !== null || carried) return;
        grip.setPointerCapture(held = e.pointerId);
        away = unit(e.clientX, e.clientY).map((v, i) => now[i] - v);
        for (const el of ranges) el.dataset.was = el.value;
        ranges[0]?.focus({ preventScroll: true, focusVisible: false });
        lift(1, .2);
    });
    on(grip, RAW, (e) => { if (e.pointerId === held) pull(e); });
    on(grip, 'lostpointercapture', (e) => { // comes after pointerup and after pointercancel
        if (e.pointerId !== held) return;
        held = null;
        drop(inside(now), .3);
        for (const el of ranges) if (el.dataset.was !== el.value) el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    for (const el of ranges) on(el, 'input', (e) => { if (e.isTrusted && field) drop(read(), .3); });
    if ('follow' in box.dataset) for (const type of [RAW, 'pointerleave']) on(box, type, (e) => {
        if (!field || held !== null || e.pointerType === 'touch') return;
        const here = type === RAW && part(unit(e.clientX, e.clientY), seen).every(v => v >= 0 && v <= 1);
        if (here !== carried) {
            carried = here;
            away = [0, 0];
            if (here) { calm = e.timeStamp + 300; lift(1, .3); } else drop(home, .7);
        }
        if (here) pull(e);
    });
    return {
        update() { if (field && held === null) make(); },
        release() { size.disconnect(); if (svg === photo) svg.querySelector('.wing-own')?.remove(); },
        async near(close) { if (close && !svg) { wanted = true; await photo.decode(); if (!svg) make(); } },
        colours() { if (field) refresh(svg); },
    };
};
