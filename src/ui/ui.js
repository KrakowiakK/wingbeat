/*
 * Wingbeat UI: controls whose motion is made with Wingbeat. This file finds [data-ui] on the page, brings the file of each element it finds, and
 * looks after them. The native control keeps its value, its name, its focus and its events; an element of the set only shows them. The nodes of the
 * author are never moved, wrapped or emptied, because a framework may be holding them.
 *
 * THE INTERFACE OF AN ELEMENT, the same for every file beside this one:
 *
 *   export default (box, options, { signal, find, numbers, warn, say, once, engine, calm, look }) => ({ update, release, near, colours, calm });
 *
 *   box         the author's element with data-ui; its native control is the box itself or lies in it
 *   options     what the page gave to mount(); {} when the box was found by itself
 *   signal      an AbortSignal for addEventListener: the listeners go away together with the element
 *   find(name)  what a selector in an attribute leads to: first where the box lies, then in the whole page; null when there is nothing
 *   numbers(name, example, fits)    the numbers in data-name, whatever stands between them; undefined when it is not there or empty, and with a warning
 *               when there are fewer of them than there are spaced out in the example, or when one does not fit
 *   warn(why)   one warning in the console for this box, however often it is called; the page goes on
 *   say(text)   one announcement for screen readers, in the one role="status" of the page
 *   once(name, load)    what load() promises, for everybody who asks for the same name; five seconds after it has failed the next one who asks starts it again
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
 * with innerHTML may hold an old one, and after release(). A box whose element works has the class is-ui.
 * The element is made again when a patch or a framework has put another node in the place of ours or of the native control, or changed data-ui.
 * An error while an element is made is one warning in the console, and the native control works on without the picture. When something is put into such
 * a box later, perhaps the control that was missing, it is tried again. An error in these methods, also in a promise they give, is one warning too.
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
const live = new Map(); // box -> { name, stop, options, element, near, look, held }; without an element while its file is on the way
const broken = new WeakSet(); // boxes whose element could not be made
/** What an element holds on to: our nodes, the native controls, the picture of a lens. The pill looks after what lies in it, also other elements, itself. */
const parts = (box, { ui } = box.dataset) => [...ours(box), ...(ui === 'pill' ? [] : box.querySelectorAll('input, meter, progress')), ...(ui === 'lens' ? [box.querySelector('img, svg')] : [])];

const told = new WeakSet();
/** Something is wrong with a box: one warning, and the page goes on. */
const hint = (box, problem) => { if (!told.has(box)) { told.add(box); console.warn('wingbeat ui:', problem, box); } };
const numbers = (box, name, example, fits = Number.isFinite) => {
    const text = box.dataset[name];
    const all = text?.match(/-?[\d.]+/g)?.map(Number) ?? [];
    if (all.length >= example.split(' ').length && all.every(fits)) return all;
    if (text) hint(box, `data-${name}="${text}" is not understood, it should look like "${example}"`);
};
/** Calls a method of an element, if it has one. */
const call = async (box, name, what) => { try { await live.get(box)?.element?.[name]?.(what); } catch (problem) { hint(box, problem); } };

/** One download for everybody who asks for the same thing. After one that has failed the next comes in five seconds at the earliest: nobody waits for it at every press. */
const once = (name, load) => (files[name] ??= load().catch((problem) => { setTimeout(() => { delete files[name]; }, 5000); throw problem; }));
const engine = () => once('engine', () => import('../wingbeat.js'));

