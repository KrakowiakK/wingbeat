/*
 * Wingbeat UI: controls whose motion is made with Wingbeat. This file finds [data-ui] on the page, brings the file of each element it finds, and
 * looks after them. The native control keeps its value, its name, its focus and its events; an element of the set only shows them. The nodes of the
 * author are never moved, wrapped or emptied, because a framework may be holding them.
 *
 * THE INTERFACE OF AN ELEMENT, the same for every file beside this one:
 *
 *   export default (box, options, { signal, say, engine }) => ({ update, release, near, colours });
 *
 *   box         the author's element with data-ui; its native control is the box itself or lies in it
 *   options     what the page gave to mount(); {} when the box was found by itself
 *   signal      an AbortSignal for addEventListener: the listeners go away together with the element
 *   say(text)   one announcement for screen readers, in the one role="status" of the page
 *   engine()    a promise of the engine (../wingbeat.js), downloaded once; an element made with CSS never asks for it
 *
 *   What an element gives back. The first two always, the others when it needs them:
 *   update()    the page has changed something that the browser does not announce: show what is true now. Not called at the start
 *   release()   the box has left the page, or is about to be made again: stop the timers and the observers
 *   near(on)    true: the box has come near the screen, the moment to build a scene that is always there; false: it has gone far away
 *   colours()   the --ui-* colours of the box are different now (a dark theme, forced colours, a class on <html>): refresh() the scene if there is one
 *
 * An element adds one node of its own, at the end of the box, with the class wing-own and aria-hidden="true", and keeps its SVG in it: the engine puts
 * its canvas right after the SVG, so the canvas lands in there too. This file takes that node away: before an element is made, because a box copied
 * with innerHTML may hold an old one, and after release(). A box whose element works has the class is-ui.
 * An error in these four methods, also in a promise they give, is one warning in the console, and the native control works on without the picture.
 * Icons that are a plain SVG at rest and a scene only around the moment they move (copy, heart) share icon.js.
 */
const FILES = { // whole addresses, so that bundlers, import maps and the tests see them
    copy: () => import('./copy.js'),
    dial: () => import('./dial.js'),
    heart: () => import('./heart.js'),
    lens: () => import('./lens.js'),
    pill: () => import('./pill.js'),
    play: () => import('./play.js'),
    wave: () => import('./wave.js'),
};
const live = new Map(); // box -> { stop, element, near, look }; without an element while its file is on the way, and after an error

const told = new WeakSet();
/** Something is wrong with a box: one warning, and the page goes on. */
const hint = (box, problem) => { if (!told.has(box)) { told.add(box); console.warn('wingbeat ui:', problem, box); } };
/** Calls a method of an element, if it has one. */
const call = async (box, name, what) => { try { await live.get(box)?.element?.[name]?.(what); } catch (problem) { hint(box, problem); } };

let core;
const engine = () => (core ??= import('../wingbeat.js'));

let status;
let speaking;
/**
 * The region has to be there before its text, and inside the open modal dialog, because everything outside it is silent. The wait makes one
 * announcement of several fast clicks. Afterwards the text goes, so that the same one can be said again.
 */
function say(text) {
    const home = [...document.querySelectorAll('dialog:modal')].at(-1) ?? document.body;
    if (status?.parentNode !== home) {
        status?.remove();
        status = document.createElement('div');
        status.className = 'wing-status';
        status.setAttribute('role', 'status');
        home.append(status);
    }
    const write = (words) => { status.textContent = words; };
    clearTimeout(speaking);
    write('');
    speaking = setTimeout(() => { write(text); speaking = setTimeout(write, 4000, ''); }, 250);
}

/** Makes an element out of a box, or makes it again with other options. Gives its object, or undefined when there is none. */
export async function mount(box, options = {}) {
    release(box);
    const mine = { stop: new AbortController() };
    live.set(box, mine); // also after a mistake, so that it is not tried again and again
    try {
        const name = box.dataset.ui;
        if (!Object.hasOwn(FILES, name)) throw new Error(`unknown data-ui="${name}" (known: ${Object.keys(FILES).join(', ')})`);
        const { default: make } = await FILES[name]();
        if (live.get(box) !== mine) return undefined; // it has left the page, or was made again, while the file was on the way
        mine.element = make(box, options, { signal: mine.stop.signal, say, engine });
        mine.look = look(box);
        box.classList.add('is-ui');
        sight.observe(box);
    } catch (problem) { hint(box, problem); }
    return mine.element;
}

function release(box) {
    call(box, 'release');
    live.get(box)?.stop.abort();
    live.delete(box);
    sight.unobserve(box);
    for (const own of box.querySelectorAll(':scope > .wing-own')) own.remove();
    box.classList.remove('is-ui');
}

/** After a change that the browser does not announce: input.value or input.checked set by a script, new data-* on the box. */
export const update = (box) => { call(box, 'update'); };

const sight = new IntersectionObserver((list) => {
    for (const { target, isIntersecting: on } of list) {
        const it = live.get(target);
        if (it && on !== !!it.near) call(target, 'near', it.near = on);
    }
}, { rootMargin: '50%' });

const MEDIA = ['(prefers-color-scheme: dark)', '(forced-colors: active)'].map(query => matchMedia(query));
/** What decides about the colours of a box. light-dark() stays in the properties as it is written, so the scheme counts too. */
const look = (box) => {
    const css = getComputedStyle(box);
    return [...MEDIA.map(m => m.matches), css.colorScheme, ...['ink', 'dim', 'line', 'body', 'accent', 'cap', 'on-cap', 'ground'].map(name => css.getPropertyValue(`--ui-${name}`))].join();
};
let asked = 0;
/** Once for all the changes before the next frame, and only the boxes that really look different. */
const recolour = () => {
    cancelAnimationFrame(asked);
    asked = requestAnimationFrame(() => { for (const [box, it] of live) if (it.look !== (it.look = look(box))) call(box, 'colours'); });
};

const find = (root) => { for (const box of [root, ...root.querySelectorAll('[data-ui]')]) if (box.matches?.('[data-ui]') && !live.has(box)) mount(box); };
function start() {
    find(document);
    new MutationObserver((list) => {
        for (const box of live.keys()) if (!box.isConnected) release(box);
        for (const { addedNodes } of list) for (const node of addedNodes) if (node.nodeType === 1 && node.isConnected) find(node);
    }).observe(document, { childList: true, subtree: true });
    for (const query of MEDIA) query.addEventListener('change', recolour);
    for (const node of [document.documentElement, document.body]) new MutationObserver(recolour).observe(node, { attributes: true });
    // A form that was reset has its old values back only after the event.
    document.addEventListener('reset', ({ target }) => { setTimeout(() => { for (const box of live.keys()) if (target.contains(box)) update(box); }); });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
