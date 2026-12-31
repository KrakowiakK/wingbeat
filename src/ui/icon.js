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
 *                         its ids as id="-name" and "#-name": every scene gets names of its own
 *   show(svg)             puts a scene that nobody sees yet into the state of the control, without a motion: lead(svg, {…}, { time: 0 }), data-state.
 *                         Never play(): what is played before the first frame would show halfway
 *   ready()               the scene has just appeared, for what goes on all the time
 *
 *   it.ready              whether the scene is on the screen. Animate a change only then; otherwise change the plain SVG and call it.sync(), and
 *                         nothing will be replayed later
 *   it.sync()             the state has changed while the scene is being built: calls show() again, and the scene waits until that is painted
 *   it.wait(ms)           a promise: the scene is ready, or ms have passed, or none is on its way. For an outcome worth a motion that comes too early
 *   it.busy               true in the middle of a state and as long as something moves: such a scene keeps its place and does not go to sleep. After false
 *                         it has a little time for the way back
 *   it.plain, it.svg      the plain SVG; the scene, or the plain SVG when there is none. Do not keep them, the next scene is another node
 *   it.core               the engine, once it is there: it.core.lead(it.svg, …)
 *   it.near, it.colours, it.calm, it.release     to be given back by the element, or called in its own
 *
 * It wakes when the pointer has rested on the box for a moment, and at once when it is pressed or gets the focus. Four at most are awake, those being
 * built too: a new one takes the place of the one idle for longest before its own work begins, and when none is idle, it stays a plain SVG. Idle is
 * one that is not busy, has neither the pointer nor the focus, and was not pressed a moment ago. After a while such a one falls asleep. data-plain on
 * the box: no scene and no engine.
 * A scene that nobody needs at the moment is handed over to the next icon with the same picture and the same colours, so a mouse going slowly through
 * a list builds one, not one for every button: a scene that was built leaves about 2 MB behind until the browser cleans up. What the plain SVG looks
 * like has to say the whole state: two that are the same stand for scenes that show the same.
 */
const [MOST, PAUSE, LATER, PAINT, ENDED] = [4, 100, 6000, 60, 1500]; // scenes; ms under the pointer before one wakes; ms after the last use; ms for a change to be painted; ms after a press for its motion to end
const BACK = 600; // ms for the motion that begins when a state ends: the way back to idle
const awake = new Set(); // the one unused for longest is the first
const idlers = () => [...awake].filter(it => it.idle());
const soon = window.requestIdleCallback ?? (work => setTimeout(work, 200));
let count = 0;

