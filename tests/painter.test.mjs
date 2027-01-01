// The real painter (painter.js and pixels.js) in Node: the clock is moved by hand, and the canvas is an array of pixels that receives only what the
// engine handed over.
// The most frequent question: whether an image painted lazily is the same as that very moment painted from scratch (seek).
//
//   node tests/painter.test.mjs [part of a test name] [seed] [rounds];
//   MOTION=directory checks another copy of the engine, SHOTS=directory saves the images that differ
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

let clock = 5000;
let serial = 0;
const [ticks, timers] = [new Map(), new Map()];
const later = (list, f, at) => { list.set(serial += 1, { f, at }); return serial; };
performance.now = () => clock;
Object.assign(globalThis, {
    document: {}, requestAnimationFrame: f => later(ticks, f), cancelAnimationFrame: id => ticks.delete(id), setTimeout: (f, ms) => later(timers, f, clock + (ms < 2 ** 31 ? ms : 0)), clearTimeout: id => timers.delete(id),
    ImageData: class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } },
    // Bitmaps from the main thread are ready pixels here, so the canvas from which the painter reads them simply gives them back: whole or a cut-out.
    OffscreenCanvas: class {
        constructor(width, height) { Object.assign(this, { width, height }); }
        getContext() {
            const idle = () => {};
            return { canvas: this, drawImage: (image, ...area) => { this.image = area.length > 4 ? cutout(image.image || image, ...area) : image; }, getImageData: (x, y, w, h) => (w === this.image.width && h === this.image.height ? this.image : cutout(this.image, x, y, w, h)),
                putImageData: idle, setTransform: idle, clearRect: idle, fillRect: idle, createLinearGradient: () => ({ addColorStop: idle }),
                createPattern: idle, beginPath: idle, moveTo: idle, bezierCurveTo: idle, closePath: idle, fill: idle, stroke: idle };
        }
    },
});
/** A piece of a bitmap remembers where it lay (from), and open counts those that nobody has closed. */
globalThis.createImageBitmap = async (image, ...from) => { createImageBitmap.open += 1; return { ...cutout(image, ...from), from, close() { createImageBitmap.open -= 1; } }; };
createImageBitmap.open = 0;
const cutout = ({ data, width }, x, y, w, h) => { const out = new Uint32Array(w * h); const px = new Uint32Array(data.buffer); for (let r = 0; r < h; r += 1) out.set(px.subarray((y + r) * width + x, (y + r) * width + x + w), r * w); return { data: new Uint8ClampedArray(out.buffer), width: w, height: h }; };
const url = (file) => (process.env.MOTION ? pathToFileURL(`${process.env.MOTION}/${file}`) : new URL(`../src/${file}`, import.meta.url)).href;
const engine = await import(url('painter.js'));
engine.files.lens = ['ui/lens-paint']; // what addEffect does on a page
const { EASE, MOVES, REST, createPainter, extras, invert, local } = engine;

const run = (frames = 1, ms = 1000 / 60) => {
    for (; frames > 0; frames -= 1) {
        const end = clock + ms;
        for (const [id, { f, at }] of [...timers].sort((a, b) => a[1].at - b[1].at)) if (at <= end && timers.delete(id)) { clock = Math.max(clock, at); f(); }
        clock = end;
        const now = [...ticks.values()];
        ticks.clear();
        for (const { f } of now) f(clock);
    }
};
const clean = () => { ticks.clear(); timers.clear(); clock = 5000; };
const fail = (text) => { throw new Error(text); };

// ---------- scenes ----------
const I = [1, 0, 0, 1, 0, 0];
const node = (kind, rest = {}) => ({ kind, every: 6, delay: 0, density: 1, origin: [0, 0], rest: I, back: I, parent: -1, ...rest });
/** A motion led by a number; loop: it goes round. */
const led = (lead, kind, rest = {}, loop = false) => node(kind, { lead, every: 1, ends: !loop, ...rest });
const keys = (...list) => list.map(([at, pose]) => ({ at, ease: 'linear', ...pose }));
const rgba = ([r, g, b, a = 255]) => (r | g << 8 | b << 16 | a << 24) >>> 0;
const bitmap = (w, h, color) => { const px = new Uint32Array(w * h); for (let i = 0; i < px.length; i += 1) px[i] = rgba(typeof color === 'function' ? color(i % w, Math.floor(i / w)) : color); return px; };
const picture = (w, h, color = (x, y) => ((x >> 4) + (y >> 4) & 1 ? [240, 200, 40] : [230, 90, 30])) => ({ data: new Uint8ClampedArray(bitmap(w, h, color).buffer), width: w, height: h, close() {} });
/**
 * Pieces: { x, y, w, h, fill: a colour or (x, y) => colour, fine: the same for the second bitmap, twice as dense } or { fx, zone: [x0, y0, x1, y1] }.
 * rest.panes: windows { alpha, up } and, when they have a shape, { x, y, w, h, fill }.
 */
function scene(w, h, back, pieces, nodes = [], rest = {}) {
    const panes = (rest.panes || []).map(o => ({ up: -1, alpha: 1, x: 0, y: 0, w: 0, h: 0, sw: 0, ...o }));
    const arts = [...pieces.filter(p => !p.fx), ...panes.filter(o => o.fill)];
    for (const p of pieces) if (p.fine) arts.push(p.fine = { w: 2 * p.w, h: 2 * p.h, fill: p.fine });
    const sheet = arts.length ? picture(Math.max(...arts.map(p => p.w)), arts.reduce((sum, p) => sum + p.h, 0), [0, 0, 0, 0]) : null;
    let sy = 0;
    for (const p of arts) {
        const px = bitmap(p.w, p.h, p.fill);
        for (let y = 0; y < p.h; y += 1) new Uint32Array(sheet.data.buffer).set(px.subarray(y * p.w, (y + 1) * p.w), (sy + y) * sheet.width);
        Object.assign(p, { sx: 0, sy, sw: p.w, sh: p.h });
        sy += p.h;
    }
    const effect = ({ zone: [x0, y0, x1, y1] }) => ({ colors: [], shapes: ['sphere'], every: 6, delay: 0, pin: '', area: [x0, y0, x1, y1], middle: [(x0 + x1) / 2, (y0 + y1) / 2] });
    return { w, h, back: picture(w, h, back), sheet, nodes, view: I, dots: 1, cues: {}, scrolled: 0, ...rest, panes, pieces: pieces.map(p => ({ pane: -1, node: -1, flip: -1, anchor: -1, wave: -1, frame: null, ...(p.fx && effect(p)), ...p })) };
}
/** A scene with a painter of its own; painter: add it to someone else's. */
function stage(painter) {
    const events = painter?.events || [];
    const paint = painter?.paint || createPainter({ problem: (id, text, lost) => events.push({ id, text, lost }) });
    const id = Math.random();
    const canvas = Object.assign(new EventTarget(), { puts: 0, area: 0, given: 0, sized: 0, px: null });
    for (const side of ['width', 'height']) { let size = 0; Object.defineProperty(canvas, side, { get: () => size, set(to) { size = to; canvas.sized += 1; canvas.px = []; } }); } // like the real one: a new size clears it
    canvas.getContext = () => ({
        m: I,
        putImageData(image, left, top, x, y, w, h) {
            canvas.puts += 1;
            canvas.area += w * h;
            canvas.given += image.width * image.height;
            if (canvas.px.length !== canvas.width * canvas.height) canvas.px = new Uint32Array(canvas.width * canvas.height);
            const from = new Uint32Array(image.data.buffer, image.data.byteOffset, image.width * image.height);
            for (let r = y; r < y + h; r += 1) canvas.px.set(from.subarray(r * image.width + x, r * image.width + x + w), (top + r) * canvas.width + left + x);
        },
        // A plain canvas: the image is a list of what has been pasted since the last clearing.
        setTransform(...m) { this.m = m; },
        clearRect(...area) { canvas.puts += 1; canvas.px = area; },
        drawImage({ from = [] }, ...where) { canvas.px.push(this.globalAlpha, ...this.m, ...from, ...where); }, // where the bitmap lay in the common one, and its place
        fillRect() {},
    });
    let fresh = true;
    const tell = (what, rest) => { fresh ||= what === 'drop'; return paint({ do: what, id, ...rest }); };
    /** As in motion.js: the background goes first, and the canvas only when it is new. */
    const files = ({ pieces }) => extras(pieces.flatMap(p => [p.fx, p.draw && 'draw', p.morph && 'shape'])).map(name => url(`${name}.js`));
    const send = ({ back, ...data }) => { const mine = fresh ? canvas : undefined; fresh = false; return tell('scene', { canvas: mine, data: { x: 0, y: 0, card: false, pixels: url('pixels.js'), extras: files(data), ...data } }); };
    const build = (data) => { tell('back', { layers: [data.back] }); return send(data); };
    return { id, events, paint, canvas, tell, send, build, renew() { fresh = true; }, get px() { return canvas.px.slice(); }, get drawn() { return paint({ do: 'count' }).drawn; }, exact(time) { tell('seek', { time }); return canvas.px.slice(); } };
}
const show = async (data, painter) => { const s = stage(painter); await s.build(data); if (s.events.length) fail(s.events[0].text); return s; };
/** In how many tiles per frame each piece is painted while frames() runs for a second or more. The painter loads meter.js first, and only then sets its timer. */
const cost = async (s, frames) => {
    const all = s.tell('cost', { file: url('meter.js') });
    const had = timers.size; // with the one of a painter that has just been woken up
    while (timers.size === had) await new Promise(setImmediate);
    frames();
    return (await all).slice(1).map(row => row.tiles);
};

// ---------- the image ----------
const far = (a, b) => Math.max(Math.abs((a & 255) - (b & 255)), Math.abs((a >>> 8 & 255) - (b >>> 8 & 255)), Math.abs((a >>> 16 & 255) - (b >>> 16 & 255)));
/** The largest difference, and how many pixels differ by more than the limit. */
const diff = (a, b, limit = 0) => { let [most, n, at] = [0, 0, -1]; for (let i = 0; i < a.length; i += 1) { const d = far(a[i], b[i]); if (d > most) { most = d; at = i; } if (d > limit) n += 1; } return { most, n, at }; };
const same = (a, b, limit, share, what, w) => {
    const d = diff(a, b, limit);
    if (d.n <= share * a.length) return;
    if (process.env.SHOTS) [a, b].forEach((px, i) => writeFileSync(`${process.env.SHOTS}/${what.replace(/\W+/g, '_').slice(0, 60)}-${i}.ppm`, Buffer.concat([Buffer.from(`P6 ${w} ${px.length / w} 255\n`), Buffer.from([...px].flatMap(v => [v & 255, v >>> 8 & 255, v >>> 16 & 255]))])));
    fail(`${what}: ${d.n} pixels differ by more than ${limit}, the most by ${d.most} at (${d.at % w}, ${Math.floor(d.at / w)})`);
};
/** Image b over image a, with the opacity seen(i) at pixel i. */
const blended = (a, b, seen) => a.map((v, i) => [0, 8, 16].reduce((to, c) => to | Math.round((v >>> c & 255) + ((b[i] >>> c & 255) - (v >>> c & 255)) * seen(i)) << c, 0));
/** Whether colour v lies between the colours of the pixel and its eight neighbours, with 48 to spare. */
const between = (v, px, i, w) => {
    const near = [-w, 0, w].flatMap(row => [-1, 0, 1].filter(d => i % w + d >= 0 && i % w + d < w).map(d => px[i + row + d])).filter(q => q !== undefined);
    return [0, 8, 16].every((bit) => { const c = near.map(q => q >>> bit & 255); const is = v >>> bit & 255; return is >= Math.min(...c) - 48 && is <= Math.max(...c) + 48; });
};
/** A rectangle after a transform: the smallest one that contains it. */
const spread = ([x0, y0, x1, y1], [a, b, c, d, e, f]) => { const p = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]); return [Math.min(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => q[1]))]; };
/** The left edge and the number of pixels that meet the condition. */
const spot = (px, w, is) => { let [x, n] = [Infinity, 0]; px.forEach((v, i) => { if (is(v & 255, v >>> 8 & 255, v >>> 16 & 255)) { x = Math.min(x, i % w); n += 1; } }); return { x, n }; };
const red = (r, g, b) => r > 200 && g < 70 && b < 70;
const green = (r, g, b) => g > 200 && r < 70 && b < 70;
const white = (r, g, b) => Math.min(r, g, b) > 250;
const [RED, GREEN] = [[255, 0, 0], [0, 255, 0]];
const NIGHT = [6, 8, 20];
const hills = (x, y) => [20 + (x >> 3), 30 + (y >> 2), 60];

/** Draws from a seed: the same start always gives the same. */
function dice(seed) {
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
    const int = (a, b) => Math.floor(a + rnd() * (b - a + 1));
    return { rnd, int, real: (a, b) => a + rnd() * (b - a), pick: list => list[int(0, list.length - 1)], maybe: (chance, pose) => (rnd() < chance ? pose : {}), get seed() { return seed; } };
}
/** Just the reckoning of the reach, cut out of motion.js, because the whole file cannot be loaded without a page. */
function reaches() {
    const text = readFileSync(new URL(url('motion.js')), 'utf8');
    const part = (from, to) => { const [a, b] = [from, to].map(mark => text.search(mark.replaceAll(' = ', ' ?= ?'))); if (a < 0 || b < a) fail(`motion.js has no “${from}” before “${to}”`); return text.slice(a, b); };
    return new Function('engine', `const { ${text.match(/import ?\{([^}]*)\} ?from ?'\.\/painter\.js'/)[1]} } = engine; const custom = {};
        ${part('const IDENTITY = ', 'const find = ')} ${part('const ALL = ', 'const breath = ')}
        // The list of motions remembers the poses, as in a scene that is being built.
        const fresh = (f, at) => (...all) => { all[at].paths = new Map(); return f(...all); };
        return { reach: fresh(reach, 1), prune: fresh(prune, 1), poses };`)(engine);
}
/**
 * A random scene. kinds: which motions, special: how often an effect, specks or a wave, lazy: how often a motion stops for a moment, effects: whether
 * effects may be used, leads: how often a number (m or n) leads a motion instead of the clock.
 */
function wild(random, { kinds, special = 1, lazy = 0, effects = true, leads = 0 }) {
    const { rnd, int, real, pick, maybe } = random;
    const [w, h] = [int(40, 420), int(30, 300)];
    const nodes = [];
    const pieces = [];
    const add = (kind, rest) => nodes.push(node(kind, rest)) - 1;
    const mover = (parent) => {
        const kind = pick(kinds);
        let pose = {};
        return add(kind, { parent, every: real(.5, 9), delay: real(-3, 3), origin: [real(0, w), real(0, h)], when: kind === 'when' && [pick(['a', 'b'])], cue: kind === 'cue' && pick(['p', 'q']), rx: real(5, w), ry: real(5, h / 2), fade: rnd(),
            ...(kind === 'path' && { idle: real(0, .95), turn: rnd() < .5, points: Array.from({ length: 2 * int(2, 12) }, () => real(-w, w) * .7) }), ...(kind === 'follow' && { by: real(5, w), turn: real(-30, 30) }), part: int(0, 2), parts: 3,
            keys: kind !== 'path' || rnd() < .5 ? keys(...[0, .3, .6, 1].map(at => [at, { ease: pick(Object.keys(EASE)), ...maybe(.3, { own: { [pick(Object.keys(REST))]: pick(Object.keys(EASE)) } }), ...(kind === 'path' && { far: rnd() }), ...(lazy && rnd() < lazy ? pose : pose = { ...maybe(.5, { x: real(-w, w) * .7 }), ...maybe(.5, { y: real(-h, h) * .7 }), ...maybe(.3, { turn: real(-200, 200) }), ...maybe(.3, { s: real(0, 2) }), ...maybe(.3, { alpha: real(0, 1) }), ...maybe(.2, { sx: real(-1, 1) }), ...(lazy && maybe(.2, { time: real(0, 3) })) }) }])) : undefined });
    };
    const art = (most = 420) => {
        const [aw, ah, c] = [int(2, Math.min(most, pick([20, 120, 420]))), int(2, Math.min(most, pick([20, 120, 300]))), [int(40, 220), int(40, 220), int(40, 220)]];
        const fill = pick([c, (x, y) => [...c, 255 * Math.max(0, 1 - 2 * Math.hypot((x + .5) / aw - .5, (y + .5) / ah - .5))], (x, y) => ((x >> 4) + (y >> 4) % 3 ? [0, 0, 0, 0] : c), (x, y) => [c[0], x * 2 & 255, y * 2 & 255]]);
        return { fill, x: int(-30, w), y: int(-30, h), w: aw, h: ah };
    };
    for (let k = int(1, 5); k > 0; k -= 1) {
        let n = rnd() < .85 ? mover(-1) : -1;
        if (n >= 0 && rnd() < .4) n = mover(n);
        const roll = rnd() / special;
        if (roll < .3 && effects) {
            const [x0, y0] = [int(-20, w), int(-20, h)];
            const fx = pick(['aurora', 'fog', 'water', 'globe', 'swarm', 'fluid', 'relief']);
            const zone = fx === 'water' && rnd() < .5 ? [0, Math.max(0, y0), w, h] : [x0, y0, x0 + int(1, w), y0 + int(1, h)]; // half of the waters as on real pages: from edge to edge and down to the very bottom
            const map = picture(...(fx === 'relief' ? [zone[2] - x0, zone[3] - y0] : [64, 32]), (x, y) => [x * 9 & 255, 120, 80, rnd() < .02 ? 0 : 255]);
            pieces.push({ fx, zone, map, node: n, every: real(1, 9), delay: real(-9, 9), shapes: pick([['sphere'], ['ring', 'wave'], ['galaxy', 'sphere', 'ring']]), count: int(4, 1500), pin: pick(['', 'top', 'bottom']), ...maybe(.3, { around: [0, 0, 60, 60] }) });
        } else if (roll < .4) pieces.push({ ...art(40), node: add('particles', { parent: n, count: int(1, 20), every: real(1, 6), spread: real(0, w), by: real(0, h), angle: real(0, 360) }) });
        else if (roll < .5) { const a = art(); n = add('wave', { parent: n, pin: pick(['left', 'right', 'top', 'bottom', 'none']), by: real(0, Math.min(20, a.w / 4, a.h / 4)), waves: real(.2, 1.5), every: real(1, 5), delay: real(-2, 2), box: [a.x, a.y, a.w, a.h], ...maybe(.3, { shade: real(0, 1) }), ...maybe(.3, { axis: 'y' }) }); pieces.push({ ...a, node: n, wave: n });
            if (rnd() < .5) { const rider = mover(n); nodes[rider].ride = n; pieces.push({ ...art(60), node: rider }); }
        }
        else if (roll < .55) pieces.push({ ...art(30), node: add('burst', { parent: n, cue: 'p', count: int(1, 12), every: real(.3, 2), by: real(5, w), from: 0 }) });
        else pieces.push({ ...art(), node: n });
    }
    const planet = rnd() < .3 * special ? pieces.findIndex(p => !p.fx || p.fx === 'globe') : -1;
    if (planet >= 0) { const n = add('orbit', { rx: real(20, w / 2), ry: real(5, 40), every: real(1, 5) }); pieces.push({ ...art(), node: n, flip: n, anchor: planet }); }
    // Extras for what has already been drawn: a map of moments, a gust, tracks of specks, a mesh. A separate die draws them, so the scenes underneath
    // stay the same as without the extras.
    const more = dice(w * 1009 + h);
    const some = more.maybe;
    for (const p of pieces) if (p.flip >= 0 && more.rnd() < .5) p.node = add('keys', { parent: p.node, every: more.real(1, 6), origin: [0, 0], keys: keys([0], [1, { y: more.real(0, 9) }]) });
    for (const n of nodes) {
        if (/^(keys|cue|scroll)$/.test(n.kind) && more.rnd() < .4) { let show = {}; for (const k of n.keys) Object.assign(k, more.rnd() < lazy ? show : show = { draw: more.real(-5, 105), ...some(.3, { wipe: more.real(0, 100) }) }); }
        if (/^(sway|wave)$/.test(n.kind)) Object.assign(n, some(.3, { gust: more.real(1, 8), far: more.rnd() }));
        if (n.kind === 'particles') Object.assign(n, some(.3, { turn: more.real(0, 900) }), some(.3, { fall: more.rnd() }), some(.3, { sway: more.real(0, 40) }));
    }
    for (const p of pieces) if (p.fx === 'fog' && more.rnd() < .5) Object.assign(p, { fx: 'mesh', colors: [[1, .2, .3], [.2, .4, 1], [.1, .1, .2]].slice(more.int(0, 1)), shine: more.rnd(), steep: more.real(.3, 3) });
    else if (p.fx === 'swarm' && more.rnd() < .4) Object.assign(p, { fx: 'snowflake', crystal: more.pick(['dendrite', 'star', 'fern', 'needles']), by: more.pick([0, 1, 2]) });
    else if (!p.fx && p.node >= 0 && more.rnd() < .4 && !/^(particles|burst)$/.test(nodes[p.node].kind)) {
        const curves = Array.from({ length: more.int(1, 5) }, () => Array.from({ length: 8 }, (_, i) => (i % 2 ? p.y + more.real(-.2, 1.2) * p.h : p.x + more.real(-.2, 1.2) * p.w)));
        p.draw = more.rnd() < .5 ? { by: more.pick(['left', 'right', 'top', 'bottom', 'center', 'noise']), box: [p.x, p.y, p.w, p.h] } : { glow: more.real(0, 9), by: more.pick(['', '#p']), lines: [{ half: more.real(0, 9), round: more.rnd() < .5, curves }] };
        p.draw.node = p.wave >= 0 && nodes[p.node].parent >= 0 ? nodes[p.node].parent : p.node; // as in data-each: the group above the wave leads the line
    }
    const optic = dice(w * 3001 + h);
    for (const p of pieces) if (/^(aurora|fluid|globe)$/.test(p.fx) && optic.rnd() < .5) {
        const [x0, y0, x1, y1] = p.zone;
        Object.assign(p, { fx: 'lens', round: Math.min(x1 - x0, y1 - y0) / 2 * optic.pick([1, 1, .4, .1]), blur: optic.pick([0, 0, 0, 1, 3, 9]), by: optic.pick([1, 1, .4, 2]), zoom: optic.pick([1.05, 1, 2]) });
    }
    const shape = dice(w * 2011 + h);
    for (const p of pieces) if (!p.fx && !p.draw && p.node >= 0 && !/^(particles|burst)$/.test(nodes[p.node].kind)) {
        const leader = p.wave >= 0 && nodes[p.node].parent >= 0 ? nodes[p.node].parent : p.node;
        if (nodes[leader].keys && shape.rnd() < .5) p.morph = changing(shape, p, leader, nodes[leader].keys);
    }
    const page = dice(w * 3001 + h);
    if (leads) for (const n of nodes) if (/^(float|sway|spin|pulse|glow|orbit|path|keys|particles|wave|frames)$/.test(n.kind) && page.rnd() < leads) Object.assign(n, { lead: page.pick(['m', 'n']), every: 1, ends: page.rnd() < .5, delay: page.real(-.5, .5), gust: 0 });
    // Every second ordinary piece has a second, denser bitmap.
    for (const p of pieces) if (!p.fx && !p.draw && !p.morph && p.w % 2 && !(p.wave >= 0) && !/^(particles|burst)$/.test(nodes[p.node]?.kind)) p.fine = typeof p.fill === 'function' ? (x, y) => p.fill(x >> 1, y >> 1) : p.fill;
    // Windows: sharp, soft and opacity alone, also one inside another.
    const panes = Array.from({ length: Math.max(0, int(-1, 3)) }, (_, i) => ({ up: int(-1, i - 1), alpha: pick([1, 1, real(0, 1)]), ...maybe(.8, pane(random, w, h)) }));
    for (const p of pieces) Object.assign(p, panes.length && maybe(.6, { pane: int(0, panes.length - 1) }), !p.fx && maybe(.2, { blend: pick(['plus-lighter', 'screen', 'multiply']) }));
    group(pieces, panes);
    return { w, h, nodes, pieces, panes, add, name: `(${w}×${h}; ${pieces.map(p => `${p.fx || nodes[p.node]?.kind || 'still'}${p.morph ? ' changing' : ''}${p.blend ? ` ${p.blend}` : ''}${p.pane >= 0 ? ` in window ${p.pane}` : ''}`)}; windows ${panes.map(o => o.up)})` };
}
/**
 * A window on a page is a group, and all of a group lies in one place. So a piece in a window that others have already left gets another window that
 * looks the same: the painter may keep a window open for as long as it is the same one, and then the parts of the group do not show through one
 * another. An orbit gets only the windows that everything from its planet up lies in: one of its own could cut a group in two, see "What not to
 * combine" in the guide. An orbit that passes behind something in the middle of a group has a test of its own, "window: on its way behind…". A lens
 * starts a new translucent window, because over something in the same one it is refused.
 */
function group(pieces, panes) {
    const chain = (i) => (i >= 0 ? [...chain(panes[i].up), i] : []);
    const chains = panes.map((_, i) => chain(i));
    const [taken, lists] = [new Set(), []];
    for (const p of pieces) {
        const list = [];
        if (p.flip >= 0) list.push(...lists.slice(p.anchor).reduce((all, some) => all.filter(o => some.includes(o))));
        else for (const like of chains[p.pane] || []) {
            const [last, up] = [lists.at(-1)?.[list.length], list.at(-1)?.at ?? -1];
            const fresh = !taken.has(like) && panes[like].up === up;
            const alone = p.fx === 'lens' && (panes[like].soft || panes[like].alpha < 1);
            list.push(last?.like === like && !alone ? last : { like, at: fresh ? like : panes.push({ ...panes[like], up }) - 1 });
            taken.add(like);
        }
        lists.push(list);
        p.pane = list.at(-1)?.at ?? -1;
    }
}
/**
 * A random plan for morph.js, led by the keyframes list: a few shapes, made of the same commands or not, which may stick out of the piece, stand still
 * for a while, cross themselves, have holes and grow out of a point.
 */
function changing({ rnd, int, real, pick }, { x, y, w, h }, leader, list) {
    const parts = Array.from({ length: int(1, 3) }, () => ({ count: int(1, 5), closed: rnd() < .7 }));
    const mixed = rnd() < .3; // shapes that have to be matched
    const form = () => ({ kin: mixed ? `${rnd()}` : 'same', parts: (mixed ? parts.filter(() => rnd() < .8) : parts).map(({ count, closed }) => {
        const curves = [];
        const point = () => [x + real(-.2, 1.2) * w, y + real(-.2, 1.2) * h];
        const [start, seed] = [point(), rnd() < .1];
        let from = start;
        for (let i = 0; i < count; i += 1) {
            const to = closed && i === count - 1 || seed ? start : point();
            const [a, b] = seed ? [start, start] : rnd() < .4 ? [1 / 3, 2 / 3].map(u => [0, 1].map(k => from[k] + (to[k] - from[k]) * u)) : [point(), point()];
            curves.push(...from, ...a, ...b, ...to);
            from = to;
        }
        return { closed, curves };
    }) });
    let last = -1;
    for (const k of list) { k.form = last = last < 0 ? 0 : last + (rnd() < .7); if (rnd() < .2) k.own = { ...k.own, form: pick(['back', 'step', 'bounce', 'ease']) }; }
    return { node: leader, rule: pick(['nonzero', 'evenodd']), line: rnd() < .5 ? null : { half: real(.3, 9), join: pick(['miter', 'round', 'bevel']), cap: pick(['butt', 'round', 'square']), miter: 4 }, forms: Array.from({ length: last + 1 }, form), steps: list.map(k => k.form) };
}
/** A random shape of a window: a circle, a gradient or a grid with holes. */
function pane({ int }, w, h) {
    const [ow, oh] = [int(1, w), int(1, h)];
    const kind = int(0, 3);
    const seen = [(x, y) => 255 * Math.max(0, Math.min(1, (Math.min(ow, oh) / 2 - Math.hypot(x + .5 - ow / 2, y + .5 - oh / 2)))), (x, y) => 255 * y / oh, (x, y) => ((x >> 5) + (y >> 5) & 1 ? 255 : 0), () => 255][kind];
    return { x: int(0, w - ow), y: int(0, h - oh), w: ow, h: oh, soft: kind === 1, fill: (x, y) => [255, 255, 255, seen(x, y)] };
}

// ---------- the sleeping painter ----------
/**
 * The same scene at two painters. The first sleeps whenever it wants to. The second never does: it has a scene in constant motion beside it, and
 * before every tick it gets a message after which it computes everything anew. step() checks at every tick that the image is the same. One level of
 * 255 is let through, because the time adds up from different pieces and differs by 1e-12 s (once in several thousand scenes this changes a
 * rounding). canvas: a plain canvas instead of the pixel painter.
 */
