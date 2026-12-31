/*
 * What the small icons share (copy, heart). An icon is a plain SVG at rest and a scene of the engine only around the moment it moves, so fifty buttons
 * in a list are fifty small SVGs without a canvas.
 *
 *   const it = icon(box, '<svg viewBox="0 0 24 24">…</svg>', page);    page: the third argument of the element
 *
 *   it.svg          the SVG as it is now; after every sleep it is a new one, so do not keep it
 *   it.ready        whether the scene is on the screen. A change is animated only then: otherwise the end shows at once, and nothing is replayed later
 *   it.busy         set it to true in the middle of a state: the scene does not go to sleep then
 *   it.near, it.colours, it.release     to be given back by the element, or called in its own
 *
 * It wakes when the pointer has rested on the box for a moment, and at once when it is pressed or gets the focus.
 */
const [MOST, PAUSE, LATER] = [4, 100, 6000]; // scenes awake on a page; ms under the pointer before one wakes; ms after the last use
const awake = new Set(); // the one unused for longest is the first
const idle = window.requestIdleCallback ?? (work => setTimeout(work, 200));

export function icon(box, picture, { signal, engine }) {
    box.insertAdjacentHTML('beforeend', `<span class="wing-own" aria-hidden="true">${picture}</span>`);
    const own = box.lastElementChild;
    let [soon, later] = [0, 0];
    const wake = async () => {
        clearTimeout(soon);
        clearTimeout(later);
        later = setTimeout(rest, LATER);
        const fresh = !awake.delete(it);
        awake.add(it);
        for (const other of awake) if (awake.size > MOST && other !== it && !other.busy) other.rest();
        if (!fresh) return;
        it.svg.dataset.motion = 'canvas';
        try { (await engine()).scan(); } catch { awake.delete(it); } // without the engine the plain SVG stays
    };
    const rest = () => {
        clearTimeout(later);
        if (it.busy) { later = setTimeout(rest, LATER); return; }
        if (!awake.delete(it)) return;
        // The engine lets go of a picture when it has left the page, so a clean copy takes its place, and the canvas goes too.
        const copy = it.svg.cloneNode(true);
        delete copy.dataset.motion;
        copy.classList.remove('is-motion', 'is-shown', 'is-waiting');
        own.replaceChildren(copy);
        engine().then(({ scan }) => scan());
    };
    const it = {
        busy: false,
        get svg() { return own.firstElementChild; },
        get ready() { return it.svg.matches('.is-motion'); },
        rest,
        near(on) { if (on) idle(() => { engine().catch(() => {}); }); }, // whoever wakes later will not wait for the download
        async colours() { if (awake.has(it)) (await engine()).refresh(it.svg); },
        release() { clearTimeout(soon); clearTimeout(later); awake.delete(it); },
    };
    box.addEventListener('pointerenter', () => { soon = setTimeout(wake, PAUSE); }, { signal });
    box.addEventListener('pointerleave', () => { clearTimeout(soon); }, { signal });
    for (const type of ['pointerdown', 'focusin']) box.addEventListener(type, wake, { signal, passive: true });
    return it;
}
