/*
 * Wingbeat UI: controls whose motion is made with Wingbeat. This file finds [data-ui] on the page, brings the file of each element it finds, and
 * looks after them. The native control keeps its value, its name, its focus and its events; an element of the set only shows them. The nodes of the
 * author are never moved, wrapped or emptied, because a framework may be holding them.
 *
 * THE INTERFACE OF AN ELEMENT, the same for every file beside this one:
 *
 *   export default (box, options, { signal, say, engine, calm, look }) => ({ update, release, near, colours, calm });
 *
 *   box         the author's element with data-ui; its native control is the box itself or lies in it
 *   options     what the page gave to mount(); {} when the box was found by itself
 *   signal      an AbortSignal for addEventListener: the listeners go away together with the element
 *   say(text)   one announcement for screen readers, in the one role="status" of the page
 *   engine()    a promise of the engine (../wingbeat.js), downloaded once; an element made with CSS never asks for it
 *   calm()      whether nothing may move now: reduced motion, the stop button of the page, a computer that cannot keep up
 *   look(box)   a text with everything that decides about the colours of a box; two with the same one look the same
 *
 *   What an element gives back. The first two always, the others when it needs them:
 *   update()    the page has changed something that the browser does not announce: show what is true now. Not called at the start
 *   release()   the box has left the page, or is about to be made again: stop the timers and the observers
 *   near(on)    true: the box has come near the screen, the moment to build a scene that is always there; false: it has gone far away
 *   colours()   the --ui-* colours of the box are different now (a dark theme, forced colours, a class on <html>): refresh() the scene if there is one
 *   calm(on)    the answer of calm() has changed. Scenes of the engine need nothing here, they stop by themselves
 *
 * An element adds one node of its own, at the end of the box, with the class wing-own and aria-hidden="true", and keeps its SVG in it: the engine puts
 * its canvas right after the SVG, so the canvas lands in there too. This file takes that node away: before an element is made, because a box copied
 * with innerHTML may hold an old one, and after release(). When a patch from a server has thrown it out, the element is made again. A box whose element
 * works has the class is-ui.
 * An error in these methods, also in a promise they give, is one warning in the console, and the native control works on without the picture.
 * Icons that are a plain SVG at rest and a scene only around the moment they move (copy, heart) share icon.js.
 */
const FILES = { // whole addresses, so that bundlers, import maps and the tests see them
    copy: () => import('./copy.js'),
    dial: () => import('./dial.js'),
    heart: () => import('./heart.js'),
    lens: () => import('./lens-box.js'), // lens.js is the glass alone, for any picture
    pill: () => import('./pill.js'),
    play: () => import('./play.js'),
    wave: () => import('./wave.js'),
};
/** Our own nodes in a box. */
const ours = box => box.querySelectorAll(':scope > .wing-own');
const root = document.documentElement;
const files = {}; // name -> the promise of its file
const live = new Map(); // box -> { stop, options, element, near, look, count of our nodes }; without an element while its file is on the way, and after an error

const told = new WeakSet();
/** Something is wrong with a box: one warning, and the page goes on. */
const hint = (box, problem) => { if (!told.has(box)) { told.add(box); console.warn('wingbeat ui:', problem, box); } };
/** Calls a method of an element, if it has one. */
const call = async (box, name, what) => { try { await live.get(box)?.element?.[name]?.(what); } catch (problem) { hint(box, problem); } };

let core;
const engine = () => (core ??= import('../wingbeat.js'));

// ---------- announcements ----------
const news = new Map(); // box -> its last words that nobody has heard yet
let status;
let [speaking, free] = [0, 0]; // the timer; from when on the region may change again, so that the last words are not cut short
/** The region lies in the open modal dialog, because everything outside it is silent. Gives true when it had to be made. */
function place() {
    const home = [...document.querySelectorAll('dialog:modal')].at(-1) ?? document.body;
    if (status?.parentNode === home) return false;
    status?.remove();
    home.insertAdjacentHTML('beforeend', '<div class="wing-status" role="status"></div>');
    status = home.lastElementChild;
    return true;
}
/** Says the first of the news. The region has to be there, and empty, a while before the text; at the end the text goes, so that it can be said again. */
function speak() {
    const [next] = news;
    const now = next && !place() && !status.textContent;
    status.textContent = now ? next[1] : '';
    if (now) {
        news.delete(next[0]);
        free = Date.now() + 600;
    }
    if (next) speaking = setTimeout(speak, !now ? 250 : news.size ? 600 : 4000);
}
/** Several fast clicks on one button make one announcement; different buttons are said one after another. */
function tell(box, text) {
    news.delete(box);
    news.set(box, text);
    place();
    clearTimeout(speaking);
    const left = free - Date.now();
    if (left < 0) status.textContent = '';
    speaking = setTimeout(speak, Math.max(250, left));
}

