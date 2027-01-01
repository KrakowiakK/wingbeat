/*
 * Animation engine: smooth motion, also without a graphics card. How to use it: docs/guide.md.
 *
 * The author draws a plain SVG and marks what moves:
 *   <svg data-motion viewBox="…"> … <g data-move="float" data-by="14" data-every="6">…</g> … </svg>
 *
 * When a shape moves in an SVG, the browser draws the area it touches from scratch, every frame, with everything else that lies there. Here the
 * SVG is a master copy:
 *   1. whatever stands still under the motion becomes a single image,
 *   2. moving pieces are drawn once into an atlas, at the final resolution, together with their filters and glows,
 *   3. each frame a worker only pastes the pieces onto a small canvas, clipped to the area where something moves;
 *      when a background covers the whole picture, our own pixel painter in WebAssembly (pixels.js) composes it even more cheaply.
 * Without JS, or after an error, the plain still SVG stays. With reduced motion the picture stands still, but also as a bitmap,
 * because an SVG alone can hold up scrolling for 160 ms when it enters the screen without help from the card.
 */
import { EFFECTS, extras, files, EASE, GUST, MOVES, PERIOD, REST, SPARSE, cardless, crest, createPainter, hash, invert, lane, local, mul, pose, upright } from './painter.js';

const NS = 'http://www.w3.org/2000/svg';
const root = document.documentElement;
const SAFARI = navigator.vendor.startsWith('Apple');
const GECKO = / Gecko\//.test(navigator.userAgent); // Chrome and Safari write "like Gecko"
const COLOURED = !SAFARI && !GECKO && !/Mac|Android/.test(navigator.userAgent); // Chrome on systems that may smooth letters in colour (LCD, ClearType)
/**
 * A Firefox protected against fingerprinting (privacy.resistFingerprinting: Tor Browser, LibreWolf) returns random coloured stripes instead of canvas
 * pixels. Painting and showing a canvas is fine, but nothing there may read one back: no pixel painter with effects, no data-draw, no PNG images.
 */
const masked = GECKO && (() => {
    const g = (window.OffscreenCanvas ? new OffscreenCanvas(4, 1) : document.createElement('canvas')).getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#c80';
    g.fillRect(0, 0, 4, 1);
    const seen = g.getImageData(0, 0, 4, 1).data;
    return [204, 136, 0, 255].some((v, i) => Math.abs(seen[i] - v) > 9); // milder protection changes only single shades and does no harm
})();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
/**
 * A number of the page that a clock is counted with: a second, a period, a delay, what lead() gives. At most ten million million, where a clock still
 * notices a frame, and nearer to 0 than a thousand millionth is 0. Beyond that a sum or a quotient overflows, and what comes of it stays in the
 * painter for good. NaN stays NaN.
 */
const tame = v => (Math.abs(v) > 1e-9 ? Math.max(-1e13, Math.min(1e13, v)) : 0 * v);
const scenes = new Map(); // svg -> scene
const custom = { __proto__: null }; // the page's own motions; without a prototype, because data-move="constructor" is not one of them
const grounds = new WeakMap(); // svg -> function that paints what lies under it on the page
const signals = new WeakMap(); // svg -> { name: whether the last signal went forward }: a scene built later, or rebuilt, starts from where that signal ends
const numbers = new WeakMap(); // svg -> { name: the number the page has set }, for the same reason
const holds = new WeakMap(); // svg -> the second at which seek() holds it, for the same reason; null: where it is, until the painter says which one that is
let ids = 0;
let level = -1;
let paused = false;
let card = false; // Chrome with a graphics card: pixels reach the screen through WebGL, see createScreen in pixels.js
let glue = false; // Firefox with a card: WebGL pastes the pieces, see createGlue in painter.js
const GLUE = 6e4; // but only on a canvas with more pixels than this: every WebGL context costs the browser a fixed part of the frame, and the CPU paints an icon for less
let starved = false; // Firefox without a card: canvases run out of buffers while scrolling, see rolling in painter.js
let rolling = 0; // the page is moving and the workers know it

// ---------- painters ----------
let local_ = null;
let workerBroken = !('OffscreenCanvas' in window && HTMLCanvasElement.prototype.transferControlToOffscreen && import.meta.resolve);
// A module with a single SIMD instruction: tells whether the browser knows it, without loading anything.
const SIMD = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11);
// Nobody calls these imports: they let bundlers and import maps find the files, and a worker, which has no import map, is given their addresses.
export const modules = [
    () => import('./pixels.js'), () => import('./fields.js'), () => import('./effects.js'), () => import('./swarm.js'), () => import('./fluid.js'),
    () => import('./water.js'), () => import('./globe.js'), () => import('./relief.js'), () => import('./snowflake.js'), () => import('./draw.js'),
    () => import('./morph.js'),
];
const urlOf = file => import.meta.resolve?.(file) ?? file;
let pixelsUrl = !masked && 'OffscreenCanvas' in window && import.meta.resolve && window.WebAssembly?.validate(SIMD) ? urlOf('./pixels.js') : null;
const SHAPES = '[data-keys*="shape:"]';
let forge; // shape.js, when a picture has them
/** Extras, downloaded only by pages whose pictures use them. */
const extraUrls = names => extras(names).map(name => urlOf(name.includes(':') ? name : `./${name}.js`)); // an add-on gives a whole address
let floor = -1; // 0 once we know full mode is too much: there is no card, or an attempt to return has already failed
/** Scenes painted at another density than the one that holds now: only these are built anew. */
const stale = () => [...scenes.values()].filter(s => s.dots && s.dots !== density(level, s.grade));
const change = (next) => {
    const weak = level >= 0;
    level = next;
    if (level > 0) finest = 2;
    const redraw = stale();
    root.classList.toggle('fx-slow', level >= 0);
    root.classList.toggle('fx-still', level > 4);
    tellAll({ do: 'slow', to: level, redraw: redraw.length > 0 });
    if (level > 4) enterAll();
    for (const s of scenes.values()) if (redraw.includes(s) || weak !== level >= 0 && grounds.has(s.svg)) s.build(true);
    clearTimeout(climb);
    if (level > floor) climb = setTimeout(recover, patience);
    document.dispatchEvent(new CustomEvent('motion:slow', { detail: level }));
};
const onLevel = (next) => {
    if (next === level) { finest = 2; for (const s of stale()) s.build(true); } // the painter gives up only the extra density, the page keeps its mode
    if (next <= level) return;
    // A rush while scenes are being built does not mean weak hardware: nothing stops until it is over.
    if (next > 4 && (building || queue.size)) { tellAll({ do: 'slow', to: level }); return; }
    if (level < 0 && !cap) gauge(0); // weak hardware steps down this way at most twice, so we ask at once, even during the pause
    if (tried) patience = performance.now() - tried < 10 * patience ? 2 * patience : 6000;
    tried = 0;
    // Out of breath in full mode for the second time: this hardware cannot carry it. We stay in light mode, and the next pages start from it too.
    if (level < 0 && (falls += 1) > 1) { floor = 0; try { sessionStorage.setItem('motion-floor', '0'); } catch { /* storage blocked */ } }
    change(next);
};
// Running out of breath is often temporary (another program, a hot laptop), so after a quiet while we try to go one level up again. A drop soon after
// such an attempt (within ten waits) doubles the wait, so on weak hardware the page does not bounce between levels.
let climb = 0;
let tried = 0; // time of the last successful attempt, as long as nothing has dropped since
let falls = 0; // how many times full mode proved too heavy
let patience = 6000;
async function recover() {
    const from = level;
    const to = level > 2 ? level - 1 : level > 1 && devicePixelRatio > 1 ? 1 : floor;
    const heavier = (density(to) / density()) ** 2; // this many times more pixels
    // How long a frame may take and still make it on the higher level. From a standstill we always go back: nobody paints there, so there is nothing
    // to measure.
    const budget = to > 3 ? Infinity : to > 2 ? 26 : to > 1 ? 13 : 9;
    let frames = 0;
    if ((await stats()).ms * heavier < budget && !document.hidden) await new Promise((done) => {
        const end = performance.now() + 600;
        const tick = () => { frames += 1; if (performance.now() < end) requestAnimationFrame(tick); else done(); };
        requestAnimationFrame(tick);
    });
    if (level !== from) return; // things got worse in the meantime
    // Returning to full density rebuilds the scenes, and that shows while the page moves: we wait until it stops.
    const rolling = to < 1 && performance.now() - scrolledAt < 1000;
    const enough = frames > (cap ? 450 / cap : 27);
    if (!enough) gauge();
    if (enough && !rolling) { tried = performance.now(); change(to); if (to < 0) setTimeout(strained, 2500); } else climb = setTimeout(recover, rolling ? 1000 : patience);
}
/** Gaps between consecutive page frames: as many as needed, or until enough(gaps) says stop. */
const rhythm = (count, enough = () => false) => new Promise((done) => {
    const gaps = [];
    let last = 0;
    const tick = (now) => {
        if (last) gaps.push(now - last);
        last = now;
        if (gaps.length < count && !enough(gaps)) requestAnimationFrame(tick); else done(gaps);
    };
    requestAnimationFrame(tick);
});
// A steady 30 frames does not always mean weak hardware: battery saver, remote desktop or a slow screen limit a page the same way, and a lighter
// picture would not help. The cause shows in quiet: the page stands still, the painters stop for a moment, and we watch the screen alone. Three short
// gaps mean overload and everything stays as it is; four equal long ones mean a limit (0.2 s), and the state from before the drop comes back. On a
// busy computer a frame may come late and the next one therefore early, so a single gap says nothing: we watch until such a series turns up, for half
// a second at most. Stepping down never waits for the answer, and the questions get rarer and rarer, so weak hardware loses nothing. The first
// question always comes after a drop to the light level: in full mode a page has glass and blur, and compositing them can also take an even 33 ms.
let cap = 0; // the limit found: the browser gives a frame every this many ms
let was = null; // the best state since the previous answer: a limit restores it, also when the drop fell between two questions
let asking = false;
let answered = -Infinity;
let wait = 5000; // pause after an answer
let recheck = 0;
/** A limit of one frame every `to` ms, or its end (0). */
const limited = (to) => {
    cap = to;
    if (to) beat = to; else if (beat > SPARSE) beat = 1000 / 60;
    clearTimeout(recheck);
    tellAll({ do: 'cap', to });
};
/** Asks why frames are rare, unless `rest` ms have not yet passed since the previous answer. */
async function gauge(rest = wait) {
    if (level < (was?.level ?? 9)) was = { level, falls, floor, finest };
    if (asking || performance.now() - answered < rest) return;
    asking = true;
    const calm = () => performance.now() - scrolledAt > 1000 && !building && !queue.size;
    const sum = (list) => list.reduce((all, gap) => all + gap, 0);
    let [fast, even] = [false, null];
    for (let done = false; !done;) {
        await new Promise(go => setTimeout(go, 100));
        if (!calm()) continue;
        tellAll({ do: 'hush', on: true });
        await rhythm(Infinity, (gaps) => {
            const last = gaps.slice(1).slice(-4); // the first one still includes the last painting
            fast = gaps.length > 2 && sum(gaps.slice(-3)) < 3 * SPARSE;
            even = last.length > 3 && Math.max(...last) < 50 && Math.max(...last) - Math.min(...last) < 8 ? last : null;
            done = fast || !!even || (gaps.length > 4 && sum(gaps) > 500);
            return done || !calm();
        });
        tellAll({ do: 'hush', on: false });
    }
    const next = fast ? 0 : even ? (Math.min(...even) + Math.max(...even)) / 2 : cap; // uneven long gaps prove nothing
    wait = Math.min(120000, !next === !cap ? 2 * wait : next ? 60000 : 10000);
    if (fast || next) limited(next);
    if (cap) {
        falls = was.falls;
        if (floor > was.floor) { floor = was.floor; try { sessionStorage.removeItem('motion-floor'); } catch { /* storage blocked */ } }
        if (level > was.level) { finest = was.finest; change(was.level); }
        recheck = setTimeout(gauge, wait, 0); // a limit ends one day too
    }
    was = null;
    asking = false;
    answered = performance.now();
}
/** The painter sees rare ticks. If we already know the limit, it has seen fast ones too, so the limit was gone for a while: we wait less. */
const doubt = () => gauge(cap ? 10000 : wait);
const byId = (id) => [...scenes.values()].find(s => s.id === id);
const onShown = (id, job, bytes) => byId(id)?.reveal(job, bytes);
// The pixel painter did not start (e.g. a CSP without wasm-unsafe-eval): this page stays with the plain canvas. When memory ran out, only this scene
// does. When the card merely took the WebGL context away, the next scenes do without it, and this one goes on from the same moment: the painter does
// not forget it.
const onProblem = (id, text, lost, job) => {
    console.warn('wingbeat:', text);
    const s = byId(id);
    // When the next picture is already being built, or on its way to the painter, what was wrong with the previous one says nothing about it: it only
    // starts once more, because the painter may have let go of the scene.
    if (lost === 'scene' && !(s?.job > job)) { s?.fail(); return; }
    if (lost === 'again') { s?.build(true); return; }
    if (lost === 'memory') { if (s) s.plain = true; } else if (lost === true) card = glue = false; else if (!lost) pixelsUrl = null;
    if (s) { s.clear(lost === true); s.build(true); }
};
// Questions to the painter that we are waiting on: number -> { done, bad, tell }. A worker that died will not answer.
const asked = new Map();
let tickets = 0;
const ask = (tell, message, transfer) => new Promise((done, bad) => {
    if (workerBroken && tell !== local_) { bad(new Error('the worker does not work')); return; }
    asked.set(tickets += 1, { done, bad, tell });
    tell({ ...message, ticket: tickets }, transfer);
});
const onAnswer = (ticket, value, error) => { const q = asked.get(ticket); asked.delete(ticket); if (error) q?.bad(new Error(error)); else q?.done(value); };
/** A new painter learns where the page stands. */
const greet = (tell) => {
    if (level >= 0) tell({ do: 'slow', to: level });
    if (paused) tell({ do: 'hold', on: true });
    if (document.hidden) tell({ do: 'away', on: true });
    if (cap) tell({ do: 'cap', to: cap });
    return tell;
};
const mainPainter = () => local_ ||= greet(createPainter({ report: onLevel, doubt, problem: onProblem, shown: onShown, answer: onAnswer }));
// Neighbouring scenes are painted by different workers, so by different cores: a large screen shows several at once, and building one (up to 100 ms)
// does not hold up the others. Half of the cores are left to the page and the browser's compositor.
const CREW = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
const crew = [];
/**
 * Which painter takes the scene. Large ones go in turn to different cores, and small ones (icons, mascots) together to the last: waking a separate
 * worker every frame costs more than painting a small scene in it. When many small ones sit side by side, they are shared out like the large ones.
 */
function seatFor(scene) {
    const area = r => r.width * r.height / innerWidth / innerHeight;
    const own = scene.svg.getBoundingClientRect();
    let crowd = area(own);
    scene.small = crowd < .15;
    if (scene.small) for (const s of scenes.values()) if (s !== scene && s.small) {
        const r = s.svg.getBoundingClientRect();
        if (r.top - own.bottom < innerHeight && own.top - r.bottom < innerHeight) crowd += area(r);
        if (crowd >= .5) { scene.small = false; break; }
    }
    return scene.small ? CREW - 1 : [...scenes.values()].indexOf(scene) % CREW;
}
/**
 * In Safari the frames of a worker come from a timer that knows nothing of the screen: a few times a second a picture is never shown, and the next one
 * goes twice as far. The frames of the page do keep to the screen, so the page beats time for the painters that say they are busy.
 */
let baton = 0;
let trust = 0; // half of the time in ms after which a worker is tried again; 0: none has ever answered here
const conduct = () => {
    baton = 0;
    for (const c of crew) if (performance.now() - c?.busy < 1000) { c.tell({ do: 'strike' }); baton ||= requestAnimationFrame(conduct); }
};
function hire(i) {
    if (crew[i]) return crew[i].tell;
    // import.meta.resolve goes through the import map, so we get the address of the file with its hash.
    let w = null;
    try { w = new Worker(urlOf('./painter.js'), { type: 'module' }); } catch { workerBroken = !crew.some(Boolean); return clerk(); } // files from another domain, CSP; or the browser gives no second one
    const one = crew[i] = { tell: (message, transfer = []) => w.postMessage({ ...message, sent: performance.now() }, transfer), fire: () => w.terminate() };
    w.onmessage = ({ data }) => {
        trust ||= 2500;
        if (data.busy) { one.busy = performance.now(); baton ||= requestAnimationFrame(conduct); }
        else if ('level' in data) onLevel(data.level);
        else if (data.doubt) doubt();
        else if (data.problem) onProblem(data.id, data.problem, data.lost, data.job);
        else if (data.shown) onShown(data.id, data.shown, data.bytes);
        else onAnswer(data.ticket, data.value, data.error);
    };
    w.onerror = () => {
        // The worker did not start (e.g. CSP): everything again, in the main thread.
        if (crew[i] !== one) return;
        workerBroken = true;
        for (const c of crew.splice(0)) c?.fire();
        stopAll();
        for (const [ticket, { tell }] of asked) if (tell !== local_) onAnswer(ticket, null, 'the worker does not work');
        scan();
        // They have worked here before, so a file did not arrive, as happens on the way: later we try again, also with the pictures that could do nothing
        // without it.
        if (trust) setTimeout(() => { workerBroken = false; for (const s of scenes.values()) if (s.failed) s.build(true); }, trust *= 2);
    };
    if (rolling) one.tell({ do: 'roll', on: true });
    return greet(one.tell);
}
/**
 * A worker left without a scene goes after a few seconds, because it would keep what the last ones used: with nothing to do it never collects its
 * garbage. The next scene hires another.
 */
let idle = 0;
const retire = () => {
    clearTimeout(idle);
    idle = setTimeout(() => {
        const all = [...scenes.values()];
        if (asked.size || all.some(s => s.making)) { retire(); return; } // somebody waits for an answer or is about to send a scene
        crew.forEach((c, i) => { if (all.every(s => s.tell !== c?.tell)) { c?.fire(); crew[i] = null; } });
    }, 5000);
};
/** Who packs the images that belong to no scene. */
const clerk = () => (workerBroken ? mainPainter() : crew.find(Boolean)?.tell || hire(0));
const painters = () => [...crew.map(c => c?.tell), local_].filter(Boolean);
const tellAll = (message) => { for (const tell of painters()) tell(message); };

// Through cssText first, because setAttribute('style') breaks a CSP that forbids inline styles. On such a page the style came from a script, so it
// returns letter for letter. One written in HTML the browser would put in its own notation, so that one goes back as text.
const restyle = (el, style) => {
    if (style === null) { el.removeAttribute('style'); return; }
    el.style.cssText = style;
    if (el.getAttribute('style') !== style) el.setAttribute('style', style);
};
/** Runs work while the element has a different style for a moment, then leaves it as it was. */
function posed(el, css, work) {
    const style = el.getAttribute('style');
    for (const [name, value] of Object.entries(css)) el.style.setProperty(name, value, 'important');
    try { return work(); } finally { restyle(el, style); }
}

// ---------- copies of elements with their styles written in ----------
// An SVG image does not see the page's stylesheets, so we write the computed look into the elements themselves: only what differs from the parent (at
// the very top, from the initial values) or already stands in an attribute. The rest would come out the same, and it costs time to read, to write and
// to parse back.
const SHAPE = { fill: 'rgb(0, 0, 0)', stroke: 'none', 'fill-opacity': '1', 'fill-rule': 'nonzero', 'stroke-width': '1px', 'stroke-opacity': '1', 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter',
    'stroke-miterlimit': '4', 'stroke-dasharray': 'none', 'stroke-dashoffset': '0px', color: 'rgb(0, 0, 0)', visibility: 'visible', 'paint-order': 'normal', 'font-size': '16px' };
const TEXT = { 'font-family': '', 'font-weight': '400', 'font-style': 'normal', 'letter-spacing': 'normal', 'text-anchor': 'start', 'dominant-baseline': 'auto',
    'word-spacing': '0px', 'font-stretch': '100%', 'text-transform': 'none', 'font-variation-settings': 'normal', 'font-feature-settings': 'normal',
    'font-variant': 'normal', 'font-kerning': 'auto', 'white-space': 'normal', 'text-shadow': 'none', direction: 'ltr', '-webkit-font-smoothing': 'auto' };
const OWN = { opacity: '1', filter: 'none', mask: 'none', 'clip-path': 'none', 'mix-blend-mode': 'normal' };
const LINE = { ...OWN, 'text-decoration-line': 'none', 'unicode-bidi': 'normal' };
const FRAME = ['clip-path', 'mask', 'opacity']; // these do not travel with the moving part, they make a window for it
const STOP = { 'stop-color': 'rgb(0, 0, 0)', 'stop-opacity': '1' };
const FLOOD = { 'flood-color': 'rgb(0, 0, 0)', 'flood-opacity': '1' };
const OWNS = { stop: STOP, feFlood: FLOOD, feDropShadow: FLOOD, g: LINE, a: LINE, text: LINE, tspan: LINE, image: { ...OWN, 'image-rendering': 'auto' } };
const SIZES = { circle: ['cx', 'cy', 'r'], ellipse: ['cx', 'cy', 'rx', 'ry'], rect: ['x', 'y', 'width', 'height', 'rx', 'ry'], image: ['x', 'y', 'width', 'height'] };
const WORDS = new Set(['text', 'tspan', 'textPath']); // here spacing is content too
const ASIDE = new Set(['defs', 'title', 'desc', 'style', 'script', 'symbol']); // these do not draw where they stand
const NO_LOOK = /^(stop|linearGradient|radialGradient|filter|fe[A-Z]\w*)$/; // these inherit nothing from the picture

/**
 * Copies the picture for one build of the scene. It reads the style of each element at most once: that, not the copying itself, took the most time.
 * type: the fonts of the texts, from lettering(); tired(): whether this portion of work has been going on for too long; pause(): a moment for the page if so;
 * need(urls): breaks the build off when a photo has not been downloaded yet.
 */