export function icon(box, picture, { signal, engine, calm, look }, { scene, show, ready: begin }) {
    box.insertAdjacentHTML('beforeend', `<span class="wing-own wing-icon" aria-hidden="true">${picture}</span>`);
    const own = box.lastElementChild;
    const plain = own.firstElementChild;
    let [room, svg] = []; // the scene and the node it lies in with its canvas
    let build = 0; // the number of the last one
    let [art, key] = []; // the text of the scene and what decides about its colours and size: an icon with the same ones can take it over
    let [rested, later, synced, used] = [0, 0, 0, -ENDED]; // two timers; when the state changed under a scene nobody sees; when somebody pressed
    let [busy, ready, over, held] = [false, false, box.matches(':hover'), box.matches(':focus-within')]; // under the pointer; with the focus
    const waiting = [];

    const load = () => Promise.all([engine(), scene()]);
    /** What the plain SVG is doing with CSS, and will end: a tick that draws itself. */
    const moving = () => own.getAnimations({ subtree: true }).filter(a => a.effect.getComputedTiming().endTime < 1e5);
    const wake = async () => {
        clearTimeout(rested);
        clearTimeout(later);
        if (awake.delete(it)) { awake.add(it); return; }
        if (calm() || 'plain' in box.dataset) return;
        if (awake.size === MOST) {
            const [last] = idlers();
            if (!last) return;
            last.rest();
        }
        awake.add(it);
        const mine = build += 1;
        try {
            [it.core, art] = await load();
            await Promise.allSettled(moving().map(a => a.finished));
        } catch { if (mine === build) awake.delete(it); return; } // without the engine the plain SVG stays
        if (mine !== build) return; // it has gone to sleep in the meantime
        const { color, width, height } = getComputedStyle(own);
        key = [look(box), color, width, height].join();
        const giver = idlers().find(one => one.fits(art, key));
        const same = giver?.plain.outerHTML === plain.outerHTML; // both show the same state, so there is nothing to wait for
        if (giver) take(giver);
        else {
            count += 1;
            own.insertAdjacentHTML('beforeend', `<span class="wing-scene">${art.replaceAll('#-', `#wing${count}-`).replaceAll('id="-', `id="wing${count}-`)}</span>`);
            room = own.lastElementChild;
            svg = room.firstElementChild;
            svg.dataset.motion = 'canvas';
            svg.addEventListener('motion:ready', () => { if (mine === build) reveal(mine); }, { once: true });
        }
        it.sync();
        if (same) synced = 0;
        if (giver) reveal(mine); else it.core.scan();
    };
    /** The engine lays its canvas out in the node, so it notices nothing; only the whole pixels of the screen lie differently here. */
    const take = (giver) => {
        room = giver.give();
        own.append(room);
        svg = room.firstElementChild;
        const snap = v => Math.round(v * devicePixelRatio) / devicePixelRatio;
        const here = own.getBoundingClientRect();
        for (const { style } of [...room.children].slice(1)) for (const side of ['left', 'top']) style[side] = `${snap(parseFloat(style[side])) + snap(here[side]) - here[side]}px`;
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
    /** The plain SVG shows again. Gives the node with the scene, if there was one. */
    const give = () => {
        clearTimeout(later);
        build += 1; // whatever is on its way will not find its place
        awake.delete(it);
        for (const go of waiting.splice(0)) go();
        ready = false;
        own.classList.remove('is-scene');
        const old = room;
        [room, svg] = [];
        return old;
    };
    const rest = () => {
        const old = give();
        if (!old) return;
        old.remove();
        it.core.scan(); // the engine lets go of a picture when it has left the page
    };
    const leave = () => {
        clearTimeout(rested);
        clearTimeout(later);
        if (awake.has(it) && !busy && !over && !held) later = setTimeout(rest, LATER);
    };
    const it = {
        core: undefined,
        plain,
        get svg() { return svg ?? plain; },
        get ready() { return ready; },
        get busy() { return busy; },
        set busy(on) { busy = on; used = Math.max(used, performance.now() - (on ? 0 : ENDED - BACK)); leave(); },
        sync() { if (svg && !ready) { synced = performance.now(); show?.(svg); } },
        wait: ms => (ready || !awake.has(it) ? Promise.resolve() : new Promise((go) => { waiting.push(go); setTimeout(go, ms); })),
        rest,
        // For the other icons: whether nobody needs this one now, whether its scene is the one they want, and its node.
        idle: () => !busy && !over && !held && performance.now() - used > ENDED,
        fits: (...like) => ready && art === like[0] && key === like[1],
        give,
        near(on) {
            // Whoever wakes it later will not wait for the download.
            if (on && !calm() && !('plain' in box.dataset)) soon(() => { load().catch(() => {}); });
            if (!on && !busy) rest();
        },
        /** The bitmaps hold the old colours, the plain SVG has the new ones already: it shows until there is a new scene. */
        colours() { if (awake.has(it)) { rest(); wake(); } },
        calm(on) { if (on) rest(); },
        release() { clearTimeout(rested); rest(); },
    };
    const on = (type, work) => { box.addEventListener(type, work, { signal, passive: true }); };
    on('pointerenter', () => { over = true; rested = setTimeout(wake, PAUSE); clearTimeout(later); });
    on('pointerleave', () => { over = false; leave(); });
    on('pointerdown', wake);
    on('click', () => { used = performance.now(); });
    on('focusin', () => { held = true; wake(); });
    on('focusout', () => { held = false; leave(); });
    return it;
}
