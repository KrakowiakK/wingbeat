/*
 * What the small icons share (copy, heart). An icon is a plain SVG at rest and a scene of the engine only around the moment it moves, so fifty buttons
 * in a list are fifty small SVGs without a canvas.
 *
 *   const it = icon(box, '<svg viewBox="0 0 20 20">…</svg>', page, { scene, show, ready });
 *
 *   the second argument   the plain SVG. It has to show every state by itself, at once, with CSS: it is all there is at rest, without the engine, in
 *                         print, with reduced motion and when no scene is free. It may move with CSS; no scene replaces it in the middle of that
 *   page                  the third argument of the element
 *   scene()               gives the SVG for the engine, with data-move, or a promise of it; it lies over the plain one only while it is awake. Write
 *                         its ids as id="-name" and "#-name": every scene gets names of its own. Without scene() a copy of the plain SVG is the
 *                         scene, and comes back after it
 *   show(svg)             puts a scene that nobody sees yet into the state of the control, without a motion: lead(svg, {…}, { time: 0 }), data-state.
 *                         Never play(): what is played before the first frame would show halfway
 *   ready()               the scene has just appeared, for what goes on all the time
 *
 *   it.ready              whether the scene is on the screen. Animate a change only then; otherwise change the plain SVG and call it.sync(), and
 *                         nothing will be replayed later
 *   it.sync()             the state has changed while the scene is being built: calls show() again, and the scene waits until that is painted
 *   it.wait(ms)           a promise: the scene is ready, or ms have passed, or none is on its way. For an outcome worth a motion that comes too early
 *   it.busy               set it to true in the middle of a state: such a scene keeps its place and does not go to sleep
 *   it.plain, it.svg      the plain SVG; the scene, or the plain SVG when there is none. Do not keep them, the next scene is another node
 *   it.core               the engine, once it is there: it.core.lead(it.svg, …)
 *   it.near, it.colours, it.calm, it.release     to be given back by the element, or called in its own
 *
 * It wakes when the pointer has rested on the box for a moment, and at once when it is pressed or gets the focus. Four at most are awake, those being
 * built too: a new one takes the place of the one idle for longest, and when none is idle, it stays a plain SVG. It falls asleep when its state has
 * ended and the pointer and the focus have been gone for a while. data-plain on the box: no scene and no engine.
 */
const [MOST, PAUSE, LATER, PAINT] = [4, 100, 6000, 60]; // scenes; ms under the pointer before one wakes; ms after the last use; ms for a change to be painted
const awake = new Set(); // the one unused for longest is the first
const idle = window.requestIdleCallback ?? (work => setTimeout(work, 200));
let count = 0;

export function icon(box, picture, { signal, engine, calm }, { scene, show, ready: begin } = {}) {
    box.insertAdjacentHTML('beforeend', `<span class="wing-own wing-icon" aria-hidden="true">${picture}</span>`);
    const own = box.lastElementChild;
    let plain = own.firstElementChild;
    let svg; // the scene
    let build = 0; // the number of the last one
    let [soon, later, synced] = [0, 0, 0];
    let [busy, ready, over, held] = [false, false, false, false]; // over: under the pointer; held: it has the focus
    const waiting = [];

    const load = () => Promise.all([engine(), scene?.()]);
    /** What the plain SVG is doing with CSS, and will end: a tick that draws itself. */
    const moving = () => own.getAnimations({ subtree: true }).filter(a => a.effect.getComputedTiming().endTime < 1e5);
    const wake = async () => {
        clearTimeout(soon);
        clearTimeout(later);
        if (awake.delete(it)) { awake.add(it); return; }
        if (calm() || 'plain' in box.dataset) return;
        if (awake.size === MOST) {
            const other = [...awake].find(one => !one.busy);
            if (!other) return;
            other.rest();
        }
        awake.add(it);
        const mine = build += 1;
        let drawn;
        try {
            [it.core, drawn] = await load();
            await Promise.allSettled(moving().map(a => a.finished));
        } catch { if (mine === build) awake.delete(it); return; } // without the engine the plain SVG stays
        if (mine !== build) return; // it has gone to sleep in the meantime
        count += 1;
        if (drawn) own.insertAdjacentHTML('beforeend', drawn.replaceAll('#-', `#wing${count}-`).replaceAll('id="-', `id="wing${count}-`));
        else own.append(plain.cloneNode(true));
        svg = own.lastElementChild;
        svg.dataset.motion = 'canvas';
        svg.addEventListener('motion:ready', () => { reveal(mine); }, { once: true });
        it.sync();
        it.core.scan();
    };
    /** The plain SVG and the scene change places in one frame, and only when the scene shows the state of this moment. */
    const reveal = (mine) => {
        if (mine !== build) return;
        const left = moving().length ? PAINT : synced + PAINT - performance.now();
        if (left > 0) { setTimeout(reveal, left, mine); return; }
        ready = true;
        own.classList.add('is-scene');
        begin?.();
        for (const go of waiting.splice(0)) go();
        leave();
    };
    const rest = () => {
        clearTimeout(later);
        build += 1; // whatever is on its way will not find its place
        if (!awake.delete(it)) return;
        for (const go of waiting.splice(0)) go();
        ready = false;
        own.classList.remove('is-scene');
        if (!svg) return;
        if (!scene) {
            svg.classList.remove('is-motion', 'is-shown', 'is-waiting');
            delete svg.dataset.motion;
            plain = svg.cloneNode(true);
        }
        svg = undefined;
        own.replaceChildren(plain);
        it.core.scan(); // the engine lets go of a picture when it has left the page
    };
    const leave = () => {
        clearTimeout(soon);
        clearTimeout(later);
        if (awake.has(it) && !busy && !over && !held) later = setTimeout(rest, LATER);
    };
    const it = {
        core: undefined,
        get plain() { return plain; },
        get svg() { return svg ?? plain; },
        get ready() { return ready; },
        get busy() { return busy; },
        set busy(on) { busy = on; leave(); },
        sync() { if (svg && !ready) { synced = performance.now(); show?.(svg); } },
        wait: ms => (ready || !awake.has(it) ? Promise.resolve() : new Promise((go) => { waiting.push(go); setTimeout(go, ms); })),
        rest,
        near(on) {
            // Whoever wakes it later will not wait for the download.
            if (on && !calm() && !('plain' in box.dataset)) idle(() => { load().catch(() => {}); });
            if (!on && !busy) rest();
        },
        /** The bitmaps hold the old colours, the plain SVG has the new ones already: it shows until there is a new scene. */
        colours() { if (awake.has(it)) { rest(); wake(); } },
        calm(on) { if (on) rest(); },
        release() { clearTimeout(soon); rest(); },
    };
    const on = (type, work) => { box.addEventListener(type, work, { signal, passive: true }); };
    on('pointerenter', () => { over = true; soon = setTimeout(wake, PAUSE); clearTimeout(later); });
    on('pointerleave', () => { over = false; leave(); });
    on('pointerdown', wake);
    on('focusin', () => { held = true; wake(); });
    on('focusout', () => { held = false; leave(); });
    return it;
}