async function twins(make, canvas = false) {
    const both = [stage(), stage()];
    const [sleepy, awake] = both;
    await stage(awake).build(scene(64, 16, NIGHT, [{ x: 0, y: 0, w: 9, h: 9, fill: RED, node: 0 }], [node('spin')]));
    const tell = (what, rest) => { for (const s of both) s.tell(what, rest); };
    const build = async (again) => { for (const s of both) await s.build({ ...again(), ...(canvas && { pixels: null }) }); };
    const same = (what) => {
        const [a, b] = both.map(s => s.px);
        const n = a.length === b.length ? a.findIndex((v, i) => (canvas ? Math.abs(v - b[i]) > 1e-6 : v !== b[i] && far(v, b[i]) > 1)) : 0;
        if (n >= 0) fail(`${what}: ${canvas ? `paste ${n} of ${a.length}/${b.length}: ${a[n]} instead of ${b[n]}` : `pixel (${n % sleepy.canvas.width}, ${Math.floor(n / sleepy.canvas.width)}) different from the painter that does not sleep`}`);
    };
    const step = (frames, what = '') => { for (let i = 1; i <= frames; i += 1) { awake.tell('count'); run(); same(`${what} takt ${i}`); } };
    await build(make);
    for (const s of both) if (s.events.length) fail(s.events[0].text);
    return { sleepy, awake, tell, build, step, same, idle: (frames, what) => { const a = sleepy.drawn; step(frames, what); return sleepy.drawn - a; } };
}
const twinless = async (make, canvas) => { const s = stage(); await s.build({ ...make(), ...(canvas && { pixels: null }) }); return s; };
/** A plain canvas: no corner of a paste lies further than .1 of a pixel from where it should be, and the opacity differs by .008 at most. */
const pasted = (s, what, slack = 1) => {
    const [a, b] = [s.px, s.exact()];
    if (a.length !== b.length) fail(`${what}: ${a.length} numbers instead of ${b.length}`);
    const corners = (px, i) => { const [k, l, m, n, e, f] = px.slice(i + 1, i + 7); const [x, y, w, h] = px.slice(i + 11, i + 15); return [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].flatMap(([u, v]) => [k * u + m * v + e, l * u + n * v + f]); };
    for (let i = 4; i < a.length; i += 15) {
        const far = Math.max(...corners(a, i).map((v, k) => Math.abs(v - corners(b, i)[k])));
        if (far > .1 * slack + 1e-6 || Math.abs(a[i] - b[i]) > .008 * slack + 1e-6) fail(`${what}: paste ${far.toFixed(2)} px off, opacity ${a[i]} instead of ${b[i]}`);
    }
};
const [BLUE, WHITE] = [[0, 0, 255], [255, 255, 255]];
/** A scene in which everything waits for something: a signal, a state, the cursor, scrolling, a number from the page. */
const quiet = (w = 300, extra = {}) => () => scene(w, 120, NIGHT, [
    { x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { x: 10, y: 40, w: 20, h: 20, fill: GREEN, node: 1 }, { x: 140, y: 10, w: 20, h: 20, fill: BLUE, node: 2 }, { x: 10, y: 90, w: 20, h: 20, fill: WHITE, node: 3 },
    { x: 100, y: 60, w: 30, h: 30, fill: [200, 0, 200], node: 5 }, { x: 180, y: 60, w: 30, h: 30, fill: [200, 200, 0], node: 6 }, { x: 250, y: 50, w: 6, h: 3, fill: WHITE, node: 7 }, { x: 60, y: 60, w: 12, h: 12, fill: GREEN, node: 9 },
    { x: 230, y: 95, w: 12, h: 12, fill: [0, 200, 200], node: 10 },
], [
    node('cue', { cue: 'a', every: .4, keys: keys([0], [1, { x: 100 }]) }), node('cue', { cue: 'late', every: .3, delay: .5, keys: keys([0], [.5, { y: -10, alpha: .4 }], [1, { x: 60, alpha: .7 }]) }), node('follow', { by: 40 }), node('scroll', { keys: keys([0], [1, { x: 200 }]) }),
    node('when', { when: ['a'] }), node('float', { by: 9, parent: 4, every: 1.3 }), node('when', { when: ['b'] }), node('burst', { cue: 'boom', count: 9, every: .4, by: 30, from: 0 }),
    node('cue', { cue: 'fast', every: .5, keys: keys([0], [1, { time: 20 }]) }), node('keys', { every: 100, parent: 8, delay: 75, keys: keys([0], [.9], [.91, { y: -30 }], [1, { y: -30 }]) }), // starts by itself after 15 s
    led('n', 'keys', { keys: keys([0], [1, { x: 50 }]) }),
], { state: 'c', ...extra });
/** What wakes a sleeping painter: name -> what to do. */
const ALARMS = {
    'stan': t => t.tell('state', { to: 'b' }),
    'signal': t => t.tell('play', { name: 'a' }),
    'signal with a delay': t => t.tell('play', { name: 'late' }),
    'signal reversed halfway and after the end': (t) => { for (const wait of [10, 60]) { t.tell('play', { name: 'a' }); t.step(wait); t.tell('play', { name: 'a', back: true }); t.step(wait === 10 ? 40 : 1); } },
    'burst': t => t.tell('play', { name: 'boom' }),
    'signal that speeds up time': t => t.tell('play', { name: 'fast' }),
    'scrolling': t => t.tell('scroll', { to: .7 }),
    'a number': t => t.tell('lead', { to: { n: 1 }, time: .4 }),
    'a number under a finger': (t) => { for (const n of [.1, .3, .35, .8]) { t.tell('lead', { to: { n }, time: 0 }); t.step(1); } },
    'a number that turns back on its way': (t) => { t.tell('lead', { to: { n: 1 }, time: .4 }); t.step(8); t.tell('lead', { to: { n: .2 }, time: .3 }); t.step(5); t.tell('lead', { to: { n: .6 }, time: 0 }); },
    'a number while nobody is looking': (t) => { t.tell('show', { on: false, from: 0, to: 1 }); t.tell('lead', { to: { n: 1 }, time: .4 }); if (t.idle(50)) fail('paints off screen'); t.tell('show', { on: true, from: 0, to: 1 }); },
    'scrolling the band alone': (t) => { t.tell('show', { on: true, from: 0, to: .3 }); t.tell('state', { to: 'b' }); if (t.idle(60) > 2) fail('did not fall asleep'); t.tell('show', { on: true, from: .3, to: 1 }); },
    'cursor': t => t.tell('look', { x: 1, y: -.6, px: 280, py: 5 }),
    'cursor when nobody is looking': async (t) => { await t.build(hidden('follow', { by: 40 })); t.step(60); t.tell('look', { x: 1, y: 0, px: 9, py: 9 }); t.step(5); t.tell('state', { to: 'b' }); },
    'change of size': t => t.build(quiet(340)),
    'refresh after a change of the picture': t => t.build(() => { const all = quiet()(); all.pieces[0].x += 30; return all; }),
    'leaving the screen and coming back': (t) => { t.tell('show', { on: false, from: 0, to: 1 }); t.tell('play', { name: 'a' }); if (t.idle(50)) fail('paints off screen'); t.tell('show', { on: true, from: 0, to: 1 }); },
    'pause': (t) => { t.tell('hold', { on: true }); t.tell('scroll', { to: .4 }); if (t.idle(50)) fail('paints while paused'); t.tell('hold', { on: false }); t.tell('play', { name: 'a' }); },
    'hidden tab': (t) => { t.tell('away', { on: true }); t.tell('play', { name: 'a' }); if (t.idle(50)) fail('paints in a hidden tab'); t.tell('away', { on: false }); },
    'seek while asleep and letting go': (t) => { t.tell('seek', { time: 15.2 }); t.step(20); t.tell('seek', { time: false }); t.step(1); t.tell('seek', {}); t.tell('seek', { time: false }); },
    'levels': (t) => { for (const to of [2, 5, 1, -1]) { t.tell('slow', { to }); t.tell('state', { to: to > 3 ? 'b' : 'c' }); t.step(30); } t.tell('play', { name: 'a' }); },
    'signal in a hidden group': async (t) => { await t.build(hidden('cue', { cue: 'a', every: 1, keys: keys([0], [1, { x: 90 }]) })); t.step(30); t.tell('play', { name: 'a' }); t.step(30); t.tell('state', { to: 'b' }); },
    'a rebuild during which the painter sleeps': async (t) => { const built = [t.sleepy, t.awake].map(s => s.build(blinks())); t.step(40, 'in the meantime'); await Promise.all(built); t.step(260, 'after the rebuild'); },
    'empty canvas after the card failed': (t) => { for (const s of [t.sleepy, t.awake]) { s.canvas.px.fill(0); s.canvas.dispatchEvent(new Event('contextrestored')); } if (!t.sleepy.canvas.px.some(v => v)) fail('stayed empty'); t.tell('state', { to: 'b' }); },
    'change of canvas while asleep': async (t) => { for (const s of [t.sleepy, t.awake]) s.renew(); await t.build(quiet()); t.tell('play', { name: 'a' }); },
    'scene built anew after losing WebGL': async (t) => { t.tell('drop'); await t.build(quiet()); t.tell('play', { name: 'a' }); },
};
/** A single motion in a group visible only in state b. */
const hidden = (kind, rest = {}, piece = {}) => () => scene(200, 120, hills, [{ x: 60, y: 40, w: 24, h: 24, fill: RED, node: 1, ...piece }], [node('when', { when: ['b'] }), node(kind, { parent: 0, every: 2, ...rest })], { state: 'a' });
/** Blinks every 4 s on average, and its time speeds up for a moment every 10 s. The delay is such that nothing falls into the last half second of the tests. */
const blinks = () => scene(200, 120, hills, [{ x: 60, y: 40, w: 24, h: 24, fill: RED, node: 1 }], [node('keys', { every: 10, keys: keys([0], [.2], [.3, { time: 1.5 }], [1, { time: 1.5 }]) }), node('blink', { every: 4, delay: 1, parent: 0, origin: [72, 52] })]);
const trail = Array.from({ length: 12 }, (_, i) => [i * 10, 20 * Math.sin(i)]).flat();
const LINE = { draw: { node: 0, by: '', glow: 0, lines: [{ half: 9, round: true, curves: [[42, 42, 50, 42, 50, 62, 62, 62]] }] } };
/** An outline made of straight lines: [x, y], [x, y], … */
const polygon = (...dots) => ({ kin: 'lines', parts: [{ closed: true, curves: dots.flatMap(([x, y], i) => { const [u, v] = dots[(i + 1) % dots.length]; return [x, y, x + (u - x) / 3, y + (v - y) / 3, x + (u - x) * 2 / 3, y + (v - y) * 2 / 3, u, v]; }) }] });
const box = (x0, y0, x1, y1) => polygon([x0, y0], [x1, y0], [x1, y1], [x0, y1]);
const SHAPE = { morph: { node: 0, line: null, rule: 'nonzero', forms: [box(42, 42, 62, 62), polygon([52, 40], [64, 52], [52, 64], [40, 52])], steps: [0, 1, 1, 0] } };
/** Motions that know by themselves when to wake: kind, settings, what share of the ticks may be painted at most, extras for the piece. */
const CLOCKS = [
    ['keys', { every: 4, keys: keys([0, { draw: 0 }], [.2], [.7], [.8, { wipe: 100, own: { wipe: 'step' } }], [1, { wipe: 100 }]) }, .4, LINE],
    ['keys', { every: 4, keys: keys([0], [.2, { form: 1 }], [.7, { form: 1 }], [.8]) }, .4, SHAPE],
    ['blink', { every: 3 }, .3], ['path', { every: 3, idle: .6, points: trail }, .6], ['keys', { every: 4, keys: keys([0], [.2, { x: 60 }], [.7, { x: 60 }], [1]) }, .7], ['keys', { every: 4, keys: keys([0, { alpha: 0 }], [.1], [.2, { alpha: 0 }]) }, .4], // there is a standstill after the last keyframe too
    ['frames', { every: .8, part: 1, parts: 4 }, .1], ['keys', { every: 1, keys: keys([0, { ease: 'step' }], [.3, { x: 60, ease: 'step' }], [.7, { x: 60, y: 30, ease: 'step' }], [1]) }, .1],
    ['path', { every: 4, points: trail, turn: true, keys: keys([0], [.2, { far: 1 }], [.6, { far: 1, own: { far: 'step' } }], [.61, { far: .3 }], [.7]) }, .5],
];

/** The pixel painter in another browser: it chooses its way to the screen by the browser's name. */
async function pixelsFor(name, userAgent) {
    const was = navigator;
    const set = (value) => Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
    set({ userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) ${userAgent}` });
    const file = `${url('pixels.js')}?${name}`;
    try { await import(file); } finally { set(was); }
    return file;
}
const webkit = () => pixelsFor('safari', 'Version/26.0 Safari/605.1.15');
const chrome = () => pixelsFor('chrome', 'Chrome/143.0.0.0 Safari/537.36');

const TESTS = {
    async 'extras: only the families needed, the grid once and before the fields'() {
        for (const [names, want] of [
            [['float', undefined, 'toast'], []],
            [['draw'], ['draw']],
            [['globe', 'draw', 'shape'], ['globe', 'draw', 'morph']],
            [['mesh', 'fog', 'aurora'], ['fields', 'effects']],
            [['water', 'water', 'globe'], ['water', 'globe']],
            [['swarm', 'fluid', 'relief', 'snowflake', 'mesh', 'draw'], ['fields', 'swarm', 'fluid', 'relief', 'snowflake', 'effects', 'draw']],
        ]) {
            const files = extras(names);
            if (files.join() !== want.join()) fail(`${names}: ${files} instead of ${want}`);
        }
        engine.files.undefined = ['mine']; // an add-on with such a name is not a file for whatever has none
        try { if (`${extras([undefined, 'undefined'])}` !== 'mine' || extras([undefined, '']).length) fail('a piece without an effect gets a file'); } finally { delete engine.files.undefined; }
    },
    async 'a signal may have a name that every object has'() {
        for (const cue of ['constructor', '__proto__']) {
            const s = await show(scene(100, 40, NIGHT, [{ x: 0, y: 10, w: 10, h: 10, fill: RED, node: 0 }], [node('cue', { cue, every: 1, keys: keys([0], [1, { x: 80 }]) })]));
            run(20);
            if (spot(s.px, 100, red).x !== 0) fail(`${cue}: the motion is over before its signal`);
            s.tell('play', { name: cue }); run(80);
            if (spot(s.px, 100, red).x !== 80) fail(`${cue}: the signal starts nothing`);
        }
    },
    async 'shared memory: adding the other kernels does not change the image'() {
        const kinds = ['aurora', 'fog', 'mesh', 'water', 'globe', 'swarm', 'fluid', 'relief', 'snowflake'];
        const files = extras(kinds).map(name => url(`${name}.js`));
        for (const fx of kinds) for (const other of [null, ...kinds]) {
            clean();
            const pair = [fx, other].filter(Boolean);
            const make = () => scene(160, 120, hills, pair.map((kind, i) => ({
                fx: kind, zone: kind === 'water' ? [0, 60, 160, 120] : [20 + i * 30, 10, 116 + i * 30, 106],
                count: kind === 'swarm' ? 400 : 3, map: kind === 'relief' ? picture(96, 96) : kind === 'globe' ? picture(64, 32) : null,
            })));
            const a = await show(make());
            const b = await show({ ...make(), extras: files });
            run(10);
            const pixels = a.px;
            if (b.px.some((v, i) => v !== pixels[i])) fail(`a different image for ${pair}`);
        }
    },
    async 'curves, the timetable of a flight along a path and frames of a drawing: computed poses'() {
        for (const [name, ease] of Object.entries(EASE)) if (Math.abs(ease(0)) > 1e-9 || Math.abs(ease(1) - 1) > 1e-9) fail(`${name}: from ${ease(0)} to ${ease(1)}`);
        const most = (ease) => Math.max(...Array.from({ length: 101 }, (_, i) => ease(i / 100)));
        if (most(EASE.back) < 1.05 || most(EASE.back) > 1.15) fail(`back reaches ${most(EASE.back)}`);
        if (most(EASE.bounce) > 1 || Math.abs(EASE.bounce(4 / 11) - 1) > 1e-9 || EASE.bounce(6 / 11) !== .75) fail('bounce does not bounce off the target');
        const pose = (kind, rest, t) => MOVES[kind](node(kind, { every: 1, ...rest }))(t, { x: 0, y: 0 });
        const near = (what, { still, part, ...got }, want) => { for (const [k, v] of Object.entries(want)) if (Math.abs((got[k] ?? { sx: 1, sy: 1, alpha: 1 }[k] ?? 0) - v) > 1e-6) fail(`${what}: ${k} = ${got[k]} instead of ${v}`); };
        // Every value with a curve of its own, the rest with the curve of the keyframe; a step holds the value until the next keyframe.
        const own = { keys: keys([0, { own: { y: 'ease-in', s: 'step' } }], [.8, { x: 10, y: 100, s: 2, ease: 'step' }], [1, { turn: 90 }]) };
        near('halfway', pose('keys', own, .4), { x: 5, y: 25, sx: 1, sy: 1, turn: 0 });
        near('before the end of the step', pose('keys', own, .99), { x: 10, y: 100, sx: 2, turn: 0 });
        near('the signal has reached its end', pose('cue', own, 1), { x: 0, y: 0, sx: 1, turn: 90 });
        near('scale along the axes multiplies with the common one', pose('keys', { keys: keys([0], [1, { s: 2, sx: 3, sy: 0 }]) }, .5), { sx: 3, sy: .75 });
        // A way right and down, 50 each. Arrival, a stop, departure back with the nose the other way.
        const points = [...Array.from({ length: 6 }, (_, i) => [i * 10, 0]), ...Array.from({ length: 5 }, (_, i) => [50, i * 10 + 10])].flat();
        const plan = { points, turn: true, keys: keys([0, { alpha: 0 }], [.2, { far: .5 }], [.6, { far: .5 }], [.8, { far: .1, y: 5 }], [1, { far: 1 }]) };
        near('flight', pose('path', plan, .1), { x: 25, y: 0, turn: 0, alpha: .5 });
        near('stop', pose('path', plan, .4), { x: 50, y: 0 });
        near('back again', pose('path', plan, .7), { x: 30, y: 2.5, turn: -180 });
        near('diagonally', pose('path', plan, .9999999), { x: 50, y: 49.9999574, turn: 90 });
        if (Math.abs(pose('path', plan, .4).still - .2) > 1e-9) fail('a stop on the path does not let it sleep');
        near('turn to the left', pose('spin', { by: -360 }, .25), { turn: -90 });
        near('light dims by as much as the author says', pose('glow', { by: .4 }, .5), { alpha: .6 });
        near('an orbit at the back, where the object should disappear', pose('orbit', { rx: 50, ry: 20, fade: 1 }, .75), { x: 0, y: -20, sx: .84, alpha: 0 });
        for (let t = -.95; t < 2; t += .1) {
            const seen = [0, 1, 2, 3].map(part => pose('frames', { part, parts: 4 }, t).alpha);
            if (seen.indexOf(1) !== Math.floor(((t % 1 + 1) % 1) * 4) || seen.reduce((a, b) => a + b) !== 1) fail(`frames at ${t.toFixed(2)} s: ${seen}`);
        }
    },
    async 'the reach of a motion: the canvas covers every moment of random keyframes, and a trimmed piece has everything that ever comes into the frame'() {
        const { reach, prune, poses } = reaches();
        const { rnd, int, real, pick, maybe } = dice(Number(process.argv[3] || 7));
        const spans = { x: [-300, 300], y: [-300, 300], turn: [-900, 900], s: [-1, 1.6], sx: [-1.2, 1.5], sy: [.1, 1.5], far: [0, 1] };
        const plan = (names) => {
            let at = 0;
            const length = int(2, 7);
            return Array.from({ length }, (_, i) => {
                const key = { at, ease: pick(Object.keys(EASE)), own: {} };
                for (const name of names) {
                    if (rnd() < .7 || name === 'far') key[name] = real(...spans[name]) * (name === 'turn' ? pick([.03, .2, 1]) : 1);
                    if (rnd() < .3) key.own[name] = pick(Object.keys(EASE));
                }
                at = i === length - 2 ? 1 : Math.min(1, at + real(.005, 1.4 / length));
                return key;
            });
        };
        const make = (_, i) => {
            const kind = pick(['keys', 'keys', 'keys', 'cue', 'path', 'spin', 'sway', 'orbit']);
            const [size, squash, lean] = [real(.4, 1.6), pick([1, real(.3, 1)]), real(-Math.PI, Math.PI)];
            const rest = pick([I, [size * Math.cos(lean), size * Math.sin(lean), -size * squash * Math.sin(lean), size * squash * Math.cos(lean), real(-100, 100), real(-100, 100)]]);
            const names = Object.keys(spans).filter(name => (name === 'far' ? kind === 'path' : rnd() < .4));
            const [wide, high, bend] = [real(-300, 300), real(-300, 300), real(1, 4)];
            const points = Array.from({ length: 121 }, (_x, k) => [wide * Math.sin(k / 120 * bend), high * (1 - Math.cos(k / 70 * bend))]).flat();
            return node(kind, { every: real(1, 20), delay: pick([0, 0, real(-6, 0)]), origin: [real(-600, 600), real(-600, 600)], rest, back: invert(rest), parent: i - 1,
                ...((/keys|cue/.test(kind) || (kind === 'path' && rnd() < .8)) && { keys: plan(names) }), ...(kind === 'path' && { points, turn: rnd() < .6, idle: pick([0, .5]) }), ...maybe(/spin|sway/.test(kind) ? .8 : 0, { by: real(-200, 200) }), ...(kind === 'orbit' && { rx: real(5, 200), ry: real(5, 200), angle: pick([undefined, real(0, 360)]) }) });
        };
        /** The real poses, densely on every stretch of keyframes; just after the beginning and just before the end, because there may be a jump there. */
        const moments = (n) => {
            const move = MOVES[n.kind](n);
            const cuts = n.keys?.map(key => key.at) || [Math.max(-1, Math.min(0, n.delay / n.every)), 0, 1];
            return cuts.slice(1).flatMap((b, i) => (b > cuts[i] ? Array.from({ length: 201 }, (_, k) => cuts[i] + (b - cuts[i]) * Math.max(1e-7, Math.min(1 - 1e-7, k / 200))) : []))
                .map(k => move(n.kind === 'cue' ? k : n.every * k)).filter(p => p.alpha !== 0).map(p => local(n, p)); // in the pause between flights nothing shows
        };
        const joined = list => list.reduce(([a, b, c, d], [e, f, g, h]) => [Math.min(a, e), Math.min(b, f), Math.max(c, g), Math.max(d, h)]);
        const short = (has, wanted) => Math.max(has[0] - wanted[0], has[1] - wanted[1], wanted[2] - has[2], wanted[3] - has[3]);
        for (let round = 0; round < Number(process.argv[4] || 1500); round += 1) {
            const nodes = Array.from({ length: int(1, 3) }, make);
            const all = nodes.map(moments);
            const what = () => `case ${round}: ${JSON.stringify(nodes.map(({ points, ...n }) => n))}`;
            const [w, h] = [real(10, 600), real(10, 600)];
            const piece = { x: real(-600, 600), y: real(-600, 600), w, h, node: nodes.length - 1 };
            const wanted = all.reduceRight((box, list) => joined(list.map(m => spread(box, m))), [piece.x, piece.y, piece.x + w, piece.y + h]);
            const miss = short(reach(piece, nodes), wanted);
            if (!(miss < .5)) fail(`the canvas is too small by ${miss.toFixed(1)}, ${what()}`);
            // A large piece in a small frame. The smaller the scale, the more is visible, so what is missing is counted in units of the frame.
            const big = { x: real(-2000, 0), y: real(-2000, 0), w: real(1000, 4000), h: real(1000, 4000), node: 0 };
            const whole = [big.x, big.y, big.x + big.w, big.y + big.h];
            const frame = [0, 0, real(200, 1400), real(200, 900)];
            prune(big, nodes.slice(0, 1), frame, .01);
            const has = [big.x, big.y, big.x + big.w, big.y + big.h];
            for (const m of all[0]) {
                const seen = spread(frame, invert(m)).map((v, i) => (i < 2 ? Math.max : Math.min)(v, whole[i]));
                const lost = seen[2] > seen[0] && seen[3] > seen[1] ? short(has, seen) * Math.min(1, Math.hypot(m[0], m[1])) : 0;
                if (lost > .5) fail(`${lost.toFixed(1)} cut off from what shows in the frame, ${what()}`);
            }
        }
        // The reach depends on the path, not on the number of keyframes times the length of the flight.
        const points = Array.from({ length: 242 }, (_, i) => i);
        const flight = poses(node('path', { points, turn: true, keys: Array.from({ length: 80 }, (_, i) => ({ at: i / 79, ease: 'linear', far: i % 2 })) })).flat(2).length;
        if (flight > 1000) fail(`80 flights there and back: ${flight} poses`);
        // A flight that begins or ends exactly at a corner: a roof with its ridge halfway, and a U-turn on it.
        const roof = Array.from({ length: 121 }, (_, i) => [10 * i, 10 * Math.abs(i - 60)]).flat();
        for (const [from, to] of [[.5, 0], [0, .5], [.5, 1], [1, .5]]) {
            const turning = node('path', { points: roof, turn: true, keys: keys([0, { far: from }], [1, { far: to }]) });
            const miss = short(reach({ x: 0, y: -5, w: 80, h: 10, node: 0 }, [turning]), joined(moments(turning).map(m => spread([0, -5, 80, 5], m))));
            if (miss > .5) fail(`a flight from ${from} to ${to} cut off at a corner by ${miss.toFixed(1)}`);
        }
        // When everything travels together, the canvas is no larger than the path.
        const slide = node('keys', { origin: [5, 5], keys: keys([0, { x: -50, y: 7, s: .5 }], [.4, { x: 200, y: 90, s: 2 }], [1, { turn: 90 }]) });
        const spare = short(joined(moments(slide).map(m => spread([0, 0, 10, 10], m))), reach({ x: 0, y: 0, w: 10, h: 10, node: 0 }, [slide]));
        if (spare > .5) fail(`the canvas is ${spare.toFixed(1)} larger than the path`);
    },
    async 'an opaque canvas appears only together with the image, because an empty one is black'() {
        const s = stage();
        const real = s.canvas.getContext;
        let bare = false;
        // This promise runs as soon as the painter gives control away, that is, before the browser could show the canvas.
        s.canvas.getContext = (...how) => { Promise.resolve().then(() => { bare ||= !s.canvas.puts; }); return real(...how); };
        await s.build(scene(200, 120, [10, 20, 30], [{ x: 20, y: 20, w: 40, h: 40, fill: [250, 200, 0] }], [], { card: false }));
        if (!s.canvas.puts) fail('the scene painted nothing');
        if (bare) fail('the canvas was already opaque and still empty');
    },
    async 'route: on an open one the object fades at the ends, on a closed one the joint does not show'() {
        const ring = Array.from({ length: 121 }, (_, i) => [60 * Math.cos(i / 60 * Math.PI), 60 * Math.sin(i / 60 * Math.PI)]).flat();
        for (const [what, points, edge] of [['open', ring.slice(0, 182), 0], ['closed', ring, 1]]) {
            const at = MOVES.path(node('path', { every: 10, points }));
            for (const [t, want] of [[.0001, edge], [5, 1], [9.9999, edge]]) if (Math.abs(at(t).alpha - want) > .01) fail(`${what} after ${t} s: opacity ${at(t).alpha} instead of ${want}`);
        }
    },
    async 'a planet and a relief return from outside the frame'() {
        for (const fx of ['globe', 'relief']) {
            const s = await show(scene(640, 400, NIGHT, [{ fx, zone: [200, 100, 400, 300], node: 0, every: 40, map: fx === 'globe' ? picture(640, 320) : picture(200, 200) }], [node('keys', { every: 8, keys: keys([0, { y: 420 }], [.5], [1]) })]));
            run(300);
            same(s.px, s.exact(), 40, .001, fx, 640);
            if (spot(s.px, 640, (r, g, b) => r > b + 25).n < 10000) fail(`${fx}: empty`);
        }
    },
    async 'the glow under a swarm keeps up with the shape'() {
        const make = () => scene(640, 480, NIGHT, [{ fx: 'swarm', zone: [120, 40, 520, 440], shapes: ['sphere', 'galaxy', 'ring'], count: 9000, every: 5 }]);
        const [lazy, wanted] = [await show(make()), await show(make())];
        wanted.exact(0);
        for (let t = .25; t < 14; t += .5) { // with the offset we avoid the very moment the shape changes, because the glow is a frame late then
            run(t < .5 ? 15 : 30);
            same(lazy.px, wanted.exact(t), 8, .001, `swarm after ${t} s`, 640);
        }
    },
    async 'a swarm under another element looks the same as on top'() {
        const under = { x: 100, y: 60, w: 300, h: 200, fill: [30, 60, 90] };
        const shots = [];
        for (const over of [[], [{ x: 0, y: 0, w: 6, h: 6, fill: [255, 255, 255] }]]) { const s = await show(scene(640, 480, NIGHT, [{ ...under }, { fx: 'swarm', zone: [120, 40, 520, 440], shapes: ['sphere', 'galaxy'], count: 9000 }, ...over])); shots.push(s.exact(1).map((v, i) => (i % 640 < 8 && i < 640 * 8 ? 0 : v))); }
        same(...shots, 0, 0, 'swarm', 640);
    },
    async 'negative time does not break a swarm'() {
        for (const shapes of [['sphere'], ['sphere', 'galaxy']]) {
            const s = await show(scene(640, 400, NIGHT, [{ fx: 'swarm', zone: [120, 0, 520, 400], shapes, count: 4000, every: 7, delay: -3, node: 0 }], [node('float', { by: 6, delay: -3 })]));
            run(30);
            if (spot(s.px, 640, (r, g) => g > 60).n < 1000) fail(`${shapes}: no points to be seen`);
        }
    },
    async 'an error in one scene does not stop the others'() {
        const good = () => scene(200, 100, NIGHT, [{ x: 10, y: 10, w: 30, h: 30, fill: RED, node: 0 }], [node('float', { by: 60, every: 1 })]);
        for (const from of [0, .5]) { // while building and in the middle of the motion
            const bad = stage();
            await bad.build(scene(200, 100, NIGHT, [{ x: 0, y: 0, w: 9, h: 9, fill: RED, node: 0 }], [node('bad', { move: (t) => { if (t >= from) throw new Error('bad motion'); return {}; } })]));
            const s = stage(bad);
            await s.build(good());
            run(60);
            if (s.canvas.puts < 30) fail(`the neighbouring scene got ${s.canvas.puts} frames`);
            if (bad.events.length !== 1 || bad.events[0].lost !== 'scene') fail(`reports: ${JSON.stringify(bad.events)}`);
        }
    },
    async 'a kernel that failed (Safari): the scene comes back on a freshly compiled one, at the same moment, and after a second error the SVG remains'() {
        const { compile, instantiate } = WebAssembly;
        const make = () => scene(200, 100, NIGHT, [{ fx: 'aurora', zone: [0, 0, 200, 60] }, { x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { x: 60, y: 50, w: 20, h: 20, fill: GREEN, node: 1 }, { x: 10, y: 70, w: 20, h: 20, fill: [0, 0, 255], node: 2 },
            { x: 130, y: 20, w: 60, h: 60, fill: GREEN, node: 3, morph: { node: 3, line: null, rule: 'nonzero', forms: [box(140, 30, 180, 70), polygon([160, 25], [185, 50], [160, 75], [135, 50])], steps: [0, 1] } }],
            [node('float', { by: 30, every: 2 }), node('cue', { cue: 'a', every: 1, keys: keys([0], [1, { x: 90 }]) }), node('when', { when: ['night'] }), node('keys', { every: 3, keys: keys([0], [1, { form: 1 }]) })], { state: 'day' });
        for (const [ill, ailing] of [[1, 'spread'], [2, 'spread'], [1, 'morph']]) { // how many times in a row the browser compiles badly, and what fails
            const born = new Map(); // a module -> which compilation of that code it is
            const times = new Map();
            let [due, calls, gate] = [false, 0, null];
            WebAssembly.compile = async (code) => { const module = await compile(code); times.set(code.length, (times.get(code.length) || 0) + 1); born.set(module, times.get(code.length)); return module; };
            WebAssembly.instantiate = async (module, env) => {
                const K = await instantiate(module, env);
                const bad = born.get(module) <= ill;
                gate?.taken();
                await gate?.open;
                return { exports: { ...K.exports, ...(K.exports[ailing] && { [ailing](...how) { calls += 1; if (due && bad) throw new WebAssembly.RuntimeError('Out of bounds memory access'); K.exports[ailing](...how); } }) } };
            };
            try {
                const s = stage();
                await s.build({ ...make(), pixels: `${url('pixels.js')}?ill${ill}${ailing}` });
                const [well, next] = [await show(make()), await show(make(), s)];
                for (const q of [s, well]) q.tell('play', { name: 'a' });
                run(20);
                // A build already under way took the ill kernel: it must not get to painting and use up the only repair.
                let [late, release] = [];
                await new Promise((taken) => { gate = { taken, open: new Promise((r) => { release = r; }) }; late = s.build({ ...make(), pixels: `${url('pixels.js')}?ill${ill}${ailing}` }); });
                gate = null;
                due = true;
                let last;
                for (let i = 0; i < 20 && !s.events.length; i += 1) { last = s.px; run(); }
                release();
                await late;
                if (s.events.length > 1) fail(`a build that was already under way: ${JSON.stringify(s.events[1])}`);
                if (s.events.map(e => e.lost).join() !== 'again') fail(`reports: ${JSON.stringify(s.events)}`);
                const { sized, puts } = s.canvas;
                same(s.px, last, 0, 0, 'the canvas after the error', 200);
                for (const q of [s, well]) q.tell('state', { to: 'night' });
                for (const q of [s, well]) q.tell('play', { name: 'a', back: true });
                await s.build({ ...make(), pixels: `${url('pixels.js')}?ill${ill}${ailing}`, state: 'night', cues: { a: false } });
                if (s.canvas.sized !== sized) fail('the canvas was cleared');
                if (ill > 1) {
                    if (s.events.map(e => e.lost).join() !== 'again,scene') fail(`after the second error: ${JSON.stringify(s.events)}`);
                    const drawn = next.canvas.puts;
                    run(20);
                    if (s.canvas.puts !== puts || next.canvas.puts < drawn + 10) fail('the scene paints after the second error, or its neighbour stands still');
                    continue;
                }
                for (const frames of [0, 15]) {
                    run(frames);
                    same(s.exact(), well.exact(), 0, 0, `${frames} frames after the return`, 200);
                    for (const q of [s, well]) q.tell('seek', { time: false });
                }
                if (s.events.length > 1 || !calls) fail(JSON.stringify(s.events));
                // The build itself may fail too. A scene that has already been repaired is left as an SVG on its own, and the rest of the page does
                // not lose the pixel painter.
                WebAssembly.instantiate = async () => { throw new WebAssembly.RuntimeError('Out of bounds memory access'); };
                await s.build({ ...make(), pixels: `${url('pixels.js')}?ill${ill}${ailing}` });
                if (s.events.map(e => e.lost).join() !== 'again,scene') fail(`an error in a build after the repair: ${JSON.stringify(s.events)}`);
            } finally { Object.assign(WebAssembly, { compile, instantiate }); }
        }
    },
    async 'a state and a signal sent while building are not lost'() {
        const s = stage();
        const built = s.build(scene(200, 100, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { x: 60, y: 10, w: 20, h: 20, fill: GREEN, node: 1 }, { x: 10, y: 60, w: 20, h: 20, fill: [0, 0, 255], node: 2 }],
            [node('when', { when: ['day'] }), node('when', { when: ['night'] }), node('cue', { cue: 'enter', every: .3, keys: keys([0, { alpha: 0 }], [1]) })], { state: 'day' }));
        s.tell('state', { to: 'night' });
        s.tell('play', { name: 'enter' });
        await built;
        run(30);
        if (spot(s.px, 200, red).n || !spot(s.px, 200, green).n) fail('the previous state shows');
        if (spot(s.px, 200, (r, g, b) => b > 200).n !== 400) fail('an entrance on a signal did not show the element');
    },
    async 'a signal without motion gives the final pose at once'() {
        const make = (cues = {}) => scene(200, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { x: 10, y: 40, w: 9, h: 9, fill: GREEN, node: 2 }],
            [node('cue', { cue: 'a', every: .5, keys: keys([0], [1, { x: 100 }]) }), node('cue', { cue: 'a', every: .5, keys: keys([0], [1, { time: 1 }]) }), node('keys', { every: 10, parent: 1, keys: keys([0], [1, { x: 180 }]) })], { cues });
        const at = (s) => spot(s.px, 200, red).x;
        const jump = await show(make());
        run(20);
        jump.tell('hold', { on: true });
        const orbit = spot(jump.px, 200, green).x;
        jump.tell('play', { name: 'a', jump: true });
        if (at(jump) !== 110) fail(`when paused it stands at ${at(jump)}`);
        if (spot(jump.px, 200, green).x !== orbit) fail('the jump moved in time what still stands');
        jump.tell('play', { name: 'a', back: true, jump: true });
        if (at(jump) !== 10) fail(`reversed while paused it stands at ${at(jump)}`);
        const slow = await show(make());
        slow.tell('slow', { to: 5 });
        slow.tell('play', { name: 'a' });
        if (at(slow) !== 110) fail(`at level 5 it stands at ${at(slow)}`);
        if (at(await show(make({ a: true }))) !== 110) fail('a scene built after the signal did not start from its end');
    },
    async 'at level 5 a motion on a cue stops at its end, and one led by scrolling where the page is'() {
        const moves = () => [
            { x: 0, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { x: 0, y: 40, w: 20, h: 20, fill: GREEN, node: 1 }, { x: 0, y: 70, w: 20, h: 20, fill: BLUE, node: 2 },
            { x: 0, y: 95, w: 20, h: 20, fill: WHITE, node: 4 }];
        const nodes = () => [node('cue', { cue: 'a', every: 2, keys: keys([0], [1, { x: 200 }]) }), node('scroll', { keys: keys([0], [1, { x: 200 }]) }), node('cue', { cue: 'b', every: 2, delay: 1, keys: keys([0], [1, { x: 100 }]) }),
            node('cue', { cue: 'a', every: 2, keys: keys([0], [1, { time: 3 }]) }), node('keys', { parent: 3, every: 1000, keys: keys([0], [1, { x: 100000 }]) })];
        for (const pixels of [undefined, null]) {
            const s = stage();
            await s.build(scene(300, 120, NIGHT, moves(), nodes(), pixels === null ? { pixels } : {}));
            for (const [what, rest] of [['play', { name: 'a' }], ['play', { name: 'b' }], ['scroll', { to: .5 }]]) s.tell(what, rest);
            run(3);
            const was = spot(s.px, 300, white).x;
            s.tell('slow', { to: 5 });
            const at = pixels === null ? [5, 20, 35].map(i => s.px[i + 4]) : [red, green, (r, g, b) => b > 200 && r < 70].map(is => spot(s.px, 300, is).x);
            const want = pixels === null ? s.exact().filter((_, i) => [9, 24, 39].includes(i)) : [200, 100, 100];
            if (at.some((x, i) => Math.abs(x - want[i]) > .01)) fail(`${pixels === null ? 'plain canvas' : 'pixels'}: they stand at ${at} instead of ${want}`);
            if (pixels === null) continue;
            const x = spot(s.px, 300, white).x;
            if (Math.abs(x - was) > 1) fail(`the stop moved in time what stands anyway: from ${was} to ${x}`);
        }
    },
    async 'data-still: a scene that starts paused stands at the chosen second, and in motion it starts from zero'() {
        for (const [on, want] of [[true, 60], [false, 0], ['brief', 0]]) {
            const s = stage();
            s.tell('hold', { on });
            await s.build(scene(200, 40, NIGHT, [{ x: 0, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [node('keys', { every: 10, keys: keys([0], [1, { x: 150 }]) })], { still: 4 }));
            const at = () => spot(s.px, 200, red).x;
            if (at() !== want) fail(`hold=${on}: ${at()} instead of ${want}`);
            s.tell('hold', { on: false });
            run(60);
            if (Math.abs(at() - want - 15) > 1) fail(`hold=${on}, after a second of motion: ${at()} instead of ${want + 15}`);
        }
    },
    async 'while the page scrolls only the scenes led by scrolling go on'() {
        const s = stage();
        const make = (scrolls) => scene(200, 40, NIGHT, [{ x: 0, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [node('keys', { every: 10, keys: keys([0], [1, { x: 150 }]) })], { scrolls });
        await s.build(make(true));
        const other = stage(s);
        await other.build(make(false));
        s.tell('hold', { on: 'brief' });
        run(60);
        const at = [s, other].map(one => spot(one.px, 200, red).x);
        if (Math.abs(at[0] - 15) > 1 || at[1] > 1) fail(`the led one at ${at[0]}, the ordinary one at ${at[1]} instead of 15 and 0`);
        s.tell('hold', { on: false });
        run(60);
        const after = [s, other].map(one => spot(one.px, 200, red).x);
        if (Math.abs(after[0] - 30) > 1 || Math.abs(after[1] - 15) > 1) fail(`after scrolling at ${after} instead of 30 and 15`);
    },
    async 'in a scene that stands still a change of state paints everything exactly'() {
        for (const stop of [['hold', { on: true }], ['slow', { to: 5 }]]) for (const [from, to] of [['night', 'day'], ['day', 'night']]) for (const fx of ['aurora', 'fog', 'swarm', 'water', 'fluid']) {
            const s = await show(scene(400, 300, hills, [{ x: 10, y: 270, w: 30, h: 20, fill: RED, node: 0 }, { fx, zone: [60, 40, 340, 260], node: 0, shapes: ['sphere', 'galaxy'], count: 3000, by: fx === 'fog' ? .8 : undefined }], [node('when', { when: ['night'] })], { state: from }));
            run(65);
            s.tell('show', { on: true, from: 0, to: .2 });
            s.tell(...stop);
            s.tell('state', { to });
            const now = s.px;
            same(now, s.exact(), 3, .001, `${fx}, ${stop[0]}, ${to}`, 400);
        }
    },
    async 'a change of state at the moment a pause ends leaves no old aurora or fog'() {
        for (const fx of ['aurora', 'fog']) {
            const s = await show(scene(400, 300, hills, [{ fx, zone: [60, 40, 340, 260], node: 0 }], [node('when', { when: ['night'] })], { state: 'day' }));
            run(20);
            s.tell('hold', { on: true });
            s.tell('state', { to: 'night' });
            s.tell('hold', { on: false });
            s.tell('state', { to: 'day' });
            run(30);
            same(s.px, s.exact(), 3, .001, fx, 400);
        }
    },
    async 'data-delay on an effect shifts it in time'() {
        for (const fx of ['aurora', 'fog', 'water', 'swarm']) {
            const [a, b] = await Promise.all([0, 20].map(async delay => (await show(scene(400, 300, hills, [{ fx, zone: [60, 40, 340, 260], delay }]))).exact(3)));
            if (diff(a, b).most < 30) fail(`${fx}: difference ${diff(a, b).most}`);
        }
    },
    async 'data-when hides water and fluid, and their return leaves no traces'() {
        for (const fx of ['water', 'fluid']) {
            const make = (state, ...more) => scene(400, 300, hills, [{ x: 150, y: 90, w: 60, h: 80, fill: RED, node: 0 }, ...more, { x: 300, y: 130, w: 30, h: 90, fill: GREEN, node: 2 }],
                [node('sway', { by: 30, every: 3, origin: [180, 130] }), node('when', { when: ['night'] }), node('float', { by: 30, every: 2 })], { state });
            const [hidden, without] = [await show(make('day', { fx, zone: [0, 120, 400, 300], node: 1 })), await show(make('day'))];
            run(60);
            same(hidden.px, without.px, 0, 0, `${fx} hidden`, 400);
            for (const to of ['night', 'day', 'night']) {
                hidden.tell('state', { to });
                run(20);
                same(hidden.px, hidden.exact(), ...(fx === 'fluid' ? [48, .006] : [24, .001]), `${fx} after a change to ${to}`, 400); // the fluid is a frame or two behind the rest
                hidden.tell('seek', { time: false });
            }
        }
    },
    async 'a hidden effect costs nothing and returns as in a screenshot'() {
        for (const fx of ['aurora', 'fog', 'mesh', 'water', 'globe', 'swarm', 'relief', 'fluid', 'snowflake']) {
            clean();
            const map = picture(...(fx === 'relief' ? [160, 80] : [64, 32]));
            const s = await show(scene(200, 120, hills, [{ x: 10, y: 10, w: 60, h: 80, fill: RED, node: 1 }, { fx, zone: [20, 20, 180, 100], map, count: 900, node: 0, every: fx === 'snowflake' ? 16 : 6 }], [node('when', { when: ['b'] }), node('follow')], { state: 'a' }));
            const idle = (frames) => { const { drawn } = s; run(frames); return s.drawn - drawn; };
            run(20);
            if (idle(60)) fail(`${fx}: is computed although it cannot be seen`);
            for (let k = 0; k < 3; k += 1) {
                s.tell('state', { to: 'b' });
                if (idle(40) < 40) fail(`${fx}: did not get up`);
                same(s.px, s.exact(), 48, fx === 'fluid' || fx === 'swarm' ? .006 : .001, `${fx} after returning`, 200);
                s.tell('seek', { time: false });
                s.tell('state', { to: 'a' });
                run(60);
                if (idle(60)) fail(`${fx}: did not fall asleep again`);
            }
        }
    },
    async 'a field and an image in one group appear and disappear together'() {
        for (const fx of ['mesh', 'fog', 'aurora']) for (const shift of [0, 3, 6]) {
            clean();
            const s = await show(scene(300, 200, NIGHT, [{ x: 0, y: 0, w: 100, h: 200, fill: RED, node: 0 }, { fx, zone: [100, 0, 300, 200], node: 0, by: 1 }], [node('when', { when: ['b'], fade: .3 })], { state: 'a' }));
            run(60 + shift);
            const base = s.px;
            const light = (px, x0, x1) => { let sum = 0; for (let y = 0; y < 200; y += 4) for (let x = x0; x < x1; x += 4) sum += far(px[y * 300 + x], base[y * 300 + x]); return sum; };
            for (const to of ['b', 'a']) {
                s.tell('state', { to });
                const seen = Array.from({ length: 40 }, () => { run(); return [light(s.px, 0, 100), light(s.px, 100, 300)]; });
                const all = seen[to === 'b' ? 39 : 0];
                seen.forEach(([a, b], i) => { const gap = Math.abs(a / all[0] - b / all[1]); if (gap > .2) fail(`${fx}, frame ${i} after a change to ${to}: the field and the image differ by ${(gap * 100).toFixed(0)}% of opacity`); });
            }
        }
    },
    async 'map of moments: after an ease-out the whole line is whole, also when the last step is negligible'() {
        const { unfold } = await import(url('draw.js'));
        const px = bitmap(200, 8, RED);
        const veil = unfold(px, 200, 8, { by: 'left', box: [0, 0, 200, 8] }, [0, 0, 1, 1]);
        for (let k = 0; k <= 240; k += 1) veil.show({ draw: 100 * (1 - (1 - k / 240) ** 3) });
        if (!veil.full || px.some(v => v !== rgba(RED))) fail('stayed on the more expensive route');
        for (let k = 240; k >= 0; k -= 1) veil.show({ draw: 100 * (k / 240) ** 3 });
        if (px.some(v => v >>> 24)) fail('something remained after reversing');
    },
    async 'map of moments: a piece keeps only its pixels in order, and unfolds the same after another one'() {
        const { unfold } = await import(url('draw.js'));
        const px = () => bitmap(600, 400, (x, y) => (x < 40 && y < 40 ? [200, x, y, 255] : [0, 0, 0, 0]));
        const film = (one, veil) => [20, 60, 100].map((draw) => { veil.show({ draw }); return one.slice(); });
        const [alone, others] = [px(), Array.from({ length: 8 }, px)];
        const first = film(alone, unfold(alone, 600, 400, { by: 'noise', box: [0, 0, 600, 400] }, [0, 0, 1, 1]));
        const before = process.memoryUsage().arrayBuffers;
        const veils = others.map(one => unfold(one, 600, 400, { by: 'noise', box: [0, 0, 600, 400] }, [0, 0, 1, 1]));
        const more = process.memoryUsage().arrayBuffers - before; // 1,600 pixels and the fields of 16 x 16
        if (more > 8 * 40e3) fail(`${(more / 8e3).toFixed(0)} KB kept for each of the pieces`);
        others.forEach((one, i) => film(one, veils[i]).forEach((shot, k) => { if (shot.some((v, j) => v !== first[k][j])) fail(`piece ${i} differs from the first one`); }));
    },
    async 'map of moments: past the end of a guide only the way along the pen counts, so one pixel at the side does not shift all the others'() {
        const { unfold } = await import(url('draw.js'));
        for (const [turn, at] of [[0, 99.75], [1, 100.25]]) { // the guide ends 2 pixels before the edge, or begins 2 pixels after it
            const px = bitmap(200, 60, RED);
            const curve = turn ? [2, 30, 60, 30, 140, 30, 200, 30] : [0, 30, 60, 30, 140, 30, 198, 30];
            unfold(px, 200, 60, { by: '#guide', glow: 0, lines: [{ half: 4, round: false, curves: [curve] }] }, [0, 0, 1, 1]).show({ draw: 50 });
            const reach = Array.from({ length: 60 }, (_, y) => { let sum = 0; for (let x = 0; x < 200; x += 1) sum += (px[y * 200 + x] >>> 24) / 255; return sum; });
            if (reach.some(x => Math.abs(x - at) > 1.5)) fail(`half of the way at ${Math.min(...reach).toFixed(1)}..${Math.max(...reach).toFixed(1)}, not at ${at}`);
        }
    },
    async 'a small sprite does not disappear on a wide image'() {
        for (const kind of ['s', 'sx']) {
            const s = await show(scene(2560, 420, NIGHT, [{ x: 2100, y: 10, w: 400, h: 400, fill: RED, node: 0 }], [node('keys', { every: 1, origin: [2300, 210], keys: keys([0, { [kind]: 0 }], [1, { [kind]: 1 }]) })]));
            for (let size = .01; size < .1; size += .004) if (!spot(s.exact(size), 2560, r => r > 90).n) fail(`at scale ${kind} ${size.toFixed(3)} nothing can be seen`);
        }
    },
    async 'a relief without the rows outside the frame looks the same'() {
        for (const [y, h] of [[-150, 600], [20, 700], [-900, 1000], [40, 90], [260, 80]]) for (const bumpy of [false, true]) { // the last one lies entirely below the frame
            const lump = (x, v) => [60 + (x * 7 & 127), 90 + (v * 5 & 127), 80, (x - 130) ** 2 + (v % 180 - 90) ** 2 < 80 ** 2 ? 255 : 0];
            const [from, to] = [Math.max(0, Math.min(h - 1, -y - 58)), Math.min(h, Math.max(1, 220 - y + 58))];
            const shot = async (rest, first, last) => {
                const map = () => picture(260, last - first, (x, v) => lump(x, v + first));
                const s = await show(scene(300, 220, hills, [{ fx: 'relief', zone: [20, y, 280, y + h], map: map(), bump: bumpy ? map() : null, ...rest }]));
                return [s.exact(0), s.exact(2.5)];
            };
            const [whole, part] = [await shot({}, 0, h), await shot({ size: [260, h], from }, from, to)];
            whole.forEach((px, i) => same(part[i], px, 0, 0, `${h} high from ${y}`, 300));
        }
    },
    async 'scattered spots of one sprite = separate sprites'() {
        const spots = [[4, 3, 40, 30], [250, 10, 30, 60], [120, 150, 33, 40], [170, 170, 60, 9]]; // the last two lie close, so they are one island
        const fill = (x, y) => (spots.some(([a, b, w, h]) => x >= a && y >= b && x < a + w && y < b + h) ? [200, x & 255, y, 255] : [0, 0, 0, 0]);
        for (const [kind, rest] of [['float', { by: 40 }], ['keys', { keys: keys([0], [1, { x: 90, y: 30 }]) }], ['spin', { origin: [150, 100] }]]) {
            const one = await show(scene(400, 260, hills, [{ x: 30, y: 10, w: 300, h: 200, fill, node: 0 }], [node(kind, rest)]));
            const many = await show(scene(400, 260, hills, spots.map(([a, b, w, h]) => ({ x: 30 + a, y: 10 + b, w, h, fill: (x, y) => fill(x + a, y + b), node: 0 })), [node(kind, rest)]));
            for (const at of [0, .7, 2, 4.4]) same(one.exact(at), many.exact(at), 2, 0, `${kind} after ${at} s`, 400);
        }
    },
    async 'islands whose frames overlap are painted once: a dot inside a ring is not darker'() {
        // The last spot lies far away: without it the sprite would be one rectangle. The frame of the letter L contains the stroke, and only together
        // with it the dot above the letter.
        const ring = (x, y) => { const d = Math.hypot(x - 110, y - 110); return (d > 90 && d < 105) || d < 12; };
        const box = (x, y, l, t, r, b) => x >= l && x < r && y >= t && y < b;
        const letter = (x, y) => box(x, y, 260, 132, 280, 280) || box(x, y, 260, 262, 470, 280) || box(x, y, 356, 68, 376, 210) || box(x, y, 260, 68, 280, 88);
        const seen = (x, y) => ring(x, y) || letter(x, y) || box(x, y, 900, 260, 920, 290);
        const make = fill => scene(960, 320, hills, [{ x: 10, y: 10, w: 920, h: 290, fill, node: 0 }], [node('float', { by: 6 })]);
        const [half, bare] = [await show(make((x, y) => (seen(x, y) ? [250, 60, 120, 128] : [0, 0, 0, 0]))), await show(make(() => [0, 0, 0, 0]))];
        const [got, back] = [half.exact(0), bare.exact(0)];
        for (let y = 0; y < 290; y += 1) for (let x = 0; x < 920; x += 1) [0, 8, 16].forEach((bit, k) => {
            const i = (y + 10) * 960 + x + 10;
            const [is, under] = [got[i] >>> bit & 255, back[i] >>> bit & 255];
            const want = seen(x, y) ? under + ([250, 60, 120][k] - under) * 128 / 255 : under;
            if (Math.abs(is - want) > 2) fail(`(${x}, ${y}): ${is} instead of ${want.toFixed(0)}`);
        });
    },
    async 'two small motions at opposite edges: the screen gets only these places, not the band between them'() {
        const s = await show(scene(1280, 128, hills, [10, 1240].map((x, i) => ({ x, y: 40, w: 24, h: 24, fill: RED, node: i })), [node('float', { by: 20 }), node('float', { by: 20, every: 4 })]));
        run(2);
        const { area, puts } = s.canvas;
        run(60);
        const [tiles, calls] = [(s.canvas.area - area) / 1024 / 60, (s.canvas.puts - puts) / 60];
        if (tiles > 8 || calls > 2) fail(`handed over ${tiles} tiles in ${calls} calls per frame`);
    },
    async 'Safari: gets the same pixels, but only the rows of the places that changed, not the whole image every time'() {
        const safari = await webkit();
        const make = () => scene(1280, 480, hills, Array.from({ length: 12 }, (_, i) => ({ x: 20 + i * 103, y: 20 + i * 97 % 430, w: 20, h: 20, fill: RED, node: i })), Array.from({ length: 12 }, (_, i) => node('float', { by: 15, every: 2 + i / 5 })));
        const one = await show(make());
        const two = await show({ ...make(), pixels: safari });
        const { given } = two.canvas;
        for (let k = 0; k < 60; k += 1) { run(); same(one.px, two.px, 0, 0, `frame ${k}`, 1280); }
        const share = (two.canvas.given - given) / 60 / (1280 * 480);
        if (share > .7) fail(`per frame the browser got ${share.toFixed(2)} of the whole image`);
    },
    async 'Safari: every row at most once per frame'() {
        const pixels = await webkit();
        const check = async (name, w, h, pieces, nodes) => {
            const { canvas, tell } = await show(scene(w, h, NIGHT, pieces, nodes, { pixels }));
            run(2);
            let sum = 0;
            for (let k = 0; k < 30; k += 1) {
                const before = canvas.given;
                run();
                const sent = canvas.given - before;
                sum += sent;
                if (sent > w * h) fail(`${name}, frame ${k}: ${sent} pixels handed over`);
            }
            if (!sum) fail(`${name}: nothing handed over`);
            tell('drop');
        };
        await check('edges', 1920, 480, [4, 68].map((y, i) => ({ x: 8 + i * 1880, y, w: 24, h: 476 - y, fill: RED, node: i })), [8, -8].map(x => node('keys', { every: 1, keys: keys([0], [1, { x }]) })));
        await check('160 motions', 1920, 1080, Array.from({ length: 160 }, (_, i) => ({ x: i * 337 % 1900, y: i * 97 % 1060, w: 12, h: 12, fill: RED, node: i })), Array.from({ length: 160 }, (_, i) => node('float', { by: 20, every: 2 + i / 80 })));
        for (const [w, h, n] of [[1280, 720, 1], [3840, 2160, 3]]) {
            const nodes = Array.from({ length: n }, () => node('particles', { count: 200, spread: w / n, by: h, angle: 180 }));
            await check('snow ' + w, w, h, nodes.map((_, i) => ({ x: (i + .5) * w / n, y: 0, w: 4, h: 4, fill: RED, node: i })), nodes);
        }
    },
    async 'Chrome: a frame with a change over a large part of the image goes out whole, but shows nothing that is still waiting'() {
        const pixels = await chrome();
        const swarm = { fx: 'swarm', zone: [60, 0, 580, 480], node: -1, every: 3, count: 400 };
        const movers = (n, w) => [Array.from({ length: n }, (_, i) => ({ x: i * 337 % (w - 40), y: i * 97 % 440, w: 24, h: 24, fill: RED, node: i })), Array.from({ length: n }, (_, i) => node('float', { by: 40, every: 2 + i / n }))];
        const crowd = movers(48, 640);
        for (const [name, w, pieces, nodes, whole] of [['few', 1280, ...movers(4, 1280), 0], ['many', 1280, ...movers(90, 1280), 1], ['swarm', 640, [...crowd[0], swarm], crowd[1], 1]]) {
            const make = () => scene(w, 480, hills, pieces.map(p => ({ ...p })), nodes.map(n => ({ ...n })));
            const [one, two] = [await show(make()), await show({ ...make(), pixels })];
            for (let k = 0; k < 60; k += 1) {
                const band = { from: 0, to: k % 20 > 10 ? .8 : 1 };
                for (const s of [one, two]) s.tell('show', { on: true, ...band });
                const { puts, area } = two.canvas;
                run();
                same(one.px, two.px, 0, 0, `${name}, frame ${k}`, w);
                const all = two.canvas.puts === puts + 1 && two.canvas.area === area + w * 480;
                if (k > 2 && k < 10 && all !== !!whole) fail(`${name}, frame ${k}: ${two.canvas.puts - puts} calls, ${two.canvas.area - area} pixels`);
            }
            for (const s of [one, two]) s.tell('drop');
        }
    },
    async 'a swarm outside the visible band: when the band returns, there are no old points on it'() {
        const s = await show(scene(1280, 480, NIGHT, [{ fx: 'swarm', zone: [240, 0, 1040, 480], node: -1, every: 7, count: 40 }]));
        for (let k = 1; k < 16; k += 1) {
            s.tell('show', { on: true, from: 0, to: .4 });
            run(k);
            s.tell('show', { on: true, from: 0, to: 1 });
            run();
            const seen = s.px;
            for (const on of [true, false]) s.tell('rest', { on }); // after a nap the screen gets the painter's whole image
            same(seen, s.px, 0, 0, `after ${k} frames`, 1280);
        }
    },
    async 'map of moments: dirties only the tiles where something was added, and at rest none'() {
        const line = { half: 5, round: false, curves: [[20, 60, 220, 60, 420, 60, 620, 60]] };
        const s = await show(scene(640, 128, hills, [{ x: 20, y: 55, w: 600, h: 10, fill: RED, node: 0, draw: { node: 0, by: '', glow: 0, lines: [line] } }], [node('keys', { every: 8, keys: keys([0, { draw: 0 }], [.5, { draw: 100 }], [1, { draw: 100 }]) })]));
        run(2);
        let last = 0;
        for (let k = 1; k <= 20; k += 1) {
            const was = s.canvas.area;
            run(10);
            if (s.canvas.area - was > 10 * 6 * 1024) fail(`handed over ${(s.canvas.area - was) / 1024 / 10} tiles per frame`);
            const { x, n } = spot(s.px, 640, red);
            if (x !== 20 || n < last + 180) fail(`drawn ${last} → ${n} pixels`);
            last = n;
        }
        run(45);
        const { puts } = s.canvas;
        run(120);
        if (s.canvas.puts !== puts) fail('paints although the line is already whole');
        if (spot(s.px, 640, red).n !== 6000) fail('the line is not whole');
    },
    async 'a changing shape: only the tiles of its edge are painted, and at rest none'() {
        // A square with sides of 320 px grows by 32 px on the right: the only tiles that change are the column with that edge.
        const s = await show(scene(640, 400, hills, [{ x: 20, y: 30, w: 400, h: 340, fill: RED, node: 0, morph: { node: 0, line: null, rule: 'nonzero', forms: [box(40, 40, 360, 360), box(40, 40, 392, 360)], steps: [0, 1, 1] } }], [node('keys', { every: 8, keys: keys([0], [.5, { form: 1 }], [1, { form: 1 }]) })]));
        run(2);
        for (let last = 0, k = 0; k < 20; k += 1) {
            const { area } = s.canvas;
            run(10);
            if (s.canvas.area - area > 10 * 2 * 21 * 1024) fail(`handed over ${(s.canvas.area - area) / 1024 / 10} tiles per frame`);
            const { x, n } = spot(s.px, 640, red);
            if (x !== 40 || n < last + 320) fail(`the shape has ${n} pixels after ${last}`);
            last = n;
        }
        run(45);
        const { puts } = s.canvas;
        run(120);
        if (s.canvas.puts !== puts) fail('paints although the shape stands still');
        if (spot(s.px, 640, red).n !== 352 * 320) fail(`the shape is not whole: ${spot(s.px, 640, red).n}`);
    },
    async 'a changing shape above an effect: it covers just what it covers now'() {
        const forms = [box(64, 32, 576, 288), polygon([320, 32], [420, 160], [320, 288], [220, 160]), box(100, 100, 120, 120)];
        const make = (forms, steps, list, fill = RED) => show(scene(640, 320, hills, [{ fx: 'aurora', zone: [0, 0, 640, 320], every: 3 }, { x: 60, y: 28, w: 520, h: 264, fill, node: 0, morph: { node: 0, line: null, rule: 'nonzero', forms, steps } }], [node('keys', { every: 2, keys: keys(...list) })]));
        const s = await make(forms, [0, 1, 2, 2], [[0], [.3, { form: 1 }], [.6, { form: 2 }], [1, { form: 2 }]]);
        for (let k = 0; k < 40; k += 1) {
            run(5);
            const lazy = s.px;
            same(lazy, s.exact(undefined), 48, 0, `step ${k}`, 640);
            s.tell('seek', { time: false });
        }
        s.tell('drop');
        // How many tiles of the aurora are painted under a wide shape whose edge trembles: those in its middle nobody sees.
        const under = async (fill) => { const t = await make([forms[0], box(70, 32, 570, 288)], [0, 1, 0], [[0], [.5, { form: 1 }], [1]], fill); run(30); return (await cost(t, () => run(62)))[0]; };
        const [solid, glass] = [await under(RED), await under([255, 0, 0, 128])];
        if (solid > .6 * glass) fail(`under a solid shape ${solid} tiles of the effect are painted, under a translucent one ${glass}`);
    },
    async 'a changing shape in a turned or enlarged group: nothing under it freezes, and no seam stays behind'() {
        // Above an effect, turned: such a shape covers nothing for certain.
        const s = await show(scene(400, 300, hills, [{ fx: 'aurora', zone: [0, 0, 400, 300], every: 3 }, { x: 60, y: 60, w: 200, h: 160, fill: RED, node: 0, morph: { node: 0, line: null, rule: 'nonzero', forms: [box(80, 80, 240, 200), box(90, 90, 230, 190)], steps: [0, 1, 0] } }],
            [node('keys', { every: 4, origin: [160, 140], keys: keys([0, { turn: 30 }], [.5, { turn: 30, form: 1 }], [1, { turn: 30 }]) })]));
        for (let k = 0; k < 10; k += 1) { run(9); const lazy = s.px; same(lazy, s.exact(undefined), 24, 0, `turned, step ${k}`, 400); s.tell('seek', { time: false }); }
        s.tell('drop');
        // An edge that moves by a little less than a pixel of the bitmap, at the border of the fields in which the kernel says what has changed.
        for (const turn of [0, 30]) for (let k = 0; k < 24; k += 1) {
            const pose = { turn, s: 8, x: 90 + k % 7, y: 3 + k % 5 };
            const z = await show(scene(512, 352, NIGHT, [{ x: 0, y: 0, w: 40, h: 30, fill: [255, 220, 0], node: 0, morph: { node: 0, line: null, rule: 'nonzero', forms: [box(4, 4, 14, 12), box(4, 4, 14 + k / 4, 12 + k / 5)], steps: [0, 1, 1] } }],
                [node('keys', { every: 2, keys: keys([0, pose], [.03, { ...pose, form: 1 }], [1, { ...pose, form: 1 }]) })]));
            run(12);
            const lazy = z.px;
            same(lazy, z.exact(undefined), 20, 0, `larger by ${k / 4}, turned by ${turn}`, 512);
            z.tell('drop');
        }
    },
    async 'a changing shape on a plain canvas: the browser draws its outline with the paint of the piece'() {
        const log = [];
        const { getContext } = OffscreenCanvas.prototype;
        OffscreenCanvas.prototype.getContext = function (...how) {
            const was = getContext.apply(this, how);
            const note = name => (...what) => { log.push([name, ...what.map(v => (typeof v === 'number' ? Math.round(v * 100) / 100 : v))]); };
            return Object.assign(was, { createPattern: (page, repeat) => { log.push(['pattern', page === this, repeat]); return 'paint'; } }, Object.fromEntries(['beginPath', 'moveTo', 'bezierCurveTo', 'closePath', 'clearRect', 'fillRect'].map(n => [n, note(n)])),
                { fill(rule) { log.push(['fill', rule, this.fillStyle]); }, stroke() { log.push(['stroke', Math.round(this.lineWidth * 100) / 100, this.strokeStyle, this.lineJoin, this.lineCap, this.miterLimit]); } });
        };
        const said = () => { const text = log.map(q => q.join(' ')).join('; '); log.length = 0; return text; };
        try {
            const forms = [polygon([10, 20], [40, 20], [10, 50]), polygon([10, 20], [40, 20], [40, 50])];
            const make = (line, list = forms) => ({ ...scene(100, 80, hills, [{ x: 10, y: 20, w: 30, h: 30, fill: RED, node: 0, morph: { node: 0, line, rule: 'evenodd', forms: list, steps: [0, 1] } }], [node('keys', { every: 6, keys: keys([0], [1, { form: 1 }]) })]), pixels: null });
            const s = await show(make(null));
            said();
            s.exact(3);
            const path = (x, end) => `clearRect 0 0 30 30; beginPath; moveTo 0 0; bezierCurveTo 10 0 20 0 30 0; bezierCurveTo ${x[0]} 10 ${x[1]} 20 ${x[2]} 30; bezierCurveTo ${x[3]} 20 ${x[4]} 10 0 0; closePath; ${end}`;
            const [half, full] = [[25, 20, 15, 10, 5], [30, 30, 30, 20, 10]];
            const first = said();
            if (first !== path(half, 'fill evenodd paint')) fail(`halfway: ${first}`);
            s.exact(3);
            if (log.length) fail(`the same shape again: ${said()}`);
            const t = await show(make({ half: 2, join: 'round', cap: 'square', miter: 7 }));
            if (!said().startsWith('pattern true no-repeat')) fail('the paint is not the bitmap of the piece');
            t.exact(3);
            const second = said();
            if (second !== path(half, 'stroke 4 paint round square 7')) fail(`a stroke: ${second}`);
            // A line that grows out of a point is as thin as it is small: first a mask, then the paint wherever it is.
            const seed = polygon([25, 35], [25, 35], [25, 35]);
            const u = await show(make({ half: 9, join: 'miter', cap: 'butt', miter: 4 }, [seed, forms[0]]));
            u.exact(.6);
            const third = said();
            if (!/closePath; stroke 3 #000 miter butt 4; fillRect 0 0 30 30$/.test(third)) fail(`growing: ${third}`);
            // One left over, although it is itself no larger than a dot: its line gets thicker all the way, and past the end it does not come back.
            const dots = { kin: 'dots', parts: [{ closed: false, curves: [10, 20, 20, 20, 30, 20, 40, 20] }, { closed: false, curves: [25, 40, 25, 40, 25, 40, 25, 40] }] };
            const q = await show(make({ half: 4, join: 'round', cap: 'round', miter: 4 }, [dots, { kin: 'line', parts: dots.parts.slice(0, 1) }]));
            q.exact(1.5);
            const fourth = said();
            if (!/stroke 8 #000.*moveTo 15 20; bezierCurveTo 15 20 15 20 15 20; stroke 6 #000 round round 4; fillRect 0 0 30 30$/.test(fourth)) fail(`a dot that vanishes: ${fourth}`);
            const past = make(null, [{ kin: 'two', parts: [...forms[0].parts, ...box(30, 40, 38, 48).parts] }, { kin: 'one', parts: forms[0].parts }]); // back overshoots, and the subpath left over would come back upside down
            past.nodes[0].keys[0].ease = 'back';
            const r = await show(past);
            said();
            r.exact(1);
            const [early, later] = [said(), (r.exact(4), said())];
            if (early.match(/moveTo/g).length !== 2 || later.match(/moveTo/g).length !== 1) fail(`what has vanished: ${early}; ${later}`);
            // In an invisible group nothing is drawn, and what comes back is the present shape.
            const scenery = make(null);
            const v = await show({ ...scenery, nodes: [node('when', { when: ['night'] }), { ...scenery.nodes[0], parent: 0 }], pieces: scenery.pieces.map(p => ({ ...p, node: 1, morph: { ...p.morph, node: 1 } })), state: 'day' });
            said();
            for (let k = 0; k < 60; k += 1) { v.tell('count'); run(1); } // a painter that does not sleep
            if (log.length) fail(`drawn although nobody can see it: ${said()}`);
            v.tell('state', { to: 'night' });
            run(1);
            if (!said().startsWith('clearRect 0 0 30 30; beginPath')) fail('the shape did not come back');
        } finally { OffscreenCanvas.prototype.getContext = getContext; }
    },
    async 'mesh: smooth, without bands, covers what lies under it and keeps flowing'() {
        const make = (...under) => scene(700, 300, (x, y) => ((x >> 3) + (y >> 3) & 1 ? [255, 255, 255] : [0, 0, 0]), [...under, { fx: 'mesh', zone: [0, 0, 700, 300], colors: [[1, 0, 0], [0, 0, 1], [1, 1, 0]] }], [node('spin', { every: 2, origin: [350, 150] })]);
        const s = await show(make({ x: 100, y: 100, w: 500, h: 100, fill: GREEN, node: 0 }));
        run(200);
        const lazy = s.px;
        for (const [name, px] of [['lazy', lazy], ['exact', s.exact()]]) for (const step of [1, 700]) for (let i = 0; i < px.length - 700; i += 1) if ((step > 1 || i % 700 < 699) && far(px[i], px[i + step]) > 9) fail(`${name}: a step of ${far(px[i], px[i + step])} at (${i % 700}, ${Math.floor(i / 700)})`);
        same(lazy, s.exact(), 3, 0, 'lazy and exact', 700);
        const alone = await show(make());
        same(s.exact(3), alone.exact(3), 1, 0, 'shows through', 700);
        if (diff(alone.exact(3), alone.exact(6), 20).n < 2e4) fail('does not flow');
    },
    async 'two builds at once: each gets its own background'() {
        const s = stage();
        const [one, two] = [RED, GREEN].map(color => scene(64, 32, color, [{ x: 0, y: 0, w: 9, h: 9, fill: NIGHT }]));
        const first = s.build(one);
        s.tell('back', { layers: [two.back] }); // the background of the second one arrives while the first is still loading the painter
        await first;
        if (!spot(s.px, 64, red).n) fail('the first got the background of the second');
        await s.send(two);
        if (!spot(s.px, 64, green).n || s.events.length) fail(`the second without a background ${JSON.stringify(s.events)}`);
    },
    async 'a build that was broken off leaves no background behind'() {
        const s = stage();
        const one = scene(64, 32, RED, [{ x: 0, y: 0, w: 9, h: 9, fill: NIGHT }]);
        s.tell('back', { layers: [one.back] });
        s.tell('forget');
        await s.send(one);
        if (!s.events.length) fail('the painter still holds it'); // it cannot paint without a background and says so
    },
    async 'rebuilding a scene, also on a new canvas, does not disturb motions on the same signal'() {
        // As in a hopping character: a hop, and a separate gain of time for the orbit under the same name; beside it a cascade with a delay.
        const make = () => scene(700, 100, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 2 }, { x: 10, y: 60, w: 20, h: 20, fill: GREEN, node: 3 }],
            [node('cue', { cue: 'a', every: .4, keys: keys([0], [1]) }), node('cue', { cue: 'a', every: 1, keys: keys([0], [1, { time: 1.2 }]) }), node('keys', { every: 10, parent: 1, keys: keys([0], [1, { x: 600 }]) }), node('cue', { cue: 'a', every: 1, delay: .5, keys: keys([0], [1, { x: 400 }]) })]);
        const [plain, again] = [await show(make()), await show(make())];
        for (const s of [plain, again]) s.tell('play', { name: 'a' });
        for (const frames of [24, 30, 60]) { run(frames); if (frames > 24) again.renew(); await again.build(make()); run(1); for (const [name, color] of [['orbiting', red], ['cascade', green]]) { const [a, b] = [plain, again].map(s => spot(s.px, 700, color).x); if (Math.abs(a - b) > 1) fail(`${name} at ${b} instead of ${a}`); } }
    },
    async 'a signal called back on the way loses its speed softly before it goes back, and so does one called again'() {
        for (const hz of [60, 120]) {
            clean();
            const n = node('cue', { cue: 'go', every: .5, delay: .1, keys: keys([0], [1, { x: 300 }]) });
            const s = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [n]));
            const at = () => n.at;
            const film = (frames) => { const all = [at()]; for (let i = 0; i < frames; i += 1) { run(1, 1000 / hz); all.push(at()); } return all.slice(1).map((x, i) => x - all[i]); };
            const even = (what, steps) => { const most = 1 / .5 / hz; const jump = Math.max(...steps.slice(1).map((v, i) => Math.abs(v - steps[i]))); if (jump > most * (hz === 60 ? .6 : .3)) fail(`${hz} Hz, ${what}: from one frame to the next the step changes by ${(100 * jump / most).toFixed(0)}%: ${steps.map(v => (300 * v).toFixed(1))}`); };
            run(30, 1000 / hz);
            s.tell('play', { name: 'go' }); run(Math.round(.3 * hz), 1000 / hz);
            const before = film(2);
            s.tell('play', { name: 'go', back: true });
            const back = film(.1 * hz);
            even('called back', [...before, ...back]);
            if (back.at(-1) > -.9 / .5 / hz) fail(`${hz} Hz: after .1 s it still does not go back in full speed: ${back}`);
            s.tell('play', { name: 'go' });
            even('called again', [back.at(-1), ...film(.1 * hz)]);
            run(hz, 1000 / hz); if (at() !== 1) fail(`at ${at()} at the end`);
            s.tell('play', { name: 'go', back: true }); run(2 * hz, 1000 / hz); if (at() !== 0) fail(`at ${at()} after the way back`);
        }
    },
    async 'reversing a signal with time does not shift the group in time'() {
        for (const wait of [70, 25]) { // after the motion ends and halfway through
            const s = await show(scene(700, 60, NIGHT, [{ x: 20, y: 20, w: 20, h: 20, fill: RED, node: 1 }], [node('cue', { cue: 'a', every: 1, keys: keys([0], [1, { time: 1.5 }]) }), node('keys', { every: 20, parent: 0, keys: keys([0], [1, { x: 600 }]) })]));
            const steps = (back) => { s.tell('play', { name: 'a', back }); let last = spot(s.px, 700, red).x; for (let k = 0; k < 6; k += 1) { run(5); const { x } = spot(s.px, 700, red); if (x < last || x - last > (back ? 4 : 13)) fail(`after ${wait} frames, ${back ? 'backwards' : 'forwards'}: from ${last} to ${x}`); last = x; } };
            run(120); s.tell('play', { name: 'a' }); run(wait);
            for (const back of [true, false, true]) steps(back);
        }
    },
    async 'a repeated signal during the motion: nothing jumps, and after a while the motion is as if started anew'() {
        // On a plain canvas the image is a paste: opacity, matrix and frame, so every part of the pose can be seen.
        const shot = ({ px }) => { const [alpha, k, l, m, n, e, f] = px.slice(4, 11); const [x, y, w, h] = px.slice(15, 19); return [alpha * 100, ...[[x, y], [x + w, y], [x, y + h]].flatMap(([u, v]) => [k * u + m * v + e, l * u + n * v + f])]; };
        const step = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
        const make = (every, delay) => () => scene(400, 300, NIGHT, [{ x: 180, y: 180, w: 30, h: 30, fill: RED, node: 0 }], [node('cue', { cue: 'a', every, delay, origin: [195, 195], keys: keys([0], [.5, { x: 90, y: -120, turn: 200, s: 1.6, alpha: .3 }], [1, { x: 20 }]) })]);
        const [again, back] = [{ name: 'a' }, { name: 'a', back: true }];
        for (const [what, every, delay, ...plan] of [['once', 1, 0, [27, again]], ['with a delay', 1, .3, [40, again]], ['just before the end', 1, 0, [57, again]], ['clicking again and again', 1, 0, [27, again], [3, again], [3, again], [20, again]], ['and straight back', 1, 0, [27, again], [3, back]], ['a short motion', .1, 0, [3, again], [1, back]], ['halfway through reversing', 1, 0, [40, back], [9, again]]]) {
            clean();
            const [s, usual] = [await twinless(make(every, delay), true), await twinless(make(every, delay), true)];
            let [last, most] = [shot(s), 0];
            const go = (frames) => { for (; frames > 0; frames -= 1) { run(); most = Math.max(most, step(shot(s), last)); last = shot(s); } };
            s.tell('play', again);
            for (const [wait, signal] of plan) { go(wait); s.tell('play', signal); }
            usual.tell('play', plan.at(-1)[1]);
            go(9);
            if (what === 'once' && step(shot(s), shot(usual)) > .2) fail('after a while the motion is not as if started anew');
            go(81);
            const limit = every < 1 ? 80 : 45; // a whole pose differs by about 200
            if (most > limit) fail(`${what}: a jump of ${most.toFixed(0)} in one frame`);
            if (plan.at(-1)[1] === again && step(shot(s), shot(usual)) > .2) fail(`${what}: ends somewhere else`);
            if (what === 'once') { s.tell('play', again); run(20); s.tell('play', again); s.tell('play', { ...again, jump: true }); if (step(shot(s), shot(usual)) > .01) fail('a pause does not give the final pose at once'); }
        }
    },
    async 'a shape larger than the kernel can count is refused with a word, and the plain SVG stays'() {
        for (const [w, text] of [[15900, undefined], [16100, /larger than 16,000 px/]]) {
            const s = stage();
            await s.build(scene(200, 60, NIGHT, [{ x: 0, y: 10, w, h: 20, fill: RED, node: 0, morph: { node: 0, line: null, rule: 'nonzero', forms: [box(2, 12, w - 2, 28), box(2, 14, w - 2, 26)], steps: [0, 1] } }], [node('keys', { every: 1, keys: keys([0], [1, { form: 1 }]) })]));
            const [said] = s.events;
            if (text ? !text.test(said?.text) : said) fail(`${w} px wide: ${said?.text}`);
        }
    },
    async 'a repeated signal: a shape goes back through the ones on its way, only between neighbours and never past the end it came from'() {
        const [small, wide, tall] = [box(20, 20, 40, 40), box(20, 20, 80, 40), box(20, 20, 80, 160)];
        const size = (px) => { let [w, h] = [0, 0]; px.forEach((v, i) => { if ((v & 255) > 120) { w = Math.max(w, i % 200 - 19); h = Math.max(h, Math.floor(i / 200) - 19); } }); return [w, h]; };
        const make = (forms, steps, list) => show(scene(200, 200, NIGHT, [{ x: 10, y: 10, w: 100, h: 170, fill: RED, node: 0, morph: { node: 0, line: null, rule: 'nonzero', forms, steps } }], [node('cue', { cue: 'a', every: 1, keys: list })]));
        /** Plays, waits, plays again, and gives the size of the shape before and in every frame after. again: a third time, so many frames later. */
        const replay = async (s, wait, again) => {
            run(90); s.tell('play', { name: 'a' }); run(wait);
            const seen = [size(s.px)];
            for (let i = 0; i < 80; i += 1) { if (!i || i === again) s.tell('play', { name: 'a' }); run(); seen.push(size(s.px)); }
            return seen;
        };
        const three = await make([small, wide, tall], [0, 1, 1, 2], keys([0], [.3, { form: 1 }], [.5, { form: 1 }], [1, { form: 2 }]));
        for (const [wait, again] of [[15], [40], [55], [40, 3], [55, 5]]) {
            const seen = await replay(three, wait, again);
            seen.forEach(([w, h], i) => {
                const what = `after ${wait} frames, frame ${i}: ${w} × ${h}`;
                if (h > 21 && w < 59) fail(`${what}, between shapes that are not neighbours`);
                if (i && (Math.abs(w - seen[i - 1][0]) > 30 || Math.abs(h - seen[i - 1][1]) > 45)) fail(`${what}, a jump from ${seen[i - 1].join(' × ')}`);
            });
            if (`${seen.at(-1)}` !== '60,140') fail(`ends as ${seen.at(-1).join(' × ')}`);
        }
        // There and back: both ends are the same shape, so from near the end the way to the start does not lead through the middle.
        const back = await make([small, wide, small], [0, 1, 2], keys([0], [.5, { form: 1 }], [1, { form: 2 }]));
        for (const [wait, again] of [[50], [57], [57, 3]]) {
            const seen = await replay(back, wait, again);
            const most = Math.max(...seen.slice(0, 9).map(([w]) => w));
            if (most > Math.max(seen[0][0], 30) + 1) fail(`there and back, after ${wait} frames: ${seen[0][0]} px wide, then ${most}`);
        }
        // back goes a little past the shape. From there it returns straight, and nothing of the next shape shows.
        const past = await make([small, wide, tall], [0, 1, 2], keys([0, { ease: 'back' }], [.5, { form: 1 }], [1, { form: 2 }]));
        const seen = await replay(past, 22);
        if (seen[0][0] < 62) fail(`no overshoot: ${seen[0].join(' × ')}`);
        if (seen.slice(0, 9).some(([, h]) => h > 21)) fail(`from the overshoot: ${seen.slice(0, 9).map(v => v.join(' × ')).join(', ')}`);
    },
    async 'wave: an even movement by a fraction of a pixel, and rows entering the frame'() {
        const mass = (px) => { let [sum, all] = [0, 0]; px.forEach((v, i) => { all += v & 255; sum += (v & 255) * (i % 640); }); return sum / all; };
        const flag = await show(scene(640, 200, [0, 0, 0], [{ x: 100, y: 60, w: 100, h: 60, fill: [255, 255, 255], node: 1, wave: 1 }], [node('keys', { every: 1000, keys: keys([0], [1, { x: 6000 }]) }), node('wave', { by: 6, every: 1e9, pin: 'left', box: [100, 60, 100, 60], parent: 0 })]));
        for (let i = 0, last; i < 40; i += 1) { const x = mass(flag.exact(1 + i / 60)); if (Math.abs(x - last - .1) > .06) fail(`the flag moved by ${(x - last).toFixed(2)} instead of 0.10`); last = x; }
        const grass = await show(scene(640, 200, [0, 0, 0], [{ x: 100, y: 40, w: 60, h: 92, fill: [255, 255, 255], node: 1, wave: 1 }], [node('keys', { every: 1000, keys: keys([0], [1, { y: 6000 }]) }), node('wave', { by: 14, every: 1e9, pin: 'none', box: [100, 40, 60, 92], parent: 0 })]));
        const edges = (px) => Array.from({ length: 60 }, (_, y) => { let sum = 0; for (let x = 60; x < 130; x += 1) sum += px[(y + 60) * 640 + x] & 255; return sum / 255; });
        for (let i = 0, last; i < 40; i += 1) { const now = edges(grass.exact(1 + i / 60)); const most = Math.max(...now.map((v, k) => Math.abs(v - (last?.[k] ?? v)))); if (most > .4) fail(`the edge of the grass jumped by ${most.toFixed(2)} px`); last = now; }
        for (const x of [639, 634, -9]) {
            const make = () => scene(640, 200, [0, 0, 0], [{ x, y: 20, w: 8, h: 176, fill: GREEN, node: 0, wave: 0 }], [node('wave', { by: 24, every: 6.1, waves: .16, pin: 'bottom', delay: 1.5, box: [x, 20, 8, 176] })]);
            const [lazy, wanted] = [await show(make()), await show(make())];
            wanted.exact(0);
            for (let k = 1; k <= 60; k += 1) { run(10); same(lazy.px, wanted.exact(k / 6), 60, 30 / 128000, `a stem at x = ${x} after ${(k / 6).toFixed(1)} s`, 640); }
        }
    },
    async 'wave: the lazy image nowhere lags by more than 0.1 of a pixel, also in the last row of a tile'() {
        for (const pin of ['top', 'bottom', 'none']) for (const by of [2, 8]) {
            const s = await show(scene(200, 120, NIGHT, [{ x: 40, y: 11, w: 90, h: 96, fill: x => [(x >> 2) & 1 ? 255 : 0, 200, 60], node: 0, wave: 0 }], [node('wave', { pin, by, every: 3, waves: 1.3, shade: .2, box: [40, 11, 90, 96] })]));
            for (let i = 0; i < 60; i += 1) { run(7); same(s.px, s.exact(), 30, 0, `${pin}, ${by}, step ${i}`, 200); s.tell('seek', { time: false }); }
        }
    },
    async 'after twelve days water, fog and a swarm still flow evenly'() {
        for (const fx of ['water', 'fog', 'swarm']) {
            const s = await show(scene(480, 300, (x, y) => [(x >> 4) + (y >> 4) & 1 ? 200 : 40, 60 + (y >> 2), 90], [{ fx, zone: [40, 100, 440, 280], count: 6000, by: fx === 'fog' ? .9 : undefined }]));
            let last = null;
            const moves = Array.from({ length: 25 }, (_, i) => { const px = s.exact(1e6 + i / 60); let sum = 0; if (last) for (let k = 0; k < px.length; k += 1) sum += far(px[k], last[k]); last = px; return sum; }).slice(2);
            if (Math.min(...moves) < .7 * Math.max(...moves)) fail(`${fx}: change per frame from ${Math.min(...moves)} to ${Math.max(...moves)}`);
        }
    },
    async 'seek holds the scene until we let it go'() {
        const s = await show(scene(300, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [node('keys', { every: 2, keys: keys([0], [1, { x: 200 }]) })]));
        const at = () => spot(s.px, 300, red).x;
        s.tell('seek', { time: 1 });
        for (const on of [false, true]) { s.tell('show', { on }); run(20); if (at() !== 110) fail(`after a change of visibility it stands at ${at()} instead of 110`); }
        s.tell('seek', { time: false });
        run(12);
        if (Math.abs(at() - 130) > 2) fail(`after letting go it is at ${at()} instead of 130`);
    },
    async 'seek puts the glow of a swarm where its points are'() {
        const s = await show(scene(400, 300, NIGHT, [{ fx: 'swarm', zone: [100, 50, 300, 250], count: 3000, node: 0 }], [node('keys', { every: 4, keys: keys([0, { y: -60 }], [1, { y: 60 }]) })]));
        s.exact(0);
        same(s.exact(3), s.exact(3), 0, 0, 'the same moment after a jump and once again', 400);
    },
    // Firefox forgets the screen when the last of its frames is cancelled, and the next one comes with the time of this one: every tenth picture stood still.
    async 'a frame does not cancel itself'() {
        const { cancelAnimationFrame: cancel } = globalThis;
        let vain = 0;
        globalThis.cancelAnimationFrame = (id) => { vain += !ticks.has(id); cancel(id); };
        try { await show(scene(200, 120, hills, [{ x: 60, y: 40, w: 24, h: 24, fill: RED, node: 0 }], [node('float')])); run(20); } finally { globalThis.cancelAnimationFrame = cancel; }
        if (vain) fail(`${vain} times in 20 frames`);
    },
    async 'sleeps when nothing happens, and every message wakes it'() {
        for (const canvas of [false, true]) {
            for (const make of [quiet(), hidden('spin')]) { // the first is to move after 15 s, the second never
                clean();
                const { canvas: screen } = await twinless(make, canvas);
                run(60);
                const [{ puts }, asked] = [screen, serial];
                run(400);
                if (screen.puts !== puts) fail('hands over an image although nothing changed');
                if (serial !== asked) fail('wakes up although there is no reason');
            }
            for (const [name, act] of Object.entries(ALARMS)) {
                clean();
                const t = await twins(quiet(), canvas);
                t.step(9, `${name}, before`);
                if (t.idle(30, name)) fail(`${name}: did not fall asleep`);
                const before = t.sleepy.px;
                await act(t);
                t.same(name);
                let moved = false;
                for (let i = 1; i <= 150; i += 1) { t.step(1, `${name}, ${i}.`); const now = t.sleepy.px; moved ||= now.length !== before.length || now.some((v, k) => v !== before[k]); } // longer than the gaze takes to catch up and than the longest motion
                if (!moved) fail(`${name}: the image has not changed`);
                if (t.idle(30, name)) fail(`${name}: did not fall asleep again`);
                if (canvas) pasted(t.sleepy, name, 0); // whatever stands still lies exactly in its place
            }
        }
    },
    async 'the edge of the background: opaque pixels stay, and translucent ones are closed'() {
        const [w, h] = [64, 32];
        /** The last column and row: red with the given opacity, the rest of the background dark. */
        const edge = alpha => scene(w, h, (x, y) => (x === w - 1 || y === h - 1 ? [...RED, alpha] : NIGHT), [{ x: 10, y: 10, w: 8, h: 8, fill: GREEN, node: 0 }], [node('float')]);
        for (const [alpha, want] of [[255, 95], [200, 95], [128, 95], [127, 0], [0, 0]]) {
            const s = await show(edge(alpha));
            const red = s.px.filter(v => v === 0xff0000ff).length;
            if (red !== want) fail(`opacity ${alpha}: ${red} red instead of ${want}`);
            if (s.px.some(v => v >>> 24 !== 255)) fail(`opacity ${alpha}: a hole in the image`);
        }
    },
    async 'seek and a rebuild during scrolling: the motion stays where it was and goes on, and when paused it stops at the target'() {
        const make = () => scene(300, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [node('scroll', { keys: keys([0], [1, { x: 200 }]) })], { scrolls: true });
        const s = await show(make());
        const where = () => spot(s.px, 300, red).x;
        const like = (what, want) => { const x = where(); if (Math.abs(x - want) > 1) fail(`${what}: the element at ${x} instead of ${want}`); };
        s.tell('scroll', { to: 1 });
        run(6);
        const mid = where();
        if (mid < 30 || mid > 150) fail(`after a few frames at ${mid}`);
        s.tell('seek', { time: 3 }); like('seek', mid);
        s.tell('state', { to: 'b' }); like('change of state after seek', mid);
        s.tell('seek', { time: false }); run(1); if (where() > mid + 25) fail(`after seek(false) it jumped from ${mid} to ${where()}`);
        await s.build({ ...make(), scrolled: 1 }); if (where() > mid + 50) fail(`after the rebuild it jumped from ${mid} to ${where()}`);
        run(150); like('arrived', 210);
        s.tell('scroll', { to: 0 }); run(3); s.tell('hold', { on: true }); s.tell('scroll', { to: .5 }); like('scrolled while paused', 110);
        s.tell('hold', { on: false }); s.tell('scroll', { to: 1 }); run(6); const here = where();
        s.tell('hold', { on: true }); s.tell('seek', { time: 3 }); like('seek while paused', here);
        s.tell('scroll', { to: 0 }); like('scrolled while paused after seek', 10);
        s.tell('hold', { on: false }); s.tell('seek', { time: false }); s.tell('scroll', { to: 1 }); run(6); s.tell('slow', { to: 5 }); like('level 5', 210);
    },
    async 'a scroll motion added by refresh() stands at once where the page is, also in a frozen scene and with a new painter'() {
        const make = kind => scene(300, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [node(kind, kind === 'scroll' ? { keys: keys([0], [1, { x: 200 }]) } : { by: 0 })], kind === 'scroll' ? { scrolls: true, scrolled: .75 } : {});
        for (const frozen of [false, true]) for (const moved of [false, true]) {
            const old = await show(make('float'));
            run(5); if (frozen) old.tell('seek', { time: 1 });
            let s = old;
            if (moved) { s = stage(); await s.build({ ...make('scroll'), past: structuredClone(old.tell('drop')) }); if (frozen) s.tell('seek', { time: 1 }); } else await old.build(make('scroll'));
            for (const frames of [0, 1, 30]) { run(frames); const { x } = spot(s.px, 300, red); if (x !== 160) fail(`${frozen ? 'frozen' : 'moving'}${moved ? ', a new painter' : ''}, after ${frames} frames at ${x} instead of 160`); }
        }
    },
    async 'a number: at once under a finger, softly otherwise, the same at every frame rate, and with its speed after a change on the way'() {
        const make = () => scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { x: 370, y: 20, w: 20, h: 20, fill: WHITE, node: 1 }], [led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) }), node('spin')]); // the other one keeps it awake
        const where = s => spot(s.px, 400, red).x - 10;
        const film = async (ms, acts) => { // the position after every 50 ms
            clean();
            const s = await show(make());
            run(3, ms);
            const out = [];
            for (let i = 0; i < 24; i += 1) { acts[i]?.(s); run(Math.round(50 / ms), ms); out.push(where(s)); }
            return out;
        };
        const go = (n, time) => s => s.tell('lead', { to: { n }, time });
        const [even, rare, dense] = [await film(12.5, { 0: go(1, .6) }), await film(50, { 0: go(1, .6) }), await film(6.25, { 0: go(1, .6) })];
        if (even.some((x, i) => Math.abs(x - rare[i]) > 2 || Math.abs(x - dense[i]) > 2)) fail(`it depends on the frame rate: ${even} and ${rare} and ${dense}`);
        if (even.some((x, i) => x < (even[i - 1] || 0) || x > 300)) fail(`it swings: ${even}`);
        if (Math.abs(even[11] - 297) > 2 || even[3] > 200 || even.at(-1) !== 300) fail(`99% of the way after .6 s: ${even}`);
        // A new target on the way: neither the place nor the speed jumps, so the element still goes on for a while.
        const back = await film(12.5, { 0: go(1, .6), 3: go(0, .6) });
        if (back[3] < back[2] || back.at(-1) !== 0) fail(`turned back at once, or did not come back: ${back}`);
        const under = await film(12.5, { 0: go(1, .6), 3: go(.5, 0) });
        if (under[3] !== 150 || under.at(-1) !== 150) fail(`under a finger it stands at ${under}`);
    },
    async 'after a rest the first picture already shows the motion, however soon it comes'() {
        for (const [what, act] of [['a number', s => s.tell('lead', { to: { n: 1 }, time: .4 })], ['a signal', s => s.tell('play', { name: 'go' })]]) for (const wait of [0, 1, 9, 16]) {
            clean();
            const s = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [what === 'a number' ? led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) }) : node('cue', { cue: 'go', every: .4, keys: keys([0], [1, { x: 300 }]) })]));
            const at = () => spot(s.px, 400, red).x - 10;
            run(30); // it sleeps
            act(s);
            // Chrome gives a worker that has just asked for a frame the last tick of the screen at once: its time is older than the command.
            clock += wait;
            const [[id, { f }]] = ticks;
            ticks.delete(id);
            f(clock - 16);
            const first = at();
            if (first < 2) fail(`${what}, ${wait} ms after the command: the first picture shows nothing yet`);
            if (first > 13) fail(`${what}, ${wait} ms after the command: it begins with a jump of ${first}`);
            let [was, step] = [first, first];
            for (let i = 0; i < 4; i += 1) { run(1, i ? 1000 / 60 : .67); const now = at(); if (now - was < step * .6) fail(`${what}, ${wait} ms after the command: after ${step} px only ${now - was}`); [was, step] = [now, now - was]; }
        }
    },
    async 'a number: every motion knows its ends, and with loop it goes round'() {
        const pose = (kind, n, rest, loop) => { const one = led('n', kind, rest, loop); const at = one.ends ? Math.max(0, Math.min(1, n)) : (n - Math.floor(n)) % 1; return MOVES[kind](one)(at, {}); };
        const strip = { keys: keys([0], [1, { y: -100 }]) };
        for (const [what, got, want] of [
            ['keyframes at the end', pose('keys', 1, strip).y, -100], ['past the end', pose('keys', 7, strip).y, -100], ['before the start', pose('keys', -1, strip).y, 0],
            ['a strip of digits after a whole round', pose('keys', 3.25, strip, true).y, -25], ['and backwards', pose('keys', -.25, strip, true).y, -75], ['at the seam', pose('keys', 2, strip, true).y, 0],
            ['a step at the very end', pose('keys', 1, { keys: keys([0, { ease: 'step' }], [1, { x: 9 }]) }).x, 9],
            ['a gauge', pose('spin', 1, { by: 270 }).turn, 270], ['a gauge past its end', pose('spin', 1.5, { by: 270 }).turn, 270], ['a needle after two turns and a quarter', pose('spin', 2.25, {}, true).turn, 90],
            ['the end of a path', pose('path', 1, { points: [0, 0, 60, 0], keys: keys([0, { far: 0 }], [1, { far: 1 }]) }).x, 60],
            ['the last frame of a drawing', pose('frames', 1, { part: 2, parts: 3 }).alpha, 1], ['and with loop the first', pose('frames', 1, { part: 0, parts: 3 }, true).alpha, 1],
        ]) if (Math.abs(got - want) > 1e-9) fail(`${what}: ${got} instead of ${want}`);
        // The painter itself: the ends count after the delay, because each child of data-each has its own.
        const s = await show(scene(300, 90, NIGHT, [RED, GREEN, WHITE].map((fill, i) => ({ x: 10, y: 10 + 25 * i, w: 20, h: 20, fill, node: i })), [0, 1, 2].map(i => led('n', 'keys', { delay: -.25 * i, keys: keys([0], [.5, { x: 100 }], [1, { x: 100 }]) }))));
        for (const [n, ...want] of [[0, 0, 0, 0], [.25, 50, 0, 0], [.5, 100, 50, 0], [1, 100, 100, 100], [-3, 0, 0, 0]]) {
            s.tell('lead', { to: { n }, time: 0 });
            const px = s.exact(); s.tell('seek', { time: false });
            const at = [red, green, white].map(is => spot(px, 300, is).x - 10);
            if (`${at}` !== `${want}`) fail(`the number ${n}: ${at} instead of ${want}`);
        }
        // Past the end it stays, also what would come back by itself; and the time gained by a group on a signal is not for numbers.
        const past = await show(scene(300, 90, NIGHT, [{ x: 10, y: 50, w: 20, h: 20, fill: RED, node: 0 }, { x: 60, y: 10, w: 20, h: 20, fill: GREEN, node: 2 }], [led('n', 'float', { by: 30 }), node('cue', { cue: 'go', every: .2, keys: keys([0], [1, { time: .5 }]) }), led('n', 'keys', { parent: 1, keys: keys([0], [1, { x: 100 }]) })]));
        past.tell('play', { name: 'go' }); run(30);
        past.tell('lead', { to: { n: 1.5 }, time: 0 }); run(2);
        if (!red(...[0, 8, 16].map(bit => past.px[65 * 300 + 20] >>> bit & 255))) fail('floats on past its end');
        past.tell('lead', { to: { n: .25 }, time: 0 }); run(2);
        if (spot(past.px, 300, green).x !== 85) fail(`after a gain of time at ${spot(past.px, 300, green).x} instead of 85`);
    },
    async 'a number is never lost: before the build, during it, and with a new painter'() {
        const make = (rest) => scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) })], rest);
        const at = s => spot(s.px, 400, red).x - 10;
        const is = (s, what, want, slack = 0) => { const x = at(s); if (Math.abs(x - want) > slack) fail(`${what}: at ${x} instead of ${want}`); };
        is(await show(make({ leads: { n: .5 } })), 'set before the build', 150);
        const s = stage();
        const built = s.build(make({ leads: { n: .5 } }));
        s.tell('lead', { to: { n: .8 }, time: .5 }); // nobody has seen the first one, so there is nowhere to come from
        await built;
        is(s, 'set during the build', 240);
        s.tell('lead', { to: { other: 1 }, time: .5 }); run(5); // a number that leads nothing here yet
        is(s, 'another number', 240);
        s.tell('lead', { to: { n: 0 }, time: .5 }); run(6);
        const mid = at(s);
        if (mid < 60 || mid > 220) fail(`after a few frames at ${mid}`);
        // A change of size, or a painter that takes the scene over: the motion goes on from where it is, at the same moment as without it.
        const [alone, other, heir] = [await show(make({ leads: { n: .8 } })), await show(make({ leads: { n: .8 } })), await show(make({ leads: { n: .8 } }))];
        for (const one of [alone, other, heir]) one.tell('lead', { to: { n: 0 }, time: .5 });
        run(6);
        await other.build(make({ leads: { n: 0 } }));
        const taken = stage();
        await taken.build(make({ leads: { n: 0 }, past: structuredClone(heir.tell('drop')) }));
        run(3);
        if (at(alone) < 9) fail('too late to compare');
        is(other, 'rebuilt on the way', at(alone), 1);
        is(taken, 'taken over on the way', at(alone), 1);
        run(60);
        is(other, 'rebuilt, at the end', 0);
        is(taken, 'taken over, at the end', 0);
        // An element added later finds the number where it is.
        const late = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [node('float', { by: 0 })]));
        late.tell('lead', { to: { n: .5 }, time: .5 }); run(3);
        await late.build(make({ leads: { n: .5 } }));
        is(late, 'an element added by refresh()', 150);
    },
    async 'a number goes straight to its end when the clock stands still or nobody is looking'() {
        for (const pixels of [undefined, null]) {
            const make = () => scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) })], pixels === null ? { pixels } : {});
            const at = s => (pixels === null ? s.px[9] : spot(s.px, 400, red).x - 10);
            for (const [what, act, undo] of [['pause', ['hold', { on: true }], ['hold', { on: false }]], ['level 5', ['slow', { to: 5 }], ['slow', { to: -1 }]], ['seek', ['seek', {}], ['seek', { time: false }]], ['off screen', ['show', { on: false }], ['show', { on: true }]], ['a hidden tab', ['away', { on: true }], ['away', { on: false }]]]) {
                clean();
                const s = await show(make());
                const seen = !/screen|tab/.test(what);
                s.tell(...act);
                const { puts } = s.canvas;
                s.tell('lead', { to: { n: .5 }, time: .5 });
                if (seen && at(s) !== 150) fail(`${what}: at ${at(s)} instead of 150`);
                if (!seen && s.canvas.puts !== puts) fail(`${what}: paints what nobody sees`);
                s.tell(...undo); run(2);
                if (at(s) !== 150) fail(`${what}, afterwards: at ${at(s)} instead of 150`);
                s.tell('lead', { to: { n: 1 }, time: .5 }); run(5);
                if (at(s) >= 290 || at(s) <= 150) fail(`${what}, and on: at ${at(s)}`);
                if (!/screen|level/.test(what)) continue;
                s.tell(...act); s.tell(...undo); run(2); // one that was on its way does not go on in front of whoever comes back
                if (at(s) !== 300) fail(`${what} halfway: at ${at(s)} instead of 300`);
            }
            // In a hidden group nobody sees it either: when the group shows, the number has long been there.
            const s = await show({ ...make(), nodes: [node('when', { when: ['b'] }), led('n', 'keys', { parent: 0, keys: keys([0], [1, { x: 300 }]) })], pieces: make().pieces.map(piece => ({ ...piece, node: 1 })), state: 'a' });
            run(5); s.tell('lead', { to: { n: .5 }, time: .5 }); run(60); s.tell('state', { to: 'b' }); run(2);
            if (at(s) !== 150) fail(`in a hidden group: at ${at(s)} instead of 150`);
        }
    },
    async 'a number: the largest and the slowest arrive, a finger followed by a soft target starts from the finger, and a stalled clock does not jump'() {
        const make = (rest) => scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) })], rest);
        const at = s => spot(s.px, 400, red).x - 10;
        const is = (s, what, want, slack = 0) => { const x = at(s); if (Math.abs(x - want) > slack) fail(`${what}: at ${x} instead of ${want}`); };
        const lead = (s, n, time) => s.tell('lead', { to: { n }, time });
        // The furthest that lead() lets through, see tame in motion.js. Every way ends, and then the painter sleeps.
        for (const [what, n, time, want] of [['the largest target', 1e13, .3, 300], ['the largest negative one', -1e13, .3, 0], ['the shortest time', 1, .0011, 300]]) {
            clean();
            const s = await show(make()); run(3);
            lead(s, n, time); run(2); is(s, what, want);
            run(240); const { puts, drawn } = { puts: s.canvas.puts, drawn: s.drawn }; run(60); if (s.canvas.puts !== puts || s.drawn !== drawn) fail(`${what}: does not sleep afterwards`);
            lead(s, .5, .3); run(240); is(s, `${what}, then an ordinary one`, 150);
        }
        for (const [what, from, to, time, minutes] of [['an hour', 0, 1, 3600, 200], ['an hour, in seconds since 1970', 18e8, 18e8 + 1, 3600, 200], ['in milliseconds since 1970', 18e11, 18e11 + 1.25, .3, 1]]) {
            clean();
            const n = led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) }, true);
            const s = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [n], { leads: { n: from } })); run(3);
            lead(s, to, time); run(1);
            if (time > 1 && Math.abs(n.led.at - from) > .01) fail(`${what}: does not go softly, but to ${n.led.at - from} in the first frame`);
            run(minutes * 600, 100); // ten frames a second
            const { drawn } = s; run(100);
            if (s.drawn !== drawn || n.led.at !== to) fail(`${what}: after ${minutes} minutes still on its way, at ${n.led.at - from}`);
        }
        clean();
        const s = await show(make()); run(3);
        lead(s, .8, 0); lead(s, 1, .3); run(1);
        if (at(s) < 240 || at(s) > 262) fail(`.8 at once and then softly to 1, in one frame: at ${at(s)} instead of a little over 240`);
        run(40); is(s, 'and at the end', 300);
        lead(s, 0, .4); run(4); lead(s, .5, 0); lead(s, .5, .4); run(1); is(s, 'the speed from before the finger is gone', 150);
        // The tab froze for two seconds halfway. Nobody waits for the rest of the way, but nothing jumps either.
        lead(s, 0, .3); run(3); const before = at(s); run(1, 2000); const after = at(s); run(1); const then = at(s);
        if (!(before > after && after > then) || before - after > 90 || after < 15) fail(`a stalled clock: at ${before}, ${after} and ${then}`);
        run(30); is(s, 'after the stall', 0);
        // Whoever comes back finds the number where it was going, also when the page was hidden halfway.
        for (const [what, off, on] of [['a hidden tab', ['away', { on: true }], ['away', { on: false }]], ['off screen', ['show', { on: false }], ['show', { on: true }]]]) {
            lead(s, 1, .5); run(4); s.tell(...off); run(20); s.tell(...on); run(1); is(s, `${what} halfway`, 300);
            lead(s, 0, .5); run(4); s.tell(...off); lead(s, .5, .5); s.tell(...on); run(1); is(s, `${what}, a new target meanwhile`, 150);
            lead(s, 1, .5); run(4); s.tell(...off); s.tell(...on); lead(s, 0, .5); run(1); if (at(s) < 250) fail(`${what}, then a new target: starts from ${at(s)} instead of the end of the last way`);
            run(60);
        }
        // Handing over: what the page asks for between the two painters goes to the new one softly, with its own time.
        const old = await show(make({ leads: { n: 0 } })); run(3);
        const heir = stage(); // the page knows the newest number already, and the message about it waits in a queue
        const built = heir.build(make({ leads: { n: 1 }, past: structuredClone(old.tell('drop')) }));
        lead(heir, 1, .5); await built; run(3);
        if (!(at(heir) > 5 && at(heir) < 150)) fail(`during the handover: at ${at(heir)} instead of on its way`);
        run(60); is(heir, 'after the handover', 300);
    },
    async 'a number that is interrupted never passes what was asked for, also when the new way is slower, and neither its place nor its speed jumps'() {
        const at = s => spot(s.px, 400, red).x - 10;
        const make = async () => { const n = led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) }); const s = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { x: 370, y: 20, w: 9, h: 9, fill: WHITE, node: 1 }], [n, node('spin')], { leads: { n: 0 } })); run(3); return [s, () => n.led.at]; }; // something turns in the corner, so the painter is awake and a command gets no whole first step
        const lead = (s, n, time) => s.tell('lead', { to: { n }, time });
        // .6 in a tenth of a second, and after one frame slowly back: it may go on, but never past .6.
        const [quick] = await make();
        lead(quick, .6, .1); run(1); lead(quick, 0, 1);
        const film = Array.from({ length: 90 }, () => { run(); return at(quick); });
        if (Math.max(...film) > 180) fail(`asked for 180 at most, at ${Math.max(...film)}: ${film.slice(0, 12)}`);
        if (film.at(-1)) fail(`and back it is at ${film.at(-1)}`);
        const steps = film.slice(1).map((x, i) => film[i] - x);
        if (Math.max(...steps) > 5) fail(`it turns, and then goes back harder than from rest: ${steps.slice(0, 12)}`);
        // The same target, only slower: no further than the target, and not there at once either.
        const [slower] = await make();
        lead(slower, .8, .3); run(6); lead(slower, .8, 1);
        const on = Array.from({ length: 70 }, () => { run(); return at(slower); });
        if (Math.max(...on) > 240 || on.some((x, i) => x < on[i - 1]) || on[20] > 237 || on.at(-1) < 238) fail(`slower to the same target: ${on}`);
        // Any interruptions, with any times: between the lowest and the highest target since the start.
        const { rnd, real, int, pick } = dice(11);
        for (let k = 0; k < 150; k += 1) {
            clean();
            const [s, now] = await make();
            let [low, high, last] = [0, 0, .3];
            for (let i = 0; i < 8; i += 1) {
                const [to, time] = [real(-1, 2), rnd() < .4 ? last : 10 ** real(-1.3, .5)]; // below .05 s it is a hand, see the next test
                // The speed over a tenth of a millisecond, just before and just after: with the same time it is the same.
                const speeds = [0, 1].map((after) => { if (after) lead(s, to, time); const from = now(); run(1, .1); return (now() - from) * 1e4; });
                [low, high] = [Math.min(low, to), Math.max(high, to)];
                const most = (high - low) * 6.6 / time; // a spring over the whole way is never faster than a third of this
                if (time === last && Math.abs(speeds[1] - speeds[0]) > .03 * most) fail(`sequence ${k}: the speed jumps from ${speeds[0]} to ${speeds[1]}`);
                last = time;
                for (let j = int(0, 14), was = now(); j > 0; j -= 1) {
                    run(1, pick([1000 / 60, 1000 / 60, 1000 / 144, 50]));
                    const x = now();
                    if (x < low - .01 * (high - low) || x > high + .01 * (high - low)) fail(`sequence ${k}: at ${x}, asked for ${low} to ${high}`);
                    was = x;
                }
            }
        }
        // And the same way at every frame rate, but for the frame in which it turns.
        const ways = [];
        for (const hz of [60, 240]) { clean(); const [s, now] = await make(); lead(s, 1, .3); run(hz / 10, 1000 / hz); lead(s, 0, .8); ways.push(Array.from({ length: 12 }, () => { run(hz / 20, 1000 / hz); return now(); })); }
        if (ways[0].some((x, i) => Math.abs(x - ways[1][i]) > .02)) fail(`it depends on the frame rate: ${ways.map(way => way.map(x => x.toFixed(3))).join(' and ')}`);
    },
    async 'a number under a hand goes as evenly as the hand, whatever the beat of the events, hardly behind it, and stops where it stops'() {
        const make = async () => { clean(); const n = led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) }); const s = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { x: 370, y: 20, w: 9, h: 9, fill: WHITE, node: 1 }], [n, node('spin')], { leads: { n: 0 } })); run(40, 1000 / 120); return [s, () => n.led.at]; };
        /** hand(t): where it is t ms after it took hold. Gives the place in every tick for 1.2 s. rate: events a second, first: when the first comes, times: how often each is told, because a page may answer one event twice; wait: the painter is busy and reads all of them only before its next frame. */
        const film = async ({ hz, rate, first = 2, hand, until = 1200, after, times = 1, wait = false }) => {
            const [s, at] = await make();
            if (wait) s.tell('roll', { on: false, sent: clock + 777 }); // one message that comes at once tells how the two clocks differ
            const from = clock;
            let e = from + first;
            return Array.from({ length: 1.2 * hz }, (_, k) => {
                const tick = from + (k + 1) * 1000 / hz;
                for (; e < Math.min(tick, from + until); e += 1000 / rate) { clock = wait ? tick - .01 : e; for (let i = times; i; i -= 1) s.tell('lead', { to: { n: hand(e - from) }, time: .03, ...wait && { sent: e + 777 } }); }
                if (after && tick > from + until) { clock = Math.max(clock, from + until); after(s); after = null; }
                run(1, tick - clock);
                return at();
            });
        };
        const soft = u => (u <= 0 ? 0 : u >= 1 ? 1 : u ** 3 * (10 - 15 * u + 6 * u * u));
        for (const wait of [false, true]) for (const hz of [60, 120]) for (const [rate, times] of [[60, 2], [90, 1], [125, 1], [125, 2], [500, 1], [1000, 1]]) for (const first of [1, 5]) {
            if (wait && rate < 125) continue;
            const what = `${hz} Hz, ${rate} events a second, each told ${times} times${wait ? ', read late' : ''}`;
            const shown = await film({ hz, rate, first, times, wait, hand: t => soft((t - 100) / 800) });
            // The hand itself, seen with a constant delay. The number may bend a little beside that way, because it goes where the hand seems to go. What the
            // eye would take for trembling is how much that changes from one frame to the next. In px, on 300 px, where the steps go up to 11 px.
            const beside = late => shown.map((x, k) => 300 * (x - soft(((k + 1) * 1000 / hz - late - 100) / 800)));
            const size = list => Math.sqrt(list.reduce((sum, x) => sum + x * x, 0) / list.length);
            const late = Array.from({ length: 80 }, (_, i) => i / 4 - 5).reduce((best, one) => (size(beside(one)) < size(beside(best)) ? one : best));
            const off = beside(late);
            const jolt = size(off.slice(1).map((x, k) => x - off[k]));
            // Less than 125 events a second leave longer gaps, over which the number goes on by itself.
            const [most, bend, shake] = wait ? [10, 1.4, .9] : rate < 125 ? [5, .9, .5] : [5, .7, .4];
            if (late > most) fail(`${what}: ${late} ms behind the hand`);
            if (size(off) > bend || jolt > shake) fail(`${what}: ${size(off).toFixed(2)} px beside the even way on 300 px, ${jolt.toFixed(2)} px from frame to frame: ${shown.slice(1).map((x, i) => (1000 * (x - shown[i])).toFixed(0))}`);
            if (Math.max(...shown) > 1.003 || Math.abs(shown.at(-1) - 1) > 1e-9) fail(`${what}: at ${Math.max(...shown)} at most, and ${shown.at(-1)} at the end`);
        }
        // A hand that stops dead has been overtaken, by what it does between two events at most, 8 ms or 17, and hardly for longer than an event takes to come.
        for (const hz of [60, 120]) for (const [rate, most] of [[125, 8.1], [60, 15]]) for (const first of [1, 3, 5, 7]) {
            const shown = await film({ hz, rate, first, hand: t => Math.min(1, Math.max(0, t - 100) / 300), until: 420 }); // 1000 px a second
            const beyond = shown.map(x => 300 * (x - 1));
            if (Math.max(...beyond) > most || beyond.filter(x => x > 1.5).length > hz * (rate < 125 ? 2 : 1) / 30) fail(`${hz} Hz, ${rate} events a second, a dead stop: ${beyond.filter(x => x > .2).map(x => x.toFixed(1))} px beyond it`);
            if (shown.at(-1) !== 1) fail(`${hz} Hz, after a dead stop it stands at ${shown.at(-1)}`);
        }
        // One event for every picture, as phones give them, a little before it or a little after it: then one picture has no news, and the next has two.
        {
            const [s, at] = await make();
            const from = clock;
            const tick = k => from + (k + 1) * 1000 / 60;
            const events = Array.from({ length: 61 }, (_, k) => tick(k) + (k % 3 === 1 ? 1.5 : -1));
            const shown = Array.from({ length: 60 }, (_, k) => {
                for (; events[0] < tick(k); events.shift()) { [clock] = events; s.tell('lead', { to: { n: (clock - from) / 1200 }, time: .03 }); }
                run(1, tick(k) - clock);
                return at() * 1200;
            }).slice(10);
            const steps = shown.slice(1).map((x, i) => x - shown[i]);
            if (Math.min(...steps) < 12 || Math.max(...steps) > 22) fail(`an event now before the picture and now after it, steps in ms of the hand: ${steps.map(x => x.toFixed(0))}`);
        }
        // Browsers tell where a pointer is in whole pixels, so a slow finger goes now 2 px and now 3. In px, how much of it is left from frame to frame.
        for (const late of [-1, 1.5]) {
            const [s, at] = await make();
            const from = clock;
            const shown = Array.from({ length: 60 }, (_, k) => {
                const tick = from + (k + 1) * 1000 / 60;
                if (late > 0) run(1, tick - clock);
                clock = tick + late;
                s.tell('lead', { to: { n: Math.trunc((clock - from) * .15) / 300 }, time: .03 });
                if (late < 0) run(1, tick - clock);
                return at() * 300;
            }).slice(10);
            const off = shown.slice(1).map((x, i) => x - shown[i] - 2.5);
            const jolt = Math.sqrt(off.reduce((sum, x) => sum + x * x, 0) / off.length);
            if (jolt > .9) fail(`whole pixels, each told ${late} ms after the picture: ${jolt.toFixed(2)} px from frame to frame: ${shown.slice(1).map((x, i) => (x - shown[i]).toFixed(1))}`);
        }
        // Events that come so near each other that they say nothing about a speed, and the first ones after the scene was off the screen: it arrives at the last one.
        for (const gaps of [[3], [3, 3], [2, 40, 3], [8, 3], [8, 8]]) for (const away of [false, true]) {
            const [s, at] = await make();
            if (away) { s.tell('show', { on: false }); run(9, 1000 / 60); clock += 20000; s.tell('show', { on: true }); }
            const places = [.1, .3, .5, .8];
            [0, ...gaps].forEach((gap, i) => { clock += gap; s.tell('lead', { to: { n: places[i] }, time: .03 }); if (gap > 20) run(1, 1000 / 60); });
            for (let i = 0; i < 12; i += 1) { run(1, 1000 / 60); if (at() < -1e-3 || at() > places[gaps.length] + .33) fail(`after events ${gaps} ms from each other it is at ${at()} on its way`); } // as far as the fastest of them goes in 5 ms
            if (Math.abs(at() - places[gaps.length]) > 1e-3) fail(`after events ${gaps} ms from each other${away ? ', just back on the screen' : ''} it stands at ${at()} instead of ${places[gaps.length]}`);
        }
        // A hand that does anything, with a computer that is held up, a sleep and a scene off the screen: never further beyond its places than it goes in
        // 50 ms, which is what its speed takes the number on before it turns, and in the end where it was last.
        const { rnd, real, pick } = dice(5);
        for (let k = 0; k < 200; k += 1) {
            const [s, at] = await make();
            let [place, speed, low, high, most] = [.5, 0, 0, .5, 0];
            for (let i = 0; i < 120; i += 1) {
                const gap = pick([0, .2, 1, 4, 8, 8, 8, 8, 16, 16, 60]);
                speed = rnd() < .2 ? real(-4, 4) : speed;
                place = Math.max(-1, Math.min(2, place + speed * gap / 1000));
                [low, high, most] = [Math.min(low, place), Math.max(high, place), Math.max(most, Math.abs(speed))];
                clock += gap;
                s.tell('lead', { to: { n: place }, time: rnd() < .05 ? real(.05, .4) : .03 });
                if (rnd() < .02) { s.tell('show', { on: false }); clock += real(0, 9000); s.tell('show', { on: true }); }
                if (rnd() < .05) clock += real(0, 400); else if (rnd() < .6) run(1, real(0, 17));
                if (at() < low - .05 * most - 1e-3 || at() > high + .05 * most + 1e-3) fail(`hand ${k}, event ${i}: at ${at()}, and it was between ${low} and ${high}, at most ${most} a second`);
            }
            run(60);
            if (Math.abs(at() - place) > 1e-3) fail(`hand ${k} stopped at ${place}, and the number at ${at()}`);
        }
        // Let go in full motion, also a little before or beyond the place where it has to stay: it brakes, and comes back by no more than it has to. Where
        // the hand was beyond it already, it goes on for .001 of the way, at every frame rate the same.
        for (const hz of [60, 120]) for (const off of [-.005, -.001, 0, .003]) for (const time of [.2, .3]) {
            const end = soft(.5) + off;
            const shown = await film({ hz, rate: 125, hand: t => soft((t - 100) / 800), until: 500, after: s => s.tell('lead', { to: { n: end }, time }) });
            const beyond = Math.max(...shown) - end;
            if (beyond > .005) fail(`${hz} Hz, let go in motion, ${time} s: ${beyond} beyond its place: ${shown.slice(.38 * hz, .6 * hz).map(x => x.toFixed(4))}`);
            if (Math.abs(shown.at(-1) - end) > 1e-3) fail(`stops at ${shown.at(-1)} instead of ${end}`);
        }
    },
    async 'a signal called back before it has begun shows nothing of its way'() {
        for (const [delay, every, wait] of [[.5, .3, 1], [.5, .3, 20], [.1, .02, 2], [0, .02, 0]]) {
            clean();
            const n = node('cue', { cue: 'go', every, delay, keys: keys([0], [1, { x: 300 }]) });
            const s = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [n])); run(3);
            s.tell('play', { name: 'go' }); run(wait); s.tell('play', { name: 'go', back: true });
            for (let i = 0; i < 40; i += 1) { run(1); if (n.at) fail(`delay ${delay} s, called back after ${wait} frames: ${n.at} of the way`); }
            const { drawn } = s; run(40); if (s.drawn !== drawn) fail('does not sleep afterwards');
        }
    },
    async 'a signal that comes again and again keeps only the last pose, so the scene can still go to another painter'() {
        const s = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [node('cue', { cue: 'go', every: .5, keys: keys([0], [1, { x: 300 }]) })])); run(3);
        for (let i = 0; i < 3000; i += 1) { s.tell('play', { name: 'go' }); run(1); }
        const size = JSON.stringify(s.tell('drop').nodes).length;
        if (size > 2000) fail(`what it gives to the next painter takes ${size} characters`);
    },
    async 'a signal with a negative period comes to its end and the painter sleeps'() {
        for (const kind of ['cue', 'burst']) {
            clean();
            const n = node(kind, { cue: 'go', every: -.5, count: 3, by: 20, keys: keys([0], [1, { x: 300 }]) });
            const s = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [n])); run(3);
            s.tell('play', { name: 'go' }); run(60);
            if (n.at !== 1) fail(`${kind}: at ${n.at} after twice its time`);
            const { drawn } = s; run(40); if (s.drawn !== drawn) fail(`${kind}: does not sleep afterwards`);
        }
    },
    async 'after a time of one frame a second the first picture of a motion is no jump to its end'() {
        const n = node('cue', { cue: 'go', every: .6, keys: keys([0], [1, { x: 300 }]) });
        const s = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { x: 370, y: 20, w: 9, h: 9, fill: WHITE, node: 1 }], [n, node('spin')]));
        run(18, 1000); s.tell('away', { on: true }); run(1); s.tell('away', { on: false });
        s.tell('play', { name: 'go' }); run(1);
        if (n.at > .2) fail(`${n.at} of the way in the first picture`);
    },
    async 'a bitmap that the browser cannot cut out: the page hears of it'() {
        const real = globalThis.createImageBitmap;
        const s = stage();
        globalThis.createImageBitmap = async () => { throw new Error('no memory'); };
        try { await s.build(scene(60, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [node('spin')], { pixels: null })); } catch { /* nobody listens to this one on a page */ } finally { globalThis.createImageBitmap = real; }
        if (s.events.length !== 1 || s.events[0].lost !== 'scene' || !/no memory/.test(s.events[0].text)) fail(`the page got ${JSON.stringify(s.events)}`);
    },
    async 'a hand that takes hold of a number on its soft way is not taken for one that came from its end'() {
        for (const loop of [false, true]) for (const wait of [5, 16, 40]) {
            clean();
            const n = led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) }, loop);
            const s = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [n], { leads: { n: .2 } })); run(3);
            s.tell('lead', { to: { n: .9 }, time: .3 }); run(1, wait);
            s.tell('lead', { to: { n: .1 }, time: .03 });
            for (let i = 0; i < 20; i += 1) { run(1); if (n.led.at < .1 - 1e-3) fail(`${wait} ms after the soft one it is led to .1, and stands at ${n.led.at}`); }
        }
    },
    async 'a scene that is built again while a hand leads its number: the steps stay even'() {
        for (const rate of [60, 125]) for (const after of [1, 4, 7, 10, 13]) {
            clean();
            let n;
            const make = at => scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { x: 370, y: 20, w: 9, h: 9, fill: WHITE, node: 1 }], [n = led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) }), node('spin')], { leads: { n: at } });
            const s = await show(make(0)); run(40);
            const from = clock;
            let [e, last, was, again] = [3, 0, 0, 300];
            const steps = [];
            for (let tick = from + 1000 / 60; tick < from + 600; tick += 1000 / 60) {
                for (; from + e < tick; e += 1000 / rate) {
                    clock = from + e;
                    s.tell('lead', { to: { n: last = e / 2000 }, time: .03 });
                    if (e > again) { again = Infinity; clock = Math.min(tick - .1, clock + after); await s.build(make(last)); }
                }
                run(1, tick - clock);
                steps.push(300 * (n.led.at - was)); was = n.led.at;
            }
            const late = steps.slice(12); // 2.5 px each, when they are even
            if (Math.max(...late) > 3.2 || Math.min(...late) < 1.8) fail(`${rate} events a second, built again ${after} ms after one: steps of ${late.map(x => x.toFixed(2))}`);
        }
    },
    async 'a number that turns round inside a frame: the same way at every frame rate'() {
        const ways = [];
        for (const hz of [20, 60, 120, 240]) {
            clean();
            const n = led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) });
            const s = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { x: 370, y: 20, w: 9, h: 9, fill: WHITE, node: 1 }], [n, node('spin')], { leads: { n: 0 } })); run(20, 1000 / hz);
            s.tell('lead', { to: { n: 1 }, time: .06 }); run(hz / 20, 1000 / hz);
            s.tell('lead', { to: { n: 0 }, time: 2 });
            ways.push(Array.from({ length: 12 }, () => { run(hz / 20, 1000 / hz); return n.led.at; }));
        }
        for (const way of ways) if (way.some((x, i) => Math.abs(x - ways[0][i]) > .001)) fail(`it depends on the frame rate: ${ways.map(way => way.map(x => x.toFixed(3))).join(' and ')}`);
    },
    async 'the first motion of a page begins as softly as the others, also on a fast screen that the painter does not know yet'() {
        for (const hz of [60, 120, 144]) {
            clean();
            const n = led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) });
            const s = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [n], { leads: { n: 0 } }));
            const way = (to) => { s.tell('lead', { to: { n: to }, time: .6 }); const from = n.led.at; const all = [from, ...Array.from({ length: hz }, () => { run(1, 1000 / hz); return n.led.at; })]; return all.slice(1, 6).map((x, i) => Math.abs(x - all[i])); };
            run(3, 1000 / hz);
            const [first, second] = [way(1), way(0)];
            for (const [what, steps] of [['first', first], ['second', second]]) if (steps[0] > steps[1] || steps[1] > steps[2]) fail(`${hz} Hz: the ${what} motion begins with ${steps.map(v => (300 * v).toFixed(1))} px`);
        }
    },
    async 'a number in a scene stopped by seek: at its end at once, whole also outside the visible part, and it does not go on afterwards'() {
        for (const pixels of [undefined, null]) {
            const s = await show(scene(60, 400, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [led('n', 'keys', { keys: keys([0], [1, { y: 300 }]) })], pixels === null ? { pixels } : {}));
            const at = () => { if (pixels === null) return s.px[10]; const i = s.px.findIndex(v => red(v & 255, v >>> 8 & 255, v >>> 16 & 255)); return Math.floor(i / 60) - 10; };
            run(3);
            s.tell('lead', { to: { n: .6 }, time: .3 }); run(2); s.tell('seek', { time: 3 });
            if (at() !== 180) fail(`stopped on its way: at ${at()} instead of 180`);
            s.tell('seek', { time: false }); run(1);
            if (at() !== 180) fail(`after the stop: at ${at()} instead of 180`);
            // Only the top of the picture is on the screen, and then all of it.
            s.tell('seek', {}); s.tell('show', { on: true, from: 0, to: .2 }); s.tell('lead', { to: { n: .8 }, time: .3 }); s.tell('show', { on: true, from: 0, to: 1 }); run(2);
            if (at() !== 240) fail(`set while only the top was visible: at ${at()} instead of 240`);
        }
    },
    async 'a number on its way to another painter when the page is hidden: whoever comes back finds it at its end'() {
        const make = rest => scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) })], rest);
        const old = await show(make({ leads: { n: 0 } })); run(3);
        old.tell('lead', { to: { n: .8 }, time: .5 }); run(4);
        const past = structuredClone(old.tell('drop'));
        const heir = stage();
        heir.tell('away', { on: true });
        await heir.build(make({ leads: { n: .8 }, past })); run(2);
        heir.tell('away', { on: false }); run(1);
        const { x } = spot(heir.px, 400, red);
        if (x !== 250) fail(`at ${x - 10} instead of 240`);
    },
    async 'a number leads a motion of the page that always gives the same pose, or one that cannot be changed'() {
        const events = [];
        const main = { events, paint: createPainter({ problem: (id, text, lost) => events.push({ id, text, lost }) }) };
        const [shared, fixed] = [{ x: 22, still: 9 }, Object.freeze({ x: 22 })];
        const s = await show(scene(300, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { x: 10, y: 35, w: 20, h: 20, fill: GREEN, node: 1 }], [led('n', 'own', { move: () => fixed }), led('n', 'own', { move: () => shared })]), main);
        s.tell('lead', { to: { n: .5 }, time: .3 }); run(5);
        if (events.length || spot(s.px, 300, red).x !== 32) fail(events[0]?.text ?? `at ${spot(s.px, 300, red).x}`);
        if (shared.still !== 9) fail(`the pose of the page was changed: still is ${shared.still}`);
        run(60); const { drawn } = s; run(60); if (s.drawn !== drawn) fail('does not sleep when the number stands still');
    },
    async 'numbers that nobody listens to are kept, but a frame does not count them'() {
        const make = (names, rest) => scene(400, 60, NIGHT, names.map((_, i) => ({ x: 10, y: 10 + 20 * i, w: 20, h: 20, fill: [RED, GREEN][i], node: i })), names.map(name => led(name, 'keys', { keys: keys([0], [1, { x: 300 }]) })), rest);
        const work = (s) => { const { assign } = Object; let n = 0; Object.assign = (...all) => { n += 1; return assign(...all); }; try { s.tell('lead', { to: { n: 0 }, time: .5 }); run(3); } finally { Object.assign = assign; } return n; };
        const s = await show(make(['n'], { leads: { n: 1 } })); run(3);
        const alone = work(s);
        s.tell('lead', { to: Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`other${i}`, .5])), time: .3 });
        s.tell('lead', { to: { n: 1 }, time: 0 }); run(2);
        const among = work(s);
        if (among !== alone) fail(`${alone} times something was written in three frames, and ${among} with 250 numbers that lead nothing`);
        // Kept: whoever starts to listen finds the last one, also when the number had a listener before and lost it halfway.
        const two = await show(make(['n', 'm'], { leads: { n: 0, m: 0 } })); run(3);
        two.tell('lead', { to: { m: .8 }, time: .5 }); run(3);
        await two.build(make(['n'], { leads: { n: 0, m: .8 } })); run(3);
        await two.build(make(['n', 'm'], { leads: { n: 0, m: .8 } }));
        if (spot(two.px, 400, green).x !== 250) fail(`listens again: at ${spot(two.px, 400, green).x - 10} instead of 240`);
        two.tell('lead', { to: { m: 0 }, time: .5 }); run(2);
        const { x } = spot(two.px, 400, green);
        if (x >= 250 || x < 100) fail(`and on, softly: at ${x - 10}`);
    },
    async 'a number that goes round has one phase for every motion: -.25 is .75, and 1 is 0'() {
        const box = [10, 10, 100, 80];
        const film = async (kind, rest, n) => {
            const s = await show(scene(240, 200, NIGHT, [{ x: 40, y: 40, w: 40, h: 40, fill: RED, node: 0, ...(kind === 'wave' && { wave: 0 }) }], [led('n', kind, { origin: [48, 64], ...rest }, true)], { leads: { n } }));
            return s.exact();
        };
        const kinds = { float: { by: 40 }, sway: { by: 50 }, spin: { by: 270 }, pulse: { by: .5 }, glow: {}, orbit: { rx: 60, ry: 20 }, path: { points: [0, 0, 90, 0, 90, 60, 0, 60, 0, 0] }, keys: { keys: keys([0], [1, { x: 90 }]) }, wave: { box, by: 12 }, frames: { part: 3, parts: 4 } };
        const wrong = [];
        for (const [kind, rest] of Object.entries(kinds)) for (const [n, as] of [[-.25, .75], [1, 0], [-1, 0], [3.5, .5], [-1e-20, 0]]) try { same(await film(kind, rest, n), await film(kind, rest, as), 1, 0, `${kind}: ${n} is not ${as}`, 240); } catch (error) { wrong.push(error.message); }
        if (wrong.length) fail(wrong.join('; '));
        // Ten frames of a drawing: a tenth is a tenth, whatever its rounding.
        for (let k = 0; k < 10; k += 1) for (const turns of [0, 2, -1]) {
            const at = turns ? turns + (k + .5) / 10 : k / 10; // 2.3 is a little less than three tenths after two turns
            const seen = await Promise.all(Array.from({ length: 10 }, async (_, part) => { const px = await film('frames', { part, parts: 10 }, at); return px[60 * 240 + 60] !== px[0]; }));
            if (seen.indexOf(true) !== k || seen.filter(Boolean).length !== 1) fail(`the number ${at}: frame ${seen.map(Number)}, not ${k}`);
        }
    },
    async 'a number: only what it leads is painted, and at rest nothing is'() {
        const s = await show(scene(600, 200, NIGHT, [RED, GREEN, WHITE].map((fill, i) => ({ x: 10, y: 10 + 60 * i, w: 40, h: 40, fill, node: i, ...(i === 2 && { wave: 2 }) })), [led('a', 'keys', { keys: keys([0], [1, { x: 500 }]) }), led('b', 'keys', { keys: keys([0], [1, { x: 500 }]) }), led('b', 'wave', { box: [10, 130, 40, 40], by: 9, pin: 'left' }, true)]));
        run(30);
        const measure = act => cost(s, () => { for (let i = 0; i < 65; i += 1) { act(i); run(); } });
        for (const [what, act] of [['softly', i => i % 20 || s.tell('lead', { to: { a: i % 40 ? 1 : 0 }, time: .3 })], ['under a finger', i => s.tell('lead', { to: { a: i / 65 }, time: 0 })]]) {
            const [a, b, c] = await measure(act);
            if (!(a > .5) || b || c) fail(`${what}: ${a}, ${b} and ${c} tiles per frame`);
        }
        const [a, b, c] = await measure(i => s.tell('lead', { to: { b: i / 65 }, time: 0 }));
        if (a || !(b > .5) || !(c > .5)) fail(`the other number: ${a}, ${b} and ${c} tiles per frame`);
        run(60);
        const [{ puts }, asked] = [s.canvas, serial];
        run(100);
        if (s.canvas.puts !== puts || serial !== asked) fail('does not sleep when the number stands still');
    },
    async 'a number under a finger: the next tick shows the last one, also right after the sleep, and however many come there is one frame per tick'() {
        const slider = () => ({ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 });
        const nodes = () => [led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) }), node('keys', { every: 6, keys: keys([0], [1, { x: 360 }]) })]; // the other one: a pixel per frame
        for (const [what, ...more] of [['alone, asleep'], ['with another motion', { x: 0, y: 50, w: 20, h: 20, fill: GREEN, node: 1 }]]) {
            clean();
            const s = await show(scene(400, 100, NIGHT, [slider(), ...more], nodes()));
            run(40);
            const { drawn } = s;
            const steps = [];
            let was = spot(s.px, 400, green).x;
            for (let i = 1; i <= 60; i += 1) {
                for (const n of [.2, .9, i / 60]) s.tell('lead', { to: { n }, time: 0 });
                run();
                if (Math.abs(spot(s.px, 400, red).x - 10 - 5 * i) > 1) fail(`${what}: at ${spot(s.px, 400, red).x - 10} instead of ${5 * i}`);
                const { x } = spot(s.px, 400, green);
                steps.push(x - was); was = x;
            }
            if (s.drawn - drawn > 60) fail(`${what}: ${s.drawn - drawn} frames for 60 ticks`);
            if (more.length && steps.some(d => d < 0 || d > 2)) fail(`${what}: uneven steps of the other motion: ${steps}`);
        }
    },
    async 'the first frame after a sleep never steps back, although the time of its tick is older than the message that woke the painter'() {
        for (const pixels of [undefined, null]) for (const older of [4, 14]) {
            clean();
            const s = await show(scene(400, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [led('n', 'keys', { keys: keys([0], [1, { x: 300 }]) })], pixels === null ? { pixels } : {}));
            run(30); // it is asleep, and the message comes between two ticks
            clock += 500;
            s.tell('lead', { to: { n: 1 }, time: .5 });
            const way = Array.from({ length: 60 }, () => {
                const now = [...ticks.values()];
                ticks.clear();
                for (const { f } of now) f(clock - older);
                clock += 1000 / 60;
                return pixels === null ? s.px[9] : spot(s.px, 400, red).x - 10;
            });
            if (way.some((x, i) => x < (way[i - 1] ?? 0)) || way.at(-1) !== 300) fail(`${pixels === null ? 'a plain canvas' : 'pixels'}, ${older} ms: ${way.slice(0, 9)}`);
        }
    },
    async 'a scene taken over from another painter: every frame as if it had never been given up, also after cues that came in the meantime'() {
        // Two independent motions on a cue, and sparks. The cue comes before the scene is given up, right after the scene (the page held it while
        // waiting for the old painter), during the build, or to a painter that is about to give the scene up itself.
        const make = () => scene(300, 90, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { x: 10, y: 50, w: 20, h: 20, fill: GREEN, node: 1 }, { x: 150, y: 40, w: 6, h: 6, fill: [40, 60, 250], node: 2 }],
            [node('cue', { cue: 'a', every: 2, delay: .1, keys: keys([0], [1, { x: 200 }]) }), node('cue', { cue: 'b', every: 1, delay: .2, keys: keys([0], [1, { x: 200 }]) }), node('burst', { cue: 'c', every: 3, by: 40, count: 5 })]);
        const ways = { 'no cue': [], 'b for the first time': [['b']], 'a from the beginning': [['a']], 'a backwards': [['a', { back: true }]], 'b there and back': [['b'], ['b', { back: true }]], 'a straight to the end': [['a', { jump: true }]], 'a twice': [['a'], ['a']] };
        for (const [what, signals] of Object.entries(ways)) for (const when of ['before giving up', 'right after the scene', 'while building', 'one at a time', 'on the way']) for (const frozen of [false, true]) {
            const films = [];
            for (const moved of [false, true]) {
                clean();
                let s = await show(make());
                const list = signals.map(([name, rest]) => ({ name, ...rest }));
                const cues = { a: true, c: true };
                const play = (...some) => { for (const { name, ...rest } of some) { cues[name] = !rest.back; s.tell('play', { name, ...rest }); } };
                const move = () => { const past = structuredClone(s.tell('drop')); s = stage(); s.tell('back', { layers: [make().back] }); for (const one of past.late || []) one.id = s.id; return past; };
                play({ name: 'a' }, { name: 'c' }); run(35);
                if (frozen) s.tell('seek', { time: null });
                if (!moved) play(...list);
                else {
                    if (when === 'before giving up') play(...list.splice(0));
                    let past = move();
                    if (when === 'on the way') { s.send({ ...make(), cues: { ...cues }, past }); play(...list.splice(0)); past = move(); }
                    const early = when === 'right after the scene' ? list.splice(0) : when === 'one at a time' ? list.splice(0, 1) : [];
                    const built = s.send({ ...make(), cues: { ...cues, ...Object.fromEntries(early.map(({ name, back }) => [name, !back])) }, past });
                    play(...early, ...list);
                    await built;
                }
                films.push([0, 1, 1, 1, 3, 10, 30, 90].map((n, i) => { if (frozen && i === 4) s.tell('seek', { time: false }); run(n); return s.px; }));
            }
            films[0].forEach((px, i) => same(films[1][i], px, 24, .001, `${what}, ${when}${frozen ? ', stopped' : ''}, shot ${i}`, 300));
        }
    },
    async 'seek without a time tells at which second the picture stopped'() {
        const s = await show(scene(300, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [node('keys', { every: 10, keys: keys([0], [1, { x: 200 }]) })]));
        run(60);
        const time = s.tell('seek', { time: null });
        const { x } = spot(s.px, 300, red);
        if (!(Math.abs(time - 1) < .05)) fail(`stopped at ${time}`);
        run(30); s.tell('seek', { time: 5 }); s.tell('seek', { time });
        if (spot(s.px, 300, red).x !== x) fail(`at second ${time} the element at ${spot(s.px, 300, red).x} instead of ${x}`);
    },
    async 'the curve of a single value works for draw and wipe too'() {
        const move = MOVES.keys({ every: 1, keys: keys([0, { draw: 0, x: 0, own: { draw: 'ease-in', wipe: 'step' } }], [1, { x: 100, wipe: 60 }]) });
        const { x, draw, wipe } = move(.5);
        if (`${[x, draw, wipe, move(.999999).wipe]}` !== '50,25,0,0') fail(`halfway x:${x} draw:${draw} wipe:${wipe}`);
    },
    async 'a line on an orbit goes on being drawn, both behind the planet and in front of it'() {
        for (const delay of [10, 510]) { // the orbit hardly moves, so only what has been added is refreshed
            const s = await show(scene(300, 120, NIGHT, [{ x: 130, y: 40, w: 40, h: 40, fill: GREEN }, { x: 145, y: 10, w: 10, h: 100, fill: RED, node: 1, flip: 0, anchor: 0, draw: { node: 1, by: 'top', box: [145, 10, 10, 100] } }],
                [node('orbit', { rx: 100, ry: 1, every: 1000, delay, origin: [150, 60] }), node('keys', { every: 6, parent: 0, keys: keys([0, { draw: 0 }], [1, { draw: 100 }]) })]));
            for (let i = 0; i < 12; i += 1) { run(25); const lazy = s.px; same(lazy, s.exact(), 60, .001, `after ${25 * (i + 1)} ticks`, 300); s.tell('seek', { time: false }); }
        }
    },
    async 'blink: always equally short, closes faster than it opens, and the gaps are uneven'() {
        /** Blinks over 300 periods, computed every 2 ms: [start, lowest point, end]. */
        const list = (every, delay = 0) => {
            const at = MOVES.blink({ every, delay });
            const all = [];
            for (let [i, now] = [0, null]; i < every * 300 * 500; i += 1) {
                const [t, { sy = 1 }] = [i / 500, at(i / 500 + delay)];
                if (sy < .999) { now ||= [t, t, t]; now[2] = t; if (sy < .101) now[1] = t; } else if (now) { all.push(now); now = null; }
            }
            return all;
        };
        for (const every of [2.6, 5.4, 9]) {
            const all = list(every);
            for (const [from, shut, to] of all) if (Math.abs(to - from - .225) > .01 || (to - shut) < 1.2 * (shut - from)) fail(`every ${every} s: closes in ${shut - from} s, opens in ${to - shut} s`);
            const gaps = all.slice(1).map(([from], i) => from - all[i][0]);
            const twice = gaps.filter(gap => gap < .4);
            const rest = gaps.filter(gap => gap >= .4);
            const mean = rest.reduce((a, b) => a + b) / rest.length;
            if (Math.abs(mean / every - 1) > .03 || Math.min(...rest) > .5 * every || Math.max(...rest) < 1.5 * every) fail(`every ${every} s: gaps ${Math.min(...rest)}–${Math.max(...rest)}, ${mean} on average`);
            if (twice.length < 15 || twice.length > 60) fail(`every ${every} s: ${twice.length} double ones out of ${all.length}`);
        }
        const short = list(.3);
        if (short.length < 299 || short.some(([from, , to]) => to - from < .1)) fail(`every .3 s: ${short.length} blinks per 300 periods, the shortest ${Math.min(...short.map(([from, , to]) => to - from))}`);
        if (`${list(5.4, 1.5)}` !== `${list(5.4, 1.5)}`) fail('eyes with the same delay blink separately');
        const [one, two] = [list(5.4, 0), list(5.4, .8)].map(all => all.slice(0, 40).map(([from]) => from));
        if (one.every((from, i) => Math.abs(from - two[i] - .8) < .3)) fail('characters with different delays blink one after another');
    },
    async 'a blink, a pause in a flight and a stop in keyframes: wakes up on time'() {
        for (const canvas of [false, true]) for (const [kind, rest, share, piece] of CLOCKS) for (const delay of [0, 1.7, -2.3, 40]) {
            clean();
            const what = `${kind}, data-delay ${delay}${canvas ? ', plain canvas' : ''}`;
            const t = await twins(() => scene(200, 120, hills, [{ x: 40, y: 40, w: 24, h: 24, fill: RED, node: 0, ...piece }], [node(kind, { origin: [52, 52], delay, ...rest })]), canvas);
            const drawn = t.idle(700, what);
            if (drawn < 20 || drawn > share * 700) fail(`${what}: ${drawn} frames per 700 ticks`);
        }
        const drawn = (await twins(blinks)).idle(1300, 'the group\'s time');
        if (drawn > 400) fail(`the group's time: ${drawn} frames per 1300 ticks`);
    },
    async 'a hidden motion sleeps, and uncovered it is where it would be without the sleep'() {
        const pixels = { x: 60, y: 40, w: 24, h: 24 };
        for (const canvas of [false, true]) for (const [kind, rest, , piece] of [['particles', { count: 9, spread: 60, by: 50, turn: 300, fall: 1, sway: 9 }], ['wave', { by: 6, pin: 'left', gust: 3, far: .5, box: Object.values(pixels) }, 0, { wave: 1 }], ['sway', { gust: 3, far: .5 }], ['spin'], ['float'], ['orbit', { rx: 30, ry: 9 }], ...CLOCKS]) {
            clean();
            const what = `${kind}${canvas ? ', plain canvas' : ''}`;
            const t = await twins(hidden(kind, rest, { ...piece, ...(piece?.draw && { draw: { ...piece.draw, node: 1 } }), ...(piece?.morph && { morph: { ...piece.morph, node: 1 } }) }), canvas);
            t.step(5, what);
            if (t.idle(90, what)) fail(`${what}: does not sleep`);
            t.tell('state', { to: 'b' });
            if (!t.idle(90, `${what}, uncovered`)) fail(`${what}: did not get up`);
            t.tell('state', { to: 'a' });
            t.step(5, what);
            if (t.idle(90, `${what}, hidden again`)) fail(`${what}: did not fall asleep again`);
        }
    },
    async 'effects and motions about which nothing is known do not sleep'() {
        const map = () => picture(64, 32);
        const effects = ['aurora', 'fog', 'water', 'globe', 'swarm', 'fluid', 'relief'].map(fx => [fx, () => scene(200, 120, hills, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }, { fx, zone: [40, 30, 180, 110], map: fx === 'relief' ? picture(140, 80) : map(), count: 900, every: 3 }], [node('cue', { cue: 'a', keys: keys([0], [1, { x: 50 }]) })])]);
        const own = (move) => () => scene(200, 120, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [node('mine', { move })]);
        const moves = [['a motion of its own', own(t => ({ x: 20 + 20 * Math.sin(t) }))], ['particles', () => { const all = hidden('particles', { count: 5, spread: 60, by: 50 })(); all.state = 'b'; return all; }], ['wave', () => { const all = hidden('wave', { by: 6, pin: 'left', box: [60, 40, 24, 24] }, { wave: 1 })(); all.state = 'b'; return all; }]];
        for (const [name, make] of [...effects, ...moves]) for (const level of [-1, 2]) { // at level 2 effects are computed every other frame
            clean();
            const t = await twins(make);
            t.tell('slow', { to: level });
            const drawn = t.idle(60, `${name}, level ${level}`);
            if (drawn < 59) fail(`${name}, level ${level}: ${drawn} frames per 60 ticks`);
        }
        clean();
        const t = await twins(own(at => (at % 2 < 1 ? { still: 1 - at % 2 } : { x: 50 * (at % 2 - 1) }))); // a motion that says itself until when it stands still may sleep
        const drawn = t.idle(600, 'a motion of its own with still');
        if (drawn > 340 || drawn < 290) fail(`a motion of its own with still: ${drawn} frames per 600 ticks`);
        // A motion with still that watches the cursor or follows scrolling reaches its target before it falls asleep again.
        for (const [what, move, x] of [['look', (at, look) => ({ x: 100 * look.x, still: 1e9 }), 1], ['scroll', (at, look, to) => ({ x: 100 * to, still: 1e9 }), 0]]) {
            clean();
            const s = await twins(own(move));
            s.step(30, what);
            s.tell(what, { x, y: 0, to: 1 });
            s.step(200, what);
            const [p] = s.sleepy.px;
            const at = s.sleepy.px.findIndex((v, i) => i >= 2000 && i < 2200 && v !== p);
            if (at < 2109 || at > 2110) fail(`${what} with still: the element stopped at ${at - 2000} instead of 110`);
            if (s.idle(60, what)) fail(`${what} with still: did not fall asleep again`);
        }
    },
    async 'the page is moving (roll): every frame on new buffers and whole, while a scene that stands still keeps its own'() {
        // Without a background (a plain canvas) and opaque (the pixel painter, which otherwise hands over only what has changed).
        for (const [kind, rest, whole] of [['without a background', { pixels: null }, px => px.length > 9], ['opaque', {}, px => px.length === 24000 && px.every(v => v)]]) {
            clean();
            const s = await show({ ...scene(200, 120, NIGHT, [{ x: 40, y: 40, w: 24, h: 24, fill: RED, node: 0 }], [node('keys', { every: 10, keys: keys([0], [1, { x: 100 }]) })]), ...rest });
            for (const [on, times] of [[false, 0], [true, 2], [false, 0]]) {
                s.tell('roll', { on });
                const [sized, drawn] = [s.canvas.sized, s.canvas.puts]; run(30);
                const [resized, frames] = [s.canvas.sized - sized, s.canvas.puts - drawn];
                if (frames < 10 || resized !== times * frames) fail(`${kind}, moving ${on}: ${resized} changes of size per ${frames} frames`);
                if (s.canvas.width !== 200 || !whole(s.canvas.px)) fail(`${kind}, moving ${on}: an incomplete image on a canvas of ${s.canvas.width} px`);
            }
        }
    },
    async 'a plain canvas keeps the bitmaps of the pieces and not the room between them, and lets go of them with the scene'() {
        const [line, post] = [{ x: 0, y: 0, w: 200, h: 4, fill: RED, node: 0 }, { x: 20, y: 0, w: 4, h: 200, fill: GREEN, fine: GREEN, node: 0 }];
        const panes = [{ x: 0, y: 0, w: 100, h: 10, fill: [0, 0, 0, 255] }];
        const s = stage();
        const make = () => ({ ...scene(200, 200, NIGHT, [{ ...line, pane: 0 }, { ...post }], [node('float')], { panes }), pixels: null });
        const before = createImageBitmap.open;
        for (let i = 0; i < 2; i += 1) { // the second time it is built again
            await s.build(make());
            const bytes = s.paint({ do: 'count' }).bytes - 200 * 200 * 4; // without the canvas itself
            if (bytes !== (200 * 4 + 4 * 200 + 8 * 400 + 100 * 10) * 4) fail(`${bytes} bytes`);
            if (createImageBitmap.open - before !== 4) fail(`${createImageBitmap.open - before} bitmaps are open`);
        }
        s.tell('drop');
        if (createImageBitmap.open !== before) fail('bitmaps stay open after the scene');
    },
    async 'Firefox with a card: WebGL gets the same pieces as a plain canvas'() {
        const data = (glued) => {
            const kinds = [node('sway', { by: 20 }), node('keys', { every: 3, keys: keys([0], [.5, { x: 60, alpha: .3 }], [1]) }), node('particles', { count: 9, by: 80, spread: 60, turn: 200 })];
            const shapes = [{ node: 0, fine: RED }, { node: 1, blend: 'plus-lighter' }, { node: 1, blend: 'plus-lighter' }, { node: 2 }, { node: -1, blend: 'screen' }];
            return { ...scene(300, 200, NIGHT, shapes.map((p, i) => ({ x: 20 + 50 * i, y: 40 + 10 * i, w: 24 + i, h: 40 - i, fill: RED, ...p })), kinds), pixels: null, glued };
        };
        // A mock card: the image is the corners of the triangles, in pixels of the scene and of the atlas, preceded by the blend mode and the
        // opacity.
        const { width, height } = data().sheet;
        const plug = (canvas, most = 8192) => {
            let [spots, how] = [];
            const gl = {
                getParameter: () => most, blendFunc: (...f) => { how = f.join(); }, bufferData: (_, list) => { spots = [...list]; }, clear: () => { canvas.px = []; canvas.puts += 1; },
                drawArrays: (_, from, count) => { for (let i = from * 5; i < (from + count) * 5; i += 5) { const [x, y, alpha, u, v] = spots.slice(i, i + 5); canvas.px.push([how, alpha, (x + 1) * 150, (1 - y) * 100, u * width, v * height]); } },
            };
            canvas.getContext = () => new Proxy(gl, { get: (to, name) => to[name] ?? (/^[A-Z]/.test(name) ? name : () => ({})) });
        };
        const [plain, card] = [stage(), stage()];
        plug(card.canvas);
        await plain.build(data(false)); await card.build(data(true));
        const light = Object.fromEntries(data().pieces.flatMap(p => [p, p.fine].map(one => [one?.sy, p.blend === 'plus-lighter' ? 'ONE,ONE' : p.blend ? 'ONE,ONE_MINUS_SRC_COLOR' : 'ONE,ONE_MINUS_SRC_ALPHA'])));
        const check = (what) => {
            const [want, got] = [plain.canvas.px.slice(4), card.canvas.px]; // on the plain one a cleared rectangle stands before the pieces
            if (want.length < 75 || got.length !== want.length / 15 * 6) fail(`${what}: ${got.length / 6} pieces instead of ${want.length / 15}`);
            for (let i = 0; i < want.length; i += 15) [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]].forEach(([k, l], corner) => {
                const [alpha, a, b, c, d, e, f, sx, sy, sw, sh, x0, y0, w, h] = want.slice(i, i + 15);
                const [x, y] = [x0 + k * w, y0 + l * h];
                const [how, ...is] = got[i / 15 * 6 + corner];
                const off = [alpha, a * x + c * y + e, b * x + d * y + f, sx + k * sw, sy + l * sh].map((v, n) => Math.abs(v - is[n]));
                if (how !== light[sy] || Math.max(...off) > .001) fail(`${what}, piece ${i / 15}: ${how}, differences ${off}`);
            });
        };
        for (const time of [0, .7, 1.5]) { for (const s of [plain, card]) s.tell('seek', { time }); check(`w ${time} s`); }
        // The thumbnail of a sleeping scene is the same image on a small canvas, and after a rebuild and a wake-up everything comes back.
        card.tell('rest', { on: true });
        if (card.canvas.width !== 19) fail(`the sleeping one has a canvas of ${card.canvas.width} px`);
        check('thumbnail');
        await card.send(data(true)); card.tell('rest', { on: false });
        for (const s of [plain, card]) s.tell('seek', { time: 2 });
        if (card.canvas.width !== 300) fail(`woken up, it has a canvas of ${card.canvas.width} px`);
        check('after waking up');
        if (card.events.length) fail(card.events[0].text);
        // The card took the context away: the page learns that it has to build without it. It does not fit the atlas: only this scene will do without
        // it.
        card.canvas.dispatchEvent(new Event('webglcontextlost'));
        const small = stage(); plug(small.canvas, 64); await small.build(data(true));
        if (card.events[0]?.lost !== true || small.events[0]?.lost !== 'memory') fail('the page does not know that the card failed');
    },
    async 'the canvas a distant scene gave back returns sharp and up to date at once'() {
        const NEWS = { // what happens while it is away
            'nothing': () => {},
            'stan': t => t.tell('state', { to: 'b' }),
            'signal': t => t.tell('play', { name: 'a' }),
            'rebuild': t => t.build(() => ({ ...quiet(340)(), bed: true })),
            'nowy canvas': (t) => { for (const s of [t.sleepy, t.awake]) s.renew(); return t.build(() => ({ ...quiet()(), bed: true })); },
            'the card fails': (t) => { for (const s of [t.sleepy, t.awake]) { s.canvas.px = []; s.canvas.dispatchEvent(new Event('contextrestored')); } },
        };
        for (const canvas of [false, true]) for (const [name, act] of Object.entries(NEWS)) {
            clean();
            const what = `${name}${canvas ? ', plain canvas' : ''}`;
            const t = await twins(quiet(), canvas);
            t.step(20, what);
            const { canvas: screen } = t.sleepy;
            const sharp = t.sleepy.px;
            t.tell('show', { on: false, from: 0, to: 1 });
            t.sleepy.tell('rest', { on: true });
            const small = () => { if (screen.width > 340 / 16 + 1 || screen.height !== 8 || !screen.px.length) fail(`${what}: the sleeping canvas is ${screen.width}×${screen.height}`); };
            small();
            await act(t);
            t.awake.tell('rest', { on: false }); // this one too starts asleep after the rebuild
            run(40);
            small();
            t.sleepy.tell('rest', { on: false });
            if (screen.height !== 120) fail(`${what}: woken up, it has ${screen.width}×${screen.height}`);
            if (name === 'nothing' && t.sleepy.px.some((v, i) => v !== sharp[i])) fail('a different image returned than the one before the sleep');
            if (!canvas) t.same(what); // a plain canvas is painted anew on return, so it is sometimes even fresher
            t.tell('show', { on: true, from: 0, to: 1 });
            t.step(60, what);
        }
    },
    async 'seek wakes the canvas of a distant scene'() {
        for (const pixels of [null, url('pixels.js')]) {
            const s = await show({ ...quiet()(), pixels, bed: true });
            if (s.canvas.height !== 8) fail(`one built far away has a canvas ${s.canvas.height} high`);
            s.exact(1);
            if (s.canvas.height !== 120) fail('did not get up');
        }
    },
    async 'at levels 3 and 4 a sleeping scene also gets up and reaches the end of its motion'() { // the ticks miss each other, so we compare only what remains
        for (const to of [3, 4]) {
            clean();
            const t = await twins(quiet());
            t.tell('slow', { to });
            run(90);
            const was = t.sleepy.drawn;
            for (const [what, rest] of [['play', { name: 'late' }], ['scroll', { to: .5 }], ['look', { x: 1, y: 1, px: 0, py: 0 }], ['play', { name: 'a' }]]) { t.tell(what, rest); run(7); }
            run(130);
            t.tell('seek');
            t.same(`level ${to}`);
            if (spot(t.sleepy.px, 300, red).x !== 110) fail(`level ${to}: the motion did not reach its end`);
            const drawn = t.sleepy.drawn - was;
            if (drawn < 30 || drawn > 80) fail(`level ${to}: ${drawn} frames`);
        }
    },
    async 'a scene sleeps also when something moves beside it'() {
        const t = await twins(quiet());
        await stage(t.sleepy).build(scene(200, 100, NIGHT, [{ x: 10, y: 10, w: 30, h: 30, fill: RED, node: 0 }], [node('float', { by: 60, every: 1 })]));
        t.step(20);
        const { puts } = t.sleepy.canvas;
        t.step(60);
        if (t.sleepy.canvas.puts !== puts) fail('hands over an image although it stands still');
        t.tell('play', { name: 'late' });
        t.step(60, 'signal');
        if (t.sleepy.canvas.puts < puts + 10) fail('the signal did not start the scene');
    },
    async 'a page\'s motion named like a built-in one may rotate and scale'() {
        const move = () => ({ turn: 45, sx: 1.5 });
        const shots = [];
        for (const kind of ['mine', 'float', 'glow', 'follow']) shots.push((await show(scene(200, 200, NIGHT, [{ x: 60, y: 60, w: 80, h: 40, fill: RED, node: 0 }], [node(kind, { origin: [100, 80], move })]))).exact(1));
        for (const px of shots.slice(1)) same(px, shots[0], 0, 0, 'rotation', 200);
        if (spot(shots[0], 200, red).n < 4000) fail('the sprite cannot be seen');
    },
    async 'a heavy scene that moves in short bursts does not mean weak hardware yet'() {
        for (const every of [5, .5]) { // half a second of motion every 5 s, and then without a break
            const levels = [];
            const s = stage({ events: [], paint: createPainter({ report: to => levels.push(to) }) });
            const move = (t) => { const p = t % every; if (p < .5) clock += 24; return p < .5 ? { x: p * 200 } : { still: every - p }; };
            await s.build(scene(200, 60, NIGHT, [{ x: 10, y: 10, w: 20, h: 20, fill: RED, node: 0 }], [node('spurt', { move })]));
            run(3000);
            if (every > 1 ? levels.length : levels[0] !== 2) fail(`motion every ${every} s: levels ${levels}`);
            if (every > 1 && s.paint({ do: 'count' }).spent < 15) fail('while asleep it forgot how long a frame takes'); // this tells the page whether to return to a higher level
        }
    },
    async 'window: gives under + (group - under)·opacity, also one inside another'() {
        const random = dice(Number(process.argv[3] || 7));
        const { int, real, pick } = random;
        for (let round = 0; round < Number(process.argv[4] || 60); round += 1) {
            const from = random.seed;
            clean();
            const { w, h, nodes, pieces, name } = wild(random, { kinds: ['float', 'sway', 'spin', 'pulse', 'orbit'] });
            const panes = [{ ...pane(random, w, h), alpha: pick([1, real(0, 1)]) }, { up: 0, alpha: pick([1, real(0, 1)]), ...(int(0, 2) && pane(random, w, h)) }];
            const [low, high] = [int(0, pieces.length), int(0, pieces.length)].sort((a, b) => a - b);
            for (const [i, p] of pieces.entries()) { // a fluid has no image of a moment, and water and a lens also show the windows under them
                delete p.pane;
                Object.assign(p, { flip: -1, anchor: -1, ...((p.fx === 'fluid' || (/^(water|lens)$/.test(p.fx) && i !== low)) && { fx: 'fog' }) });
            }
            const time = real(0, 20);
            const shoot = async (list, rest) => (await show(scene(w, h, hills, list.map(p => ({ ...p, ...(p.map && { map: { ...p.map, data: p.map.data.slice() } }) })), nodes.map(n => ({ ...n })), rest))).exact(time);
            const seen = ({ alpha = 1, fill, x, y, w: ow, h: oh }) => (i) => { const [u, v] = [i % w - x, Math.floor(i / w) - y]; return alpha * (!fill ? 1 : u >= 0 && v >= 0 && u < ow && v < oh ? Math.floor(fill(u, v)[3]) / 255 : 0); };
            const [under, mid, all] = [await shoot(pieces.slice(0, low)), await shoot(pieces.slice(0, high)), await shoot(pieces)];
            const want = blended(under, blended(mid, all, seen(panes[1])), seen(panes[0]));
            // The glow of a swarm, its points and what lies above it enter through the window separately, so at a soft edge (opacity k) the lower
            // ones show through the upper: by 255·(1 - k)·k·(2 - k) = 98 at most.
            const got = await shoot(pieces.map((p, i) => ({ ...p, pane: i < low ? -1 : i < high ? 0 : 1 })), { panes });
            same(got, want, pieces.some(p => p.fx === 'swarm') ? 98 : 3, 0, `seed ${from} ${name} from ${low} and ${high}`, w);
        }
    },
    async 'window: on its way behind a planet inside a group a moon from outside goes into the middle of it, and the group stays one whole'() {
        const random = dice(Number(process.argv[3] || 7));
        const { rnd, int, real, pick } = random;
        for (let round = 0; round < Number(process.argv[4] || 60); round += 1) {
            const from = random.seed;
            clean();
            const [w, h, count] = [int(90, 420), int(60, 300), int(2, 5)];
            const nodes = [];
            // Large ones, so that most of them overlap.
            const pieces = Array.from({ length: count }, () => {
                const [pw, ph, c] = [int(w / 2, w), int(h / 2, h), [int(0, 255), int(0, 255), int(0, 255)]];
                return { x: int(0, w - pw), y: int(0, h - ph), w: pw, h: ph, fill: pick([c, (x) => [...c, 255 * x / pw]]), node: nodes.push(node(pick(['float', 'sway', 'spin']), { every: real(1, 9), origin: [w / 2, h / 2] })) - 1 };
            });
            const panes = [{ ...pane(random, w, h), alpha: real(0, 1) }, { up: 0, alpha: real(0, 1), ...(int(0, 2) && pane(random, w, h)) }];
            const [low, high] = [int(0, count - 2), int(0, count)].sort((a, b) => a - b);
            const planet = Math.min(count - 1, int(low + 1, count - 1)); // something of the group lies under it
            const own = planet < high ? -1 : pick([-1, 0]); // the window it shares with the planet
            // It stands still, rotates or waves, so it is painted in each of the three ways.
            const every = real(2, 9);
            const orbit = nodes.push(node('orbit', { rx: real(0, w / 2), ry: real(5, h / 3), every })) - 1;
            const [mw, mh] = [int(9, 90), int(9, 90)];
            const at = { x: int(0, w - mw), y: int(0, h - mh), w: mw, h: mh };
            const way = pick(['', 'spin', 'wave']);
            if (way) nodes.push(node(way, { parent: orbit, every: real(1, 5), origin: [at.x + mw / 2, at.y + mh / 2], by: way === 'wave' ? 3 : 360, pin: pick(['left', 'top']), box: [at.x, at.y, mw, mh] }));
            const last = nodes.length - 1;
            const moon = { ...at, fill: pick([RED, (x, y) => [250, 90, 200, 255 * Math.min(1, x / mw + y / mh)]]), node: last, wave: way === 'wave' ? last : -1, ...(rnd() < .2 && { blend: pick(['plus-lighter', 'screen', 'multiply']) }) };
            const time = every * (int(0, 2) + real(.51, .99)); // the further half of the orbit
            const shoot = async (list, rest) => (await show(scene(w, h, hills, list.map(p => ({ ...p })), nodes.map(n => ({ ...n })), rest))).exact(time);
            const seen = ({ alpha, fill, x, y, w: ow, h: oh }) => (i) => { const [u, v] = [i % w - x, Math.floor(i / w) - y]; return alpha * (!fill ? 1 : u >= 0 && v >= 0 && u < ow && v < oh ? Math.floor(fill(u, v)[3]) / 255 : 0); };
            const upTo = (end, more = true) => pieces.slice(0, end).toSpliced(Math.min(planet, end), 0, ...(more ? [moon] : [])); // with the moon as an ordinary element right under the planet
            const [under, mid, all] = [await shoot(upTo(low, own < 0)), await shoot(upTo(high)), await shoot(upTo(pieces.length))];
            const want = blended(under, blended(mid, all, seen(panes[1])), seen(panes[0]));
            const got = await shoot([...pieces.map((p, i) => ({ ...p, pane: i < low ? -1 : i < high ? 0 : 1 })), { ...moon, flip: orbit, anchor: planet, pane: own }], { panes });
            same(got, want, 3, 0, `seed ${from} (${w}×${h}) from ${low} and ${high}, a moon ${way} in ${own} behind ${planet}`, w);
        }
    },
    async 'window: motion that cannot be seen through it paints nothing'() {
        const make = (panes) => scene(300, 200, hills, [{ x: 10, y: 150, w: 40, h: 40, fill: RED, node: 0, pane: 0 }], [node('float', { by: 60, every: 1 })], { panes });
        const count = async (y) => { const s = await show(make([{ x: 0, y, w: 300, h: 40, fill: WHITE }])); run(5); const { puts } = s.canvas; run(60); return s.canvas.puts - puts; };
        if (await count(0)) fail('paints although nothing can be seen');
        if (await count(130) < 20) fail('stands still although it can be seen');
    },
    async 'window: whatever fills it covers nothing outside it'() {
        for (const over of [{ x: 0, y: 0, w: 400, h: 200, fill: GREEN }, { fx: 'water', zone: [0, 0, 400, 200] }]) {
            const px = async panes => (await show(scene(400, 200, hills, [{ x: 100, y: 20, w: 60, h: 180, fill: RED, node: 0 }, { ...over, pane: panes ? 0 : -1 }], [node('sway', { by: 0 })], { panes }))).exact(1); // the top row of the image is reflected in the water
            if (spot(await px(), 400, red).n) fail('without a window it should cover everything');
            const { n } = spot(await px([{ x: 130, y: 0, w: 200, h: 200, fill: WHITE }]), 400, red);
            if (n < 30 * 180 || n > 31 * 180) fail('the left half of the red one cannot be seen beside the window');
        }
    },
    async 'water from the very top of the frame, or from above it, reflects its first row and not blackness'() {
        const light = [235, 240, 250];
        for (const top of [-30, 0]) for (const under of [[], [{ x: 0, y: 0, w: 300, h: 160, fill: light, node: 0 }]]) {
            const s = await show(scene(300, 160, light, [...under, { fx: 'water', zone: [0, top, 300, 140] }, { x: 0, y: 150, w: 5, h: 5, fill: GREEN, node: 0 }], [node('float', { by: 3 })]));
            run(60);
            const dark = s.px.subarray(0, 300 * 8).filter(v => (v & 255) < 120).length;
            if (dark) fail(`from ${top}: ${dark} dark pixels in the first rows`);
        }
    },
    async 'light and shade: plus-lighter, screen and multiply from the formula'() {
        const back = (x) => [x, 255 - x, 90];
        const formula = { 'plus-lighter': (b, c, a) => b + c * a, screen: (b, c, a) => b + c * a - b * c * a / 255, multiply: (b, c, a) => b * (1 - a + c * a / 255) };
        for (const [blend, want] of Object.entries(formula)) for (const alpha of [1, .5]) {
            const shade = blend === 'plus-lighter' ? [200, 90, 10] : [120, 120, 120]; // screen and multiply are exact for greys
            const px = (await show(scene(256, 40, back, [{ x: 0, y: 8, w: 256, h: 24, fill: (x, y) => [...shade, y < 12 ? 255 : 128], blend, node: 0 }], [node('keys', { keys: keys([0, { alpha }]) })]))).exact(0);
            for (const [y, a] of [[14, alpha], [26, alpha * 128 / 255], [2, 0]]) for (let x = 0; x < 256; x += 5) back(x).forEach((b, c) => {
                const [is, ideal] = [px[y * 256 + x] >>> c * 8 & 255, Math.min(255, want(b, shade[c], a))];
                if (Math.abs(is - ideal) > 3) fail(`${blend}, opacity ${a}, background ${b}: ${is} instead of ${ideal.toFixed(0)}`);
            });
        }
        // A coloured shade and a coloured screen are exact on a background of the average colour.
        for (const blend of ['screen', 'multiply']) {
            const [flat, tint] = [[200, 150, 100], [240, 180, 90]];
            const px = (await show(scene(64, 64, () => flat, [{ x: 0, y: 0, w: 64, h: 64, fill: tint, blend, node: 0 }], [node('keys', { keys: keys([0, {}]) })]))).exact(0);
            flat.forEach((b, c) => { const [is, ideal] = [px[64 * 32 + 32] >>> c * 8 & 255, formula[blend](b, tint[c], 1)]; if (Math.abs(is - ideal) > 3) fail(`coloured ${blend}: ${is} instead of ${ideal.toFixed(0)}`); });
        }
    },
    async 'a wave under a rotation looks the same as without it'() {
        const make = (turn, pin) => scene(300, 200, NIGHT, [{ x: 60, y: 60, w: 160, h: 80, fill: (x, y) => [250, y * 3, x], node: 1, wave: 1 }], [node('keys', { origin: [150, 100], keys: keys([0, { turn }]) }), node('wave', { parent: 0, pin, by: 12, every: 2, box: [60, 60, 160, 80] })]);
        for (const pin of ['left', 'bottom', 'none']) {
            const [straight, bit, over] = [await show(make(0, pin)), await show(make(.02, pin)), await show(make(180, pin))].map(s => s.exact(.7));
            same(bit, straight, 24, .001, `${pin}: a jump between a straight wave and a barely rotated one`, 300);
            same(over.reverse(), straight, 24, .012, `${pin}: upside down`, 300);
            const slow = await show(make(30, pin)); // the parent stands at an angle, and the wave goes on waving
            run(47);
            const lazy = slow.px;
            same(lazy, slow.exact(), 48, .001, `${pin}: lazily`, 300);
        }
    },
    async 'a passenger of a wave rides on its surface and tilts with it'() {
        for (const [pin, axis] of [['left'], ['none', 'y'], ['bottom'], ['none']]) {
            const side = pin === 'left' || axis === 'y';
            const wave = { by: 14, every: 2, waves: 1.5, shade: 0, pin, axis, box: side ? [20, 80, 260, 80] : [80, 20, 80, 260] };
            const [bx, by, bw, bh] = wave.box;
            // A thin stroke lying on the wave: the rigid one should coincide with the one that bends.
            const spot_ = side ? { x: 180, y: 100, w: 24, h: 5 } : { x: 100, y: 60, w: 5, h: 24 };
            const still = node('keys', { keys: keys([0, {}]), parent: 0, ride: 0, origin: [spot_.x + spot_.w / 2, spot_.y + spot_.h / 2] });
            const make = rigid => scene(300, 300, NIGHT, [{ x: bx, y: by, w: bw, h: bh, fill: [0, 0, 200], node: 0, wave: 0 }, { ...spot_, fill: RED, ...(rigid ? { node: 1 } : { node: 0, wave: 0 }) }], [node('wave', wave), still]);
            const [a, b] = [await show(make(true)), await show(make(false))];
            for (const t of [.3, .9, 1.6]) same(a.exact(t), b.exact(t), 60, .0005, `${pin} ${axis || ''} at moment ${t}`, 300);
        }
    },
    async 'data-shade: the strength of the shade on the folds, 0 = no shade'() {
        const low = async (shade) => { const px = (await show(scene(200, 100, NIGHT, [{ x: 10, y: 20, w: 180, h: 60, fill: WHITE, node: 0, wave: 0 }], [node('wave', { pin: 'left', by: 5, shade, box: [10, 20, 180, 60] })]))).exact(1); return Math.min(...Array.from({ length: 170 }, (_, x) => px[50 * 200 + 15 + x] & 255)); };
        const [none, usual, deep] = [await low(0), await low(), await low(.6)];
        if (none < 254 || Math.abs(usual - 186) > 5 || Math.abs(deep - 102) > 10) fail(`darkest: ${none}, ${usual}, ${deep}`);
    },
    async 'relief: the larger the data-by, the brighter, also outside the range'() {
        const light = async (by) => { const px = (await show(scene(200, 120, NIGHT, [{ fx: 'relief', zone: [20, 20, 180, 100], map: picture(160, 80, [90, 90, 90]), by }]))).exact(1); return far(px[60 * 200 + 100], rgba([0, 0, 0])); };
        const steps = [await light(.2), await light(1), await light(6), await light(8), await light(40)];
        if (steps.some((v, i) => v < steps[i - 1])) fail(`brightness ${steps}`);
    },
    async 'attributes of the effects: colours, strength, squash, gleam, steepness, axis and what covers a swarm'() {
        const shoot = async (piece, under = [], back = NIGHT) => (await show(scene(320, 240, back, [...under, piece]))).exact(3);
        const sum = (px, bit) => px.reduce((all, v) => all + (v >>> bit & 255), 0);
        const most = px => px.reduce((top, v) => Math.max(top, Math.min(v & 255, v >>> 8 & 255, v >>> 16 & 255)), 0);
        const grows = (what, list) => { if (list.some((v, i) => i && v <= list[i - 1])) fail(`${what}: ${list}`); };
        const coin = () => picture(200, 160, (x, y) => [90, 90, 90, Math.hypot(x - 100, y - 80) < 50 ? 255 : 0]);
        const zone = [20, 20, 220, 180];
        for (const fx of ['aurora', 'fog', 'mesh', 'water', 'swarm', 'fluid', 'relief', 'snowflake']) {
            const [warm, cold] = await Promise.all([[1, 0, 0], [0, 0, 1]].map(tint => shoot({ fx, zone, count: 4000, colors: fx === 'aurora' || fx === 'mesh' ? [tint, tint] : [tint], ...(fx === 'relief' && { map: coin() }) })));
            if (sum(warm, 0) < 1.1 * sum(cold, 0) || sum(cold, 16) < 1.1 * sum(warm, 16)) fail(`${fx}: red ${sum(warm, 0)} and ${sum(cold, 0)}, blue ${sum(warm, 16)} and ${sum(cold, 16)}`);
        }
        for (const fx of ['swarm', 'fluid', 'snowflake']) grows(`${fx}: data-by`, await Promise.all([.5, 1, 2].map(async by => sum(await shoot({ fx, zone, count: 4000, by }), 8))));
        // A column from 40 to 60 pixels above the water is reflected equally deep, and a squashed one half as deep.
        for (const [squash, from, to] of [[undefined, 160, 179], [1, 160, 179], [2, 140, 149]]) {
            const px = await shoot({ fx: 'water', zone: [0, 120, 320, 240], squash, by: .01 }, [{ x: 100, y: 60, w: 60, h: 20, fill: RED }]);
            const rows = Array.from({ length: 120 }, (_, y) => 120 + y).filter(y => (px[y * 320 + 130] & 255) > 100);
            if (Math.abs(rows[0] - from) > 1 || Math.abs(rows.at(-1) - to) > 1) fail(`data-squash ${squash}: reflection from ${rows[0]} to ${rows.at(-1)}`);
        }
        grows('water: data-shine', await Promise.all([0, 1, 4].map(async shine => most(await shoot({ fx: 'water', zone: [0, 60, 320, 240], shine }, [], [120, 120, 120])))));
        grows('relief: data-shine', await Promise.all([0, .3, .9].map(async shine => most(await shoot({ fx: 'relief', zone, map: coin(), shine })))));
        // The steeper, the larger the difference between the edge towards the light and the edge in the shade.
        grows('relief: data-steep', await Promise.all([0, 1, 4].map(async (steep) => { const row = (await shoot({ fx: 'relief', zone, map: coin(), steep, shine: 0 })).slice(100 * 320 + 80, 100 * 320 + 160).map(v => v & 255); return Math.max(...row) - Math.min(...row); })));
        // The red equator of the planet, and with the axis turned by 90 degrees a meridian.
        for (const [angle, want] of [[undefined, '11100'], [90, '10011']]) {
            const px = await shoot({ fx: 'globe', zone: [60, 20, 260, 220], angle, map: picture(200, 100, (x, y) => (Math.abs(y - 50) < 8 ? RED : BLUE)), sun: [0, 0, 1] });
            const seen = [[160, 120], [100, 120], [220, 120], [160, 50], [160, 190]].map(([x, y]) => +red(...[0, 8, 16].map(bit => px[y * 320 + x] >>> bit & 255))).join('');
            if (seen !== want) fail(`globe: data-angle ${angle}: ${seen}`);
        }
        // Of a sphere of points, those at the back disappear above the planet: they are half of them, but they shine weaker. Beside the planet
        // nothing changes.
        const light = await Promise.all([undefined, [80, 60, 160, 140]].map(async (around) => { const px = await shoot({ fx: 'swarm', zone, count: 9000, around }); return [true, false].map(inside => px.reduce((all, v, i) => (Math.hypot(i % 320 - 120, Math.floor(i / 320) - 100) < 40 === inside ? all + (v >>> 8 & 255) - NIGHT[1] : all), 0)); }));
        const [on, beside] = [light[1][0] / light[0][0], light[1][1] / light[0][1]];
        if (on < .5 || on > .85 || Math.abs(beside - 1) > .05) fail(`data-around: ${on.toFixed(2)} of the light remains above the sphere, ${beside.toFixed(2)} beside it`);
    },
    async 'snowflake: the same crystal at any frame rate, after a break and painted at once'() {
        const flake = (rest) => () => scene(320, 300, NIGHT, [{ fx: 'snowflake', zone: [10, 0, 310, 300], every: 3, ...rest }]);
        // The glow may lag behind by a few frames until the end. Without it every pixel has to be the same.
        const ways = {
            '60 frames per second': async (s) => { run(100); },
            '10 frames per second': async (s) => { run(10, 1e4 / 60); },
            'a break': async (s) => { run(20); s.tell('hold', { on: true }); run(50); s.tell('hold', { on: false }); run(80); },
            'a rebuilt scene': async (s) => { run(50); await s.build(flake({ by: 0 })()); run(50); },
            'effects every other frame': async (s) => { s.tell('slow', { to: 2 }); run(99); s.tell('slow', { to: -1 }); run(2); },
            'a seek back': async (s) => { run(150); s.exact(.5); s.tell('seek', { time: false }); run(90); },
        };
        for (const [what, go] of Object.entries(ways)) for (const by of [0, 1]) {
            clean();
            const s = await show(flake({ by })());
            await go(s);
            for (const pause of [0, 8, 200]) { run(pause); const lazy = s.px; same(lazy, s.exact(), by * (pause > 8 ? 1 : 12), 0, `${what}, data-by ${by}, ${pause} frames later`, 320); s.tell('seek', { time: false }); }
        }
    },
    async 'snowflake: grows, sleeps when it is finished, and leaves nothing behind'() {
        const still = (x, y) => [20 + (x >> 3), 30 + (y >> 2), 60];
        for (const by of [0, 1]) {
            clean();
            const s = await show(scene(320, 300, still, [{ fx: 'snowflake', zone: [10, 0, 310, 300], every: 2, by, node: 0 }], [node('cue', { cue: 'go', every: .5, keys: keys([0], [1, { x: 60, y: 7.5, alpha: .5 }]) })]));
            const idle = (frames) => { const { drawn } = s; run(frames); return s.drawn - drawn; };
            const ice = (px) => spot(px, 320, (r, g, b) => b > 150).n;
            const seen = [];
            for (let k = 0; k < 4; k += 1) { if (idle(30) < 20) fail(`paints too seldom while it grows, half-second ${k}`); seen.push(ice(s.px)); }
            if (seen.some((n, i) => n < 150 || n <= seen[i - 1])) fail(`it does not grow: ${seen} pixels of ice`);
            run(30);
            const whole = s.px;
            if (idle(300)) fail('does not sleep when it is finished');
            same(whole, s.exact(), 2, 0, 'the finished crystal', 320);
            // A finished crystal travels with its group and goes back to sleep; seek plants it anew.
            s.tell('seek', { time: false });
            s.tell('play', { name: 'go' });
            if (idle(20) < 10) fail('does not move with its group');
            run(40);
            if (idle(60)) fail('does not sleep after the move');
            same(s.px, s.exact(), 3, 0, 'after the move', 320);
            const seed = s.exact(0);
            if (ice(seed) > 20) fail('seek does not start it anew');
            if (!by) same(seed, bitmap(320, 300, still), 255, 0, 'the seed', 320);
            s.tell('seek', { time: false });
            if (idle(60) < 40) fail('does not grow anew after a seek');
        }
    },
    async 'snowflake: finished, it is where its group is also when effects are computed every other frame'() {
        // The last frame before the scene falls asleep may be the one that leaves the effects out.
        for (const extra of [0, 1]) for (const by of [0, 1]) {
            clean();
            const s = await show(scene(320, 300, NIGHT, [{ fx: 'snowflake', zone: [10, 0, 310, 300], every: .2, by, node: 0 }], [node('when', { when: ['a'] })], { state: 'a' }));
            s.tell('slow', { to: 2 });
            run(90 + extra);
            const whole = spot(s.px, 320, (r, g, b) => b > 150).n;
            if (whole < 9000) fail(`${whole} pixels of ice`);
            s.tell('state', { to: 'b' });
            run(40);
            const left = spot(s.px, 320, (r, g, b) => b > 40).n;
            if (left) fail(`${left} pixels are left of a hidden crystal`);
        }
    },
    async 'snowflake: symmetrical, in four kinds and in any size'() {
        const shot = async (rest, size = 300) => { clean(); return (await show(scene(size, size, NIGHT, [{ fx: 'snowflake', zone: [0, 0, size, size], every: 2, by: 0, ...rest }]))).exact(3); };
        const ice = (px) => px.map(v => +(v !== rgba(NIGHT)));
        const kinds = await Promise.all(['dendrite', 'star', 'fern', 'needles'].map(async crystal => ice(await shot({ crystal }))));
        const differ = (a, b) => a.reduce((n, v, i) => n + (v !== b[i]), 0);
        kinds.forEach((px, i) => {
            const n = px.reduce((sum, v) => sum + v, 0);
            if (n < 9000 || n > 50000) fail(`kind ${i}: ${n} pixels of ice`);
            // The middle lies between four pixels, so half a turn and both reflections take pixels to pixels.
            const turned = { 'half a turn': (x, y) => [299 - x, 299 - y], 'left and right': (x, y) => [299 - x, y] };
            for (const [what, to] of Object.entries(turned)) { const other = px.map((_, k) => { const [x, y] = to(k % 300, Math.floor(k / 300)); return px[y * 300 + x]; }); if (differ(px, other) > 40) fail(`kind ${i}, ${what}: ${differ(px, other)} pixels differ`); }
            for (const later of kinds.slice(i + 1)) if (differ(px, later) < 3000) fail(`kinds ${i} and ${kinds.indexOf(later)} look the same`);
        });
        if (differ(kinds[0], ice(await shot({})))) fail('without data-kind it is not a dendrite');
        for (const zone of [[20, 20, 21, 21], [5, 5, 17, 13], [-500, -400, 700, 800], [90, 0, 290, 60], [400, 400, 500, 500]]) for (const by of [0, 1]) {
            const s = await show(scene(200, 160, hills, [{ fx: 'snowflake', zone, every: 1, by }]));
            run(40);
            if (s.events.length) fail(`${zone}: ${s.events[0].text}`);
            same(s.px, s.exact(), 8, .001, `zone ${zone}`, 200);
        }
    },
    async 'snowflake: the part of it that the frame cuts off changes nothing in the rest'() {
        const shot = async (w, h, x, y) => (await show(scene(w, h, NIGHT, [{ fx: 'snowflake', zone: [100 - x, 60 - y, 300 - x, 260 - y], every: 6 }]))).exact(3);
        const whole = await shot(400, 320, 0, 0);
        for (const [x, y] of [[128, 96], [256, 0], [230, 176]]) { // in the last two the middle lies outside the frame
            const part = await shot(144, 144, x, y);
            same(part, part.map((_, i) => whole[(Math.floor(i / 144) + y) * 400 + i % 144 + x]), 4, .002, `cut at ${x}, ${y}`, 144);
        }
    },
    async 'memory is counted without wrapping: an effect that wants too much does not start, and an ordinary one takes what it took'() {
        const none = { by: 1, zoom: 1.05, spare: 24 };
        // The frost of a lens is never larger than the picture, but the table of its rim grows by 48 bytes per pixel. So the first one asks for 4 GB and a
        // quarter of a megabyte, which in 32 bits is the mere quarter; the second one goes round twice, the third stays below 4 GB, and for the last two there is room.
        for (const [side, blur] of [[89483936, 0], [178960000, 1], [8e7, 0], [2e9, 1], [1e6, 0], [21842, 1]]) {
            const s = stage();
            await s.build(scene(100, 60, hills, [{ x: 0, y: 0, w: 9, h: 9, fill: RED }, { fx: 'lens', zone: [0, 0, side, side], round: 9, blur, ...none }]));
            if (side <= 1e6) { if (s.events.some(e => e.lost) || !s.canvas.puts) fail(`a lens of ${side} px does not show: ${JSON.stringify(s.events)}`); continue; }
            if (s.events[0]?.lost !== 'memory' || s.events.length !== 1) fail(`a lens of ${side} px: ${JSON.stringify(s.events)}`);
            if (s.canvas.puts) fail(`a lens of ${side} px: painted all the same`);
        }
        // The frost takes no more than a copy of the picture, however large the glass.
        for (const [side, blur] of [[21842, 1], [46400, 1.1], [15400, 1], [1e6, 0]]) (await show(scene(100, 60, hills, [{ x: 0, y: 0, w: 9, h: 9, fill: RED }, { fx: 'lens', zone: [0, 0, side, side], round: 9, blur, ...none }]))).tell('drop');
        const s = await show(scene(400, 300, hills, [{ fx: 'lens', zone: [100, 100, 200, 200], round: 50, blur: 3, ...none }]));
        const bytes = s.paint({ do: 'count' }).bytes; if (bytes > 2.2e6) fail(`an ordinary one takes ${bytes} bytes`);
    },
    async 'an effect from outside that asks for less than nothing gets no memory of its neighbours'() {
        const outside = code => ({ extras: [`data:text/javascript,${encodeURIComponent(`export const createEffects = ({ alloc }) => ({ bad: () => { ${code}; return []; } });`)}`] });
        const effect = { fx: 'bad', zone: [0, 0, 50, 50] };
        for (const code of ['alloc(128); alloc(-256); alloc(128)', 'alloc(-1)', 'alloc(NaN)', 'alloc()', 'alloc(Infinity)', 'try { alloc(-1e5) } catch { throw new RangeError(String(alloc(16) > 7e4)) }']) {
            const s = stage();
            await s.build(scene(100, 60, hills, [{ x: 0, y: 0, w: 9, h: 9, fill: RED }, effect], [], outside(code)));
            if (s.events.length !== 1 || s.events[0].lost !== 'memory' || s.canvas.puts) fail(`${code}: ${JSON.stringify(s.events)}`);
            if (code.startsWith('try') && !s.events[0].text.includes('true')) fail('a refused request moves the end of the memory');
        }
        await show(scene(100, 60, hills, [effect], [], outside('const a = alloc(0), b = alloc(1), c = alloc(17); if (!(b >= a && c > b)) throw new Error([a, b, c])')));
        // The engine's own ones ask for nothing negative, also when they lie beyond the frame or have no size.
        for (const fx of ['aurora', 'fog', 'mesh', 'water', 'fluid', 'snowflake', 'swarm']) for (const zone of [[-300, -300, -200, -200], [400, 300, 500, 400], [40, 20, 40, 20], [-90, 20, -80, 20.5]]) await show(scene(100, 60, hills, [{ fx, zone, count: 50 }]));
    },
    async 'snowflake: its memory grows with its size, and goes back with the scene'() {
        const s = stage();
        const bytes = async (pieces) => { await s.build(scene(400, 400, NIGHT, pieces)); run(3); return s.paint({ do: 'count' }).bytes; };
        const flake = side => ({ fx: 'snowflake', zone: [0, 0, side, side] });
        const [none, small, large] = [await bytes([]), await bytes([flake(100)]), await bytes([flake(400)])];
        if (small - none < 5e6 || large - small < 3e5 || large - none > 8e6) fail(`${none}, ${small} and ${large} bytes`);
        if (await bytes([]) !== none) fail('a scene without it keeps its memory');
        s.tell('drop');
        if (s.paint({ do: 'count' }).bytes) fail('something is left after the scene');
    },
    async 'the denser bitmap paints everything rotated or scaled, so that the sharpness does not jump in motion'() {
        const pose = { unturned: {}, shifted: { x: 7.3, y: 2 }, rotated: { turn: 20 }, larger: { s: 1.3 }, smaller: { s: .8 }, 'scaled down a lot': { s: .3 } };
        for (const [what, to] of Object.entries(pose)) {
            const make = () => scene(120, 120, NIGHT, [{ x: 40, y: 40, w: 40, h: 40, fill: RED, fine: GREEN, node: 0 }], [node('keys', { origin: [60, 60], keys: keys([0, to], [1, to]) })]);
            const fine = !/^(unturned|shifted)$/.test(what);
            const color = (await show(make())).exact(1)[60 * 120 + 60];
            if (color !== rgba(fine ? GREEN : RED)) fail(`${what}: wrong bitmap`);
            const paste = (await twinless(make, true)).exact(1); // a plain canvas: [opacity, matrix, cut-out of the sheet, place]
            if (paste.at(-6) !== (fine ? 80 : 40)) fail(`${what}, plain canvas: wrong bitmap`);
        }
        const glow = ([r, g, b], size) => (x, y) => [r, g, b, 5 * Math.min(x, y, size - 1 - x, size - 1 - y)];
        const soft = await show(scene(120, 120, NIGHT, [{ x: 40, y: 40, w: 40, h: 40, fill: glow(RED, 40), fine: glow(GREEN, 80), node: 0 }], [node('sway', { by: 20, origin: [60, 60] })]));
        if ((soft.exact(1)[60 * 120 + 60] >>> 8 & 255) > 9) fail('a soft blob does not need a denser bitmap');
    },
    async 'lens: whatever moves over the picture or under the glass, the lazy image = the exact image, to the last bit'() {
        const random = dice(Number(process.argv[3] || 7));
        const { int, real, pick, maybe } = random;
        for (let round = 0; round < Number(process.argv[4] || 150); round += 1) {
            const from = random.seed;
            clean();
            // Everything moves by jumps, so nothing may be late by a fraction of a pixel, and there is nothing to forgive.
            const [w, h, dots] = [int(60, 420), int(60, 300), pick([1, 1, 2, 3])];
            const nodes = Array.from({ length: 4 }, (_, i) => node('keys', { parent: i && pick([-1, -1, i - 1]), every: real(.4, 3), origin: [real(0, w), real(0, h)], keys: keys(...[0, .2, .4, .6, .8, 1].map(at => [at, {
                ease: 'step', ...maybe(.7, { x: int(-w, w) / 2, y: int(-h, h) / 2 }), ...maybe(.2, { s: pick([.4, .8, 1.4]) }), ...maybe(.2, { alpha: pick([0, .5, 1]) }) }])) }));
            nodes[0].parent = -1;
            // Every third one crosses an edge of the picture by 1 to 3 px.
            const across = (long, all) => pick([int(-30, all), int(-30, all), -int(1, 3), all - long + int(1, 3)]);
            const glass = () => { const [a, b] = [int(2, w), int(2, h)]; const [x, y] = [across(a, w), across(b, h)]; return { fx: 'lens', zone: [x, y, x + a, y + b], round: Math.min(a, b) / 2 * pick([1, 1, .4, 0]), blur: pick([0, 0, 1, 3, 7]) * dots, by: pick([1, .3, 2, 4, -1, -3, 9]), zoom: pick([1, 1.05, 2, .4, 30]), split: pick([.18, .18, 0, 2, -1, 50]), ...maybe(.5, { rim: pick([1, 1, 0]) }), ...maybe(.3, { shine: pick([-1, 0, 5]), shadow: pick([-1, 0, 2]) }) }; };
            const art = () => ({ x: int(0, w), y: int(0, h), w: int(4, 90), h: int(4, 90), fill: pick([RED, GREEN, (x, y) => [x * 9 & 255, y * 7 & 255, 200, x + y & 8 ? 255 : 90]]) });
            const pieces = Array.from({ length: int(2, 6) }, (_, i) => ({ ...(i && int(0, 2) ? glass() : art()), node: int(-1, 3), pane: int(-1, 0) }));
            const panes = [{ ...pane(random, w, h), alpha: pick([1, .6]) }];
            group(pieces, panes);
            const s = await show(scene(w, h, hills, pieces, nodes, { dots, panes, state: 'a' }));
            const name = `seed ${from} (${w}×${h}, ${dots}x: ${pieces.map(p => p.fx || 'art')})`;
            for (let k = 0; k < 8; k += 1) {
                const [a, b] = random.rnd() < .5 ? [0, 1] : [random.rnd(), random.rnd()].sort((x, y) => x - y);
                s.tell('show', { on: true, from: a, to: b });
                s.tell('slow', { to: pick([-1, -1, 0, 2, 3]) });
                run(int(1, 60), pick([8.3, 16.7, 40]));
                s.tell('slow', { to: -1 });
                // Also when only a band is on the screen, because then the picture beyond it is painted only where the glass needs it.
                const [top, end] = [Math.ceil(a * h / 16) * 16 * w, Math.floor(b * h / 16) * 16 * w];
                run(3);
                if (top < end) same(s.px.slice(top, end), s.exact().slice(top, end), 0, 0, `${name}, band ${a}..${b}, step ${k}`, w);
                s.tell('seek', { time: false });
                run(1);
                s.tell('show', { on: true, from: 0, to: 1 });
                run(3);
                same(s.px, s.exact(), 0, 0, `${name}, step ${k}`, w);
                s.tell('seek', { time: false });
            }
            s.tell('drop');
        }
    },
    async 'lens: clear and frosted, strong and mild, beyond every edge: what it shows is what a slow calculation of the light gives'() {
        const random = dice(Number(process.argv[3] || 7));
        const { int, real, pick } = random;
        /** The strengths of a grey picture frosted as a whole: the averages of the squares, blurred so many times. Beyond the edge lie its last pixels. */
        const frosted = (px, w, h, step, times) => {
            const edge = times + 3;
            const [cols, rows] = [w, h].map(v => Math.ceil(v / step) + 2 * edge);
            const at = (x, y) => px[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];
            let list = Float64Array.from({ length: cols * rows }, (_, i) => {
                const [x, y] = [(i % cols - edge) * step, (Math.floor(i / cols) - edge) * step];
                let sum = 0;
                for (let j = 0; j < step * step; j += 1) sum += at(x + j % step, y + Math.floor(j / step));
                return sum / step / step;
            });
            const soften = (list, by, row) => list.map((v, i) => (list[row(i, -1) ? i - by : i] + 2 * v + list[row(i, 1) ? i + by : i]) / 4);
            for (let n = 0; n < times; n += 1) list = soften(soften(list, 1, (i, d) => i % cols + d >= 0 && i % cols + d < cols), cols, (i, d) => i + d * cols >= 0 && i + d * cols < cols * rows);
            return (x, y) => { // a place in the picture, in px
                const [u, v] = [[x, cols], [y, rows]].map(([at, all]) => Math.max(0, Math.min(all - 1.01, at / step + edge - .5)));
                const [i, j] = [Math.floor(u), Math.floor(v)];
                const row = k => list[k * cols + i] * (1 - u + i) + list[k * cols + i + 1] * (u - i);
                return row(j) * (1 - v + j) + row(j + 1) * (v - j);
            };
        };
        const grounds = [ // soft enough for the rounding of the kernel, and every place looks different
            (w, h) => (x, y) => 128 + 60 * Math.sin(x / w * 9) + 60 * Math.cos(y / h * 7),
            (w) => { const edge = real(0, w); return x => (x < edge ? 20 : 220); }, // and one with an edge
        ];
        for (let round = 0; round < Number(process.argv[4] || 60); round += 1) {
            const from = random.seed;
            const [w, h, r] = [int(40, 320), int(30, 200), pick([int(3, 20), int(20, 90)])];
            // Across an edge of the picture by 1 to 3 px, or anywhere.
            const [side, over] = [int(0, 5), int(1, 3) + pick([0, .5, real(0, 1)])];
            const [x, y] = [[r - over, real(0, h)], [w - r + over, real(0, h)], [real(0, w), r - over], [real(0, w), h - r + over]][side] ?? [real(0, w), real(0, h)];
            const [by, rim, zoom, blur] = [pick([1, 2, 4, -4, real(0, 4)]), pick([1, 1, .52, real(0, 1)]), pick([1, 1.05, 2, .5]), pick([0, 1, 2, 3.5, 8])];
            const sharp = blur && int(0, 1);
            const ground = grounds[sharp](w, h);
            const name = `seed ${from} (${w}×${h}, r ${r} at ${x.toFixed(1)} ${y.toFixed(1)}, by ${by}, rim ${rim}, zoom ${zoom}, blur ${blur}${sharp ? ', an edge' : ''})`;
            const px = Array.from({ length: w * h }, (_, i) => Math.round(ground(i % w, Math.floor(i / w))));
            const shown = (await show(scene(w, h, (x, y) => Array(3).fill(px[y * w + x]), [{ fx: 'lens', zone: [x - r, y - r, x + r, y + r], round: r, by, rim, zoom, blur, split: 0, shine: 0, shadow: 0, colors: [[1, 1, 1], [1, 1, 1]] }]))).exact();
            const step = blur > 5 ? 8 : blur > 2.4 ? 4 : blur > 1.1 ? 2 : 1;
            const see = frosted(px, w, h, step, blur && Math.max(1, Math.min(6, Math.round(2 * ((blur / step) ** 2 - .15)))));
            const calm = Math.max(1, rim * r);
            const bend = (d) => { // Snell's law on a rounded rim, as in lens-paint.js
                const s = 1 - Math.min(1, Math.max(.001, d / calm));
                const lift = 1 - s ** 4;
                const slope = Math.atan(s ** 3 / lift ** .75);
                return Math.max(-1023, Math.min(1023, 1.15 * by * calm * (.45 + .75 * lift ** .25) * Math.tan(slope - Math.asin(Math.sin(slope) / 1.5))));
            };
            let [bad, most] = [0, 0];
            for (let i = 0; i < w * h; i += 1) {
                const [dx, dy] = [i % w + .5 - x, Math.floor(i / w) + .5 - y];
                const far = Math.hypot(dx, dy);
                const depth = r - far;
                if (depth < 1) continue; // the very edge is mixed with what lies beside it
                const spread = Math.max(0, .5 * Math.min(12, Math.abs(1 + bend(depth + .5) - bend(depth - .5))) - .5);
                // How many samples it takes, the kernel decides for four pixels at a time, and its table has four places in a pixel.
                const tries = [0, .25].flatMap(more => [-1, 1].flatMap(sign => [[[0, 1]], [[-.6, .5], [.6, .5]], [[-1, .117], [-.34, .383], [.34, .383], [1, .117]]].map(list => list.reduce((sum, [at, part]) => {
                    const way = far / zoom - bend(depth + sign * more) - spread * at;
                    return sum + part * see(x + dx / (far || 1) * way, y + dy / (far || 1) * way);
                }, 0))));
                const now = shown[i] & 255;
                const off = Math.max(Math.min(...tries) - now, now - Math.max(...tries));
                most = Math.max(most, off);
                if (off > 6) bad += 1;
            }
            if (bad) fail(`${name}: ${bad} pixels show something else, by up to ${most.toFixed()}`);
        }
    },
    async 'lens: its kernel reads nothing before the picture and at most 64 bytes after it, whole and in tiles, across every edge'() {
        const { KERNEL, ROOM } = await import(url('ui/lens-paint.js'));
        const PAGE = 65536;
        const [IMAGE, BASE, TABLE, LINE, GLASS] = [PAGE, 2 * PAGE, 2 * PAGE + 16384, 2 * PAGE + 49152, 2 * PAGE + 57344];
        const memory = new WebAssembly.Memory({ initial: 4 }); // the last page is for a picture that ends with the memory
        const { lens } = (await WebAssembly.instantiate(Uint8Array.from(KERNEL, c => 123 - c.charCodeAt(0)), { env: { memory, __memory_base: BASE, __table_base: 0, __stack_pointer: new WebAssembly.Global({ value: 'i32', mutable: true }, BASE + ROOM) } })).instance.exports;
        const [words, floats] = [new Uint32Array(memory.buffer), new Float32Array(memory.buffer)];
        const { int, real, pick } = dice(Number(process.argv[3] || 7));
        for (let round = 0; round < 400; round += 1) {
            const [w, h, r] = [int(24, 90), int(12, 60), real(3, 14)];
            const over = int(1, 3) + pick([0, .5, real(0, 1)]);
            const outer = int(2, 9);
            // The rim, the shadow, and the glass itself across each edge by 1 to 3 px.
            const reach = pick([0, outer, 12]);
            const [x, y] = [[r + reach - over, real(0, h)], [w - r - reach + over, real(0, h)], [real(0, w), r + reach - over], [real(0, w), h - r - reach + over], [r + reach - over, r + reach - over]][int(0, 4)];
            const table = new Int16Array(memory.buffer, TABLE, (Math.ceil(r + outer) * 4 + 2) * 8);
            table.forEach((_, i) => { table[i] = i % 8 === 0 ? int(-900, 3000) : i % 8 === 1 ? int(0, 300) : int(0, 9000); });
            const calm = pick([r, r / 2]);
            const shoot = (back, pieces) => {
                // The size and the place of the image lie at 16, see kernel.c. In a picture that begins at 0 they are pixels 4 to 11, which does no harm.
                words.set([IMAGE, back, w, h, 0, 0, w, h], 4);
                floats.set([x, y, r, r, r, calm, 1, .6, -.8, -3, 4, 5, .4, 2, 3, 6, .4, outer], GLASS / 4);
                words.set([table.length / 8 - 1, TABLE, back, w], GLASS / 4 + 18);
                floats.set([1, -.5, -.5, w - 1.01, h - 1.01], GLASS / 4 + 22);
                words.set([0xfff0f8ff, 0xff201008, ...[x - r - 12, y - r - 12].map(Math.floor), ...[x + r + 12, y + r + 12].map(Math.ceil), 0], GLASS / 4 + 27);
                words.copyWithin(IMAGE / 4, back / 4, back / 4 + w * h);
                for (const clip of pieces) { words.set(clip, 8); lens(GLASS, LINE); }
                return words.slice(IMAGE / 4, IMAGE / 4 + w * h);
            };
            const tiles = [];
            const [tw, th] = [int(1, 40), int(1, 20)];
            for (let b = 0; b < h; b += th) for (let a = 0; a < w; a += tw) tiles.push([a, b, Math.min(w, a + tw), Math.min(h, b + th)]);
            const name = `round ${round} (${w}×${h}, r ${r.toFixed(1)} at ${x.toFixed(1)} ${y.toFixed(1)})`;
            for (const [what, back] of [['at the beginning of the memory', 0], ['at its end', 4 * PAGE - 64 - w * h * 4]]) {
                words.subarray(back / 4 + (back ? 0 : 12), back / 4 + w * h).forEach((_, i, list) => { list[i] = 0xff000000 | i * 2654435 & 0xffffff; });
                try {
                    const [whole, parts] = [[[0, 0, w, h]], tiles].map(pieces => shoot(back, pieces));
                    if (back) same(whole, parts, 0, 0, name, w);
                } catch (error) { fail(`${name}, a picture ${what}: ${error.message}`); }
            }
        }
    },
    async 'lens: it fades to nothing and leaves nothing behind, clear and frosted'() {
        const board = (x, y) => ((x >> 2) + (y >> 2) & 1 ? [230, 200, 90] : [40, 60, 120]);
        for (const blur of [0, 4]) for (const keep of [0, .5]) for (const time of [.3, .4, .5, .7, 1]) {
            const fade = () => led('m', 'keys', { keys: keys([0, { alpha: 0 }], [1, {}]) });
            const speck = { x: 0, y: 0, w: 9, h: 9, fill: RED };
            const s = await show(scene(300, 240, board, [{ ...speck }, { fx: 'lens', zone: [58, 28, 242, 212], round: 92, blur, node: 0 }], [fade()], { leads: { m: 1 } }));
            run(3);
            s.tell('lead', { to: { m: keep }, time });
            run(400, 1000 / 144);
            const px = s.px.slice();
            if (!keep) same(px, (await show(scene(300, 240, board, [{ ...speck }]))).exact(), 0, 0, `blur ${blur}, gone in ${time} s`, 300);
            same(px, s.exact(), 12, .002, `blur ${blur}, at ${keep}`, 300);
        }
    },
    async 'lens: however large it is, its frost takes no more than a copy of the picture'() {
        const bytes = async (r) => { const s = await show(scene(300, 200, hills, [{ fx: 'lens', zone: [150 - r, 100 - r, 150 + r, 100 + r], round: r, rim: 0, blur: 1 }])); run(2); return [s.paint({ do: 'count' }).bytes, s.tell('drop')][0]; };
        const [small, large] = [await bytes(140), await bytes(3000)];
        if (large - small > 3 * 300 * 200 * 4) fail(`${small} bytes with a lens of the size of the picture, ${large} with a huge one`);
    },
    async 'lens: data-split="0" keeps a grey picture grey, and a negative data-by bends the other way'() {
        const board = (x, y) => ((x >> 2) + (y >> 2) & 1 ? [230, 230, 230] : [40, 40, 40]);
        const shoot = async more => (await show(scene(240, 240, board, [{ fx: 'lens', zone: [40, 40, 200, 200], round: 80, shine: 0, colors: [[1, 1, 1], [1, 1, 1]], ...more }]))).exact();
        const coloured = px => px.reduce((n, v) => n + (Math.max(v & 255, v >>> 8 & 255, v >>> 16 & 255) - Math.min(v & 255, v >>> 8 & 255, v >>> 16 & 255) > 1), 0);
        for (const by of [1, 2, -1]) { const [none, some] = [coloured(await shoot({ by, split: 0 })), coloured(await shoot({ by }))]; if (none || some < 500) fail(`by ${by}: ${none} coloured pixels without a split, ${some} with it`); }
        const ramp = x => [x, x, x];
        const [plain, thick, hollow] = await Promise.all([{ by: 0 }, { by: 1 }, { by: -1 }].map(async more => (await show(scene(240, 240, ramp, [{ fx: 'lens', zone: [40, 40, 200, 200], round: 80, shine: 0, shadow: 0, zoom: 1, split: 0, ...more }]))).exact()[120 * 240 + 46] & 255));
        if (thick < plain + 9 || hollow > plain - 3) fail(`at the left rim the picture from ${plain} shows ${thick} with thick glass and ${hollow} with hollow glass`);
    },
    async 'lens: glass that bends nothing changes nothing, also at the edge, over water and under it'() {
        const none = { by: 0, zoom: 1, split: 0, shine: 0, shadow: 0, colors: [[1, 1, 1]] };
        for (const dots of [1, 2, 3]) for (const others of [[], [{ fx: 'water', zone: [0, 120, 300, 200] }], [{ fx: 'water', zone: [40, 100, 260, 160] }]]) for (const above of [0, 1]) {
            const art = [{ x: 30, y: 40, w: 90, h: 70, fill: (x, y) => [x * 9 & 255, y * 7 & 255, 200] }, { x: 150, y: 90, w: 60, h: 60, fill: RED }];
            const glass = { fx: 'lens', zone: [50.3, 20.7, 230.1, 190.4], round: 60, ...none };
            const shoot = async list => (await show(scene(300, 200, hills, list, [], { dots }))).exact(1);
            const with_ = above ? [...art, ...others, glass] : [...art, glass, ...others];
            same(await shoot(with_.map(p => ({ ...p }))), await shoot([...art, ...others].map(p => ({ ...p }))), 1, 0, `${dots}x, ${others.length ? 'water' : 'no water'}, glass ${above ? 'on top' : 'under it'}`, 300);
        }
    },
    async 'lens: over something in the same translucent group it is refused, and nowhere else'() {
        const none = { by: 0, zoom: 1, split: 0, shine: 0, shadow: 0, colors: [[1, 1, 1]] };
        const block = (fill, pane = 0) => ({ x: 0, y: 0, w: 128, h: 64, fill, pane });
        const glass = (pane = 0, more = {}) => ({ fx: 'lens', zone: [32, 0, 96, 64], round: 0, ...none, ...more, pane });
        const soft = { x: 0, y: 0, w: 128, h: 64, fill: x => [255, 255, 255, 64 + x] };
        const sharp = { x: 10, y: 5, w: 90, h: 50, fill: () => [255, 255, 255, 255] };
        const half = { alpha: .5 };
        const paint = async (pieces, panes) => { const s = stage(); await s.build(scene(128, 64, () => [0, 0, 0], pieces, [], { panes })); return { s, at: s.events.length ? 0 : s.exact()[20 * 128 + 64] & 0xffffff }; };
        const [dark, full] = [0x008000, 0x00ff00]; // half of green, and the whole of it
        for (const [name, pieces, panes, want] of [
            ['between two in a translucent group', [block(RED), glass(), block(GREEN)], [half]],
            ['in a soft mask', [block(RED), glass(), block(GREEN)], [soft]],
            ['in a soft mask that is narrower than a tile', [block(RED), glass(), block(GREEN)], [{ x: 50, y: 0, w: 20, h: 64, fill: [255, 255, 255, 128] }]],
            ['in a thin window of a translucent group', [block(RED), glass(), block(GREEN)], [{ x: 50, y: 0, w: 30, h: 64, alpha: .5, fill: WHITE }]],
            ['over another lens', [glass(), glass(), block(GREEN)], [half]],
            ['deeper, in a sharp window', [block(RED), glass(1), block(GREEN)], [half, { ...sharp, up: 0 }]],
            ['the first in the group', [glass(), block(GREEN)], [half], dark],
            ['first in the group, and something under the group', [block(RED, -1), glass(), block(GREEN)], [half], 0x008080],
            ['in a sharp window', [block(RED), glass(), block(GREEN)], [sharp], full],
            ['in a round window with a smooth edge', [block(RED), glass(), block(GREEN)], [{ x: 34, y: 0, w: 60, h: 60, fill: (x, y) => [255, 255, 255, 255 * Math.max(0, Math.min(1, 30 - Math.hypot(x - 29.5, y - 29.5)))] }], full],
            ['above the group', [block(RED), block(GREEN), glass(-1)], [half], dark],
            ['in another group', [block(RED), glass(1), block(GREEN, 1)], [half, half], 0x008040],
            // Its parts show through one another, as they always have ("What not to combine" in the guide), but the picture still moves.
            ['water', [block(RED), { ...glass(), fx: 'water', zone: [0, 48, 128, 64] }, block(GREEN)], [half], 0x008040]
        ]) {
            const { s, at } = await paint(pieces, panes);
            const refused = s.events.length === 1 && s.events[0].lost === 'memory' && /lens.*same translucent group/.test(s.events[0].text) && !s.canvas.puts;
            if (want === undefined ? !refused : s.events.length || far(at, want) > 1) fail(`${name}: ${s.events[0]?.text || `#${(at & 255).toString(16)}, ${(at >> 8 & 255).toString(16)}`}`);
        }
    },
    async 'lens: it shows the background also from under water that nobody sees there'() {
        const glass = { fx: 'lens', zone: [100, 60, 240, 200], round: 70, by: 2 };
        const [dry, wet] = await Promise.all([[], [{ fx: 'water', zone: [0, 112, 300, 200] }]].map(async more => (await show(scene(300, 200, hills, [{ ...glass }, ...more]))).exact()));
        same(wet.slice(0, 300 * 112), dry.slice(0, 300 * 112), 0, 0, 'above the water', 300);
    },
    async 'lens: pieces of glass side by side look as each of them alone'() {
        const glass = (x, y, more) => ({ fx: 'lens', zone: [x, y, x + 80, y + 80], round: 40, by: 1, spare: 24, ...more });
        const shoot = async (...list) => { const s = await show(scene(400, 300, hills, [{ x: 390, y: 290, w: 4, h: 4, fill: RED }, ...list.map(p => ({ ...p }))])); run(3); return s.exact(); };
        const list = [glass(40, 60), glass(180, 60, { blur: 3 }), glass(110, 190)];
        const three = await shoot(...list);
        for (const p of list) {
            const [x0, y0, x1, y1] = [p.zone[0] - 20, p.zone[1] - 20, p.zone[2] + 20, p.zone[3] + 20];
            const cut = px => px.filter((_, i) => i % 400 >= x0 && i % 400 < x1 && i >= 400 * y0 && i < 400 * y1);
            same(cut(three), cut(await shoot(p)), 0, 0, `the glass at ${p.zone}`, 120);
        }
    },
    async 'lens: calm in the middle, bent and coloured at the rim, lit from its side, with a shadow and light behind it'() {
        const stripes = x => ((x >> 4) & 1 ? [150, 150, 150] : [60, 60, 60]);
        const shoot = async (more, back = stripes) => (await show(scene(320, 320, back, [{ fx: 'lens', zone: [80, 80, 240, 240], round: 80, ...more }]))).exact();
        const at = (px, x, y) => px[y * 320 + x];
        const light = v => (v & 255) + (v >>> 8 & 255) + (v >>> 16 & 255);
        const bare = { shine: 0, shadow: 0, colors: [[1, 1, 1]] };
        const still = await shoot({ ...bare, by: 0, zoom: 1, split: 0 });
        const moved = (px, x0, x1) => { let n = 0; for (let x = x0; x < x1; x += 1) n += far(at(px, x, 160), at(still, x, 160)) > 40; return n; };
        const bent = await shoot({ ...bare, zoom: 1 });
        if (moved(bent, 130, 190) || moved(bent, 84, 104) < 6) fail(`bent: ${moved(bent, 130, 190)} pixels in the middle, ${moved(bent, 84, 104)} at the rim`);
        const grey = v => Math.max(Math.abs((v & 255) - (v >>> 8 & 255)), Math.abs((v & 255) - (v >>> 16 & 255)));
        const colours = (px, x0, x1) => { let most = 0; for (let x = x0; x < x1; x += 1) most = Math.max(most, grey(at(px, x, 160))); return most; };
        if (colours(bent, 130, 190) > 1 || colours(bent, 82, 110) < 15) fail(`colours: ${colours(bent, 130, 190)} in the middle, ${colours(bent, 82, 110)} at the rim`);
        // Lit from the top, so everything is the same on the left and on the right.
        const plain = await shoot({ light: 0 }, [120, 120, 120]);
        const brightest = (y0, y1) => { let most = 0; for (let y = y0; y < y1; y += 1) most = Math.max(most, light(at(plain, 160, y))); return most; };
        if (brightest(78, 86) < 650 || brightest(234, 242) < 480 || light(at(plain, 81, 160)) > brightest(234, 242)) fail(`the rim: ${brightest(78, 86)} at the top, ${brightest(234, 242)} at the bottom`);
        for (let x = 0; x < 160; x += 1) if (far(at(plain, x, 130), at(plain, 319 - x, 130)) > 2) fail(`not symmetrical at ${x}`);
        const dark = await shoot({ light: 0, shine: 0 }, [120, 120, 120]);
        if (light(at(dark, 160, 250)) > 330 || light(at(dark, 160, 60)) < 355 || light(at(plain, 160, 246)) < light(at(dark, 160, 246)) + 20) fail(`the shadow ${light(at(dark, 160, 250))}, above the glass ${light(at(dark, 160, 60))}, light in the shadow ${light(at(plain, 160, 246))}`);
        const matt = await shoot({ ...bare, zoom: 1, blur: 8 });
        const faded = far(at(matt, 151, 160), at(matt, 168, 160)); // stripes 90 levels apart, 32 pixels wide together, after a blur of 8: 33 are left
        if (faded < 20 || faded > 45) fail(`data-blur="8": the stripes are ${faded} levels apart`);
        const big = await shoot({ ...bare, by: 0, zoom: 2, split: 0 }, (x, y) => (Math.hypot(x - 160, y - 160) < 20 ? [255, 255, 255] : [0, 0, 0]));
        const across = big.slice(160 * 320, 161 * 320).filter(v => (v & 255) > 128).length;
        if (Math.abs(across - 80) > 2) fail(`data-zoom="2": 40 pixels became ${across}`);
    },
    async 'lens: two numbers carry it: under a finger it lies exactly there, softly it arrives, and then it sleeps'() {
        const nodes = () => [led('x', 'keys', { keys: keys([0, {}], [1, { x: 400 }]) }), led('y', 'keys', { parent: 0, keys: keys([0, {}], [1, { y: 300 }]) })];
        const s = await show(scene(400, 300, hills, [{ x: 0, y: 0, w: 9, h: 9, fill: RED }, { fx: 'lens', zone: [-50, -50, 50, 50], round: 50, by: 1, spare: 24, node: 1 }], nodes(), { leads: { x: .5, y: .5 } }));
        const at = async (x, y) => (await show(scene(400, 300, hills, [{ x: 0, y: 0, w: 9, h: 9, fill: RED }, { fx: 'lens', zone: [x - 50, y - 50, x + 50, y + 50], round: 50, by: 1, spare: 24 }]))).exact();
        run(3);
        same(s.px, await at(200, 150), 1, 0, 'the numbers from before the start', 400);
        for (const [x, y] of [[121, 90], [160, 130], [300, 210]]) { s.tell('lead', { to: { x: x / 400, y: y / 300 }, time: 0 }); run(1); same(s.px, await at(x, y), 3, 0, `the finger at ${x}, ${y}`, 400); }
        const before = s.drawn;
        run(60);
        if (s.drawn - before > 1) fail(`the finger stands and the lens was painted ${s.drawn - before} times`);
        s.tell('lead', { to: { x: .5, y: .5 }, time: .3 });
        run(8);
        const [here, there] = [await at(300, 210), await at(200, 150)];
        const away = px => s.px.reduce((n, v, i) => n + (far(v, px[i]) > 20), 0);
        if (!away(here) || !away(there)) fail('it jumped instead of going softly');
        run(60);
        same(s.px, there, 12, .001, 'after the way back', 400);
        const rest = s.drawn;
        run(60);
        if (s.drawn - rest > 1) fail('it does not fall asleep');
    },
    async 'lens: moved, it repaints little more than what it changes: its shadow falls to one side only'() {
        for (const light of [-35, 60, 150, 270]) {
            const s = await show(scene(1000, 1000, hills, [{ fx: 'lens', zone: [280, 280, 720, 720], round: 220, light, node: 0 }], [led('x', 'keys', { keys: keys([0, { x: -100 }], [1, { x: 100 }]) })], { leads: { x: .5 } }));
            run(2);
            const [was, before] = [s.px, s.canvas.area];
            s.tell('lead', { to: { x: .52 }, time: 0 });
            run();
            const now = s.px;
            let [x0, y0, x1, y1] = [1e9, 1e9, 0, 0];
            for (let i = 0; i < now.length; i += 1) if (now[i] !== was[i]) { const [x, y] = [i % 1000, Math.floor(i / 1000)]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
            const changed = (x1 - x0) * (y1 - y0);
            if (!(changed > 1e5) || s.canvas.area - before > changed * 1.35) fail(`light from ${light}: ${s.canvas.area - before} px handed over, ${changed} changed`);
        }
    },
    async 'lens: moved very slowly it glides and does not flicker'() {
        const board = (x, y) => ((x >> 3) + (y >> 3) & 1 ? [250, 250, 250] : [10, 10, 10]); // the hardest picture: fine and with full contrast
        const shots = [];
        for (let i = 0; i < 12; i += 1) { const x = 60 + i / 8; shots.push((await show(scene(320, 240, board, [{ fx: 'lens', zone: [x, 40, x + 160, 200], round: 80 }]))).exact()); }
        // A steady movement by 1/8 of a pixel changes a pixel by a similar amount every time, and what the lens shows is always as bright; pixels
        // picked without filtering jump by the whole contrast, there and back.
        const greens = shots.map(px => Int16Array.from(px, v => v >>> 8 & 255));
        let [there, jerk, worst] = [0, 0, 0];
        for (let k = 1; k < greens.length - 1; k += 1) for (let i = 0; i < greens[0].length; i += 1) {
            const [a, b, c] = [greens[k - 1][i], greens[k][i], greens[k + 1][i]];
            there += Math.abs(c - b);
            jerk += Math.abs(c - 2 * b + a);
            worst = Math.max(worst, Math.abs(c - b));
        }
        const bright = greens.map(px => px.reduce((sum, v) => sum + v, 0) / px.length);
        const drift = Math.max(...bright) - Math.min(...bright);
        if (jerk > .8 * there || worst > 70 || drift > .15) fail(`changes of the change ${(jerk / there).toFixed(2)}, the largest step ${worst}, brightness ±${drift.toFixed(2)}`);
    },
    async 'random scenes: a sleeping painter = a painter that does not sleep'() {
        const random = dice(Number(process.argv[3] || 7));
        const { rnd, int, real, pick } = random;
        let [all, drawn] = [0, 0];
        for (let round = 0; round < Number(process.argv[4] || 100); round += 1) {
            const from = random.seed;
            clean();
            const canvas = rnd() < .3;
            const kinds = ['blink', 'path', 'frames', 'keys', 'keys', 'when', 'cue', 'cue', 'scroll', 'follow', ...(rnd() < .2 ? ['float', 'spin', 'orbit', 'glow'] : [])];
            const how = { kinds, special: .3, lazy: .6, effects: !canvas, leads: .3 };
            const start = random.int(1, 1e9);
            const make = () => { const { w, h, nodes, pieces, panes } = wild(dice(start), how); return scene(w, h, NIGHT, pieces, nodes, { state: 'a', panes }); };
            const name = `seed ${from}${canvas ? ', plain canvas' : ''} ${wild(dice(start), how).name}`;
            const t = await twins(make, canvas);
            // A neighbour that keeps waking the painter. With effects it moves all the time: water and fluid count steps, and these depend on how the
            // time is divided into frames.
            const beside = make().pieces.some(p => p.fx) ? 'spin' : rnd() < .2 && 'blink';
            if (beside) await stage(t.sleepy).build(scene(64, 16, NIGHT, [{ x: 0, y: 0, w: 9, h: 9, fill: RED, node: 0 }], [node(beside, { every: .8 })]));
            const said = [];
            const tell = (what, rest) => { said.push(`${what} ${JSON.stringify(rest || {})}`); t.tell(what, rest); };
            const step = (frames) => { const n = t.idle(frames, `${name}; ${said.slice(-6).join(', ')};`); said.push(frames); all += frames; drawn += n; };
            step(int(1, 40));
            for (let k = 0; k < 9; k += 1) {
                const a = rnd() * .7;
                await pick([
                    () => tell('show', { on: true, from: a, to: Math.min(1, a + rnd()) }),
                    () => { tell('show', { on: false, from: 0, to: 1 }); step(int(1, 60)); tell(...pick([['state', { to: 'b' }], ['play', { name: 'p' }], ['scroll', { to: rnd() }]])); tell('show', { on: true, from: 0, to: 1 }); },
                    () => tell('state', { to: pick(['a', 'b']) }),
                    () => tell('play', { name: pick(['p', 'q']), back: rnd() < .3 }),
                    () => tell('scroll', { to: rnd() }),
                    () => tell('lead', { to: { m: real(-.5, 2) }, time: pick([.2, 1]) }),
                    () => { for (let i = int(1, 9), n = rnd(); i > 0; i -= 1) { tell('lead', { to: { n: n += .05, ...(rnd() < .3 && { m: rnd() }) }, time: 0 }); step(int(1, 2)); } },
                    () => tell('look', { x: real(-1, 1), y: real(-1, 1), px: real(-20, 300), py: real(-20, 200) }),
                    () => { tell('hold', { on: true }); step(int(1, 60)); tell(...pick([['state', { to: 'b' }], ['play', { name: 'p', jump: true }], ['scroll', { to: rnd() }]])); tell('hold', { on: false }); },
                    () => { tell('seek', pick([{}, { time: real(0, 20) }])); step(int(1, 60)); tell('seek', { time: false }); },
                    () => tell('slow', { to: pick([-1, 0, 2, 5]) }),
                    () => { said.push('rebuild'); return t.build(make); },
                    () => {},
                ])();
                step(int(1, pick([5, 60, 250])));
            }
            if (t.sleepy.events.length) fail(`${name}: ${t.sleepy.events[0].text}`);
            tell('show', { on: true, from: 0, to: 1 });
            tell('slow', { to: -1 });
            step(62); // pasted() lands a number that is still on its way
            if (canvas && !make().panes.length) pasted(t.sleepy, name); // what came through a window is already an image, not a list of pastes
        }
        if (all > 1e4 && drawn > .8 * all) fail(`painted ${drawn} of ${all} ticks, so it hardly slept`);
    },
    async 'a changing shape: whatever has happened, an exact image is the one a new painter would paint'() {
        const random = dice(Number(process.argv[3] || 7));
        const { int, real, pick } = random;
        for (let round = 0, n = 0; n < Number(process.argv[4] || 120); round += 1) {
            const from = random.seed;
            const make = (source) => wild(source, { effects: false, kinds: ['keys', 'keys', 'keys', 'scroll', 'spin', 'path'] });
            const { w, h, nodes, pieces, panes, name } = make(random);
            if (!pieces.some(p => p.morph)) continue;
            n += 1;
            clean();
            const dots = pick([1, 1, 2]);
            const s = await show(scene(w, h, hills, pieces, nodes, { dots, panes }));
            for (let k = 0; k < 4; k += 1) {
                run(int(1, 40), pick([8.3, 16.7, 16.7, 50]));
                const now = pick([real(0, 9), real(0, 9), 0]);
                const px = s.exact(now);
                const again = make(dice(from));
                const other = await show(scene(w, h, hills, again.pieces, again.nodes, { dots, panes: again.panes }));
                same(px, other.exact(now), 0, 0, `seed ${from} ${name}, step ${k}, second ${now}`, w);
                other.tell('drop');
                s.tell('seek', { time: false });
            }
            s.tell('drop');
        }
    },
    async 'random scenes: the lazy image = the exact image'() {
        const random = dice(Number(process.argv[3] || 7));
        const { rnd, int, real, pick } = random;
        for (let round = 0; round < Number(process.argv[4] || 400); round += 1) {
            const from = random.seed;
            clean();
            const effects = rnd() < .6; // a fast flight and skipped frames beside a swarm or fog differ from the formula by that one late frame, so we check them without effects
            const make = (source) => wild(source, { effects, kinds: ['float', 'sway', 'spin', 'pulse', 'glow', 'blink', 'orbit', 'keys', 'when', 'cue', ...(effects ? [] : ['path', 'path', 'frames', 'frames'])] });
            const origin = random.seed; // from here the twin draws the same scene
            const { w, h, nodes, pieces, panes, add, name: what } = make(random);
            const time = add('float');
            const loose = pieces.some(p => p.fx === 'swarm' || p.fx === 'fluid');
            const late = loose ? Math.max(300, .006 * w * h) : 12; // the points of a swarm leave streaks in motion, and the fluid is a frame or two behind the rest; an edge late by 0.1 of a pixel is sometimes a few such points
            const name = `seed ${from} ${what}`;
            const dots = pick([1, 1, 2]);
            const s = await show(scene(w, h, NIGHT, pieces, nodes, { state: 'a', dots, panes }));
            const wet = pieces.filter(p => /^(water|lens)$/.test(p.fx)); // what shows the rest of the picture
            /** An image in which only effects and what they ride on are late: ordinary elements (plain) are already where they should be. */
            const chained = new Set(pieces.filter(p => p.fx).flatMap((p) => { const list = []; for (let i = p.node; i >= 0; i = nodes[i].parent) list.push(i); return list; }));
            const ahead = (from, list, by, time) => { const plain = list.filter((_, i) => !chained.has(i)); for (const n of plain) n.delay += by; const px = from.exact(time); for (const n of plain) n.delay -= by; return px; };
            // The glow of a swarm is one frame behind the rest and a fluid two, and usually it cannot be seen. But the cursor can scatter the points
            // or jerk the fluid within one frame, and seek knows only their present positions. That is why a twin goes along, showing the exact image
            // of the previous two frames.
            const other = loose && make(dice(origin));
            const twin = loose && await show(scene(w, h, NIGHT, other.pieces, other.nodes, { state: 'a', dots, panes: other.panes }));
            const tell = (...what) => { s.tell(...what); if (twin) twin.tell(...what); };
            for (let k = 0; k < 8; k += 1) {
                const [roll, a] = [rnd(), rnd() * .7];
                if (roll < .25) { tell('show', { on: true, from: a, to: Math.min(1, a + rnd()) }); run(int(1, 20)); }
                else if (roll < .4) tell('state', { to: pick(['a', 'b']) });
                else if (roll < .55) tell('play', { name: pick(['p', 'q']), back: rnd() < .3 });
                else if (roll < .7) tell('look', { x: real(-1, 1), y: real(-1, 1), px: real(-20, w + 20), py: real(-20, h + 20) });
                else if (roll < .75) { tell('slow', { to: pick([0, 2, 3]) }); run(int(1, 20)); tell('slow', { to: -1 }); }
                tell('show', { on: true, from: 0, to: 1 });
                for (let i = int(0, 40); i > 0; i -= 1) run(1, pick([8.3, 16.7, 16.7, 16.7, 33, 120]));
                run(18); // aurora and fog reach the new opacity in a quarter of a second
                const before = [];
                for (let i = 2; i > 0; i -= 1) { if (twin) { before.push(ahead(twin, other.nodes, i / 60)); twin.tell('seek', { time: false }); } run(); }
                const lazy = s.px;
                if (lazy.some(v => v >>> 24 !== 255)) fail(`${name}: a hole in the image`);
                let wanted = s.exact();
                if (pieces.some(p => p.fx) && diff(lazy, wanted, 48).n > late) {
                    // Effects are refreshed every few frames, so each of their pixels may come from any of the recent moments. Ordinary elements
                    // should be where they are now: otherwise a trace of something that moved, or an image glued from different frames, would pass.
                    // Only water and glass show what they last saw.
                    const { now } = nodes[time];
                    const backs = [1, 2, 3, 4, 6, 8, 11, 15].map(back => back / 60);
                    const pools = wet.map(({ zone: [x0, y0, x1, y1], node: n }) => spread([x0, y0, x1, y1], nodes[n]?.matrix || I));
                    const past = [...before, ...backs.map(by => ahead(s, nodes, by, now - by))];
                    const seen = pools.length ? backs.map(by => s.exact(now - by)) : [];
                    const best = (v, i, list) => list.reduce((good, px) => (far(lazy[i], px[i]) < far(lazy[i], good) ? px[i] : good), v);
                    const under = i => pools.some(([x0, y0, x1, y1]) => { const [x, y] = [i % w, Math.floor(i / w)]; return x >= x0 - 2 && x <= x1 + 2 && y >= y0 - 2 && y <= y1 + 2; });
                    wanted = s.exact(now).map((v, i) => best(best(v, i, past), i, seen.length && under(i) ? seen : []));
                }
                // A soft element may be left less than a pixel behind, and under multiply or screen that shows more: its colour is then between the
                // colours of its neighbours.
                if (diff(lazy, wanted, 48).n > late) wanted = wanted.map((v, i) => (far(lazy[i], v) > 48 && between(lazy[i], wanted, i, w) ? lazy[i] : v));
                same(lazy, wanted, 48, (late + .5) / lazy.length, `${name}, step ${k}`, w);
                s.tell('seek', { time: false });
            }
        }
    },
};

let failed = 0;
for (const [name, test] of Object.entries(TESTS).filter(([n]) => n.includes(process.argv[2] || ''))) {
    clean();
    const began = Date.now();
    try { await test(); console.log(`✓ ${name} (${((Date.now() - began) / 1000).toFixed(1)} s)`); } catch (error) { failed += 1; console.log(`✗ ${name}\n    ${error.stack.split('\n').slice(0, 2).join(' ').slice(0, 500)}`); }
}
process.exit(failed ? 1 : 0);