// ---------- announcements ----------
const news = new Map(); // box -> its last words that nobody has heard yet
let status;
let [speaking, free] = [0, 0]; // the timer; from when on the region may change again, so that the last words are not cut short
const opened = new WeakMap(); // dialog -> its number in the order of opening
let count = 0;
/** The region lies in the modal dialog that was opened last, because everything outside it is silent. Gives true when it had to be made. */
function place() {
    const home = [...document.querySelectorAll('dialog:modal')].sort((a, b) => (opened.get(a) ?? 0) - (opened.get(b) ?? 0)).at(-1) ?? document.body;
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
    if (box.isConnected && !document.contains(box)) { hint(box, 'this box stays as it is: it lies in a shadow root or another document'); return; }
    broken.delete(box);
    const { ui: name } = box.dataset;
    const mine = { name, stop: new AbortController(), options };
    live.set(box, mine);
    try {
        if (!Object.hasOwn(FILES, name)) throw new Error(`unknown data-ui="${name}" (known: ${Object.keys(FILES).join(', ')})`);
        const { default: element } = await once(name, FILES[name]); // Safari gives the second of two import() of one file before the file has run
        if (live.get(box) !== mine) return; // it has left the page, or was made again, while the file was on the way
        const find = selector => box.getRootNode().querySelector(selector) ?? document.querySelector(selector);
        mine.element = element(box, options, { signal: mine.stop.signal, find, numbers: (...what) => numbers(box, ...what), warn: (why) => { hint(box, why); }, say: (text) => { tell(box, text); }, once, engine, calm, look });
        mine.look = look(box);
        mine.held = parts(box);
        box.classList.add('is-ui');
        page.observe(box, { attributeFilter: ['class'] });
        sight.observe(box);
    } catch (problem) {
        hint(box, problem);
        if (live.get(box) === mine) { release(box); broken.add(box); } // whatever it has done until then
    }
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

const search = (node) => { for (const box of [node, ...node.querySelectorAll('[data-ui]')]) if (box.matches?.('[data-ui]:not(.wing-own *)') && !live.has(box)) make(box); };
const times = new WeakMap(); // box -> how often it has been put right since the browser had time for something else
/** Puts a box right. Somebody who undoes it every time gets his box back, otherwise the two of us would go on for ever. */
const mend = (box, work) => {
    const count = times.get(box) ?? 0;
    times.set(box, count + 1);
    setTimeout(() => { times.delete(box); });
    if (count < 9) work(); else { hint(box, 'this box stays as it is: another script keeps changing it'); release(box); }
};
/** What happens to the page, before it is painted. */
const page = new MutationObserver((list) => {
    watch();
    for (const [box, it] of live) if (!document.contains(box)) release(box); else if (it.held?.some(node => !box.contains(node))) mend(box, () => { make(box, it.options); });
    for (const { target, addedNodes, attributeName: name } of list) {
        // A framework that writes the whole class takes ours along.
        if (name === 'class') { if (live.get(target)?.element && !target.matches('.is-ui')) mend(target, () => { target.classList.add('is-ui'); }); }
        else if (name === 'open') opened.set(target, count += 1);
        else if (name && live.get(target)?.name !== target.dataset.ui) { release(target); if (document.contains(target)) search(target); }
        for (const node of addedNodes) if (node.matches && document.contains(node)) {
            search(node);
            // A control that comes later than its box, or comes back.
            const home = node.parentElement?.closest('[data-ui]');
            const it = live.get(home);
            if (!node.closest('.wing-own') && (broken.has(home) || (it?.held && parts(home).some((part, i) => part !== it.held[i])))) mend(home, () => { make(home, it?.options); });
        }
    }
});
function start() {
    search(document);
    watch();
    page.observe(document, { childList: true, subtree: true, attributeFilter: ['data-ui', 'open'] });
    for (const query of [LESS, ...MEDIA]) query.addEventListener('change', recolour);
    // A form that was reset has its old values back only after the event. Its controls may lie outside it.
    document.addEventListener('reset', ({ target }) => { setTimeout(() => { for (const box of live.keys()) if ([...box.querySelectorAll('input')].some(el => el.form === target)) renew(box); }); });
    // Safari on a phone shows :active, the pressed look, only on a page that listens to touches.
    document.addEventListener('touchstart', () => {}, { passive: true });
    // Not at once, because a bundler or a slow page may bring the styles after the script.
    setTimeout(() => { if (live.size && !getComputedStyle(root).getPropertyValue('--ui-size')) console.warn('wingbeat ui: ui.css is missing from <head>'); }, 3000);
}
if (first.mount === make) if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