function scribe(type, tired, pause, need) {
    const initial = { ...SHAPE, ...(document.querySelector('svg text') ? TEXT : null) };
    const names = Object.keys(initial);
    const top = Object.values(initial);
    let bitmaps = [];
    const styles = new Map();
    const style = (el) => { let css = styles.get(el); if (!css) styles.set(el, css = getComputedStyle(el)); return css; };
    const read = new Map();
    const inherited = (el) => {
        let v = read.get(el);
        if (!v) { const css = style(el); read.set(el, v = names.map(p => css.getPropertyValue(p))); }
        return v;
    };
    /**
     * Is this currentColor? It stays as it is, because inside a symbol it means the colour at the place of use. A CSS rule gives itself away only
     * when the element's colour is changed as a test.
     */
    const tinted = (el, name) => {
        if (/^currentcolor$/i.test(el.getAttribute(name))) return true;
        if (name === 'color' || !el.closest('defs, symbol')) return false;
        return posed(el, { color: 'rgb(1, 2, 3)' }, () => style(el).getPropertyValue(name) === 'rgb(1, 2, 3)');
    };
    const cite = (value, refs) => { if (value.includes('url(')) for (const [, id] of value.matchAll(/url\(["']?#([^"')]+)/g)) refs.add(id); };
    /** Copies those of the properties in names that change something. */
    function dress(el, c, names, refs, has) {
        for (const p of names) {
            const v = style(el).getPropertyValue(p);
            if (!v || (v === (OWNS[el.localName] || OWN)[p] && !has?.has(p))) continue;
            c.style.setProperty(p, v);
            cite(v, refs);
        }
        if (el.localName === 'svg') c.setAttribute('overflow', style(el).overflow);
    }
    let used = null; // the picture under <use> that is being copied
    let ruling; // its elements -> whether a rule for transform-origin reaches their copies
    /**
     * Outside Safari only rules that do not start above the picture (like svg *) work in a copy made by <use>. There is one test copy for the whole
     * symbol: one per element would take hundreds of ms.
     */
    const reached = (el) => {
        if (SAFARI || !used) return true;
        if (!ruling) {
            const alone = used.cloneNode(true);
            root.append(alone);
            const copies = [alone, ...alone.querySelectorAll('*')].map(c => { const { transformBox, transformOrigin } = getComputedStyle(c); return transformBox !== 'view-box' || /[1-9]/.test(transformOrigin); });
            alone.remove();
            ruling = new Map([used, ...used.querySelectorAll('*')].map((e, i) => [e, copies[i]]));
        }
        return ruling.get(el);
    };
    /** under: the parent's look in the image; refs: what the copy refers to; skip: properties taken over by the window. */
    function shell(el, content, under, refs, skip = []) {
        if (el.localName === 'foreignObject') throw new Error('<foreignObject> does not work: put that HTML beside the picture');
        // A copy with a photo's address would load it at once, and WebKit then downloads the file again. raster() fills the content in later.
        const url = el.localName === 'image' && address(el);
        const c = url ? make('image', { 'data-url': url }) : el.cloneNode(false);
        const has = new Set();
        for (const name of el.getAttributeNames()) {
            const value = el.getAttribute(name);
            const ns = name.includes(':') ? el.getAttributeNode(name).namespaceURI : null;
            // Attributes of other scripts and programs (@click, inkscape:label) are a syntax error in an SVG file.
            if (name === 'id' || name === 'class' || name === 'style' || name.startsWith('data-') || skip.includes(name) || (!ns && /[^\w-]/.test(name))) { c.removeAttribute(name); continue; }
            has.add(name);
            if (!name.endsWith('href')) { cite(value, refs); if (url && name !== 'xmlns') c.setAttributeNS(ns, name, value); }
            else if (value[0] === '#') { if (el.localName !== 'a') refs.add(value.slice(1)); } else if (el.localName === 'use') throw new Error(`<use href="${value}"> cannot reach into another file: paste that <symbol> into the page`);
        }
        const css = style(el);
        // A CSS rule can change the sizes and transforms given in attributes.
        for (const name of SIZES[el.localName] || []) { const v = css.getPropertyValue(name); if (v !== 'auto' && parseFloat(v) !== (parseFloat(el.getAttribute(name)) || 0)) c.style.setProperty(name, v); }
        const turned = used ? ruled(el, css, reached) : turn(el);
        if (turned) { c.setAttribute('transform', `matrix(${turned.join(' ')})`); c.removeAttribute('transform-origin'); }
        if (css.vectorEffect === 'non-scaling-stroke') hint(el, 'vector-effect: non-scaling-stroke does not work: give the stroke width in the units of the picture');
        if (!NO_LOOK.test(el.localName)) inherited(el).forEach((v, i) => {
            if (!v || (v === under[i] && !has.has(names[i]))) return;
            const mine = v === css.color && tinted(el, names[i]) ? 'currentColor' : v;
            if (names[i] in SHAPE) c.setAttribute(names[i], mine); else c.style.setProperty(names[i], mine);
            cite(v, refs);
        });
        if (el.localName === 'svg') for (const k of ['x', 'y', 'width', 'height']) c.setAttribute(k, el[k].baseVal.value); // percentages refer to a frame that the image does not have
        dress(el, c, Object.keys(OWNS[el.localName] || OWN).filter(p => !skip.includes(p)), refs, has);
        if (skip.length > 1) c.setAttribute('overflow', 'visible');
        c.append(...content);
        return c;
    }
    /** all: inside <defs> the browser does not always compute display, so we copy everything. */
    function copy(el, under, refs, all = !!el.closest('defs')) {
        const mine = NO_LOOK.test(el.localName) ? under : inherited(el);
        const content = [];
        for (const n of el.childNodes) {
            if (n.nodeType === Node.TEXT_NODE) { if (WORDS.has(el.localName) || n.data.trim()) content.push(n.cloneNode()); continue; }
            if (n.nodeType === Node.ELEMENT_NODE && !ASIDE.has(n.localName) && (all || style(n).display !== 'none')) content.push(copy(n, mine, refs, all));
        }
        const c = shell(el, content, under, refs);
        const wide = type?.lost && WORDS.has(el.localName) && !el.children.length && el.getComputedTextLength();
        if (wide && !c.hasAttribute('textLength')) { c.setAttribute('textLength', wide); c.setAttribute('lengthAdjust', 'spacingAndGlyphs'); } // a fallback font has to take up the same room
        return c;
    }
    return {
        type, tired, pause, need, top, style, inherited, cite, dress, shell, copy,
        /** A symbol gets inherited styles only at the place of use, so we do not write them in. */
        lend: (el, refs) => { used = el; ruling = null; try { return copy(el, inherited(el.parentElement), refs); } finally { used = null; } },
        /** A bitmap of this build: when the scene fails, free() returns the memory at once, also of those still being painted. */
        hold: (bitmap) => { if (bitmaps) bitmaps.push(bitmap); else bitmap?.close(); return bitmap; },
        free: () => { for (const b of bitmaps) b?.close(); bitmaps = null; },
    };
}

// ---------- cutting the SVG into pieces ----------
const listed = (el) => { // the transform attribute
    const list = el.transform?.baseVal;
    let sum = IDENTITY;
    for (let i = 0; i < list?.numberOfItems; i += 1) { const m = list.getItem(i).matrix; sum = mul(sum, [m.a, m.b, m.c, m.d, m.e, m.f]); }
    return sum;
};
/**
 * The transform from a CSS rule (transform, transform-origin, transform-box); null when only the attribute counts. reached: whether the origin set by
 * the rule works at all.
 */
function ruled(el, css, reached) {
    if (!el.transform) return null;
    const own = listed(el);
    let m = own;
    if (css.transform && css.transform !== 'none') { const { a, b, c, d, e, f } = new DOMMatrixReadOnly(css.transform); m = [a, b, c, d, e, f]; } // Safari leaves the attribute out here
    if (m === IDENTITY) return null;
    const [x, y] = css.transformOrigin.split(' ').map(parseFloat);
    if (own.every((v, i) => Math.abs(v - m[i]) < .001 * Math.max(1, Math.abs(v))) && ((!x && !y) || reached?.(el) === false)) return null;
    const box = css.transformBox === 'view-box' ? { x: 0, y: 0 } : core(el);
    return mul(mul([1, 0, 0, 1, x + box.x, y + box.y], m), [1, 0, 0, 1, -x - box.x, -y - box.y]);
}
/** The answer for an element, kept for one cutting of the picture, because the browser computes a transform and a frame anew at every question. */
const once = (count) => (el) => {
    const known = answers.get(count) || answers.set(count, new WeakMap()).get(count);
    if (!known.has(el)) known.set(el, count(el));
    return known.get(el);
};
const answers = new Map();
const turn = once(el => ruled(el, getComputedStyle(el)));
const attrMatrix = once((el) => {
    const m = turn(el) || listed(el);
    if (el.localName === 'svg') return mul(m, inset(el)); // a nested picture: its position and viewBox on top
    return m === IDENTITY ? null : m;
});
const inset = (el) => mul([1, 0, 0, 1, el.x.baseVal.value, el.y.baseVal.value], el.viewBox.baseVal?.width ? fit(el, el.width.baseVal.value, el.height.baseVal.value, 1).view : IDENTITY);
/** From el up to svg; a guide in another picture of the page counts in the coordinates of that one, however large it is shown. */
const place = (el, svg) => {
    let m = IDENTITY;
    for (let e = el; e?.ownerSVGElement && e !== svg; e = e.parentElement) { const own = attrMatrix(e); if (own) m = mul(own, m); }
    return m;
};
const IDENTITY = [1, 0, 0, 1, 0, 0];
const EMPTY = [Infinity, Infinity, -Infinity, -Infinity];
const join = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const spread = ([x0, y0, x1, y1], [a, b, c, d, e, f]) => {
    const [p, q, r, s] = [a * x0, a * x1, c * y0, c * y1];
    const [t, u, v, w] = [b * x0, b * x1, d * y0, d * y1];
    return [Math.min(p, q) + Math.min(r, s) + e, Math.min(t, u) + Math.min(v, w) + f, Math.max(p, q) + Math.max(r, s) + e, Math.max(t, u) + Math.max(v, w) + f];
};
/** How many times a transform stretches things in one direction at most, and in one at least. */
const stretch = ([a, b, c, d]) => { const [p, q] = [Math.hypot(a + d, b - c) / 2, Math.hypot(a - d, b + c) / 2]; return [p + q, Math.abs(p - q)]; };
const edges = ({ x, y, w, h }) => [x, y, x + w, y + h];
const overlap = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const find = (svg, ref) => { try { return svg.querySelector(ref) || document.querySelector(ref); } catch { return null; } }; // an invalid selector points to nothing
let counted; // whether getBBox includes the position of <use> (x and y): in WebKit it does not
/** getBBox without the position of <use>: fill-box turns things around the centre of this frame. */
function core(el) {
    const b = el.getBBox();
    if (el.localName !== 'use') return b;
    if (counted === undefined) {
        const probe = document.createElementNS(NS, 'g');
        probe.innerHTML = '<path id="motion-use" d="M0 0h1v1"/><use href="#motion-use" x="1"/>';
        el.ownerSVGElement.append(probe);
        counted = probe.lastChild.getBBox().x;
        probe.remove();
    }
    return new DOMRect(b.x - counted * el.x.baseVal.value, b.y - counted * el.y.baseVal.value, b.width, b.height);
}
const bbox = once((el) => {
    if (el.localName === 'svg' && getComputedStyle(el).overflow !== 'visible') { // a nested picture is clipped to its own frame
        const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(k => el[k].baseVal.value);
        const [x0, y0, x1, y1] = spread([x, y, x + w, y + h], invert(inset(el)));
        return new DOMRect(x0, y0, x1 - x0, y1 - y0);
    }
    const b = core(el);
    // Firefox mismeasures a group in which something turns around its own centre, also deeper down: we put it together from its children.
    if (GECKO && /^(g|a)$/.test(el.localName) && [...el.querySelectorAll('*')].some(c => c.transform && styleOf(c, 'transformBox') === 'fill-box')) {
        const [x0, y0, x1, y1] = [...el.children].filter(c => c.getBBox && !c.matches('defs, symbol, clipPath')).map(c => framed(c, attrMatrix(c) || IDENTITY)).filter(([l, t, r, d]) => r > l || d > t).reduce(join, EMPTY);
        return x1 >= x0 ? new DOMRect(x0, y0, x1 - x0, y1 - y0) : b;
    }
    return el.localName === 'use' ? new DOMRect(b.x + el.x.baseVal.value, b.y + el.y.baseVal.value, b.width, b.height) : b;
});
const named = (svg, value) => { const id = value?.match(/url\(["']?#([^"')]+)/)?.[1]; return id && find(svg, `#${CSS.escape(id)}`); };
const WIDE = [-Infinity, -Infinity, Infinity, Infinity];
/**
 * The rectangle outside which clip-path and mask show nothing, in the coordinates of m. A mask ends with its region and with what lies in it, but the
 * latter only when that is known for certain: plain shapes and their lines, without filters, markers and text.
 * b: the frame of the element. Without it (a group in which something moves) whatever is counted from the frame limits nothing.
 */
function hole(svg, m, css, b, pen) {
    let box = WIDE;
    const mask = css.getPropertyValue('mask');
    for (const el of [named(svg, css.clipPath), mask.includes(',') ? null : named(svg, mask)]) if (el?.children.length) { // a comma: many masks, and they add up
        const { maskUnits } = el;
        const parts = maskUnits ? [...el.querySelectorAll('*')].map(c => [pen.style(c), c]) : [];
        // A transform may widen a line, and a line in per cent is as wide as the frame says.
        if ((el.clipPathUnits || el.maskContentUnits).baseVal === 1 && parts.every(([c, el]) => /^(g|rect|circle|ellipse|line|path|poly\w+|\w+Gradient|stop),(none,){5}[^%]+$/.test([el.localName, c.transform, c.filter, c.markerStart, c.markerMid, c.markerEnd, c.strokeWidth]))) {
            // Firefox measures only what is really in the picture, and rules like mask > rect do not reach that far. A link, because hardly any rule of a page is
            // about what lies in one; those for g > rect would hide or move the copies.
            const probe = document.createElementNS(NS, 'a');
            probe.append(...[...el.children].map(c => pen.copy(c, pen.inherited(svg), new Set())));
            svg.append(probe);
            const q = probe.getBBox();
            probe.remove();
            const pad = Math.max(0, ...parts.map(([c, el]) => overhang(c, svg, el) + 1));
            box = overlap(box, spread([q.x - pad, q.y - pad, q.x + q.width + pad, q.y + q.height + pad], mul(m, attrMatrix(el) || IDENTITY)));
        }
        const user = maskUnits?.baseVal === 1;
        if (user || maskUnits && b) {
            const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((k) => { const v = el[k].baseVal; return user || v.unitType !== 2 ? v.value : v.valueInSpecifiedUnits / 100; });
            box = overlap(box, spread([x, y, x + w, y + h], user ? m : mul(m, [b.width, 0, 0, b.height, b.x, b.y])));
        }
    }
    return box;
}
/** The element's frame in the coordinates of m. */
const framed = (el, m = IDENTITY, b = bbox(el)) => spread([b.x, b.y, b.x + b.width, b.y + b.height], m);

// How far the drawing reaches beyond getBBox: stroke, markers and filters.
function overhang(css, svg, el) {
    const { filter } = css;
    const width = parseFloat(css.strokeWidth) || 0;
    // The tip of a sharp corner sticks out further than the stroke is wide. Curves meet in such corners too; it takes five numbers to draw one.
    const sharp = /^m/.test(css.strokeLinejoin) && (/^poly/.test(el?.localName) || el?.getAttribute('d')?.match(/\d*\.?\d+/g)?.length > 4);
    let pad = css.stroke === 'none' ? 0 : width * (sharp ? Math.max(1, css.strokeMiterlimit / 2) : 1);
    if (css.marker !== 'none') for (const value of [css.markerStart, css.markerMid, css.markerEnd]) { // WebKit does not give the shorthand
        const m = named(svg, value);
        if (m?.markerWidth) pad += Math.hypot(m.markerWidth.baseVal.value, m.markerHeight.baseVal.value) * (m.markerUnits.baseVal === 2 ? width : 1); // the diagonal; 2 = in stroke widths
    }
    if (filter && filter !== 'none') {
        for (const f of named(svg, filter)?.children || []) {
            const most = name => Math.max(...(f.getAttribute(name) || '0').split(/[ ,]+/).map(v => Math.abs(v)));
            pad += 3 * most('stdDeviation') + Math.max(most('dx'), most('dy')) + most('radius') + most('scale') / 2;
        }
        for (const [, n] of filter.replace(/url\([^)]*\)|rgba?\([^)]*\)/g, '').matchAll(/([\d.]+)px/g)) pad += 3 * n;
    }
    return pad;
}

// The data-* attributes of every motion: numbers, and with an asterisk anything else. We warn about the rest, so add a new attribute here first.
const KNOWS = {
    __proto__: null, // an add-on may call its effect "constructor"
    float: 'by', sway: 'by', spin: 'by', pulse: 'by', glow: 'by', blink: 'by', orbit: 'rx ry fade angle behind*', path: 'along* turn* rest keys*', follow: 'by turn',
    keys: 'keys* draw*', cue: 'cue* keys* draw*', scroll: 'keys* draw*', burst: 'cue* count from by', particles: 'count by spread angle turn fall sway', wave: 'by waves shade pin* axis*', frames: '',
    aurora: 'by count colors*', fog: 'by colors* pin*', mesh: 'by steep shine colors*', water: 'by squash shine colors*', globe: 'map* angle sun*', swarm: 'by count shapes* colors* around*', fluid: 'by colors*',
    relief: 'by steep shine map* bump* colors*', snowflake: 'by kind* colors*',
};
const readers = { __proto__: null }; // the effects of add-ons: what reads their own attributes, see addEffect
const RIGID = /^(wave|particles|burst)$/; // their bitmap always has normal density: specks and rows of a wave are counted in its pixels
const told = new WeakMap(); // element -> what we have already said about it, because a picture is sometimes cut several times
/** An author's mistake: one warning, and the scene goes on. */
const hint = (el, text) => {
    if (told.get(el)?.has(text)) return;
    told.set(el, new Set(told.get(el)).add(text));
    console.warn('wingbeat:', text, el);
};
const list = (words) => words.join(', ');
const paper = document.createElement('canvas').getContext('2d');
const rgb = (color) => {
    const [one, two] = ['#000', '#fff'].map((base) => { paper.fillStyle = base; paper.fillStyle = color; return paper.fillStyle; });
    if (one !== two || one[0] !== '#') throw new Error(`data-colors: "${color}" is not a colour without transparency, e.g. #ffb02e`);
    return [1, 3, 5].map(i => parseInt(one.slice(i, i + 2), 16) / 255);
};

/**
 * data-keys="0 alpha:0; 40 y:-20/ease-in s:1.2 ease-out; 100" -> keyframes; the number at the start is a percentage, as in CSS, and a curve after a
 * slash belongs to one value.
 */
const keyframes = (text, usual) => {
    const keys = text.split(';').map(part => part.trim()).filter(Boolean).map((part) => {
        const [at, ...rest] = part.split(/\s+/);
        const wrong = (word, known) => { throw new Error(`data-keys: unknown "${word}" in keyframe "${part}" (known: ${list(known)})`); };
        const key = { at: parseFloat(at) / 100, ease: usual };
        if (Number.isNaN(key.at)) throw new Error(`data-keys: keyframe "${part}" has to start with a percentage, e.g. "40 y:-20"`);
        for (const word of rest) {
            const [, name, value, ease] = word.match(/^([^:]*):([^/]*)\/?(.*)$/) || [0, '', '', word];
            // far and form are internal names: a place on the path and the number of a shape. Authors write at and shape.
            const field = { at: 'far', far: '', shape: 'form', form: '' }[name] ?? name;
            if (ease && !Object.hasOwn(EASE, ease)) wrong(ease, Object.keys(EASE));
            if (!name) key.ease = ease;
            else if (!Object.hasOwn(REST, field) || !value || (name !== 'shape' && !Number.isFinite(Number(value)))) wrong(word, Object.keys(REST).map(one => ({ far: 'at:number', form: 'shape:#id' }[one] || `${one}:number`)));
            else key[field] = name === 'shape' ? value : value / (name === 'at' ? 100 : 1);
            if (name && ease) (key.own ||= {})[field] = ease;
        }
        return key;
    });
    if (!keys.length) throw new Error('no keyframes: add data-keys, e.g. data-keys="0 y:20 alpha:0; 100"');
    return keys.sort((a, b) => a.at - b.at);
};

/** Evenly spaced points from the browser. */
const along = (track, n) => { const all = track.getTotalLength(); return Array.from({ length: n + 1 }, (_, i) => track.getPointAtLength(all * i / n)); };
/** An arc from (x, y) to (ex, ey) as cubic curves, each a quarter turn at most. */
function bow(x, y, [rx, ry, lean, large, sweep], ex, ey) {
    const [c, s] = [Math.cos(lean * Math.PI / 180), Math.sin(lean * Math.PI / 180)];
    let m = [rx * c, rx * s, -ry * s, ry * c, 0, 0]; // from a circle of radius 1 to the ellipse
    const [a, b, d, e] = invert(m);
    const [px, py] = [(a * (ex - x) + d * (ey - y)) / 2, (b * (ex - x) + e * (ey - y)) / 2]; // half of the chord
    const half = Math.hypot(px, py);
    if (!half || !Number.isFinite(half)) return [[x, y, x, y, ex, ey, ex, ey]];
    const grow = Math.max(1, half); // an ellipse that is too small grows until it reaches both ends
    m = m.map(v => v * grow);
    const side = Math.sqrt(Math.max(0, grow * grow / half / half - 1)) * (large === sweep ? -1 : 1); // the centre lies beside the chord
    const [ox, oy] = [(px - py * side) / grow, (py + px * side) / grow];
    const from = Math.atan2(-oy, -ox);
    const turn = 2 * Math.asin(Math.min(1, half / grow));
    const all = (large ? 2 * Math.PI - turn : turn) * (sweep ? 1 : -1);
    const n = Math.ceil(Math.abs(all) / Math.PI * 2 - 1e-6) || 1; // an arc of a huge circle is almost straight, but it is there
    const pull = Math.tan(all / n / 4) * 4 / 3;
    const at = (u, v) => [x + m[0] * (u + ox) + m[2] * (v + oy), y + m[1] * (u + ox) + m[3] * (v + oy)];
    return Array.from({ length: n }, (_, i) => {
        const [[c0, s0], [c1, s1]] = [i, i + 1].map((k) => { const q = from + all * k / n; return [Math.cos(q), Math.sin(q)]; });
        return [...at(c0, s0), ...at(c0 - pull * s0, s0 + pull * c0), ...at(c1 + pull * s1, s1 - pull * c1), ...at(c1, s1)];
    });
}
const NUMBER = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?';
const ARC = new RegExp(`((?:${NUMBER}[\\s,]*){3}[01])[\\s,]*([01])[\\s,]*((?:${NUMBER}[\\s,]*){2})`, 'gi'); // arc flags may be glued together: a5 5 0 0110 10
/**
 * The path as cubic curves: [x0, y0, x1, y1, x2, y2, x3, y3]. Invalid data and other shapes (null) are left to the browser. kin: takes the commands,
 * each with the number of curves so far; M alone is a move.
 */
function curvesOf(track, kin) {
    const d = track.getAttribute('d') || '';
    if (track.localName !== 'path' || !/^\s*m[amlhvcsqtz\d\s,.+e-]*$/i.test(d)) return null;
    const curves = [];
    let [x, y, sx, sy, cx, cy, last] = [0, 0, 0, 0, 0, 0, ''];
    for (const [, letter, list] of d.matchAll(/([a-z])((?:[^a-z]|e[-+]?\d)*)/gi)) {
        const kind = letter.toUpperCase();
        const n = ((kind === 'A' ? list.replace(ARC, '$1 $2 $3 ') : list).match(new RegExp(NUMBER, 'gi')) || []).map(Number);
        const size = { M: 2, L: 2, T: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, Z: 0, A: 7 }[kind];
        for (let i = 0; i < Math.max(1, n.length); i += size || 1) {
            const p = n.slice(i, i + size);
            if (p.length < size) return null;
            const [ox, oy] = letter === kind ? [0, 0] : [x, y];
            const at = kind === 'H' ? [p[0] + ox, y] : kind === 'V' ? [x, p[0] + oy] : kind === 'A' ? [p[5] + ox, p[6] + oy] : p.map((v, k) => v + (k % 2 ? oy : ox));
            const [ex, ey] = kind === 'Z' ? [sx, sy] : at.slice(-2);
            if (kind === 'M' && !i) { [x, y, sx, sy, last] = [ex, ey, ex, ey, 'M']; kin?.push('M'); continue; }
            const mirror = [2 * x - cx, 2 * y - cy];
            let c = [x + (ex - x) / 3, y + (ey - y) / 3, x + (ex - x) * 2 / 3, y + (ey - y) * 2 / 3];
            if (kind === 'C') c = at.slice(0, 4);
            if (kind === 'S') c = [...(/[CS]/.test(last) ? mirror : [x, y]), at[0], at[1]];
            [cx, cy] = c.slice(2);
            if (kind === 'Q' || kind === 'T') {
                [cx, cy] = kind === 'Q' ? at : /[QT]/.test(last) ? mirror : [x, y];
                c = [x + (cx - x) * 2 / 3, y + (cy - y) * 2 / 3, ex + (cx - ex) * 2 / 3, ey + (cy - ey) * 2 / 3];
            }
            if (kind === 'A') curves.push(...bow(x, y, p.map((v, k) => (k < 2 ? Math.abs(v) : v)), ex, ey));
            else if (kin || x !== ex || y !== ey || kind !== 'Z') curves.push([x, y, ...c, ex, ey]); // closing on the spot covers no distance
            kin?.push(kind + curves.length);
            [x, y, last] = [ex, ey, kind];
        }
    }
    return curves;
}
/**
 * 121 points, each the same distance further. getPointAtLength computes the length of the path anew for every question (up to 9 ms per path, 60 on an
 * old computer), so we measure ordinary paths ourselves.
 */
export function route(track) {
    const curves = curvesOf(track);
    if (!curves) return along(track, 120);
    const point = ([x0, y0, x1, y1, x2, y2, x3, y3], t) => {
        const [a, b, c, e] = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
        return { x: a * x0 + b * x1 + c * x2 + e * x3, y: a * y0 + b * y1 + c * y2 + e * y3 };
    };
    const marks = []; // [distance from the start, curve, place on it]
    let total = 0;
    for (const c of curves) {
        let before = point(c, 0);
        marks.push([total, c, 0]);
        for (let k = 1; k <= 64; k += 1) { const q = point(c, k / 64); total += Math.hypot(q.x - before.x, q.y - before.y); marks.push([total, c, k / 64]); before = q; }
    }
    if (!total) return along(track, 120);
    let i = 1;
    return Array.from({ length: 121 }, (_, k) => {
        const far = total * k / 120;
        while (i < marks.length - 1 && marks[i][0] < far) i += 1;
        const [a, b] = [marks[i - 1], marks[i]];
        return point(b[1], b[2] - (b[0] > a[0] ? (b[0] - far) / (b[0] - a[0]) / 64 : 0));
    });
}

/**
 * data-draw: in what order piece p should appear. A direction is just a name and a frame, while lines go in the piece's coordinates and only the
 * painter divides them into pixels.
 */
function plan(by, el, svg, matrix, p, pen) {
    if (/^(left|right|top|bottom|center|noise)$/.test(by)) return { by, box: [p.x, p.y, p.w, p.h] };
    const from = by ? find(svg, by) : el;
    const inner = p.frame ? invert(p.frame) : IDENTITY;
    const lines = [];
    let glow = 0;
    for (const s of from ? [from, ...from.querySelectorAll('*')] : []) {
        const css = pen.style(s);
        if (!by) glow = Math.max(glow, overhang({ stroke: 'none', filter: css.filter }, svg) * .7); // the glow at the end of a line fades gradually instead of breaking off at the stroke
        if (!(s instanceof SVGGeometryElement) || (!by && (css.display === 'none' || s.closest('defs, symbol, clipPath, mask, pattern, marker')))) continue;
        let curves = curvesOf(s);
        if (!curves) { // short straight lines between the points; anything further than a step is the next stroke of the pen
            const step = s.getTotalLength() / 230;
            curves = along(s, 240).map((b, i, list) => [list[i - 1] || b, b]).filter(([a, b], i) => i && Math.hypot(b.x - a.x, b.y - a.y) < step).map(([a, b]) => [a.x, a.y, a.x, a.y, b.x, b.y, b.x, b.y]);
        }
        const m = mul(inner, by ? place(s, svg) : mul(matrix, place(s, el)));
        curves = curves.map(c => c.map((v, i) => (i % 2 ? m[1] * c[i - 1] + m[3] * v + m[5] : m[0] * v + m[2] * c[i + 1] + m[4])));
        if (curves.length) lines.push({ curves, half: parseFloat(css.strokeWidth) / 2 * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), round: css.strokeLinecap === 'round' });
    }
    if (lines.length) return { by, lines, glow };
    hint(el, `data-draw="${by}" has nothing to follow: put it straight on a path, not on <use>, or give the #id of a path, left, right, top, bottom, center or noise`);
    return null;
}

/**
 * What the author wrote on a moving element; a mistake is an exception with a hint. For a child of data-each: box = its frame in the coordinates of
 * el, late = how many seconds later it lives.
 */
function settings(el, svg, rest, routes, { box, late = 0, part, parts } = {}) {
    const { dataset } = el;
    const kind = dataset.move.trim();
    const effect = EFFECTS.includes(kind);
    if (!custom[kind] && !(kind in KNOWS)) throw new Error(`unknown motion data-move="${kind}" (known: ${list([...Object.keys(KNOWS), ...Object.keys(custom)])})`);
    const bad = (name, want, value = dataset[name]) => { throw new Error(value === undefined ? `data-move="${kind}" needs data-${name}: ${want}` : `data-${name}="${value}": expected ${want}`); };
    const number = (name) => {
        const v = dataset[name];
        if (v !== undefined && !(v.trim() && Number.isFinite(Number(v)))) bad(name, 'a number');
        return v === undefined ? undefined : Number(v);
    };
    // The page's own motion gets every number from its data-*, whatever its name.
    const knows = custom[kind] ? Object.keys(dataset).filter(name => Number.isFinite(parseFloat(dataset[name])) && !Number.isNaN(Number(dataset[name]))) : `${KNOWS[kind]}${dataset.lead ? '' : ' every'} delay origin* when* move*${effect || RIGID.test(kind) ? '' : ' density'}${effect || /^(scroll|follow|frames)$/.test(kind) ? '' : ' each*'}${effect || /^(blink|follow|cue|scroll|burst)$/.test(kind) ? '' : ' lead*'}`.trim().split(' ');
    const names = knows.map(name => name.replace('*', ''));
    // Names with an extra hyphen and these few belong to other scripts on the page or to graphics programs.
    if (!custom[kind]) for (const name of Object.keys(dataset)) if (!names.includes(name) && !/[A-Z]|^(name|controller|action|testid)$/.test(name)) hint(el, `data-${name} means nothing with data-move="${kind}" (known: ${list(names)}; your own data needs a hyphen, e.g. data-my-${name})`);
    const p = { kind, every: 0, delay: 0 }; // first what everyone has: with fields in the same order the painter is faster
    for (const name of knows) if (!name.endsWith('*') && number(name) !== undefined) p[name] = number(name);
    Object.assign(p, { part, parts, el: custom[kind] && el, every: tame(number('every')) || PERIOD[kind] || 6, delay: (tame(number('delay')) || 0) + (kind === 'cue' || kind === 'burst' ? late : -late) });
    if (dataset.lead !== undefined && !custom[kind] === names.includes('lead')) { // for a motion of the page a plain number is its own data, as before 0.4.0
        const [, name, loop] = dataset.lead.match(/^\s*(\S+)(\s+loop)?\s*$/) || bad('lead', 'the name of a number, optionally followed by loop');
        Object.assign(p, { lead: name, ends: !loop, every: 1 }); // a period is 1, so data-delay and data-each count in the number too
    }
    if (kind === 'blink') p.seed ??= tame(number('delay')) || 0; // shared by the children of data-each: they blink alike, only later
    const numbers = (name, n) => { const v = dataset[name].trim().split(/[ ,]+/).map(Number); return v.length === n && v.every(Number.isFinite) ? v : bad(name, `${n} numbers separated by spaces`); };
    const one = (name, ...words) => (!dataset[name] || words.includes(dataset[name]) ? dataset[name] : bad(name, list(words)));
    /** The element an attribute points to. */
    const aim = (name, want, fits = Boolean, ref = dataset[name]) => { const t = find(svg, ref); return t && fits(t) ? t : bad(name, `the #id of ${want} on this page`, ref); };
    const symbol = (name, ref) => aim(name, 'a <symbol> with a viewBox', t => t.viewBox?.baseVal?.width, ref);
    if (kind === 'particles' || kind === 'burst') p.count = Math.min(p.count || 16, 200);
    if (dataset.each !== undefined && (custom[kind] || names.includes('each'))) {
        const [step, ...how] = dataset.each.trim().split(/\s+/);
        if (!step || !Number.isFinite(Number(step)) || how.some(word => word !== 'random' && word !== 'words')) bad('each', 'a number of seconds, optionally followed by random and words');
        p.each = { step: tame(step), random: how.includes('random'), words: how.includes('words') };
    }
    if (dataset.draw !== undefined && (custom[kind] || names.includes('draw'))) p.draw = dataset.draw.trim();
    if (names.includes('keys') && !custom[kind] && (kind !== 'path' || dataset.keys !== undefined || p.lead)) {
        // What a number leads goes straight where the number is, unless the author gives a curve; and at the ends of a path it does not fade.
        p.keys = keyframes(dataset.keys || (p.draw !== undefined || (p.lead && kind === 'path') ? '0; 100' : ''), p.lead ? 'linear' : 'ease');
        p.forms = forge?.forms(el, svg, p.keys);
        const draw = p.draw !== undefined && !p.forms; // they do not go together, see dye() in shape.js
        const shown = p.keys.some(k => 'draw' in k || 'wipe' in k);
        if (shown && !draw) hint(el, 'data-keys: draw and wipe work only with data-draw');
        // With reduced motion nothing waits for scrolling or for its turn in the loop: everything is visible at once.
        if (draw && reduced.matches && kind !== 'cue' && !p.lead) for (const k of p.keys) { delete k.draw; delete k.wipe; }
        else if (draw && !shown) { if (p.keys.at(-1).at < 1) p.keys.push({ ...p.keys.at(-1), at: 1 }); for (const k of p.keys) k.draw = 100 * k.at; }
        if (kind === 'path') for (const k of p.keys) k.far ??= k.at; // a missing at: as much of the way as of the time
        else if (p.keys.some(k => 'far' in k)) throw new Error('data-keys: at: is a place on a path, for data-move="path"');
    }
    if (kind === 'cue' || kind === 'burst') p.cue = dataset.cue?.trim() || bad('cue', 'the name of a signal, e.g. view', dataset.cue);
    p.pin = one('pin', 'left', 'right', 'top', 'bottom', 'none') || (kind === 'wave' ? 'left' : '');
    box ||= framed(el);
    p.axis = one('axis', 'x', 'y');
    if (kind === 'wave') { const [x0, y0, x1, y1] = spread(box, rest); p.box = [x0, y0, x1 - x0, y1 - y0]; }
    if (effect) {
        p.colors = (dataset.colors || '').split(/\s+/).filter(Boolean).map(rgb);
        p.shapes = (dataset.shapes || 'sphere').split(/\s+/).filter(Boolean);
        if (names.includes('shapes')) for (const s of p.shapes) if (s[0] === '#') symbol('shapes', s); else if (!/^(sphere|galaxy|ring|wave)$/.test(s)) bad('shapes', 'sphere, galaxy, ring, wave or #symbol', s);
        if (names.includes('map')) symbol('map');
        if (dataset.bump && names.includes('bump')) symbol('bump');
        if (dataset.around) { const ball = aim('around', 'an element'); p.around = framed(ball, place(ball, svg)); }
        if (dataset.sun) p.sun = numbers('sun', 3);
        if (kind === 'snowflake') p.crystal = one('kind', 'dendrite', 'star', 'fern', 'needles');
        p.zone = spread(box, rest);
        if (kind === 'swarm') p.spare = Math.min(p.zone[2] - p.zone[0], p.zone[3] - p.zone[1]) * .3; // it flies out beyond its shape
        Object.assign(p, readers[kind]?.(el, p));
    }
    if (dataset.behind) aim('behind', 'an element');
    p.origin = dataset.origin ? numbers('origin', 2) : [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    if (kind === 'path') {
        const track = aim('along', 'a path', t => t.getTotalLength);
        const m = mul(invert(rest), place(track, svg));
        p.turn = 'turn' in dataset;
        p.idle = p.rest || 0;
        // Children of data-each travel along the same path, and its points take hundreds of calculations per curve.
        if (!routes.has(track)) routes.set(track, route(track));
        p.points = routes.get(track).flatMap(({ x, y }) => [m[0] * x + m[2] * y + m[4] - p.origin[0], m[1] * x + m[3] * y + m[5] - p.origin[1]]);
    }
    return p;
}

/** A picture under an ancestor with visibility: hidden (a drawer, a dialog) is copied as if it were visible. */
const visibly = (svg, work) => (getComputedStyle(svg).visibility === 'visible' ? work() : posed(svg, { visibility: 'visible' }, work));

/**
 * Text cut into letters (or words), each where the browser put it: with kerning and spacing. The SVG itself does not change, so screen readers and
 * translators still have the whole text. Returns [{ box, over, draw }], or null when it cannot.
 */
function letters(text, words, pen) {
    const graphemes = window.Intl?.Segmenter && new Intl.Segmenter(); // only here, because the first one takes 2–4 ms
    const all = []; // [character, the element it stands in]
    const gather = (el) => {
        for (const n of el.childNodes) {
            if (n.nodeType === Node.TEXT_NODE) for (const c of graphemes?.segment(n.data) || n.data) all.push([c.segment || c, el]);
            else if (n.nodeType === Node.ELEMENT_NODE && !ASIDE.has(n.localName) && pen.style(n).display !== 'none') gather(n);
        }
    };
    gather(text);
    if (!text.getNumberOfChars()) return [];
    const gap = i => !all[i] || /^[^\S\u00a0]+$/.test(all[i][0]);
    const tidy = all.filter((_, i) => !gap(i) || !gap(i - 1)); // spaces collapsed the way the browser does it
    if (!tidy.at(-1)?.[0].trim()) tidy.pop();
    const top = text.getExtentOfChar(0).y;
    // A ligature cannot be cut into letters, and every browser counts dominant-baseline differently: we measure without them.
    return posed(text, { 'dominant-baseline': 'auto', ...(!words && { 'font-variant-ligatures': 'none' }) }, () => {
        const line = [tidy, all].find(row => row.reduce((n, [c]) => n + c.length, 0) === text.getNumberOfChars());
        const { direction, writingMode } = pen.style(text);
        if (!line || direction === 'rtl' || !writingMode.startsWith('h') || /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.test(text.textContent) || text.querySelector('textPath') || [text, ...text.querySelectorAll('*')].some(e => e.lengthAdjust?.baseVal === 2)) {
            hint(text, 'this text cannot be split and moves as a whole: that needs horizontal left-to-right writing, without textPath, lengthAdjust or a text-transform that changes the number of letters');
            return null;
        }
        const drop = top - text.getExtentOfChar(0).y;
        const signs = [];
        let [i, open, end] = [0, null, 0];
        for (const [c, owner] of line) {
            const { x, y } = text.getStartPositionOfChar(i);
            const [cell, spin, before] = [text.getExtentOfChar(i), text.getRotationOfChar(i), end];
            end = text.getEndPositionOfChar(i).x;
            i += c.length;
            if (!c.trim()) { open = null; continue; }
            const lag = spin ? 0 : cell.width - end + x; // WebKit subtracts the kerning only after the letter that has already moved by it
            // How far the ink reaches beyond the character's box: scripts and italics reach well over their neighbours, and kerning narrows the box
            // itself.
            const css = pen.style(owner);
            paper.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
            const ink = paper.measureText(c);
            const last = words && open?.marks.at(-1);
            if (!words || !open) signs.push(open = { box: EMPTY, over: 0, marks: [] });
            if (last && last.owner === owner && !spin && Math.abs(before - x) < .02) last.c += c; // a word in one run, unless the author spaced out its characters
            else open.marks.push({ c, owner, at: { x: x - lag, y: y + drop, rotate: spin } });
            open.box = join(open.box, [cell.x - lag, cell.y + drop, cell.x - lag + cell.width, cell.y + cell.height + drop]);
            open.over = Math.max(open.over, css.fontStyle === 'normal' ? 0 : parseFloat(css.fontSize) / 4, ink.actualBoundingBoxLeft, ink.actualBoundingBoxRight - cell.width, ink.actualBoundingBoxAscent - ink.fontBoundingBoxAscent, ink.actualBoundingBoxDescent - ink.fontBoundingBoxDescent);
        }
        const loose = (c) => { for (const name of ['x', 'y', 'dx', 'dy', 'rotate', 'textLength']) c.removeAttribute(name); c.style.textAnchor = 'start'; c.style.dominantBaseline = 'auto'; c.style.baselineShift = '0'; return c; };
        /** The characters stand at given positions, so the author's alignment and spacing no longer apply to them. */
        const write = (list, shown, under, refs, skip) => loose(pen.shell(text, list.flatMap(sign => sign.marks.map(({ c, owner, at }) => {
            let t = document.createElementNS(NS, 'tspan');
            for (const [name, value] of Object.entries(at)) t.setAttribute(name, value);
            if (sign !== shown) t.style.visibility = 'hidden';
            t.textContent = c;
            for (let e = owner; e !== text; e = e.parentElement) t = loose(pen.shell(e, [t], pen.inherited(e.parentElement), refs));
            return t;
        })), under, refs, skip));
        // A gradient and a filter are computed from the frame of the whole text, so all characters are in it, only the others are invisible.
        for (const sign of signs) sign.draw = (...how) => { const c = write([sign], sign, ...how); return how[1].size ? write(signs, sign, ...how) : c; };
        return signs;
    });
}

/**
 * Whether the motion rotates or enlarges the picture for longer. A motion on a cue lasts a moment, so what counts is how it leaves things: after a
 * full turn it stands straight.
 */
const bends = ({ kind, turn, keys }) => {
    const bent = k => (kind === 'cue' ? k.turn % 360 : k.turn) || [k.s, k.sx, k.sy].some(v => Math.abs(v) > 1);
    return /^(sway|spin|pulse|orbit)$/.test(kind) || (turn && /^(path|follow)$/.test(kind)) || (kind === 'cue' ? keys?.slice(-1) : keys)?.some(bent);
};
const STALE = {}; // the page changed or hid the picture while it was being cut: pieces from before and after do not fit together, and a hidden one has no frames
async function dissect(svg, effects, pen) {
    answers.clear();
    const pieces = [];
    const nodes = [];
    nodes.paths = new Map();
    const panes = [];
    const shells = new Map(); // an ancestor of pieces -> [its empty copy, what it refers to]: many pieces carry it, and we copy it once
    const anchors = new Map([...svg.querySelectorAll('[data-behind]')].map(el => [find(svg, el.dataset.behind), -1]));
    // Without the pixel painter an element with an effect is a plain, still picture.
    const within = (el) => el.localName === 'tspan' || el.localName === 'textPath'; // part of a text does not move on its own
    const moves = (el) => el.hasAttribute('data-move') && !within(el) && (effects || !EFFECTS.includes(el.dataset.move.trim()));
    const special = (el) => moves(el) || anchors.has(el) || (el.hasAttribute('data-when') && !within(el));
    for (const el of svg.querySelectorAll('tspan[data-move], textPath[data-move]')) hint(el, 'part of a text does not move on its own: put data-move and data-each on <text>, or make that part a separate <text>');
    for (const el of svg.querySelectorAll('[data-draw]:not([data-move])')) hint(el, 'data-draw needs data-move="cue", "scroll" or "keys" on the same element');
    for (const el of svg.querySelectorAll('[data-density]:not([data-move])')) hint(el, 'data-density needs data-move on the same element');
    for (const el of svg.querySelectorAll('[style*="display"]:not([data-move], [data-when])')) if (el.style.display === 'none' && el.querySelector('[data-move]')) hint(el, 'display: none on a group hides the motion inside it: put it on the moving elements');
    for (const el of svg.querySelectorAll('use')) {
        const from = el.closest('defs, symbol') ? null : find(svg, el.getAttribute('href') || el.getAttributeNS(XLINK, 'href'));
        if (from?.matches('[data-move]') || from?.querySelector('[data-move]')) hint(el, 'motion inside <use> does not work: keep only the shape in <defs> and put data-move on <use>');
    }
    /** The motion of an element, or null when the author made a mistake: then the element stands still and the rest of the scene goes on. */
    const routes = new Map();
    const motion = (el, at, kid) => { try { return settings(el, svg, at, routes, kid); } catch (error) { hint(el, error.message); return null; } };
    const enlist = (set, el, at, parent) => {
        nodes.push({ ...set, density: set.density || nodes[parent]?.density, rest: at, back: invert(at), parent });
        if (el.dataset.behind) nodes.at(-1).behind = find(svg, el.dataset.behind);
        return nodes.length - 1;
    };
    // A clipPath, gradient or filter written straight into the SVG, outside <defs>, draws nothing by itself.
    const drawn = (el) => el.getBBox && !el.matches('defs, symbol, clipPath') && pen.style(el).display !== 'none';
    const mixing = (el) => { const v = within(el) ? '' : pen.style(el).mixBlendMode; return v === 'normal' ? '' : v; };
    const holds = new Set(); // elements that contain something like this, or light: the light has to be a separate piece too
    for (const el of [...svg.querySelectorAll(':not(defs *, symbol *)'), ...anchors.keys()]) if (el && (special(el) || mixing(el))) for (let e = el.parentElement; e && e !== svg && !holds.has(e); e = e.parentElement) holds.add(e);
    // A rotation inside a flattened group (the disc of a galaxy, a coin): the bitmap is made before the flattening, because turning an already
    // flattened one would stretch blurred pixels. frame: from the coordinates of the bitmap to those of the picture.
    const texture = (node, side) => {
        let turns = false;
        for (let i = node; i >= 0; i = nodes[i].parent) {
            if (RIGID.test(nodes[i].kind)) return null;
            turns ||= nodes[i].kind === 'spin' || (nodes[i].kind === 'path' && nodes[i].turn);
        }
        if (node < 0) return null;
        const { rest, density = 1 } = nodes[node];
        const [a, b, c, d, e, f] = rest;
        const [long, short] = stretch(rest);
        const flat = short > 0 && (side === 'stroke' ? long / short > 1.01 : turns && long / short > 1.2); // the pen that outlines a changing shape is round
        if (!flat && density === 1) return null;
        const k = density * long;
        return flat ? [a / k, b / k, c / k, d / k, e, f] : [1 / density, 0, 0, 1 / density, 0, 0];
    };
    /** Whether the bitmap of a piece rotates or grows, and the author has not given its density. */
    const softens = (node) => {
        const line = [];
        for (let i = node; i >= 0; i = nodes[i].parent) line.push(nodes[i]);
        return line.some(bends) && !line.some(n => n.density || RIGID.test(n.kind));
    };

    /**
     * A window: the clip, mask and opacity of a group in which something moves. It stays in place and the group is seen through it. bare: an element
     * with nothing but an effect, so its opacity is only its look without JS. white: a frame, when the window's shape depends on it (percentages,
     * objectBoundingBox).
     */
    const pane = (el, m, node, up, bare = false) => {
        const css = pen.style(el);
        const mask = css.getPropertyValue('mask');
        const alpha = bare ? 1 : Number(css.opacity);
        const inner = el.localName === 'svg' && css.overflow !== 'visible';
        const cut = css.clipPath !== 'none';
        const soft = /url|gradient/.test(mask);
        let shaped = inner || cut || soft;
        if (shaped) for (let i = node; i >= 0; i = nodes[i].parent) if (!nodes[i].when) {
            if (!nodes[node].forms) hint(el, 'clip-path and mask on a moving element travel with each of its parts: put them on a group that stands still');
            shaped = false;
            break;
        }
        if (!shaped && alpha === 1) return up;
        const own = inner || (cut && named(svg, css.clipPath)?.clipPathUnits.baseVal !== 1) || (soft && named(svg, mask)?.maskContentUnits.baseVal === 2);
        const white = shaped && own && framed(el);
        const box = shaped ? overlap(hole(svg, m, css, white && bbox(el), pen), inner ? spread(white, m) : WIDE) : WIDE;
        const made = { el, m, up, alpha, shaped, white, box, span: EMPTY, soft: soft || !shaped || alpha < 1, skip: shaped ? FRAME : ['opacity'] };
        panes.push(made);
        return made;
    };
    // chain: the ancestors of the piece, because they carry colours, opacity and transforms; sign: only this letter or word of the text; side: only the
    // fill or the stroke of an element that changes its shape, as paint, see dye() in shape.js
    const cut = (els, chain, matrix, node, flip, through, sign, side) => {
        const frame = texture(node, side);
        const unframe = frame && invert(frame);
        if (frame) matrix = mul(unframe, matrix);
        let box = EMPTY;
        let pad = 1;
        const refs = new Set();
        const under = chain.length ? pen.inherited(chain.at(-1)) : pen.top;
        for (const el of els) {
            const b = bbox(el);
            if (!b.width && !b.height && !side) continue; // a shape may grow from a point
            const own = attrMatrix(el);
            const m = own ? mul(matrix, own) : matrix;
            if (side) sign = forge.dye(el, side, m, node, nodes[node], chain, pen);
            box = join(box, overlap(side ? sign.box : sign ? spread(sign.box, m) : framed(el, m, b), hole(svg, m, pen.style(el), b, pen)));
            if (side) continue;
            const zoom = Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]));
            for (const e of [el, ...el.querySelectorAll('*')]) pad = Math.max(pad, (overhang(pen.style(e), svg, e) + (sign?.over || 0)) * zoom + 1);
        }
        if (box[2] < box[0] || box[3] < box[1]) return; // empty, or entirely outside its clip-path
        pad += chain.reduce((sum, el) => sum + (pen.style(el).filter === 'none' ? 0 : overhang(pen.style(el), svg)), 0);
        const area = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad];
        const bare = []; // copies of the elements that are windows, without the window's properties
        /** A copy of the element that contains the piece; whatever its window took over stays in the window. */
        const wrap = (el, make) => { const o = panes.find(q => q.el === el); const c = make(o?.skip); if (o) bare.push([o, c]); return [c]; };
        let content = sign ? wrap(els[0], skip => sign.draw(under, refs, skip, area)) : els.map(el => pen.copy(el, under, refs));
        for (let i = chain.length - 1; i >= 0; i -= 1) content = wrap(chain[i], (skip) => {
            const el = chain[i];
            if (!shells.has(el)) { const own = new Set(); shells.set(el, [pen.shell(el, [], i ? pen.inherited(chain[i - 1]) : pen.top, own, skip), own]); }
            const [shell, own] = shells.get(el);
            const c = shell.cloneNode();
            if (side) c.style.filter = 'none';
            c.append(...content);
            for (const id of own) refs.add(id);
            return c;
        });
        const blend = [...chain, els.at(-1)].map(mixing).findLast(Boolean);
        if (frame) {
            const g = document.createElementNS(NS, 'g');
            g.setAttribute('transform', `matrix(${unframe.join(' ')})`);
            g.append(...content);
            content = [g];
        }
        const piece = { el: els[0], content, refs, node, flip, frame, soft: !frame && !side && softens(node), pane: through, bare, blend, anchor: -1, x: area[0], y: area[1], w: area[2] - area[0], h: area[3] - area[1], morph: sign?.morph };
        pieces.push(piece);
        return piece;
    };
    /** A speck, and whatever data-draw reveals, is one bitmap: nothing inside moves on its own. */
    const solid = (el, { kind, draw }) => {
        const whole = draw !== undefined ? 'data-draw' : /^(particles|burst)$/.test(kind) && `data-move="${kind}"`;
        if (whole && holds.has(el)) hint(el, `motion and mix-blend-mode inside ${whole} do not work: put them on this element`);
        return whole;
    };
    /** Piece p of el appears bit by bit if one of the motions from..to has data-draw. */
    const reveal = (p, el, at, to, from = to) => {
        if (masked) return; // revealing reads pixels, so here everything is visible at once
        while (to >= from && nodes[to]?.draw === undefined) to -= 1;
        if (p && to >= from) p.draw = plan(nodes[to].draw, el, svg, at, p, pen);
        if (p?.draw) p.draw.node = to;
    };
    /**
     * data-each: the same motion separately for every child or letter (when the only child is another such group, its children get both); frames: the
     * children are the frames.
     */
    function* team(set, el, chain, matrix, at, node, flip, through, late) {
        const line = [[el, at, set]];
        for (let last = el; ;) {
            const kids = [...last.children].filter(drawn);
            const [kid, m] = [kids[0], line.at(-1)[1]];
            if (kids.length !== 1 || !moves(kid) || kid.dataset.when) break;
            const own = attrMatrix(kid);
            const inner = [kid, own ? mul(m, own) : m];
            inner.push(motion(...inner));
            if (!inner[2]?.each) break;
            line.push(inner);
            last = kid;
        }
        const [last, base, { each }] = line.at(-1);
        const text = last.localName === 'text';
        const kids = text ? letters(last, each?.words, pen) || [null] : [...last.children].filter(drawn);
        const mixed = line.some(([, , s]) => s.each?.random) && kids.map((_, i) => i).sort((a, b) => hash(a, kids.length) - hash(b, kids.length));
        const after = ({ each: how }, i) => (how ? late + how.step * (how.random ? mixed[i] : i) : late);
        const groups = [...chain, ...line.map(([g]) => g)];
        const whole = line.filter(([, , s]) => solid(last, s)).length; // the next group in the row works; only something in the last one will not move on its own
        for (const [g, m] of line) if (g !== last || kids[0]) through = pane(g, m, node, through); // the children move and the group stands still, so its clip is a window
        for (const [i, kid] of kids.entries()) {
            yield;
            const box = text ? kid?.box : framed(kid, attrMatrix(kid) || IDENTITY);
            let [n, f] = [node, flip];
            for (const [g, m, s] of line) {
                n = enlist(motion(g, m, { box: box && spread(box, mul(invert(m), base)), late: after(s, i), part: i, parts: kids.length }), g, m, n);
                if (g.dataset.behind) f = n;
            }
            const first = n - line.length + 1;
            if (text) reveal(cut([last], groups.slice(0, -1), line.at(-2)?.[1] || matrix, n, f, through, kid), last, base, n, first);
            else if (whole) reveal(cut([kid], groups, base, n, f, through), kid, mul(base, attrMatrix(kid) || IDENTITY), n, first);
            else yield* walk([kid], groups, base, n, f, through, after(set, i));
        }
    }
    // late: how many seconds later than the rest this child of data-each lives, with everything inside it
    function* walk(list, chain, matrix, node, flip, through, late = 0) {
        let run = [];
        const flush = () => { if (run.length) cut(run, chain, matrix, node, flip, through); run = []; };
        for (const el of list) {
            yield;
            if (!drawn(el)) continue;
            if (!special(el) && !holds.has(el) && !mixing(el)) { run.push(el); continue; }
            flush();
            if (anchors.has(el)) anchors.set(el, pieces.length);
            const own = attrMatrix(el);
            const at = own ? mul(matrix, own) : matrix;
            let [n, f] = [node, flip];
            if (el.hasAttribute('data-when')) {
                nodes.push({ kind: 'when', when: el.dataset.when.split(/\s+/), every: 1, delay: 0, density: nodes[n]?.density, origin: [0, 0], rest: IDENTITY, back: IDENTITY, parent: n });
                n = nodes.length - 1;
            }
            const set = moves(el) && motion(el, at, { late });
            if (set && EFFECTS.includes(set.kind)) {
                const { kind, zone, ...rest } = set;
                pieces.push({ ...rest, el, fx: kind, map: el.dataset.map, bump: el.dataset.bump, zone, node: n, flip, pane: pane(el, at, n, through, true), anchor: -1, wave: -1 });
                continue;
            }
            if (set?.each || set?.kind === 'frames') { yield* team(set, el, chain, matrix, at, n, f, through, late); continue; }
            if (set) { n = enlist(set, el, at, n); if (el.dataset.behind) f = n; }
            if (holds.has(el) && !(set && solid(el, set))) yield* walk(el.children, [...chain, el], at, n, f, pane(el, at, n, through), late);
            else if (set?.forms) {
                const sides = forge.sides(pen.style(el));
                const glass = sides[1] ? pane(el, at, n, through) : through; // the fill and the stroke fade as one
                for (const side of sides) cut([el], chain, matrix, n, f, glass, null, side);
            }
            else reveal(cut([el], chain, matrix, n, f, through), el, at, set ? n : -1);
        }
        flush();
    }
    // Hidden states (display: none or visibility: hidden in the page's CSS) are visible while the picture is being cut: the browser measures only
    // visible things. The same goes for things seen only in motion (sparks, a shock wave): style="display:none" written on an element with data-move
    // or on what a speck is made of. For every break they go back, because the browser may show a frame then.
    const steps = walk(svg.children, [], IDENTITY, -1, -1, null);
    for (let done = false; !done; await pen.pause()) {
        const states = [...svg.querySelectorAll('[data-when], [data-move][style*="display"], [data-move="particles"] > [style*="display"], [data-move="burst"] > [style*="display"], [data-move="frames"] > *')].map(el => [el, el.getAttribute('style'), el.dataset.when && getComputedStyle(el).opacity === '0']);
        for (const [el, , faded] of states) for (const [name, value] of [['display', 'inline'], ['visibility', 'visible'], ...(faded ? [['opacity', '1']] : [])]) el.style.setProperty(name, value, 'important');
        try { visibly(svg, () => { if (!svg.getClientRects().length) throw STALE; do ({ done } = steps.next()); while (!done && !pen.tired()); }); } finally { for (const [el, style] of states) restyle(el, style); }
    }
    // The nearest motion bends the piece if it is a wave. A motion that lies on a wave itself rides it rigidly (ride); one that changes only the
    // opacity waves along with it.
    const fades = n => n.when || (n.keys && n.draw === undefined && n.keys.every(k => Object.keys(k).every(name => /^(at|ease|own|alpha)$/.test(name))));
    const nearest = (i) => { while (i >= 0 && fades(nodes[i])) i = nodes[i].parent; return i >= 0 && nodes[i].kind === 'wave' ? i : -1; };
    for (const p of pieces) if (!p.fx) p.wave = nearest(p.node);
    for (const n of nodes) n.ride = fades(n) ? -1 : nearest(n.parent);
    // The anchor of an orbit has to reach the painter too, though it may stand still itself.
    let first = pieces.length;
    for (const p of pieces) if (p.flip >= 0) {
        p.anchor = anchors.get(nodes[p.flip].behind);
        if (p.anchor >= 0) first = Math.min(first, p.anchor);
    }
    for (const n of nodes) delete n.behind;
    const gust = tame(svg.dataset.gust);
    const { x: left, width: wide } = svg.viewBox.baseVal;
    if (gust) for (const n of nodes) if (/^(sway|wave)$/.test(n.kind) && !custom[n.kind] && !n.lead) Object.assign(n, { gust, far: Math.max(0, Math.min(1, ((n.box ? n.box[0] + n.box[2] / 2 : n.rest[0] * n.origin[0] + n.rest[2] * n.origin[1] + n.rest[4]) - left) / wide)) });
    // Whatever lies under the first motion never changes. A background in a window with a sharp edge can be drawn into it straight away, but behind a
    // mask or in a translucent group it has to blend together with the group.
    for (const o of panes) if (!o.shaped && apart(pieces.filter(p => views(p).includes(o)), nodes)) o.gone = true;
    let still = pieces.findIndex((p, i) => i === first || p.node >= 0 || p.fx || views(p).some(o => o.soft));
    if (still < 0) still = pieces.length;
    const calm = still;
    if (!effects && pieces.some((p, i) => i >= calm && p.blend)) still = 0; // on a plain canvas light is added only to what is already there
    pieces.forEach((p, i) => {
        for (const [o, c] of p.bare || []) if (i < still || o.gone) pen.dress(o.el, c, o.skip, p.refs);
        if (i >= calm && p.blend && !['plus-lighter', 'screen', 'multiply'].includes(p.blend)) { hint(p.el, `mix-blend-mode: ${p.blend} does not work above motion (known: plus-lighter, screen, multiply)`); p.blend = ''; }
        delete p.bare;
    });
    return { background: pieces.slice(0, still), pieces: pieces.slice(still).map(p => ({ ...p, anchor: p.anchor < 0 ? -1 : p.anchor - still })), nodes, panes };
}

/** The windows a piece is seen through, starting from the narrowest. */
const views = (p) => { const list = []; for (let o = p.pane; o; o = o.up) if (!o.gone) list.push(o); return list; };
/** The opacity of a group whose parts never meet is the opacity of each part on its own: a window would change nothing, and it costs. */
const apart = (list, nodes) => {
    if (list.some(p => p.fx)) return false;
    const boxes = list.map(p => reach(p, nodes));
    return boxes.every((a, i) => boxes.slice(i + 1).every((b) => { const [x0, y0, x1, y1] = overlap(a, b); return x0 >= x1 || y0 >= y1; }));
};

// The reach of a motion is the set of poses at which the element is furthest: stages from the outermost to the innermost, and in each of them first
// the separate places, then the samples of consecutive arcs.
const ALL = Array.from({ length: 97 }, (_, k) => k / 96);
/** A page's motion that takes a second argument watches the cursor, and one with a third follows scrolling. */
const gazing = (move) => move?.length > 1;
const steered = (move) => move?.length > 2;
// The cursor in the middle, on the edges and in the corners.
const GAZE = Array.from({ length: 25 }, (_, k) => [k % 5 / 2 - 1, (k - k % 5) / 10 - 1]);
/**
 * Keyframes. What counts is the path, not the time: values that share a curve travel together along a straight line, so the ends of the stretch are
 * enough (back overshoots the target by a tenth), and with different curves every end is paired with every other; the same goes for s next to sx and
 * sy, because they multiply. Only a rotation follows an arc: its samples are 6 degrees apart, and on them the element is larger by as much as the arc
 * sticks out beyond the chord. When the scale changes together with the rotation, the arc bends both ways and there are more samples.
 */
const steps = (keys, only = ['x', 'y', 'turn', 'sx', 'sy', 's']) => {
    const runs = [[]];
    keys.forEach((a, i) => {
        const b = keys[i + 1] || a;
        const [from, by, sets] = [{ ...REST, big: 1 }, {}, {}];
        for (const name of only) {
            const ease = a.own?.[name] || a.ease;
            from[name] = a[name] ?? REST[name];
            const way = ((b[name] ?? REST[name]) - from[name]) * (ease === 'step' || b.at <= a.at ? 0 : ease === 'back' ? 1.1 : 1);
            // More than two turns is simply the whole circle.
            const wheel = name === 'turn' && Math.abs(way) > 720;
            by[name] = wheel ? 360 : way;
            if (way) (sets[wheel || (name === 's' && (by.sx || by.sy)) ? name : ease] ||= []).push(name);
        }
        let spots = [from];
        for (const names of Object.values(sets).sort((p, q) => p.includes('turn') - q.includes('turn'))) {
            const at = (q, v, big = 1) => { const p = { ...q, big }; for (const name of names) p[name] += by[name] * v; return p; };
            const scales = names.filter(name => name[0] === 's');
            const arc = names.includes('turn') && Math.abs(by.turn) / 6;
            const n = Math.ceil(arc + 9 * Math.sqrt(arc * Math.max(0, ...scales.map(name => Math.abs(by[name])))));
            for (const q of spots) for (const big of [1.002, .998].slice(0, n && scales.length + 1)) runs.push(Array.from({ length: n + 1 }, (_, k) => at(q, k / n, big)));
            // The ends, and the place where the scale passes through zero, see prune().
            const ends = [0, 1, ...scales.map(name => -from[name] / by[name]).filter(v => v > 0 && v < 1)];
            spots = spots.flatMap(q => ends.map(v => at(q, v)));
        }
        runs[0].push(...spots);
    });
    for (const p of runs.flat()) for (const name of ['sx', 'sy']) p[name] *= p.s * p.big;
    return runs;
};
/**
 * Places on a path: the ends of the stretches of the flight's timetable, and the corners the element passes, from both sides, because the nose
 * reaches further there than before or after them. Each one once, even if the element comes back.
 */
const legs = (n) => {
    const at = lane(n);
    const all = n.points.length / 2 - 1;
    let way = 1;
    const list = [];
    const parts = (n.keys || [{ far: 0 }, { far: 1 }]).map((a, i, keys) => {
        const by = (keys[i + 1] || a).far - a.far;
        const ease = a.own?.far || a.ease;
        const to = a.far + by * (ease === 'step' ? 0 : ease === 'back' ? 1.1 : 1);
        way = Math.sign(by) || way;
        list.push(at(a.far, way), at(to, way));
        return [Math.min(a.far, to), Math.max(a.far, to), way];
    });
    // A corner often falls exactly at the end of a stretch (at:50), and 60/120 and the computed 0.5 differ in the last digit.
    for (let i = 0; i < all; i += 1) for (const to of [1, -1]) if (parts.some(([lo, hi, d]) => d === to && lo < i / all + 1e-9 && i / all - 1e-9 < hi)) list.push(at(i / all - 1e-9, to), at(i / all + 1e-9, to));
    return [list];
};
// Between which moments of the period the whole path lies. A new motion that is not listed here has to go one way only.
const SPAN = { float: [0, .5], pulse: [0, .5], sway: [-.25, .25] };
const poses = (n) => {
    const { kind, keys, every } = n;
    // With a negative data-delay the motion begins before its own zero.
    const since = Math.max(1e-9 - 1, Math.min(0, n.delay / every));
    if (custom[kind]) {
        const move = custom[kind](n);
        // With the cursor away from the middle, and with scrolling: every fourth moment.
        const some = (list, x, y) => (x || y ? list.filter((_, i) => i % 4 < 1) : list);
        const both = steered(move) ? some(ALL, 1) : [0];
        return [[(gazing(move) ? GAZE : [[0, 0]]).flatMap(([x, y]) => some(both, x, y).flatMap(to => some(steered(move) ? both : ALL, x, y).map(k => move(every * (since + (1 - since) * k), { x, y }, to))))]];
    }
    if (kind === 'path') return keys ? [steps(keys, ['x', 'y']), legs(n), steps(keys, ['turn', 'sx', 'sy', 's'])] : [legs(n)];
    if (keys) return [steps(keys)];
    if (kind === 'blink') return [[[{}, { sy: 1 - (n.by ?? .9) }]]]; // the eye open and closed: the moment of the blink is different every time
    // The strongest gust.
    const move = MOVES[kind]({ ...n, force: n.gust ? GUST : 1 });
    if (kind === 'orbit') return [[[], ALL.map(k => move(every * k))]];
    // The others go along a straight line or turn one way, and those that follow the cursor also move vertically on their own.
    const [a, b] = (SPAN[kind] || [since, 1 - 1e-9]).map((k, i) => move(every * k, { x: 2 * i - 1, y: 2 * i - 1 }));
    return [steps([{ ...a, at: 0, ease: 'linear', own: { y: 'ease' } }, { ...b, at: 1 }])];
};
// A motion -> the matrices of its poses: all the pieces it carries ask for the same ones, and in the next build the motions are new.
const path = (n, { paths }) => paths.get(n) || paths.set(n, poses(n).map(runs => runs.map(run => run.map(p => local(n, p))))).get(n);
const spot = ({ rest: m, origin: [x, y] }) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; // the pivot in the coordinates of the picture
// The area a piece can move over: the canvas is only as large as it has to be.
function reach(piece, nodes) {
    let box = piece.fx ? piece.zone : spread(edges(piece), piece.frame || IDENTITY);
    if (piece.spare) box = box.map((v, i) => (i < 2 ? v - piece.spare : v + piece.spare));
    if (piece.fx === 'water') box = [box[0], box[1] - (box[3] - box[1]) * (piece.squash || 1) - 60, box[2], box[3]]; // what it reflects has to be on the canvas
    // An effect goes where its group carries its middle and may grow with it, but it does not turn, and some do not go at all: aurora, fog, mesh, water.
    const [around, x, y] = [box, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    let size = 1;
    if (piece.fx) box = [x, y, x, y];
    for (let i = piece.node, rider = null; i >= 0; i = nodes[i].parent) {
        const n = nodes[i];
        if (n.when) continue;
        const below = rider;
        rider = n;
        if (n.kind === 'burst') {
            // Sparks and particles fly in the coordinates of the whole picture, also inside a rotated or scaled-down group. With a negative `by` they
            // return to the centre from afar.
            const { from = 0, by = 160 } = n;
            const far = Math.max(Math.abs(from), Math.abs(from + by)) + 4 * Math.max(piece.w, piece.h);
            box = [[-far, 0], [far, 0], [0, -far], [0, far]].reduce((sum, [x, y]) => join(sum, spread(box, [1, 0, 0, 1, x, y])), EMPTY);
            continue;
        }
        if (n.kind === 'particles') {
            const { by = 160, spread: side = 240, angle = 0 } = n;
            const r = angle * Math.PI / 180;
            const s = side * (n.sway === undefined ? .54 : .5) + Math.abs(n.sway || 0);
            if (n.turn) { const [cx, cy, r2] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2, Math.hypot(box[2] - box[0], box[3] - box[1]) / 2]; box = [cx - r2, cy - r2, cx + r2, cy + r2]; }
            const far = [-s, s].flatMap(q => [0, by].map(d => [q * Math.cos(r) + d * Math.sin(r), q * Math.sin(r) - d * Math.cos(r)]));
            box = far.reduce((sum, [x, y]) => join(sum, spread(box, [1, 0, 0, 1, x, y])), EMPTY);
            continue;
        }
        if (n.kind === 'wave') {
            const by = crest(n);
            const k = upright(n) ? 1 : 0; // the axis of the swing
            box = box.map((v, j) => (j % 2 === k ? v + (j > 1 ? by : -by) : v));
            // Whoever rides a wave also tilts with it, at most as much as its steepest stretch.
            if (below) { const steep = Math.atan(by * (7.5 * (n.waves ?? 1) + 1.6) / (n.box[3 - k] || 1)) * 180 / Math.PI; box = [-1, -.5, 0, .5, 1].map(q => spread(box, pose({ turn: q * steep }, spot(below)))).reduce(join); }
            continue;
        }
        box = path(n, nodes).reduceRight((from, runs) => {
            const all = runs.flat();
            if (piece.fx) size *= all.reduce((most, m) => Math.max(most, stretch(m)[0]), 1);
            return all.reduce((sum, m) => join(sum, spread(from, m)), EMPTY);
        }, box);
    }
    return piece.fx ? join(around, box.map((v, i) => v + (around[i] - [x, y][i % 2]) * size)) : box;
}
/** The motions of a piece, starting from the furthest ancestor. */
const above = (p, nodes) => { const list = []; for (let i = p.node; i >= 0; i = nodes[i].parent) list.unshift(nodes[i]); return list; };
/**
 * A window as a piece for the atlas: white, clipped and masked like the group, so the browser itself computes its opacity. box: how much of the
 * window may be needed.
 */
function glaze(o, box, pen) {
    const [x0, y0, x1, y1] = box;
    const refs = new Set();
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('transform', `matrix(${o.m.join(' ')})`);
    const a = o.white || spread([x0 - 9, y0 - 9, x1 + 9, y1 + 9], invert(o.m));
    g.append(block(a[0], a[1], a[2] - a[0], a[3] - a[1], '#fff'));
    pen.dress(o.el, g, ['clip-path', 'mask'], refs);
    return Object.assign(o, { content: [g], refs, x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
}
const inside = (a, b) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
/**
 * Trims a piece to what will ever enter the frame (frame, in the coordinates of the picture). With "slice" half of a tall hill lies below the bottom
 * edge: no point in drawing it and keeping it in memory. dot: the side of a screen pixel in the coordinates of the picture.
 */
function prune(p, nodes, frame, dot) {
    const moves = above(p, nodes).filter(n => !n.when);
    if (!moves.every(n => MOVES[n.kind] && !custom[n.kind])) return; // waves, specks and the page's own motions: not known precisely enough
    // From the root down: which part of this group's coordinates is seen through the frame at any moment.
    let seen = frame;
    for (const n of moves) for (const runs of path(n, nodes)) {
        // In the coordinates of the motion itself: there each axis is counted separately, so even when the place changes together with the scale, one
        // sees furthest at the ends of the path.
        const own = spread(seen, n.back);
        seen = spread(runs.map((run, j) => {
            const boxes = run.map(m => spread(own, mul(n.back, mul(invert(m), n.rest))));
            // Between the samples of an arc the motion goes out by a fraction of the largest step at most.
            const hop = j && Math.max(...boxes.flatMap((b, i) => b.map((v, k) => Math.abs(v - (boxes[i - 1] || b)[k])))) / 16;
            const [x0, y0, x1, y1] = boxes.reduce(join, EMPTY);
            return [x0 - hop, y0 - hop, x1 + hop, y1 + hop];
        }).reduce(join), n.rest);
    }
    // The scale passed through zero: just before it and just after it everything is visible.
    if (!seen.every(v => Math.abs(v) < 1e9)) return;
    if (p.frame) { seen = spread(seen, invert(p.frame)); dot /= Math.sqrt(Math.abs(p.frame[0] * p.frame[3] - p.frame[1] * p.frame[2])); }
    let [x0, y0, x1, y1] = overlap(edges(p), [seen[0] - 3 * dot, seen[1] - 3 * dot, seen[2] + 3 * dot, seen[3] + 3 * dot]);
    if (x1 <= x0 || y1 <= y0) [x0, y0, x1, y1] = [p.x, p.y, p.x + dot, p.y + dot]; // never visible
    if ((x1 - x0) * (y1 - y0) < .9 * p.w * p.h) Object.assign(p, { cut: true, x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
}

// ---------- drawing the master into a bitmap ----------
// Building a scene takes over 100 ms on an old computer. It goes in portions, so that the page can answer a touch and show a frame in the meantime.
const SPELL = 8; // ms
let since = 0; // the start of the current portion
const tired = () => !document.hidden && performance.now() - since > SPELL; // in a hidden tab nobody waits, and setTimeout takes a second there
const rested = () => { since = performance.now(); };
const breath = () => (globalThis.scheduler?.yield ? scheduler.yield() : new Promise((done) => { setTimeout(done); })).then(rested);

// An SVG image must not reach for other files, so we write the photos from <image href="…"> into it whole. Each one once.
const photos = new Map();
const photo = (url) => {
    if (!photos.has(url)) {
        const file = fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.blob(); }).then(blob => new Promise((done, bad) => {
            const reader = new FileReader();
            reader.onload = () => done(reader.result);
            reader.onerror = bad;
            reader.readAsDataURL(blob);
        }));
        const settled = () => { if (photos.get(url) === file) arrived.add(url); };
        photos.set(url, file);
        file.then(settled, settled);
    }
    return photos.get(url);
};
const arrived = new Set(); // addresses whose outcome is already known
/** The build failed: whatever of these did not arrive will be asked for anew after refresh(). */
const evict = (urls) => {
    for (const url of urls) { const file = photos.get(url); file?.catch(() => { if (photos.get(url) === file) { photos.delete(url); arrived.delete(url); } }); }
};
const XLINK = 'http://www.w3.org/1999/xlink';
const address = (el) => { const href = el.getAttribute('href') || el.getAttributeNS(XLINK, 'href'); return href && !href.startsWith('data:') ? Object.assign(document.createElement('a'), { href }).href : ''; };
// ---------- typefaces ----------
// An SVG image does not see the page's fonts either, so we write into it the files that the text really uses. Each one once, like the photos.
const embedded = new Map(); // FontFace -> promise of [the rule with the file inside, this file loaded by the page]; empty when it cannot be done
const texts = (svg) => (svg.querySelector('text, use, [data-map], [data-shapes]') ? [...svg.querySelectorAll('text'), ...document.querySelectorAll('symbol text')] : []);
/** The page's @font-face rules: [style, text, stylesheet address]. We read a stylesheet from another domain ourselves, provided the domain allows it. */
async function fontRules() {
    const found = [];
    const sheets = [...document.styleSheets, ...(document.adoptedStyleSheets || [])];
    const read = (rules, base) => {
        for (const rule of rules) if (rule instanceof CSSFontFaceRule) found.push([rule.style, rule.cssText, base]); else if (rule.styleSheet) sheets.push(rule.styleSheet); else if (rule.cssRules && !rule.selectorText) read(rule.cssRules, base);
    };
    for (const sheet of sheets) { // the list grows on the way by the sheets from @import
        try { read(sheet.cssRules, sheet.href || document.baseURI); } catch {
            try { read((await new CSSStyleSheet().replace(await (await fetch(sheet.href)).text())).cssRules, sheet.href); } catch { /* not allowed */ }
        }
    }
    return found;
}
const bare = (text) => text.replace(/["']|normal|U\+0-10FFFF/gi, '').toLowerCase();
/** What these texts are set in: typeface -> characters. */
const styled = (words) => {
    const used = new Map();
    for (const el of words.flatMap(text => [text, ...text.querySelectorAll('*')])) {
        const css = getComputedStyle(el);
        const font = `${css.fontStyle} ${css.fontWeight} 16px ${css.fontFamily}`;
        used.set(font, `${used.get(font) || ''}${el.textContent}${css.textTransform === 'none' ? '' : el.textContent.toUpperCase()}`);
    }
    return used;
};
/** The typefaces of these texts: { style: what to add to the image, lost: something could not be written in }. */
async function lettering(words, used) {
    const miss = (family, why) => hint(words[0], `the typeface ${family} is missing from the image: ${why}. The simplest way: put it on your own domain`);
    const faces = new Set((await Promise.all([...used].map(([font, chars]) => document.fonts.load(font, chars).catch(() => { // the page then shows the next one on the list
        miss(font.replace(/.*16px /, ''), 'the file did not load, or the other domain does not send Access-Control-Allow-Origin');
        return [...document.fonts].filter(f => f.status === 'loaded' && bare(font).includes(bare(f.family)));
    })))).flat());
    let rules;
    for (const face of faces) if (!embedded.has(face)) embedded.set(face, (rules ||= fontRules()).then(async (all) => {
        const [style, text, base] = all.find(([one]) => ['family', 'style', 'weight'].every(k => bare(one.getPropertyValue(`font-${k}`)) === bare(face[k])) && bare(one.getPropertyValue('unicode-range')) === bare(face.unicodeRange));
        const files = style.getPropertyValue('src');
        const [, file] = files.match(/url\("?([^")]+\.woff2[^")]*)/) || files.match(/url\("?([^")]+)/);
        const src = `url("${file.startsWith('data:') ? file : await photo(new URL(file, base).href)}")`;
        // Chrome does not make the image wait for a typeface it sees for the first time, and the text comes out empty. It takes a file already loaded
        // by the page at once.
        return [`${text.slice(0, -1)};src:${src}}`, await new FontFace(face.family, src).load()];
    }).catch(() => { embedded.delete(face); miss(face.family, 'put crossorigin on the <link> of a stylesheet from another domain, and in the CSP of the page data: in font-src and the other domain in connect-src'); return []; }));
    const css = (await Promise.all([...faces].map(face => embedded.get(face)))).map(([rule]) => rule);
    return { style: Object.assign(document.createElementNS(NS, 'style'), { textContent: css.join('') }), lost: css.includes(undefined) };
}
/** The file as a ready <img>. Whoever got the blob: address releases it. */
async function load(file) {
    const image = Object.assign(new Image(), { src: URL.createObjectURL(file), alt: '', ariaHidden: 'true' });
    try { await image.decode(); } catch (error) { URL.revokeObjectURL(image.src); throw error; }
    return image;
}
/** The still image lying under the scene's canvas. */
async function layer(file) {
    const image = await load(file);
    URL.revokeObjectURL(image.src);
    image.className = 'motion-layer';
    return image;
}

/** The same straight from a bitmap, without a PNG file, when the browser does not allow reading a canvas. */
function print(bitmap) {
    const { width, height } = bitmap;
    const canvas = Object.assign(document.createElement('canvas'), { className: 'motion-layer', ariaHidden: 'true', width, height });
    canvas.getContext('bitmaprenderer').transferFromImageBitmap(bitmap);
    return canvas;
}

/**
 * Draws the cells into one bitmap. The main thread only puts the text of the picture together and loads it: in Chrome createImageBitmap from an SVG
 * image paints on a background thread, and only the painter reads the pixels of the bitmap. opaque: the cells cover the whole bitmap.
 */
async function raster(cells, width, height, svg, pen, whole = svg.viewBox.baseVal, opaque = false) {
    const defs = make('defs', {});
    const { x: left, y: top, width: wide, height: tall } = whole;
    // Percentages refer to the frame of the picture, not to a cell of the atlas.
    const sized = (...content) => make('svg', { x: left, y: top, width: wide, height: tall, viewBox: `${left} ${top} ${wide} ${tall}`, overflow: 'visible' }, ...content);
    const all = make('g', {});
    const doc = make('svg', { width, height }, sized(defs), all);
    const refs = new Set();
    for (const { x, y, w, h, box, content, refs: own } of cells) {
        all.append(make('svg', { x, y, width: w, height: h, viewBox: box.join(' '), preserveAspectRatio: 'none', overflow: 'hidden' }, sized(...content)));
        for (const id of own) refs.add(id);
    }
    // Gradients, filters, masks and symbols that someone refers to, also from other SVGs on the page. The loop also sees those added on the way.
    visibly(svg, () => {
        for (const id of refs) {
            const el = find(svg, `#${CSS.escape(id)}`);
            if (!el) continue;
            const c = /^(pattern|mask|marker|clipPath)$/.test(el.localName) ? pen.copy(el, pen.top, refs) : pen.lend(el, refs); // a pattern, mask or clip takes its styles from the place where it stands
            c.id = id;
            defs.prepend(c); // what the others refer to goes first: WebKit draws no marker in a mask that stands before it
        }
    });
    await pen.pause();
    const shots = [...doc.querySelectorAll('image')].filter(el => el.dataset.url);
    pen.need(shots.map(el => el.dataset.url));
    for (const el of shots) {
        const { url } = el.dataset;
        delete el.dataset.url;
        el.setAttribute('href', await photo(url));
    }
    if (pen.type?.style && doc.querySelector('text')) doc.prepend(pen.type.style.cloneNode(true));
    // Letters smoothed in colour come out up to a third bolder on a transparent bitmap than on the page. In a blended layer Chrome smooths them in
    // grey, as on a moving layer of a page, and over nothing a blend mode changes no colours. In an opaque background the coloured edges are right:
    // the page shows the same.
    if (COLOURED && !opaque && doc.querySelector('text, image[*|href^="data:image/svg"]')) all.style.mixBlendMode = 'multiply';
    const image = await load(new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' }));
    // Safari hands over the image before it has loaded the second font file (e.g. Polish letters), and does not say when it finishes. Without this
    // moment "ł" and "Ś" go missing.
    if (SAFARI && doc.querySelector('style')) await new Promise((done) => { setTimeout(done, 60); });
    const viaCanvas = () => {
        const g = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d');
        g.drawImage(image, 0, 0);
        return createImageBitmap(g.canvas);
    };
    try { return pen.hold(await createImageBitmap(image).catch(viaCanvas)); } finally { URL.revokeObjectURL(image.src); }
}
// A cell starts on a whole pixel, so in the rest position it is pasted 1:1, without blur.
const align = (p, view) => {
    const x0 = Math.floor(p.x * view[0] + view[4]);
    const y0 = Math.floor(p.y * view[3] + view[5]);
    const w = Math.ceil((p.x + p.w) * view[0] + view[4]) - x0;
    const h = Math.ceil((p.y + p.h) * view[3] + view[5]) - y0;
    return { w, h, box: [(x0 - view[4]) / view[0], (y0 - view[5]) / view[3], w / view[0], h / view[3]] };
};
// The second bitmap (below) takes four times as much as the first. A larger element does not get one, because it would add several megabytes or more
// each time.
const LARGE = 25e4;
// This many pixels all the second bitmaps of a scene may take together (16 MB). A sheet that is huge even without them (120 MB) does not grow at all,
// because the browser might fail to paint it.
const [SPARE, SHEET] = [4e6, 3e7];
/**
 * fine: an ordinary screen. A 1:1 bitmap is sharp there only when straight and at its own size, so whatever rotates or grows gets a second one, twice
 * as dense, for those moments.
 */
async function atlas(pieces, view, svg, pen, fine) {
    const cells = pieces.map((p) => {
        const { w, h, box } = align(p, view);
        const { content, refs } = p;
        Object.assign(p, { x: box[0], y: box[1], w: box[2], h: box[3] });
        delete p.content;
        delete p.refs;
        return { to: p, w, h, box, content, refs };
    });
    const size = ({ w, h }) => w * h;
    const area = (list) => list.reduce((sum, c) => sum + size(c), 0);
    let keen = fine ? cells.filter(c => c.to.soft && !c.to.draw && size(c) < LARGE) : [];
    const spare = Math.min(SPARE, SHEET - area(cells));
    // When there is not enough room, the largest drop out, because softness shows on small things (text). Equal ones always go together: grass cannot
    // be half sharp.
    while (keen.length && 4 * area(keen) > spare) { const most = Math.max(...keen.map(size)); keen = keen.filter(c => size(c) < most); }
    for (const c of keen) cells.push({ ...c, to: c.to.fine = {}, w: 2 * c.w, h: 2 * c.h, content: c.content.map(e => e.cloneNode(true)) });
    // Roughly a square: tall, narrow elements one under another exceeded the largest canvas height.
    const width = Math.ceil(Math.max(0, Math.sqrt(area(cells)), ...cells.map(c => 1.6 * c.w))) + 4;
    let [x, y, row, used] = [0, 0, 0, 0];
    for (const c of cells.sort((a, b) => b.h - a.h)) {
        const { to, w, h } = c;
        if (x + w > width) { x = 0; y += row + 1; row = 0; }
        Object.assign(c, { x, y });
        Object.assign(to, { sx: x, sy: y, sw: w, sh: h });
        x += w + 1;
        [row, used] = [Math.max(row, h), Math.max(used, x)];
    }
    return raster(cells, used, y + row, svg, pen); // only as wide as needed: beside one long line a third of the bitmap would stay empty
}

// A planet's map and the shapes of a swarm: a <symbol id="…" viewBox="…"> drawn separately.
async function picture(svg, pen, ref, width, height, [from, to] = [0, height]) { // from, to: only these rows
    const el = find(svg, ref);
    const v = el?.viewBox?.baseVal;
    if (!v?.width) throw new Error(`${ref} has to be a <symbol> with a viewBox`);
    const [w, h] = height ? [width, height] : v.width > v.height ? [width, Math.round(width * v.height / v.width)] : [Math.round(width * v.width / v.height), width];
    const refs = new Set();
    const content = visibly(el.ownerSVGElement, () => [...el.children].filter(c => !c.matches('title, desc')).map(c => pen.copy(c, pen.top, refs)));
    const lines = (to || h) - from;
    return raster([{ x: 0, y: 0, w, h: lines, box: [v.x, v.y + from / h * v.height, v.width, lines / h * v.height], content, refs }], w, lines, svg, pen, v);
}
const make = (name, attributes, ...content) => {
    const el = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
    el.append(...content);
    return el;
};
/**
 * Safari divides computed sizes and widths by the page zoom and CSS zoom. The inverse, given to parts of the picture, cancels that, also for symbols
 * from other pictures; it does not change the image itself. The rule is here and not in motion.css, because it has to work before the first
 * measurement.
 */
let lens;
function unzoom(svg) {
    if (!document.adoptedStyleSheets) return; // Safari older than 16.4
    const probe = svg.appendChild(make('g', { 'stroke-width': 100 }));
    probe.style.zoom = 1;
    const scale = parseFloat(getComputedStyle(probe).strokeWidth) / 100;
    probe.remove();
    if (scale === (lens?.scale || 1)) return;
    lens ||= new CSSStyleSheet();
    lens.scale = scale;
    lens.replaceSync(`svg[data-motion] > *, svg > :is(defs, symbol) { zoom: ${scale} }`);
    if (!document.adoptedStyleSheets.includes(lens)) document.adoptedStyleSheets.push(lens);
}
const block = (x, y, width, height, fill) => make('rect', { x, y, width, height, fill });
/** A colour over the whole frame as a piece of the picture. over: this much wider, so that it is not translucent at the edge. */
function plate(fill, { w, h }, view, over) {
    const p = { x: -view[4] / view[0] - over, y: -view[5] / view[3] - over, w: w / view[0] + 2 * over, h: h / view[3] + 2 * over };
    return { ...p, content: [block(p.x, p.y, p.w, p.h, fill)], refs: [], node: -1 };
}

// How the browser fits a viewBox into the element: preserveAspectRatio.
function fit(svg, width, height, dots, full) {
    const { x, y, width: vw, height: vh } = svg.viewBox.baseVal;
    const rule = svg.getAttribute('preserveAspectRatio') || 'xMidYMid meet';
    const least = Math.min(width / vw, height / vh);
    // A bitmap has whole pixels. A strip narrower than a pixel (a height from proportions is often a fraction) would already make a background that
    // does not cover the picture, so we leave none.
    const snug = full && width - vw * least < 1 && height - vh * least < 1;
    if (full) [width, height] = [full.w / dots, full.h / dots];
    if (snug || rule.includes('none')) return { view: [width / vw * dots, 0, 0, height / vh * dots, -x * width / vw * dots, -y * height / vh * dots], crop: false };
    const slice = rule.includes('slice');
    const k = Math[slice ? 'max' : 'min'](width / vw, height / vh);
    const part = s => s === 'Min' ? 0 : s === 'Max' ? 1 : .5;
    const [, ax, ay] = rule.match(/x(M\w\w)Y(M\w\w)/) || [];
    return {
        view: [k * dots, 0, 0, k * dots, ((width - vw * k) * part(ax) - x * k) * dots, ((height - vh * k) * part(ay) - y * k) * dots],
        crop: slice,
    };
}

// In full mode up to 2.5, pixel for pixel: that is what a dense laptop screen has with the page zoomed to 125%, and a stretched image blurs small
// text and thin lines there. Phones have more (2.6–3) and stay at 2: their pixels are smaller, and there would be over twice as much painting.
// A small picture (a control, an icon) goes up to 3 on them too: it lies among sharp text, and it often stands still as an ordinary SVG before it
// moves, so a lower density changes its look at the moment it wakes.
let finest = 3; // 2, when the painter has failed to keep up at more than 2 once
/**
 * This many page pixels (a square of 223) still make a small picture. A dial of 220 px at density 3 has fewer pixels (0.44 million) than half of the
 * window of a phone at 2, so everything that stands in one window of controls costs at most as much as one large picture would at the same density.
 */
const SMALL = 5e4;
/**
 * How many bitmap pixels per page pixel. A dense screen means four times more painting, so when the hardware cannot keep up, 2 remains, and then 1,
 * but a small picture with letters (small = 2) keeps 2: digits at 1 are soft beside the sharp ones of the page, and there are few pixels to win.
 */
const density = (at = level, small = 0) => Math.min(devicePixelRatio || 1, at > 0 ? (small > 1 ? 2 : 1) : small ? finest : at < 0 && devicePixelRatio <= 2.5 ? Math.min(finest, 2.5) : 2);

// ---------- the build queue ----------
// For a browser without a card a raw SVG is very expensive at the moment it enters the screen (up to 160 ms per frame), so nobody should see one
// while scrolling. We first build what is visible, then the rest, in idle moments.
// This many bytes finished scenes may take at a time; further ones wait for their turn. More on a huge screen, because otherwise they would be
// rebuilt at every scroll. Safari and Firefox do not say how much memory there is, so we look at the number of cores.
const modest = navigator.deviceMemory ? navigator.deviceMemory < 8 : navigator.hardwareConcurrency <= 4;
const room = () => (modest ? 1e8 : Math.max(3.2e8, 56 * innerWidth * innerHeight * density() ** 2));
const queue = new Set();
let building = true; // before the end of this file it is not yet known whether there is a card
const leisure = () => new Promise((done) => { if (window.requestIdleCallback) requestIdleCallback(done, { timeout: 400 }); else setTimeout(done, 30); }).then(rested);
async function work() {
    if (building) return;
    building = true;
    try {
        // We read the distances together: every read after a change on the page makes the browser recompute the layout.
        const next = () => {
            let far = Infinity, first;
            for (const s of queue) {
                const d = s.distance();
                if (d < far) { far = d; first = s; }
                if (!d) break;
            }
            return [far, first];
        };
        while (queue.size) {
            let [far, s] = next();
            if (far > innerHeight / 2) { await leisure(); [far, s] = next(); }
            if (tired()) { await breath(); [far, s] = next(); } // the question about the distance alone can recompute the whole page, and in the break somebody may have scrolled
            if (!s) break;
            queue.delete(s);
            let total = 0;
            for (const q of scenes.values()) if (q !== s) total += q.weight;
            if ((far > innerHeight * 1.5 && total + s.guess() > room()) || s.late()) continue;
            await s.make();
            // The scenes furthest from the screen make room; when it comes near them again, they will be rebuilt.
            total += s.weight;
            if (total <= room()) continue;
            const away = [];
            const limit = Math.max(far, innerHeight * 2);
            for (const q of scenes.values()) if (q !== s && q.weight) {
                const d = q.distance();
                if (d > limit) away.push([d, q]);
            }
            for (const [, q] of away.sort((a, b) => b[0] - a[0])) {
                total -= q.weight;
                q.rest();
                if (total <= room()) break;
            }
        }
    } finally { building = false; }
}

// ---------- the scene ----------
const STAIRS = Array.from({ length: 33 }, (_, i) => i / 32);
/** The nearest ancestor with position: sticky: how much it has above it in its parent and how far it will travel there. */
function pinned(svg) {
    for (let el = svg.parentElement; el && el !== root; el = el.parentElement) {
        if (getComputedStyle(el).position !== 'sticky') continue;
        const [b, css] = [el.parentElement.getBoundingClientRect(), getComputedStyle(el.parentElement)];
        const a = posed(el, { position: 'static' }, () => el.getBoundingClientRect()); // a stuck one will not say where it would lie normally
        const way = b.bottom - parseFloat(css.paddingBottom) - parseFloat(css.borderBottomWidth) - a.bottom - parseFloat(getComputedStyle(el).marginBottom);
        return way > 1 ? { el, above: a.top - b.top, way } : null;
    }
    return null;
}
const styleOf = (el, name) => getComputedStyle(el)[name];
/** Whether the element clips its contents. The overflow of body passes to the window, as long as <html> has none of its own. */
const clips = el => styleOf(el, 'overflow') !== 'visible' && (el !== document.body || styleOf(root, 'overflow') !== 'visible');
/**
 * The element from which the layers are positioned: [element, whether to give it position: relative, whether to pin the layers to the picture].
 * Usually the parent: the layers are then clipped, scrolled and rotated together with the picture. A further ancestor only when the picture itself is
 * positioned from it, or when relative would move something beside it.
 */
function bedOf(svg) {
    let el = svg.parentElement;
    while (styleOf(el, 'display') === 'contents') el = el.parentElement;
    if (styleOf(el, 'position') !== 'static') return [el];
    const held = (e) => { for (let up = e.parentElement; up !== el; up = up.parentElement) if (styleOf(up, 'position') !== 'static') return true; return false; };
    const loose = [...el.querySelectorAll(':not(svg *, .motion-layer)')].filter(e => styleOf(e, 'position') === 'absolute' && !held(e));
    if (!loose.length) return [el, true];
    const probe = Object.assign(document.createElement('i'), { className: 'motion-layer' });
    el.append(probe);
    const far = probe.offsetParent || root;
    probe.remove();
    if (far === el && el !== document.body) return [el, true]; // a parent with a transform; relative stays in case the transform goes away. After <body>, offsetParent is also returned when nothing is positioned from it
    if (loose.includes(svg)) return [far];
    const spot = (e) => { const { x, y, width, height } = e.getBoundingClientRect(); return `${[x, y, width, height]}`; };
    const was = loose.map(spot);
    // A hidden menu cannot be measured: it is enough that it has a position given.
    const moved = (e, i) => spot(e) !== was[i] || (!e.getClientRects().length && styleOf(e, 'inset') !== 'auto');
    if (!posed(el, { position: 'relative' }, () => loose.some(moved))) return [el, true];
    // offsetParent returns <body> also when the layers are positioned from the window. Such a <body> loses them when it scrolls by itself, that is,
    // when it has a height of its own.
    const end = far === document.body && styleOf(far, 'position') === 'static' ? root : far;
    for (let up = el; up && up !== end; up = up.parentElement) if (clips(up) && (up !== document.body || up.scrollHeight > up.clientHeight + 1)) {
        hint(svg, 'a position: absolute element beside the picture will land in a different place: give the picture its own <div style="position: relative">');
        return [el, true];
    }
    return [far, false, true];
}
/**
 * Pins the layer to the place it has in the layout right after the picture: with margins alone, without left and top. A position counted from a
 * further ancestor is lost when something on the way gains or loses a transform (hover, a section sliding in) or something above it moves.
 */
function moor(el) {
    const { left, top } = el.style;
    const was = el.getBoundingClientRect();
    el.style.left = el.style.top = 'auto';
    const css = getComputedStyle(el);
    const [x, y] = [parseFloat(left) - parseFloat(css.left), parseFloat(top) - parseFloat(css.top)];
    el.style.setProperty('margin', `${y}px ${-x}px ${-y}px ${x}px`, 'important'); // the sum is zero: it works the same from the right, from the bottom and in the middle
    const is = el.getBoundingClientRect();
    if (Math.hypot(is.left - was.left, is.top - was.top) > .1) Object.assign(el.style, { left, top, margin: 0 }); // CSS zoom in Safari, columns
}
/** The ancestors that clip the picture (a scrolling frame, a carousel). An absolute element escapes those it is not positioned from. */
function framesOf(svg, bed) {
    const list = [];
    for (let el = svg; el && el !== root;) {
        const position = styleOf(el, 'position');
        el = position === 'fixed' ? null : position !== 'absolute' ? el.parentElement : el === svg ? bed : el.offsetParent;
        if (el && el !== root && clips(el)) list.push(el);
    }
    return list;
}
/** Whether the page rotates, flips or skews what is inside: the rows of the canvas then do not lie in the window from top to bottom. */
function askew(el) {
    for (; el; el = el.parentElement) {
        const { transform, rotate, scale } = getComputedStyle(el);
        const { b, c, d, is2D } = new DOMMatrix(transform);
        if (b || c || d < 0 || !is2D || /\d/.test(rotate) || /-/.test(scale)) return true;
    }
    return false;
}
const gap = (el) => { const r = el.getBoundingClientRect(); return Math.max(0, r.top - innerHeight, -r.bottom); };
/**
 * The picture, or, in a distant section with content-visibility: auto, that section: asking for the place of anything inside makes the browser lay it
 * all out. We look for it from the top, because a question about a style also computes what was skipped.
 */
const fold = (svg) => {
    const line = [];
    for (let el = svg.parentElement; el; el = el.parentElement) line.unshift(el);
    const lazy = line.find(el => styleOf(el, 'contentVisibility') === 'auto');
    return lazy && gap(lazy) > innerHeight * 1.5 ? lazy : svg;
};
const MARGIN = 120; // spare pixels above and below the window
const BED = .6; // scenes further from the screen than this many windows give their canvas back, see doze() in painter.js
const STILL = 2000; // ms without scrolling after which distant scenes fall asleep
let evening = 0;
/** Resizing a canvas while scrolling costs a frame, so scenes fall asleep when the page stands still, and one at a time. */
function dusk() {
    const left = scrolledAt + STILL - performance.now();
    evening = left > 0 ? setTimeout(dusk, left) : [...scenes.values()].some(s => s.nap(true)) && setTimeout(dusk, 250);
}
/** Bytes in megabytes: three digits, because a small icon takes a few thousandths. */
const mega = bytes => +(bytes / 1048576).toPrecision(3);
/** What a picture has inside its border and padding, in CSS pixels; shut: hidden or squeezed to nothing. */
const frameOf = (svg) => {
    const css = getComputedStyle(svg);
    const edge = ['Left', 'Top', 'Right', 'Bottom'].map(side => parseFloat(css[`border${side}Width`]) + parseFloat(css[`padding${side}`]));
    const whole = css.boxSizing === 'border-box';
    const [width, height] = [parseFloat(css.width) - (whole ? edge[0] + edge[2] : 0), parseFloat(css.height) - (whole ? edge[1] + edge[3] : 0)];
    const rect = svg.getBoundingClientRect();
    return { css, edge, width, height, rect, shut: !(width > 0) || !rect.width };
};
class Scene {
    constructor(svg, far, folded) {
        this.svg = svg;
        this.id = ids += 1;
        this.job = 0;
        this.spoiled = 0; // how many builds in a row the page has spoiled with a change
        this.near = false;
        this.size = '';
        this.weight = 0; // in bytes
        this.dear = 12; // bytes per pixel
        this.asleep = far > innerHeight * BED;
        if (!folded) this.frame(); // the width of a folded picture would lay out its section; build() will ask for it
        if (far > 0) svg.classList.add('is-waiting');
        this.band = [0, 1];
        this.old = [];
        this.frames = [];
        const ruler = new ResizeObserver((list) => {
            // A build under way may have copied parts at both sizes, even when the picture is back at the first one: it will be built again.
            const own = list.find(e => e.target === svg)?.contentRect;
            if (own) {
                const now = `${own.width} ${own.height}`;
                if (this.making && this.seen && now !== this.seen) this.size = '';
                this.seen = now;
            }
            for (const el of [this.canvas, this.image]) if (el) el.style.display = this.shows();
            this.later();
        });
        // A sibling added or removed moves the picture too; our own layers do not.
        const guests = new MutationObserver((list) => { if (list.some(m => [...m.addedNodes, ...m.removedNodes].some(n => !n.classList?.contains('motion-layer')))) { this.follow(); this.measure(); this.later(); } });
        // A sibling that changed size (a late font) moves the picture without changing the size of the parent. When the layers are positioned from a
        // further ancestor, so does a sibling of anything on the way.
        this.measure = (bed = this.bed) => {
            this.bed = bed;
            for (let el = svg.parentElement; el; el = el === bed ? null : el.parentElement) {
                guests.observe(el, { childList: true });
                for (const e of [el, ...el.children]) if (e !== svg && !e.matches('.motion-layer')) ruler.observe(e);
            }
        };
        this.measure(svg.parentElement);
        // These two watch the canvas too, which with overflow: visible reaches beyond the picture: it is still seen when the picture itself has
        // already left.
        const seen = new Set();
        this.sights = [
            new IntersectionObserver((list) => { for (const { target, isIntersecting } of list) seen[isIntersecting ? 'add' : 'delete'](target); this.look(seen.size > 0); }, { rootMargin: `${MARGIN}px 0px`, threshold: STAIRS }),
            new IntersectionObserver(() => this.nap(), { rootMargin: `${BED * 100}% 0px` }),
        ];
        this.watchers = [
            ...this.sights,
            new IntersectionObserver((list) => { if (list.at(-1).isIntersecting) this.build(); }, { rootMargin: '150% 0px' }),
            ruler,
            new MutationObserver(() => this.tell?.({ do: 'state', id: this.id, to: svg.dataset.state })),
        ];
        for (const w of this.watchers) w.observe(svg, { attributeFilter: ['data-state'] }); // only MutationObserver reads the options
        this.watchers.push(guests);
    }

    /** It wakes at once, but falls asleep only in a calm moment, see dusk(). Returns whether anything changed. */
    nap(calm = false) {
        const on = this.distance() > innerHeight * BED;
        if (on === this.asleep) return false;
        if (on && !calm) { evening ||= setTimeout(dusk, STILL); return false; }
        this.tell?.({ do: 'rest', id: this.id, on });
        this.asleep = on;
        return true;
    }

    paintable(on) { this.tell?.({ do: 'show', id: this.id, on, from: this.band[0], to: this.band[1] }); }

    look(near) {
        const before = this.near;
        this.near = near;
        if (!near) { this.paintable(false); return; }
        this.bare();
        this.slide(true);
        this.scroll();
        if (!before) this.build();
    }

    /**
     * The painter gets the band that is visible, with a margin for scrolling: it does not paint the rest of a tall scene. We send a new one when the
     * margin runs out: in the middle of a scene taller than the window the same amount is visible all the time, so the observer is silent.
     */
    slide(now) {
        if (this.entry && this.ready) {
            const { left, top, width, height } = this.svg.getBoundingClientRect();
            const port = this.frames.reduce((b, el) => { const r = el.getBoundingClientRect(); return overlap(b, [r.left, r.top, r.right, r.bottom]); }, [0, 0, innerWidth, innerHeight]);
            const [x0, y0, x1, y1] = overlap(port, [left, top, left + width, top + height]);
            if (y1 > y0 && x1 - x0 >= Math.min(width, port[2] - port[0]) * .3 && y1 - y0 >= Math.min(height * .3, (port[3] - port[1]) * .4)) this.enter();
        }
        // The band is counted from the edge of the canvas, and the canvas is trimmed to the motion.
        const { top: from, height: tall } = (this.canvas || this.svg).getBoundingClientRect();
        const at = (y, spare) => Math.max(0, Math.min(1, (y + spare - from) / (tall || 1)));
        if (!now && at(0, 0) >= this.band[0] && at(innerHeight, 0) <= this.band[1]) return;
        this.band = this.askew ? [0, 1] : [at(0, -MARGIN), at(innerHeight, MARGIN)];
        this.paintable(true);
    }

    /** An entrance (data-cue="view"): once, when a third of the picture is visible. From now on the SVG itself may be shown too. */
    enter(now = this.entry) {
        if (!now || signals.get(this.svg)?.view !== undefined) return;
        this.entry = false;
        this.svg.classList.add('is-shown');
        play(this.svg, 'view');
    }

    /** How many pixels separate the picture from the window; 0 when it is visible. */
    distance() {
        const d = gap(this.tell ? this.svg : fold(this.svg));
        return d && this.outside && this.canvas ? Math.min(d, gap(this.canvas)) : d;
    }

    /** A jump (an anchor, the End key) straight to a scene that is not built yet: until then the plain SVG instead of an empty space. */
    bare() { if (this.svg.classList.contains('is-waiting') && !this.distance()) { this.frame(); this.svg.classList.remove('is-waiting'); } }

    /**
     * Photos, typefaces and shape.js are downloaded beside the queue: meanwhile other scenes go on being built, and this one returns when it has
     * everything. Returns whether something is missing.
     * A photo with data-href starts only here. A hidden picture (display: none) needs nothing yet: there will be no scene until it shows.
     */
    late() {
        if (!this.svg.getClientRects().length) return false;
        const shapes = !forge && this.svg.querySelector(SHAPES);
        if (shapes) import('./shape.js').then((file) => { forge = file.createForge({ find, hint, curvesOf, bbox, attrMatrix, make }); }, error => hint(this.svg, error.message)).then(() => {
            if (scenes.get(this.svg) !== this) return;
            if (forge) this.build(this.force); else if (this.svg.querySelector(SHAPES)) this.fail(); // the page may have taken the shapes back
        });
        for (const el of this.svg.querySelectorAll('image[data-href]')) { el.setAttribute('href', el.dataset.href); delete el.dataset.href; }
        const urls = [...this.svg.querySelectorAll('image')].map(address).filter(u => u && !arrived.has(u));
        const words = this.type ? [] : texts(this.svg);
        if (urls.length || words.length) this.fetch(urls, words);
        return shapes || urls.length + words.length;
    }

    /**
     * Downloads beside the queue. When the outcome of every file is known, the scene goes back to it. Only the latest list counts, because it says all
     * that the picture needs now: a file that the page has already taken back holds nobody up, and asking for the same ones again adds nothing.
     */
    fetch(urls, words = []) {
        const used = styled(words);
        const key = JSON.stringify([urls, ...used]);
        const files = urls.map(photo);
        if (this.wait?.key === key && files.every((file, i) => file === this.wait.files[i])) { this.wait.old = false; return; } // a photo may have been asked for anew
        const wait = this.wait = { key, files, old: false };
        Promise.allSettled([words.length && lettering(words, used).catch(() => ({})), ...files]).then(([type]) => {
            if (this.wait !== wait || scenes.get(this.svg) !== this) return;
            this.wait = null;
            if (words.length && !wait.old) this.type = type.value; // old: since then the page has reported a change, and nobody has asked for these typefaces again
            this.build(this.force);
        });
    }

    /** The layers lie beside the SVG, so they disappear together with it only when we tell them to (display: none, remove()). */
    shows() { return this.svg.getClientRects().length ? styleOf(this.svg, 'display') : 'none'; } // same as the picture, because the place in the layout depends on it, see moor()

    /** They lie in the same parent, also when the page has moved the picture, or has thrown out all that it did not know and left only its own SVG. */
    follow() {
        const { svg } = this;
        const all = [this.canvas, this.image].filter(Boolean);
        if (all.every(el => el.parentNode === svg.parentNode)) return;
        for (const el of all) svg.after(el);
        if (this.ready) svg.classList.add('is-motion');
    }

    /** How far the canvas lies from the picture. */
    apart() { const [a, b] = [this.canvas, this.svg].map(el => el.getBoundingClientRect()); return [a.left - b.left, a.top - b.top]; }

    /** How many bytes it will take: usually 8–14 per pixel, and one built before remembers how many it really took. */
    guess() { const r = this.svg.getBoundingClientRect(); return r.width * r.height * density(level, this.grade) ** 2 * this.dear; }

    /**
     * data-narrow: a different frame when the picture is narrower than 760 px. We write it into the viewBox of the SVG itself, so it also shows
     * before the scene is built, in print and after an error. Back only from 780 px: the frame changes the height of the page, so the scrollbar could
     * disappear and return in circles.
     */
    frame() {
        const { svg } = this;
        const { narrow } = svg.dataset;
        const width = narrow || this.narrow ? parseFloat(getComputedStyle(svg).width) : 0;
        if (!width) return;
        const now = svg.getAttribute('viewBox');
        if (now !== this.narrow) this.wide = now; // the wide frame, also one the page has just written in
        this.narrow = width < (this.narrow ? 780 : 760) ? narrow : undefined;
        const to = this.narrow || this.wide;
        if (to !== now) { svg.setAttribute('viewBox', to); this.size = ''; } // a build that is under way may have copied parts in both frames
        if (svg.viewBox.baseVal?.width) return;
        hint(svg, `data-narrow="${narrow}" should look like a viewBox: "x y width height"`);
        svg.removeAttribute('data-narrow');
        svg.setAttribute('viewBox', this.wide);
    }

    /**
     * Something has changed around the picture: in a moment we look where it is now. One that is no longer on the page is let go, but not at once,
     * because a page may take it out only to put it elsewhere, and there it goes on. That time is counted from the moment it left, whatever else changes.
     */
    later() {
        const out = !this.svg.isConnected;
        if (out && this.out) return;
        this.out = out;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => { this.out = false; if (this.svg.isConnected) this.build(); else this.stop(); }, this.tell ? 160 : 0);
    }

    build(force = false) {
        this.frame();
        if (this.failed && !force) return;
        this.force ||= force;
        queue.add(this);
        work();
    }

    /**
     * A page may hide the picture, change it and show it again in one go: the observers do not notice that. We look once more after the frame, when
     * the page's own callbacks have run. Nobody tells us either when a picture squeezed by a transform (a card being turned over) opens again, so we
     * look at such a one from time to time, as long as a change is waiting.
     */
    peek() {
        if (this.peeking) return;
        this.peeking = true;
        const look = () => {
            this.peeking = false;
            if (!this.force || scenes.get(this.svg) !== this) return;
            const { shut, width } = frameOf(this.svg);
            if (!shut) this.build();
            else if (width > 0 && this.svg.getClientRects().length) { this.peeking = true; setTimeout(look, 250); }
        };
        requestAnimationFrame(() => setTimeout(look));
    }

    async make() {
        const { svg, force } = this;
        if (scenes.get(svg) !== this) return;
        if (!svg.isConnected) { this.stop(); return; }
        this.failed = false;
        const { css, edge: [ml, mt, mr, mb], width, height, rect, shut } = frameOf(svg);
        if (shut) { // refresh() will wait until it is visible
            if (force) { this.lay(null); this.peek(); }
            return;
        }
        this.force = false;
        const [bed, bare, tied] = bedOf(svg);
        const frame = bed.getBoundingClientRect();
        this.grade = width * height > SMALL ? 0 : svg.querySelector('text') ? 2 : 1;
        const dots = this.dots = density(level, this.grade);
        const zoom = rect.width / (width + ml + mr); // the scale from the ancestors' transforms
        const spot = (own, all) => [(own.left - all.left) / zoom - bed.clientLeft + bed.scrollLeft + ml, (own.top - all.top) / zoom - bed.clientTop + bed.scrollTop + mt];
        const stood = spot(rect, frame);
        const [left, top] = stood;
        // All layers lie on whole screen pixels. We round both ends, not the start and the size: the browser does the same with an SVG, and with
        // fractions any other way left the last row or column uncovered. Layout is computed in 1/64 of a pixel, and the value read already has an
        // error that sent an exact half now up, now down. The size from the styles has only six digits, so we take the one from the rectangle, unless
        // someone scales the picture.
        const snap = v => Math.round(Math.round(v * dots * 64) / 64);
        const exact = (real, said) => (Math.abs(real - said) < .01 ? real : said);
        const [[px, w], [py, h]] = [[rect.left, ml, scrollX, exact(rect.width - ml - mr, width)], [rect.top, mt, scrollY, exact(rect.height - mt - mb, height)]].map(([at, inner, gone, long]) => {
            const v = at + inner * zoom + gone;
            const start = snap(v);
            return [start / dots - v, Math.max(1, snap(v + long) - start)];
        });
        const size = [width, height, left, top, dots, w, h].map(v => v.toFixed(2)) + svg.getAttribute('viewBox');
        const slid = this.tie && this.canvas && Math.hypot(...this.apart().map((v, i) => v - this.tie[i])) > 1; // the picture stands still, but the layers' place in the layout has moved
        if (size === this.size && bed === this.bed && !force && !slid) { this.paintable(this.near); return; }
        this.size = size;
        if (/fixed|sticky/.test(css.position)) hint(svg, 'put position: fixed and sticky on the parent of the picture');
        if (parseFloat(css.borderTopWidth) || css.boxShadow !== 'none' || css.backgroundImage !== 'none') hint(svg, 'border, box-shadow and background-image disappear together with the SVG: put them on the parent of the picture');
        const job = this.job += 1;
        // After waiting the scene may be gone: someone took the picture off the page, or the worker died and everything starts anew.
        // What the picture looked like is in the styles, the size and the frame. When the page changes any of it or reports a change, we start again,
        // because parts copied before and after do not fit together. Whoever changes it all the time gets the third build in one go, without breaks.
        const shape = () => [root.clientWidth, css.width, css.height, svg.getAttribute('viewBox')].join();
        const from = shape();
        const alive = () => { if (job !== this.job || !svg.isConnected) throw new Error('the scene disappeared while being built'); };
        const check = () => {
            alive();
            if (this.spoiled < 2 && (this.force || shape() !== from)) throw STALE;
        };
        const weary = () => this.spoiled < 2 && tired();
        const pause = async () => { if (weary()) { await breath(); check(); } };
        if (SAFARI) unzoom(svg);
        // Photos that come to light only now: the page has just added them, or they lie in another SVG that the picture refers to. The queue does not
        // wait for them: the scene comes back to it when it has them.
        const [wanted, asked] = [[], []];
        const need = (urls) => {
            asked.push(...urls);
            const missing = urls.filter(u => !arrived.has(u));
            wanted.push(...missing);
            if (missing.length) throw STALE;
        };
        const pen = scribe(this.type, weary, pause, need);
        this.type = null; // the next build asks again: the text or the typeface may have changed
        // We skip the entrance (data-cue="view") when someone is already looking at the finished picture or nothing is supposed to move.
        if (css.opacity !== '0' || svg.matches('.is-shown') || paused || reduced.matches || level > 4) this.enter(true);
        let sent = false;
        this.making = true;
        let painter;
        // What came for a scene on its way from one painter to another goes to the new one, right after the scene. When the scene does not get there, the
        // new one does not know it, and gives an empty answer to whoever has asked for something.
        const late = [];
        const flush = () => { for (const message of late.splice(0)) painter(...message); };
        try {
            const full = { x: 0, y: 0, w, h };
            const { view, crop } = fit(svg, width, height, dots, full);
            let pixels = !!pixelsUrl && !this.plain && svg.dataset.motion !== 'canvas';
            if (!pixels) this.lay(null);
            let [background, pieces, nodes, panes, moving, area, sheet, still] = [];
            const cut = async () => {
                ({ background, pieces, nodes, panes } = await dissect(svg, pixels, pen));
                // A window has to know only the area that something inside it reaches.
                // An effect is counted from its whole frame, and glass and water show what lies beside the window: all of that has to be on the canvas.
                const seen = (p) => { p.span = reach(p, nodes); const shown = views(p).reduce((b, o) => { const c = overlap(b, o.box); o.span = join(o.span, c); return c; }, p.span); return p.fx ? p.span : shown; };
                moving = pieces.map(seen).reduce(join, EMPTY);
                panes = panes.filter(o => !o.gone && o.span !== EMPTY);
                sheet = null;
            };
            await pause();
            await cut();
            // When refresh() added or removed a page's own motion, which works only in the page's thread, the scene changes its painter. The previous
            // one paints until there is something to take over.
            const main = workerBroken || nodes.some(n => custom[n.kind]);
            painter = this.tell && main === this.onMain ? this.tell : main ? mainPainter() : hire(seatFor(this));
            const leaving = this.tell && this.tell !== painter;
            this.tell ||= painter;
            this.onMain = this.tell === local_;
            // The SVG disappears together with its CSS background, so the background colour is the lowest piece of the picture.
            const color = /^(transparent|rgba\(.*, 0\))$/.test(css.backgroundColor) ? '' : css.backgroundColor;
            // An opaque mesh over the whole picture is its own background: it covers a single-colour base anyway.
            const veil = pieces[0]?.fx === 'mesh' && pieces[0].node < 0 && !pieces[0].pane && inside(spread([.5, .5, full.w - .5, full.h - .5], invert(view)), pieces[0].zone);
            const bottom = () => (color || (veil && pixels) ? [plate(color || '#888', full, view, pixels ? 1 : 0), ...background] : background);
            // The browser clips an SVG to its frame; overflow: visible in CSS lets the motion out of it.
            const clip = (box) => {
                const edge = pixels || crop || css.overflow !== 'visible' ? edges(full) : WIDE;
                const b = spread(box, view);
                const step = Number.isInteger(dots) ? dots : 1; // Safari places a canvas only on whole CSS pixels
                const c = [Math.max(edge[0], Math.floor((b[0] - 1) / step) * step), Math.max(edge[1], Math.floor((b[1] - 1) / step) * step), Math.min(edge[2], Math.ceil((b[2] + 1) / step) * step), Math.min(edge[3], Math.ceil((b[3] + 1) / step) * step)];
                return { x: c[0], y: c[1], w: Math.max(1, c[2] - c[0]), h: Math.max(1, c[3] - c[1]) };
            };
            const measure = () => {
                if (!pieces.length) throw new Error('nothing moves in the picture (no data-move, or it is hidden)');
                area = clip(moving);
                // The canvas covers only the area where something moves; the still image shows the rest of a huge background.
                if (pixels && (area.w * area.h > .7 * full.w * full.h || css.borderRadius !== '0px')) area = full; // only the whole frame can be rounded
                if (!Number.isFinite(area.w * area.h)) throw new Error('a motion without an end: check the numbers in data-*');
            };
            const sprites = async () => {
                const list = pieces.filter(p => !p.fx);
                const frame = spread(edges(full), invert(view));
                const dot = 1 / Math.min(view[0], view[3]);
                const edge = crop || css.overflow !== 'visible' ? frame : WIDE;
                if (edge === frame) for (const p of list) { const shown = views(p).reduce((b, o) => overlap(b, o.box), frame); if (!inside(p.span, shown)) prune(p, nodes, shown, dot); }
                delete nodes.paths;
                for (const o of panes) if (o.shaped) {
                    const [x0, y0, x1, y1] = overlap(overlap([o.span[0] - 2 * dot, o.span[1] - 2 * dot, o.span[2] + 2 * dot, o.span[3] + 2 * dot], o.box), edge);
                    list.push(glaze(o, [x0, y0, Math.max(x1, x0 + dot), Math.max(y1, y0 + dot)], pen));
                }
                await pause();
                if (list.length) sheet = await atlas(list, view, svg, pen, dots < 1.5 && dots >= devicePixelRatio);
            };
            measure();
            await breath();
            check();
            if (pixels) {
                const paint = level < 0 ? null : grounds.get(svg);
                if (!paint || force || this.soil?.size !== size) this.lay(paint && { size, bitmap: this.ground(paint, full, dots, left + px, top + py, width, height) });
                const { soil } = this;
                if (soil) {
                    // Is the page still painting the ground? A visible scene starts without it, and any other lets the next in the queue go first.
                    // When it is ready, they will be built on it.
                    const eager = !this.canvas && !gap(svg) && !pieces.some(p => p.fx);
                    if (eager) await sprites();
                    const late = await Promise.race([soil.bitmap.then(() => false), (eager ? breath() : new Promise((done) => { setTimeout(done, 200); })).then(() => true)]);
                    check();
                    if (late) {
                        soil.bitmap.then((bitmap) => { if (this.soil === soil && (bitmap || !eager)) { this.size = ''; this.build(); } });
                        if (!eager) { this.size = ''; return; }
                        pixels = false;
                    }
                }
                if (pixels) {
                    const under = bottom();
                    const [back] = await Promise.all([under.length ? this.backdrop(under, full, view, pen, !soil) : null, sheet || breath().then(sprites)]);
                    const earth = await soil?.bitmap;
                    check();
                    this.soil = null;
                    const layers = [pen.hold(earth), back].filter(Boolean);
                    const { solid, most, file } = layers.length ? await ask(painter, { do: 'back', id: this.id, layers, framed: area !== full }, layers) : {};
                    if (file) still = { image: await layer(file), area: full };
                    if (!solid) {
                        pixels = false;
                        if (pieces.some(p => p.fx)) hint(svg, 'effects need a background that covers the whole picture');
                        else if (most > .6 && width * height > .25 * innerWidth * innerHeight) {
                            const { x, y, width: wide, height: tall } = svg.viewBox.baseVal;
                            const bars = !inside(spread([.5, .5, full.w - .5, full.h - .5], invert(view)), [x, y, x + wide, y + tall]);
                            hint(svg, `the background does not cover the whole picture, so it is painted slower: ${bars ? 'its frame has different proportions than the viewBox, give the SVG an aspect-ratio or preserveAspectRatio="xMidYMid slice"' : 'the first element has to cover the whole viewBox (and data-narrow), round corners need border-radius on the SVG'}`);
                        }
                    }
                }
                if (!pixels) {
                    if (pieces.some(p => p.fx || p.blend)) await cut();
                    measure();
                }
            }
            if (!pixels) {
                const under = bottom();
                if (under.length) {
                    const spot = clip(under.map(edges).reduce(join, EMPTY));
                    const layers = [await this.backdrop(under, spot, view, pen)];
                    check();
                    still = { image: masked ? print(layers[0]) : await layer(await ask(painter === local_ ? clerk() : painter, { do: 'still', layers }, layers)), area: spot };
                }
                if (!sheet) await sprites();
            }
            const moved = [view[0], 0, 0, view[3], view[4] - area.x, view[5] - area.y];
            const extra = [];
            for (const p of pieces) {
                if (!p.fx) continue;
                p.area = spread(p.zone, moved);
                if (p.around) p.around = spread(p.around, moved);
                p.middle = [(p.zone[0] + p.zone[2]) / 2, (p.zone[1] + p.zone[3]) / 2];
                if (p.fx === 'globe') { const tw = Math.min(2048, Math.round((p.area[2] - p.area[0]) * Math.PI / 4) * 4); p.map = await picture(svg, pen, p.map, tw, tw / 2); extra.push(p.map); }
                if (p.fx === 'relief') {
                    const [w, h] = [Math.round(p.area[2] - p.area[0]), Math.round(p.area[3] - p.area[1])];
                    // A relief that stands still needs only the rows within the frame and some spare for the blur of the bumps.
                    let lines = [0, h];
                    if (above(p, nodes).every(n => n.when || n.kind === 'glow')) {
                        const [first, spare] = [Math.round(p.area[1]), 2 * Math.round(13 * dots) + 32];
                        lines = [Math.max(0, Math.min(h - 1, -first - spare)), Math.min(h, Math.max(1, area.h - first + spare))];
                        Object.assign(p, { size: [w, h], from: lines[0] });
                    }
                    p.map = await picture(svg, pen, p.map, w, h, lines);
                    p.bump = p.bump ? await picture(svg, pen, p.bump, w, h, lines) : null;
                    extra.push(p.map, p.bump);
                }
                if (p.fx === 'swarm') { p.shapes = await Promise.all(p.shapes.map(s => (s[0] === '#' ? picture(svg, pen, s, 260) : s))); extra.push(...p.shapes.filter(s => typeof s !== 'string')); }
            }
            check();
            await pause();
            let past;
            if (leaving) {
                // From now on the scene has no painter: whatever would go to it waits.
                const { tell } = this;
                this.tell = (...message) => { late.push(message); };
                past = await ask(tell, { do: 'drop', id: this.id });
                // If the build failed in the meantime (the card took the context away), the next one must not ask a queue that nobody reads.
                this.tell = undefined;
                alive(); // from here on the build cannot be broken off by a change: the old painter has already given the scene away
                this.tell = painter;
                this.onMain = painter === local_;
            }

            // position and margin here too: motion.css may load separately and later than the first scene, and we measure the layer right away.
            const display = this.shows();
            const seat = (el, a) => {
                Object.assign(el.style, { position: 'absolute', margin: 0, left: `${left + px + a.x / dots}px`, top: `${top + py + a.y / dots}px`, width: `${a.w / dots}px`, height: `${a.h / dots}px`, zIndex: css.position === 'static' ? '' : css.zIndex, borderRadius: a.w === full.w && a.h === full.h ? css.borderRadius : 0, display });
            };
            if (bare) bed.style.position = 'relative';
            const glued = glue && !pixels && !this.plain && !this.onMain && area.w * area.h > GLUE && pieces.every(p => !views(p).length && !(p.wave >= 0) && !p.draw && !p.morph && ['', 'plus-lighter', 'screen'].includes(p.blend || ''));
            // A canvas is opaque or transparent, plain or WebGL, for good. A new one arrives, and the old image lies on top of it until its first
            // frame.
            if (this.canvas && (leaving || this.pixels !== pixels || this.glued !== glued)) { this.old.push(this.canvas, this.image); this.canvas = this.image = undefined; }
            // By the class and not by the opacity, which a page may set or carry through a transition, also on an SVG that our layers cover.
            const shown = svg.matches('.is-motion');
            this.image?.remove();
            this.image = still?.image;
            if (still) {
                seat(still.image, still.area);
                if (!shown) still.image.style.visibility = 'hidden'; // the SVG is still visible: the background alone would cover its moving parts before the painter shows them
                svg.after(still.image);
            }
            Object.assign(this, { pixels, glued });
            const fresh = !this.canvas;
            this.since = job;
            this.canvas ||= Object.assign(document.createElement('canvas'), { className: 'motion-layer', ariaHidden: 'true', width: area.w, height: area.h });
            seat(this.canvas, area);
            // Until the swap the SVG or the previous layers are still visible, and two translucent images on top of each other shine stronger. Barely
            // visible rather than hidden: otherwise an empty space would flash at the moment of the swap. The same goes for a canvas with the
            // previous build that nobody has shown yet.
            if (fresh ? !pixels || this.old.length : !shown) this.canvas.style.opacity = .01;
            if (still) still.image.style.opacity = this.canvas.style.opacity;
            for (const p of pieces) p.pane = panes.indexOf(views(p)[0]);
            const glass = panes.map((o) => { const { alpha, x, y, w, h, sx, sy, sw, sh } = o; return { up: panes.indexOf(views({ pane: o.up })[0]), alpha, x, y, w, h, sx, sy, sw, sh }; });
            if (this.onMain) for (const n of nodes) if (custom[n.kind]) n.move = custom[n.kind](n);
            this.parts = pieces.map((p) => { const { el } = p; delete p.el; return el; }); // elements of the page cannot be sent to a worker
            this.scrolls = nodes.some(n => n.kind === 'scroll' || steered(n.move));
            this.frames = framesOf(svg, bed);
            // A frame with only overflow-x also scrolls vertically by however much sticks out of it. Only one with something to scroll leads, unless
            // the page stands still.
            const range = el => el.scrollHeight - el.clientHeight;
            this.rail = this.frames.find(el => /auto|scroll/.test(styleOf(el, 'overflowY')) && range(el) > (range(root) > 1 ? el.clientHeight / 2 : 1)) || root;
            this.pin = this.scrolls && pinned(svg);
            this.scrolled = this.scrolls ? this.progress() : 0;
            const grown = pieces.find(p => p.fx === 'snowflake')?.every * 99 || 0; // what may not move from the start shows a finished crystal
            const data = { job, pixels: pixels ? pixelsUrl : null, extras: extraUrls(pieces.flatMap(p => [p.fx, p.draw && 'draw', p.morph && 'shape'])), card, glued, dots, sheet, pieces, nodes, panes: glass, x: area.x, y: area.y, w: area.w, h: area.h, view: moved, state: svg.dataset.state, cues: { ...signals.get(svg) }, leads: { ...numbers.get(svg) }, bed: this.asleep, scrolls: this.scrolls, scrolled: this.scrolled, still: tame(svg.dataset.still ?? grown), past };
            // The news of the first frame may be about an earlier build. It counts when that one has the same place and the same files, so there is
            // nothing to wait for: a page that reports a change in every frame is always one build ahead of the news.
            const { kit } = this;
            this.kit = JSON.stringify([area, data.extras]);
            if (fresh || kit !== this.kit) this.first = job;
            // A painter in the main thread shows the first frame before tell() returns, so reveal() has to know all this already.
            this.aside = still ? still.area.w * still.area.h * 4 : 0;
            this.pixelCount = full.w * full.h;
            this.weight = this.pixelCount * this.dear; // until the painter says how much it really is
            const canvas = !fresh ? undefined : this.onMain ? this.canvas : this.canvas.transferControlToOffscreen();
            this.tell({ do: 'scene', id: this.id, canvas, data }, [canvas, sheet, ...extra].filter(Boolean));
            sent = true;
            this.spoiled = 0;
            flush();
            if (holds.get(svg) !== undefined) this.freeze(holds.get(svg));
            if (job !== this.job) return; // the page's own motion crashed on this first frame
            (this.image || svg).after(this.canvas);
            // Columns, a link inside a line, display: contents: left and top do not count the same everywhere. We correct by as much as the layer
            // stands off.
            const [is, now] = [this.canvas.getBoundingClientRect(), svg.getBoundingClientRect()];
            const { e, f } = new DOMMatrix(styleOf(this.canvas, 'transform')); // this much the page itself is moving the layer (a card sliding in): not a mistake
            const off = [(now.left - is.left) / zoom + e + ml + px + area.x / dots, (now.top - is.top) / zoom + f + mt + py + area.y / dots];
            if (is.width && Math.abs(now.height / (height + mt + mb) - zoom) < .01 && Math.hypot(...off) > .05) for (const el of [this.canvas, this.image]) if (el) ['left', 'top'].forEach((side, i) => { el.style[side] = `${parseFloat(el.style[side]) + off[i]}px`; });
            // The picture has moved since its place was measured, and the layers with it: when it comes back, the next build may not take that for the same.
            if (Math.hypot(...spot(now, bed.getBoundingClientRect()).map((v, i) => v - stood[i])) > .05) this.size = '';
            if (tied && is.width) for (const el of [this.canvas, this.image]) if (el) moor(el);
            this.tie = tied && this.apart();
            this.askew = askew(this.canvas);
            if (bed !== this.bed) this.measure(bed);
            this.area = area;
            this.entry = nodes.some(n => n.cue === 'view') && signals.get(svg)?.view === undefined;
            this.follows = nodes.some(n => n.kind === 'follow' || gazing(n.move)) || pieces.some(p => ['water', 'swarm', 'fluid', 'relief'].includes(p.fx));
            this.outside = !inside(edges(area), edges(full));
            if (this.outside) for (const w of this.sights) w.observe(this.canvas);
            if (this.near) this.slide(true); else this.paintable(false);
        } catch (error) {
            if (job !== this.job) return; // already cleaned up
            if (!svg.isConnected) { this.stop(); return; }
            if (error !== STALE) evict(asked);
            if (error === STALE) { this.lay(null); this.force = true; if (wanted.length) this.fetch([...wanted]); else { this.spoiled += 1; this.build(true); } } // a hidden one will wait until it is visible
            if (this.force) { if (this.since === job) this.clear(); return; } // it is about to be built anew, and it would not send again a canvas that the painter never got
            console.warn('wingbeat:', error.message, svg);
            this.fail();
        } finally {
            this.making = false;
            if (!sent) { pen.free(); painter?.({ do: 'forget', id: this.id }); flush(); }
        }
    }

    /**
     * The answer says at which second the picture stands: whoever builds it anew, also without this scene and its painter, begins there. Only the answer to
     * the last question counts.
     */
    freeze(time) { const mine = this.frozen = {}; ask(this.tell, { do: 'seek', id: this.id, time }).then((at) => { if (mine === this.frozen && holds.get(this.svg) === null) holds.set(this.svg, at); }, () => {}); }

    /** Only the SVG remains, still, until someone calls refresh(). */
    fail() { this.clear(); this.svg.classList.remove('is-waiting'); this.svg.classList.add('is-shown'); this.failed = true; }

    /** The first frame of the painter is on the screen: only now do we hide the SVG, so nothing flashes. */
    reveal(job, bytes) {
        const { canvas, svg } = this;
        if (job < this.first) return; // a message about another picture
        this.weight = bytes + this.aside;
        this.dear = this.weight / this.pixelCount;
        const swap = () => {
            if (job < this.first) return;
            for (const el of [canvas, this.image]) if (el) el.style.opacity = '';
            this.sweep();
            svg.classList.add('is-motion');
            svg.classList.remove('is-waiting');
            if (!this.ready) { this.ready = true; svg.dispatchEvent(new CustomEvent('motion:ready', { bubbles: true })); }
            if (this.near) this.slide(true);
        };
        if (this.image) this.image.style.visibility = '';
        if (document.hidden || !this.image) swap(); else requestAnimationFrame(() => requestAnimationFrame(swap)); // the browser unpacks a large image only when it is to be seen
    }

    /** Gives the memory back: a picture far from the screen waits to be built again. */
    rest() { this.svg.classList.add('is-waiting'); this.clear(); }

    /**
     * Scroll progress: 0 when the picture comes in from the bottom (or the page is at the start), 1 when it has left at the top. In a sticky section
     * (position: sticky) from sticking to unsticking, or to the end of the page if that comes first.
     */
    progress() {
        const { rail } = this; // what scrolls: the page, or the frame the picture lies in
        const [at, tall, start] = rail === root ? [scrollY, innerHeight, 0] : [rail.scrollTop, rail.clientHeight, rail.getBoundingClientRect().top + rail.clientTop];
        const r = this.svg.getBoundingClientRect();
        const from = Math.max(0, r.top - start + at - tall);
        let [gone, all] = [at - from, r.bottom - start + at - from];
        if (this.pin) {
            const { el, above, way } = this.pin;
            const left = rail.scrollHeight - rail.clientHeight - at;
            gone = el.getBoundingClientRect().top - el.parentElement.getBoundingClientRect().top - above;
            all = (left + at > 1 ? Math.min(way, gone + left) : way) - 1; // minus the pixel that gets lost in rounding
        }
        return Math.max(0, Math.min(1, reduced.matches ? this.svg.dataset.stillScroll / 100 || 0 : gone / Math.max(1, all)));
    }

    scroll() {
        if (!this.scrolls || !this.tell) return;
        const to = this.progress();
        if (to !== this.scrolled) this.tell({ do: 'scroll', id: this.id, to: this.scrolled = to });
    }

    /** opaque: the canvas will be opaque, so nothing shows through the background. */
    async backdrop(background, area, view, pen, opaque) {
        const box = [(area.x - view[4]) / view[0], (area.y - view[5]) / view[3], area.w / view[0], area.h / view[3]];
        return raster([{ x: 0, y: 0, w: area.w, h: area.h, box, content: background.flatMap(p => p.content), refs: background.flatMap(p => [...p.refs]) }], area.w, area.h, this.svg, pen, undefined, opaque);
    }

    /** What lies under the picture on the page, painted by the page: this lets the canvas be opaque. null: cannot be done. */
    async ground(paint, { w, h }, dots, left, top, width, height) {
        const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.scale(dots, dots);
        try { return await paint(ctx, { left, top, width, height, dots }) === false ? null : await createImageBitmap(canvas); } catch (error) { console.warn('wingbeat:', error.message, this.svg); return null; }
    }

    /** A new ground (or none) in place of the previous one. */
    lay(soil) {
        this.soil?.bitmap.then(bitmap => bitmap?.close());
        this.soil = soil;
    }

    /** The previous layers, which were waiting for the first frame of the new ones. */
    sweep() { for (const el of this.old.splice(0)) el?.remove(); }

    /** kept: the painter still holds the scene and is only waiting for a new canvas. */
    clear(kept = false) {
        this.first = this.since = this.job += 1;
        this.lay(null);
        if (!kept) this.tell?.({ do: 'drop', id: this.id });
        this.sweep();
        this.canvas?.remove();
        this.image?.remove();
        this.svg.classList.remove('is-motion');
        this.canvas = this.image = undefined;
        if (!kept) { this.tell = undefined; retire(); }
        this.size = '';
        this.weight = 0;
    }

    stop() {
        for (const w of this.watchers) w.disconnect();
        clearTimeout(this.timer);
        queue.delete(this);
        this.clear();
        this.svg.classList.remove('is-waiting');
        if (this.svg.getAttribute('viewBox') === this.narrow) this.svg.setAttribute('viewBox', this.wide);
        for (const url of [...this.svg.querySelectorAll('image')].map(address)) { photos.delete(url); arrived.delete(url); } // another scene will get them from the browser's cache
        scenes.delete(this.svg);
        // It is no longer on the page. Nothing of ours may hold it, or it would never leave the memory, so all that waits for its return is an observer
        // that lives as long as the picture itself.
        if (!this.svg.isConnected) new ResizeObserver(([{ target }], me) => { if (target.isConnected) { me.disconnect(); setTimeout(scan); } }).observe(this.svg);
    }
}

// ---------- the page ----------
/** The motion ends (pause, level 5): nobody waits for entrances any more, and those halfway through finish at once, so that nothing stays invisible. */
const enterAll = () => { for (const [svg, s] of scenes) { s.enter(); for (const [name, on] of Object.entries(signals.get(svg) || {})) play(svg, name, { back: !on }); lead(svg, numbers.get(svg)); } };
let chosen = false; // a pause switched on by the visitor
const stopAll = () => { for (const s of [...scenes.values()]) s.stop(); };

// A hidden picture does not notice that it has been taken off the page: its size was nothing before too. And our layers may go without it. So we look now
// and then, while the page changes. Not at once: whoever throws out every node it does not know would go round with us in circles.
let sweep = 0;
new MutationObserver(() => {
    sweep ||= setTimeout(() => { sweep = 0; for (const s of scenes.values()) if (s.svg.isConnected) s.follow(); else s.later(); }, 200);
}).observe(document, { childList: true, subtree: true });

/** Finds new [data-motion] pictures and lets go of those that are gone. Called by itself at the start and after a Turbo navigation. */
export function scan() {
    label();
    for (const s of [...scenes.values()]) if (!s.svg.isConnected || !('motion' in s.svg.dataset)) s.stop();
    const fresh = [];
    for (const svg of document.querySelectorAll('svg[data-motion]')) if (!scenes.has(svg)) {
        if (svg.viewBox.baseVal?.width) { const spot = fold(svg); fresh.push([svg, gap(spot), spot !== svg]); }
        else hint(svg, 'a picture with data-motion needs viewBox="x y width height"');
    }
    for (const [svg, far, folded] of fresh) scenes.set(svg, new Scene(svg, far, folded));
    // The worker of the nearest scene also takes the extras of the neighbouring scenes. A plain canvas needs draw.js and morph.js at most.
    if (!pixelsUrl || workerBroken || !fresh.length) return;
    const names = [];
    const near = innerHeight * 1.5;
    let first, limit = near;
    let pixels = null;
    for (const [svg, far] of fresh) if (far < near) {
        if (far < limit) { first = svg; limit = far; }
        if (svg.querySelector('[data-draw]')) names.push('draw');
        if (svg.querySelector(SHAPES)) names.push('shape');
        if (svg.dataset.motion === 'canvas') continue;
        pixels = pixelsUrl;
        for (const el of svg.querySelectorAll('[data-move]')) names.push(el.dataset.move.trim());
    }
    if (first) hire(seatFor(scenes.get(first)))({ do: 'warm', pixels, extras: extraUrls(names) });
}
/** After a change of the picture or its colours (e.g. switching the theme): draws the bitmaps anew. */
export const refresh = (svg) => { for (const s of svg ? [scenes.get(svg)] : scenes.values()) if (s) { s.type = null; if (s.wait) s.wait.old = true; s.build(true); } };
/**
 * Starts the data-move="cue" and "burst" motions with this name; back: back to the beginning (e.g. when the cursor leaves). A signal is never lost:
 * when the scene is not built yet, or motion is paused or switched off (reduced motion), the final pose shows at once.
 */
export const play = (svg, name, { back = false } = {}) => {
    if (!svg) return;
    signals.set(svg, { ...signals.get(svg), [name]: !back });
    const s = scenes.get(svg);
    s?.tell?.({ do: 'play', id: s.id, name, back, jump: paused || reduced.matches });
};
/**
 * Sets the numbers that lead the motions with data-lead: lead(svg, { volume: .4 }). The picture gets there softly in time seconds, from where it is
 * and with the speed it has; .03 is for a finger, 0 = at once. So is a time that is negative, endless or not a number, and the longest one is an
 * hour. Like a signal, a number is never lost: a scene built later has it in its first frame.
 */
export const lead = (svg, to = {}, { time = .3 } = {}) => {
    if (!svg) return;
    const all = { __proto__: null };
    for (const name in to) if (Number.isFinite(Number(to[name]))) all[name] = tame(Number(to[name])); else hint(svg, `lead: "${name}" is not a number`);
    numbers.set(svg, Object.assign(numbers.get(svg) || { __proto__: null }, all));
    const s = scenes.get(svg);
    s?.tell?.({ do: 'lead', id: s.id, to: all, time: reduced.matches || !(time > .001 && time < Infinity) ? 0 : Math.min(time, 3600) }); // a paused painter goes at once by itself
};
/**
 * The ground of a scene without a background of its own. Without a card a transparent canvas is expensive, so the page paints into it what lies under
 * it anyway: paint(ctx, { left, top, width, height, dots }), where left and top give the position of the picture in its parent, and (0, 0) on ctx is
 * the corner of the picture. With a card nothing changes: the scene stays transparent. Returning false also leaves it transparent.
 */
export const ground = (svg, paint) => { grounds.set(svg, paint); if (level >= 0) scenes.get(svg)?.build(true); };
/**
 * A still image from the page's canvas (e.g. a section background painted once): a ready <img> with a blob: address, without holding up the page.
 * canvas.toBlob packs the PNG in the main thread, and in Chrome it waits for an idle moment, at page start for as long as a second. A Firefox that
 * does not allow reading a canvas rejects the promise, because the image would show nothing but stripes: the page should then keep the canvas itself
 * or a CSS background.
 */
export async function poster(canvas) {
    if (masked) throw new Error('the browser does not allow reading a canvas');
    const pack = async (tell) => { const layers = [await createImageBitmap(canvas)]; return load(await ask(tell, { do: 'still', layers }, layers)); };
    return pack(clerk()).catch(() => pack(mainPainter()));
}
// Veils: element -> what fades above it. The clock starts when the element is visible in the window; until then the veil covers all of it.
const veils = new Map();
const GRAIN = 16; // page px per veil pixel: it is a background without fine detail, so roughly is enough
const sight = new IntersectionObserver((list) => {
    for (const { target, isIntersecting } of list) {
        const veil = isIntersecting && veils.get(target);
        if (!veil) continue;
        sight.unobserve(target);
        veil.clock.play();
        lay(target); // the page may have moved since the veil was put on
        fading ||= requestAnimationFrame(fade);
    }
});
let fading = 0; // one clock for all veils
function fade() {
    fading = 0;
    for (const [element, veil] of veils) {
        const { progress } = veil.clock.effect.getComputedTiming();
        if (progress === null) continue; // the element is not visible yet
        if (progress === 1) { lift(element); continue; }
        show(veil, 1 - progress);
        fading ||= requestAnimationFrame(fade);
    }
}
const show = ({ g, cloth }, alpha) => { g.globalAlpha = alpha; g.drawImage(cloth.canvas, 0, 0); };
/** Paints on the veil what lies under it, at the place where it really is. When the page cannot do it (an error in paint), the element stays unveiled. */
function lay(element) {
    const { g, cloth, paint } = veils.get(element);
    const rect = g.canvas.getBoundingClientRect();
    const [width, height] = [rect.width, rect.height].map(v => Math.ceil(v / GRAIN) || 1); // a hidden one has size 0
    for (const { canvas } of [g, cloth]) Object.assign(canvas, { width, height });
    g.globalCompositeOperation = 'copy';
    cloth.scale(width / rect.width, height / rect.height);
    try { paint(cloth, rect); show({ g, cloth }, 1); } catch (error) { console.warn('wingbeat:', error.message, element); lift(element); }
}
function lift(element) {
    const { g, position, isolation, done } = veils.get(element);
    veils.delete(element);
    sight.unobserve(element);
    g.canvas.remove();
    element.classList.remove('is-veiled');
    element.style.isolation = isolation;
    // A picture of the engine inside already positions its layers from the element: it would give it relative itself too.
    if (!element.querySelector('svg[data-motion]')) element.style.position = position;
    done();
}
const liftAll = () => { for (const element of [...veils.keys()]) lift(element); };
document.addEventListener('focusin', ({ target }) => { for (const element of [...veils.keys()]) if (element.contains(target)) lift(element); }); // whoever enters by keyboard sees the element at once
/**
 * A card appearing without opacity: the element stands ready, and a veil in the background colour fades above it. For the light mode (.fx-slow): at
 * every change of opacity a Firefox without a card repaints the element and what lies under it, while a small canvas stretched in CSS is composited
 * separately, almost for free.
 * Under the element there is either a uniform, opaque colour (color; a canvas does not know var()), or whatever paint(ctx, rect) paints: rect is the
 * place of the veil in the window, and (0, 0) on ctx is its corner, in page px. The resolution is low (GRAIN), so fine detail gets lost. It is called
 * twice: at the start and just before the fading.
 * spare: how many px the veil sticks out beyond the element, one number or [top, right, bottom, left]; a negative one uncovers it.
 * The veil covers at once, so put it on in advance; it fades only when the element shows up in the window: after wait ms, for time ms, along the CSS
 * curve ease. During that time the element has the class is-veiled. Returns a promise that is fulfilled when nothing covers the element any more,
 * also when someone has entered it by keyboard. It is a rectangle even over a rounded element: a canvas clipped by an arc would lose its separate
 * layer, and a corner in the background colour does not stand out from the background.
 */
export async function unveil(element, { color, paint = (ctx) => { ctx.fillStyle = color; ctx.fillRect(0, 0, 1e5, 1e5); }, spare = 1, wait = 0, time = 650, ease = 'cubic-bezier(.2, .7, .2, 1)' }) {
    if (reduced.matches || element.matches(':focus-within')) return;
    if (!veils.has(element)) {
        // Bad data throws an error before anything changes: the element then stays unveiled. The clock has no element and no keyframes: the browser
        // computes only the curve.
        const clock = new Animation(new KeyframeEffect(null, null, { delay: wait, duration: time, easing: ease, fill: 'both' }));
        const by = [0, 1, 2, 3].map(i => spare[i] ?? spare);
        if (!by.every(Number.isFinite)) throw new TypeError('spare is a number or [top, right, bottom, left]');
        element.classList.add('is-veiled'); // before the measurement: the page may put the element in place only with this class
        const css = getComputedStyle(element);
        if (css.overflow !== 'visible') hint(element, 'overflow clips the veil, so a border shows, and round corners cost as much as opacity: veil the parent');
        // Counted from the outer edge of the border. To the right and down at most to the edge of the page, because any further would enlarge it.
        const at = element.getBoundingClientRect();
        [root.clientWidth - at.right, root.scrollHeight - scrollY - at.bottom].forEach((room, i) => { if (room >= 0) by[i + 1] = Math.min(by[i + 1], room); });
        const [top, right, bottom, left] = ['Top', 'Right', 'Bottom', 'Left'].map((side, i) => parseFloat(css[`border${side}Width`]) + by[i]);
        const [g, cloth] = [0, 1].map(() => document.createElement('canvas').getContext('2d')); // the veil, and what is on it when it is whole
        Object.assign(g.canvas, { className: 'motion-layer', ariaHidden: 'true' });
        Object.assign(g.canvas.style, { position: 'absolute', top: `${-top}px`, left: `${-left}px`, width: `calc(100% + ${left + right}px)`, height: `calc(100% + ${top + bottom}px)`, zIndex: 2147483647, pointerEvents: 'none' });
        const { position, isolation } = element.style;
        const veil = { g, cloth, paint, clock, position, isolation };
        veil.gone = new Promise((done) => { veil.done = done; });
        veils.set(element, veil);
        if (css.position === 'static') element.style.position = 'relative';
        element.style.isolation = 'isolate'; // the veil's z-index counts only inside, so it does not cover the page header
        element.append(g.canvas);
        sight.observe(element);
        lay(element);
    }
    await veils.get(element)?.gone;
}
/**
 * Your own motion: ({ by, every, el… }) => (t, look, progress) => ({ x, y, turn, sx, sy, alpha }); el is the element, read your own data-* from it.
 * Name the third argument and you get the scroll progress 0..1, like the scroll motion. Such a scene is painted in the main thread.
 */
export const addMove = (name, make) => { custom[name] = make; };
/**
 * An effect from another file, for data-move="name". The painter imports the file only when a picture uses the effect, usually in a worker, so it may
 * import nothing itself.
 *   file: its whole address, new URL('./lens-paint.js', import.meta.url).href; it goes through the import map of the page. The file exports
 *       createEffects(the) => { name(piece, node, stage) => [blocks] } and, when it has a kernel, KERNEL and ROOM, see docs/internals.md.
 *   knows: its attributes, written as in KNOWS;
 *   read(el, piece): what else goes to the painter with the piece (plain data): attributes that are not numbers, and spare: how far beyond the
 *       element it paints or reads, in units of the picture. An error thrown here is a hint for the author.
 * It may also come when the pictures are already there: those that use it are built again.
 */
export function addEffect(name, { file, knows = '', read }) {
    if (files[name] || name in KNOWS) { if (files[name] !== file) console.warn(`wingbeat: addEffect("${name}"): this name is taken`); return; }
    files[name] = file;
    KNOWS[name] = knows;
    readers[name] = read;
    EFFECTS.push(name);
    for (const [svg, s] of scenes) if (svg.querySelector(`[data-move~="${name}"]`)) s.build(true);
}
const label = () => { for (const b of document.querySelectorAll('[data-motion-toggle]')) b.setAttribute('aria-pressed', String(paused)); };
export function pause(on = !paused) { chosen = on; hold(on); }
function hold(on) {
    paused = on;
    tellAll({ do: 'hold', on });
    if (on) enterAll();
    root.classList.toggle('motion-paused', on);
    label();
}
/** Stops the picture at the given second, also when it leaves the screen and returns; seek(svg, false) lets it go on. */
export const seek = (svg, time = null) => {
    if (!svg) return;
    if (!Number.isFinite(Number(time))) { hint(svg, `seek: "${time}" is not a number`); return; }
    if (time !== null && time !== false) time = tame(time);
    const s = scenes.get(svg);
    holds.set(svg, time === false ? undefined : time); // also for a scene that is yet to be built
    if (s?.tell) s.freeze(time);
    return s?.pixels;
};
/**
 * For measurements: how many frames the painters drew (together, and each on its own in crew), how many ms the longest one takes and how much memory
 * they use. stats(svg): for one second counts the cost of this scene's elements, starting from the most expensive: in how many 64×16 tiles each is
 * painted per frame, and how much memory it takes.
 */
export async function stats(svg) {
    const s = scenes.get(svg);
    if (svg) return s ? (await import('./meter.js')).table(s, ask, urlOf('./meter.js')) : [];
    const all = await Promise.all(painters().map(tell => ask(tell, { do: 'count' }).catch(() => ({ drawn: 0, spent: 0, bytes: 0 }))));
    const sum = (key) => all.reduce((x, c) => x + c[key], 0);
    return { worker: crew.length > 0, drawn: sum('drawn'), ms: Math.max(0, ...all.map(c => c.spent)), megabytes: mega(sum('bytes')), level, scenes: scenes.size, crew: all };
}

// Scrolling does not stop the motion: a worker paints beside the main thread. Only scenes painted in the main thread stand still (the fallback
// without a worker, the page's own motions), and only on weak hardware, because they would really take time away from scrolling. Those led by
// scrolling go on.
let scrolling = 0;
let moving = 0;
// The painters may have time to spare while the browser itself stutters: without a card it composites all the page's translucent layers every frame.
// It shows only in the gaps between frames while scrolling. A third of the time lost is a reason to switch to light mode.
let beat = 1000 / 60; // how often, in ms, the screen gives a frame, measured in quiet
let watching = 0;
let scrolledAt = 0;
let before = 0;
let spent = 0;
let wasted = 0;
let quick = 0; // how many frames in a row came faster than the limit allows
const watch = (now) => {
    const gap = now - before;
    quick = gap < SPARSE ? quick + 1 : 0;
    if (quick > 5 && beat > SPARSE) { limited(0); wait = 5000; }
    // With a 33 ms limit, a frame late by one tick of the screen takes 50.
    if (before && gap < 1000) { spent += gap; if (gap > Math.max(24, beat * (beat > SPARSE ? 1.3 : 1.6))) wasted += gap - beat; }
    before = now;
    if (spent > 900) { if (wasted > spent * .3) onLevel(0); spent = wasted = 0; }
    watching = level < 0 && now - scrolledAt < (beat > SPARSE ? 500 : 150) ? requestAnimationFrame(watch) : before = 0;
};
/**
 * Firefox with a card: the painter hardly uses the CPU, so it will not notice by itself that the card cannot keep up with compositing the page, and
 * before any scrolling nobody else is watching. Rare frames mean exactly that, unless it turns out to be a limit of the browser. A pause of half a
 * second or more means something else: the page was in the background or got stuck. Returns the gaps of 21 frames.
 */
async function strained() {
    const gaps = await rhythm(21);
    const rare = gaps.reduce((all, gap) => all + gap) > 21 * SPARSE && Math.max(...gaps) < 500;
    if (rare && glue && level < 0) gauge(0).then(() => { if (!cap && !document.hidden) onLevel(0); });
    return gaps;
}
// The first seconds say nothing about the hardware: the page is still loading and the scenes are being built.
let settled = false;
setTimeout(async () => {
    settled = true;
    if (level < 0) beat = Math.min(34, (await strained()).sort((a, b) => a - b)[10]);
}, 2500);
addEventListener('scroll', () => {
    scrolledAt = performance.now();
    if (settled && level < 0 && !watching && !document.hidden) watching = requestAnimationFrame(watch);
    if (level < 0 || level > 4 || paused || !local_) return;
    if (!scrolling) local_({ do: 'hold', on: 'brief' });
    clearTimeout(scrolling);
    scrolling = setTimeout(() => { scrolling = 0; local_({ do: 'hold', on: paused }); }, 140);
}, { passive: true });

/** Tells the workers that the page is moving, and a second after the last movement, when the browser has caught up, that it stands still. */
function roll() {
    const tell = (on) => { for (const c of crew) c?.tell({ do: 'roll', on }); };
    if (!rolling) tell(true);
    clearTimeout(rolling);
    rolling = setTimeout(() => { rolling = 0; tell(false); }, 1000);
}

// Whoever jumps to a distant scene (an anchor, the End key, fast scrolling) does not wait for the observer, which speaks up only after a frame.
// capture: also scrolling inside the page that does not reach the window.
addEventListener('scroll', (e) => {
    if ([...scenes.values()].some(s => s.rail === e.target)) scrolledAt = performance.now(); // the frame in which the pictures travel
    if (starved) roll();
    moving ||= requestAnimationFrame(() => { moving = 0; for (const s of scenes.values()) { s.bare(); if (s.near) { s.slide(); s.scroll(); } else if (s.asleep) s.nap(); } });
}, { passive: true, capture: true });

let pointer = null;
let pointed = -Infinity; // when the cursor last moved
/**
 * The scene looks at the centre of a rectangle in the window. full: all the way in its direction, because on a phone a proportional move of the eyes
 * is 2 pixels and nobody will notice it.
 */
const stare = (s, { left, top, width, height }, full = false) => {
    const [x, y] = [left + width / 2, top + height / 2];
    const r = s.svg.getBoundingClientRect();
    const wide = s.svg.dataset.look === 'window'; // the gaze takes in the whole window, not just the picture
    const off = (v, from, span, all) => (v - from - span / 2) / (wide ? all * .45 : Math.max(span, 300) / 2);
    const to = [off(x, r.left, r.width, innerWidth), off(y, r.top, r.height, innerHeight)];
    const k = full ? 1 / Math.max(Math.abs(to[0]), Math.abs(to[1]), .01) : 1;
    const [lx, ly] = to.map(v => Math.max(-1, Math.min(1, v * k)));
    s.glancing = full;
    // And water and light in canvas pixels: the SVG may have padding, and the page a scale.
    const c = (s.canvas || s.svg).getBoundingClientRect();
    s.tell?.({ do: 'look', id: s.id, x: lx, y: ly, px: (x - c.left) * s.area.w / (c.width || 1), py: (y - c.top) * s.area.h / (c.height || 1) });
};
addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    pointed = performance.now();
    if (!pointer) requestAnimationFrame(() => { for (const s of scenes.values()) if (s.follows && s.near) stare(s, pointer); pointer = null; });
    pointer = { left: e.clientX, top: e.clientY, width: 0, height: 0 };
}, { passive: true });
/**
 * Glances without a cursor: data-glance on the SVG is a selector of things worth a look. The character looks straight ahead, glances for a moment at
 * one of these things, if it is visible, and looks back: also when paused and off screen, so that nobody finds it later with its head turned away.
 * The cursor comes first.
 */
function glance() {
    const away = [...scenes.values()].filter(s => s.glancing);
    for (const s of away) stare(s, s.svg.getBoundingClientRect());
    let next = false;
    if (!away.length && !document.hidden && !paused && performance.now() - pointed > 5000) for (const s of scenes.values()) {
        if (!s.follows || !s.near || !s.svg.dataset.glance) continue;
        let spots = [];
        try { spots = [...document.querySelectorAll(s.svg.dataset.glance)].map(el => el.getBoundingClientRect()).filter(r => r.width && r.bottom > 0 && r.top < innerHeight); } catch (error) { hint(s.svg, `data-glance: ${error.message}`); }
        if (!spots.length) continue;
        stare(s, spots[Math.floor(Math.random() * spots.length)], true);
        next = true;
    }
    setTimeout(glance, (next ? 900 : 2500) + (next ? 900 : 3000) * Math.random());
}
setTimeout(glance, 3000);
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-motion-toggle]')) pause(); });
// The window on another monitor: sizes in CSS have not changed, so ResizeObserver is silent. make() checks by itself whether there is anything to do.
const watchDots = () => matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => { watchDots(); for (const s of scenes.values()) s.build(); }, { once: true });
watchDots();
document.addEventListener('turbo:before-cache', () => { stopAll(); liftAll(); }); // a clean SVG stays in Turbo's cache
document.addEventListener('turbo:load', scan);
document.addEventListener('turbo:frame-load', scan);
reduced.addEventListener('change', () => {
    hold(reduced.matches || chosen);
    if (reduced.matches) liftAll();
    for (const [svg, s] of scenes) {
        if (s.near) s.scroll();
        if (svg.querySelector('[data-draw]')) s.build(true);
    }
});
// A page in a hidden tab, or put away into the back/forward cache, is alive, and its workers would go on computing in the background: in Safari
// nothing stops them there.
document.addEventListener('visibilitychange', () => tellAll({ do: 'away', on: document.hidden }));
addEventListener('pagehide', () => tellAll({ do: 'away', on: true }));
addEventListener('pageshow', () => tellAll({ do: 'away', on: document.hidden }));

// Without GPU acceleration we do not wait for stutter. ?fx=slow switches this mode on by hand, for a preview on strong hardware.
/** Whether to start in light mode. A promise only when a worker has to be asked, see the end of the file. */
function weakHardware() {
    if (GECKO) starved = handPainted(); // also when the address or the remembered level decides anyway
    if (starved || new URLSearchParams(location.search).get('fx') === 'slow') return true;
    try { if (sessionStorage.getItem('motion-floor')) return true; } catch { /* storage blocked */ }
    if (GECKO) return false;
    if (SAFARI || workerBroken) return cardless() ?? true;
    // The first WebGL context holds up its thread for about 0.1 s, so a painter in a worker creates it. When it cannot, or stays silent, we ask here.
    return Promise.race([ask(clerk(), { do: 'cardless' }).catch(() => null), new Promise((done) => { setTimeout(done, 1000); })]).then(answer => answer ?? cardless() ?? true);
}
/**
 * Firefox does not say that it composites the page on the CPU: it ignores failIfMajorPerformanceCaveat by default and gives the name of a card even
 * then. What gives it away is a canvas, which the card accelerates only together with the page: a card takes commands straight away, a CPU paints
 * each one at once. Three separate ticks count (the clock ticks every 1 ms): a busy computer can hold up a page for long, but not three times in so
 * short a test.
 */
function handPainted() {
    const [from, to] = [0, 1].map(() => Object.assign(document.createElement('canvas'), { width: 256, height: 256 }).getContext('2d'));
    from.fillStyle = 'rgba(9, 9, 9, .5)';
    from.fillRect(0, 0, 256, 256);
    to.setTransform(1, .02, 0, 1, .5, .5);
    let ticks = 0;
    let was = performance.now();
    for (let i = 0; i < 64 && ticks < 3; i += 1) {
        to.drawImage(from.canvas, 0, 0);
        const now = performance.now();
        if (now - was >= 1) { ticks += 1; was = now; }
    }
    return ticks > 2;
}
/**
 * Pictures in distant sections will be built too, so those sections have to be laid out. All at once that is 50 ms on an old computer: they go one by
 * one, while the painter looks for a card.
 */
async function unfold() { for (const svg of scenes.keys()) { if (tired()) await breath(); gap(svg); } }
if (reduced.matches) hold(true);
scan();
// Whoever imports this file waits for the answer: they already find the right level and the fx-slow class. Scenes are built only after them, because
// they may have added a motion or a ground of their own. A known answer must not go through await: in Safari a second module importing the same file
// does not wait for it and would start before the answer.
let weak = weakHardware();
if (weak.then) { unfold(); weak = await weak; }
if (weak) change(floor = 0);
else card = !!navigator.userAgentData;
glue = GECKO && !starved;
setTimeout(() => { building = false; work(); });