// ---------- elements ----------
async function make(box, options = {}) {
    release(box);
    const mine = { stop: new AbortController(), options };
    live.set(box, mine); // also after a mistake, so that it is not tried again and again
    try {
        const name = box.dataset.ui;
        if (!Object.hasOwn(FILES, name)) throw new Error(`unknown data-ui="${name}" (known: ${Object.keys(FILES).join(', ')})`);
        const { default: element } = await (files[name] ??= FILES[name]()); // Safari gives the second of two import() of one file before the file has run
        if (live.get(box) !== mine) return; // it has left the page, or was made again, while the file was on the way
        mine.element = element(box, options, { signal: mine.stop.signal, say: (text) => { tell(box, text); }, engine, calm, look });
        mine.look = look(box);
        mine.count = ours(box).length;
        box.classList.add('is-ui');
        sight.observe(box);
    } catch (problem) { hint(box, problem); }
    return mine.element && { update() { renew(box); } }; // not the element itself: the frame may make another one at any time
}

function release(box) {
    call(box, 'release');
    live.get(box)?.stop.abort();
    live.delete(box);
    news.delete(box);
    sight.unobserve(box);
    for (const own of ours(box)) own.remove();
    box.classList.remove('is-ui');
}

const renew = (box) => { call(box, 'update'); };

/** Another copy of this script on the page would make everything twice, so the first one works for all of them. */
const first = document[Symbol.for('wingbeat ui')] ??= { mount: make, update: renew };
/** Makes an element out of a box, or makes it again with other options. Gives its object, or undefined when there is none. */
export const mount = (box, options) => first.mount(box, options);
/** After a change that the browser does not announce: input.value or input.checked set by a script, new data-* on the box. */
export const update = (box) => { first.update(box); };

const sight = new IntersectionObserver((list) => {
    for (const { target, isIntersecting: on } of list) {
        const it = live.get(target);
        if (it && on !== !!it.near) call(target, 'near', it.near = on);
    }
}, { rootMargin: '50%' });

// ---------- what changes for the whole page ----------
const [LESS, ...MEDIA] = ['(prefers-reduced-motion: reduce)', '(prefers-color-scheme: dark)', '(forced-colors: active)', '(prefers-contrast: more)'].map(query => matchMedia(query));
const calm = () => LESS.matches || root.matches('.motion-paused, .fx-still'); // the classes are the engine's
/** What decides about the colours of a box. light-dark() stays in the properties as it is written, so the scheme counts too. */
const look = (box) => {
    const css = getComputedStyle(box);
    return [...MEDIA.map(m => m.matches), css.colorScheme, ...'ink dim line body accent cap on-cap ground'.split(' ').map(name => css.getPropertyValue(`--ui-${name}`))].join();
};
let asked = 0;
let still = calm();
/** Once for all the changes before the next frame, and only the boxes that really look different. */
const recolour = () => {
    asked ||= requestAnimationFrame(() => {
        asked = 0;
        const turned = still !== (still = calm());
        for (const [box, it] of live) {
            if (turned) call(box, 'calm', still);
            if (it.look !== (it.look = look(box))) call(box, 'colours');
        }
    });
};

const skin = new MutationObserver(recolour);
/** Turbo and the like bring a new <body>. Watching the same one again changes nothing. */
const watch = () => { for (const node of [root, document.body]) skin.observe(node, { attributes: true }); };

const find = (node) => { for (const box of [node, ...node.querySelectorAll('[data-ui]')]) if (box.matches?.('[data-ui]') && !live.has(box)) make(box); };
function start() {
    find(document);
    watch();
    new MutationObserver((list) => {
        watch();
        for (const box of live.keys()) if (!box.isConnected) release(box);
        for (const { target, addedNodes } of list) {
            for (const node of addedNodes) if (node.matches && node.isConnected) find(node);
            const it = live.get(target);
            if (it && ours(target).length < it.count) make(target, it.options);
        }
    }).observe(document, { childList: true, subtree: true });
    for (const query of [LESS, ...MEDIA]) query.addEventListener('change', recolour);
    // A form that was reset has its old values back only after the event.
    document.addEventListener('reset', ({ target }) => { setTimeout(() => { for (const box of live.keys()) if (target.contains(box)) renew(box); }); });
    // Not at once, because a bundler or a slow page may bring the styles after the script.
    setTimeout(() => { if (live.size && !getComputedStyle(root).getPropertyValue('--ui-size')) console.warn('wingbeat ui: ui.css is missing from <head>'); }, 3000);
}
if (first.mount === make) if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
