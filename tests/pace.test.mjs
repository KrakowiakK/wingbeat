// The painter's rhythm on screens of different frequencies, and when it steps down to a lower level: node tests/pace.test.mjs
// The real painter.js, an artificial clock. MOTION=directory checks another copy of the engine.
// An ordinary measurement in a browser will not show this: the screen on which the engine is written has one frequency and an even tick.
import { pathToFileURL } from 'node:url';

let clock = 0;
let callback = null;
performance.now = () => clock;
Object.assign(globalThis, { requestAnimationFrame: (f) => { callback = f; return 1; }, cancelAnimationFrame: () => { callback = null; }, postMessage() {}, onmessage: null, ImageData: class {}, createImageBitmap: async () => ({}) });
const { createPainter } = await import(process.env.MOTION ? pathToFileURL(`${process.env.MOTION}/painter.js`) : new URL('../src/painter.js', import.meta.url));

// Something has to move in every frame: when nothing happens in the scene, the painter sleeps.
const IDENTITY = [1, 0, 0, 1, 0, 0];
const spin = { kind: 'spin', every: 1, delay: 0, origin: [0, 0], rest: IDENTITY, back: IDENTITY, parent: -1 };

/** A mock WebGL: the card finishes frames in order, each after gpu ms. */
const webgl = (paint, gpu) => {
    let free = 0;
    const calls = { getSyncParameter: at => +(clock >= at), fenceSync: () => (free = Math.max(free, clock) + gpu), clear: paint };
    return new Proxy(calls, { get: (_, key) => calls[key] || (key === key.toUpperCase() ? 1 : () => 9999) });
};
/**
 * The painter of a single scene in which every frame calls paint. gpu: WebGL pastes the frames, and each keeps the card busy for this many ms; node:
 * what moves.
 */
const hire = (paint, calls = {}, dots = 1, gpu = 0, node = spin) => new Promise((done) => {
    clock = 0;
    callback = null;
    // Nobody watches yet, so the painter does not wait with its answer for ticks that this clock has not begun.
    const own = createPainter({ ...calls, shown: () => { p({ do: 'away', on: false }); done(p); } });
    const p = message => own({ sent: clock, ...message }); // the page says when it sent a message, see hire() in motion.js
    p({ do: 'away', on: true });
    const ctx = { setTransform() {}, drawImage() {}, clearRect: paint };
    const canvas = { width: 10, height: 10, addEventListener() {}, getContext: () => (gpu ? webgl(paint, gpu) : ctx) };
    p({ do: 'scene', id: 1, canvas, data: { glued: gpu > 0, sheet: { width: 9, height: 9, close() {} }, w: 10, h: 10, nodes: [node], pieces: [{ node: 0, flip: -1, anchor: -1, wave: -1, x: 0, y: 0, w: 90, h: 90 }], view: IDENTITY, dots, scrolled: 0 } });
});

/**
 * Four seconds (after two of warming up): hz of the screen, cost = painting one frame in ms, shake = by how many ms a tick is off, slow = the level
 * of relief.
 */
async function run({ hz, cost, shake = 0, slow = -1 }) {
    const paints = [];
    const painter = await hire(() => { paints.push(clock); clock += cost; });
    if (slow >= 0) painter({ do: 'slow', to: slow });
    let seed = 7;
    const random = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
    for (let k = 1; k * 1000 / hz < 6000; k += 1) {
        const at = k * 1000 / hz + (random() - .5) * 2 * shake;
        clock = Math.max(clock, at);
        const f = callback;
        callback = null;
        f?.(at);
    }
    const seen = paints.filter(t => t > 2000);
    return { fps: seen.length / 4, gap: Math.max(...seen.slice(1).map((t, i) => t - seen[i])) };
}

let bad = 0;
const check = (name, ok, got) => { if (!ok) bad += 1; console.log(`${ok ? '✓' : '✗'} ${name}: ${got.fps.toFixed(0)} frames/s, longest gap ${got.gap.toFixed(1)} ms`); };
for (const hz of [50, 60, 75, 90, 100, 120, 144, 165, 240]) {
    const light = await run({ hz, cost: 1 });
    check(`${hz} Hz, a light scene: every tick`, Math.abs(light.fps - hz) < 1.5, light);
    const every = Math.max(1, Math.floor(hz / 60 + .1));
    const heavy = await run({ hz, cost: 5 });
    check(`${hz} Hz, a heavy scene: every ${every}. tick, evenly`, Math.abs(heavy.fps - hz / every) < 1.5 && heavy.gap < 1000 / hz * every + 1, heavy);
}
for (const hz of [50, 60, 75]) {
    const got = await run({ hz, cost: 5, shake: 3.5 });
    check(`${hz} Hz, the tick is off by 3.5 ms: no frame is lost`, Math.abs(got.fps - hz) < 1.5 && got.gap < 1000 / hz + 7.5, got);
}
for (const [slow, fps] of [[0, 60], [3, 30], [4, 20]]) {
    const got = await run({ hz: 60, cost: 5, slow });
    check(`level ${slow}: ${fps} frames`, Math.abs(got.fps - fps) < 1.5, got);
}

/**
 * A motion led by a number, after another one, from which the painter knows the screen, and a rest. Gives how many ticks each of its pictures stood on
 * the screen. time: how long the way is; up to .1 a finger leads it in every tick, for 2 s. cost(k): what the k-th picture takes, in ms.
 */
async function follow({ hz, cost, time, level = -1 }) {
    let paints = [];
    const painter = await hire(() => { paints.push(clock); clock += cost(paints.length); }, {}, 1, 0, { ...spin, lead: 'n', by: 9e3 });
    if (level >= 0) painter({ do: 'slow', to: level });
    const beat = 1000 / hz;
    const lead = (n, time) => painter({ do: 'lead', id: 1, to: { n }, time });
    const ticks = (from, to, work) => {
        for (let k = Math.ceil(from / beat); k * beat < to; k += 1) {
            clock = Math.max(clock, k * beat);
            work?.(k * beat);
            const f = callback;
            callback = null;
            f?.(k * beat);
        }
    };
    lead(1, .3); ticks(0, 1500);
    paints = [];
    if (time > .1) { lead(0, time); ticks(1500, 1500 + time * 1000); } else ticks(1500, 3500, at => lead(at / 2000, time));
    return paints.slice(1).map((t, i) => Math.round((t - paints[i]) / beat));
}
const stood = (name, ok, ticks) => { if (!ok) bad += 1; console.log(`${ok ? '✓' : '✗'} ${name}: the pictures stand for ${ticks.join('')} ticks`); };
for (const hz of [60, 120, 144]) {
    const even = ticks => ticks.length > hz / 2 && ticks.every(n => n === 1);
    for (const [who, time] of [['a finger', 0], ['a finger that it follows within 30 ms', .03], ['a soft way of 0.6 s', .6]]) {
        const got = await follow({ hz, cost: () => 3.5, time });
        stood(`${hz} Hz, ${who}, painting takes 3.5 ms: every tick`, even(got), got);
    }
    const held = await follow({ hz, cost: k => (k === 12 ? 40 : .6), time: .6 });
    stood(`${hz} Hz, a light scene, one picture held up for 40 ms: every tick again at once`, held.filter(n => n > 1).length === 1, held);
}
for (const [cost, time] of [[1, 0], [1, .03], [1, .6]]) {
    const got = await follow({ hz: 120, cost: () => cost, time, level: 0 });
    stood(`120 Hz without a card, ${time > .1 ? 'a soft way' : `a finger, ${time} s`}, painting takes ${cost} ms: every tick`, got.slice(16).every(n => n === 1), got);
}
for (const [cost, time] of [[7, 0], [7, .6], [11, 0], [11, .6]]) {
    const got = await follow({ hz: 120, cost: () => cost, time });
    stood(`120 Hz, ${time ? 'a soft way' : 'a finger'}, painting takes ${cost} ms: evenly every second tick`, got.slice(16).every(n => n === 2), got);
}

// Firefox with a card that is two pictures behind: a number that has just been set waits for the card, but it does not wait for the next message.
{
    const node = { ...spin, lead: 'n', by: 9e3 };
    const painter = await hire(() => {}, {}, 1, 80, node);
    const ticks = (n) => { for (; n > 0; n -= 1) { clock += 16; const f = callback; callback = null; f?.(clock); } };
    ticks(60);
    for (const n of [.1, .2, .3]) { painter({ do: 'lead', id: 1, to: { n }, time: 0 }); ticks(1); }
    ticks(60);
    const ok = node.led.at === .3 && node.until === Infinity && node.now === .3;
    if (!ok) bad += 1;
    console.log(`${ok ? '✓' : '✗'} a card that is two pictures behind: the last number is painted in the end, at ${node.now}`);
}

/**
 * Safari: the frames of a worker come from a timer, here every 17.3 ms, and those of the page every 1000 / hz ms, a little late now and then. The page
 * beats time as conduct() in motion.js does, but not from ms to ms held. A picture takes cost ms, and one that is followed by the next without a pause
 * is never shown. Gives how many new pictures each frame of the screen had, and with cost how many were shown in every second.
 */
async function safari({ hz = 60, held = [0, 0], beats = true, cost = 0 }) {
    const paints = [];
    let called = false;
    const painter = await hire(() => { paints.push(clock); clock += cost || 1; }, { busy: () => { called = true; } });
    let seed = 3;
    const random = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
    let [own, page, n] = [17.3, 1000 / hz, 1];
    const late = () => { const t = n * 1000 / hz + 2 * random(); return t > held[0] && t < held[1] ? held[1] : t; };
    for (page = late(); Math.min(own, page) < 6000;) {
        if (own <= page) {
            clock = Math.max(clock, own);
            const f = callback;
            callback = null;
            f?.(clock);
            own = clock + 17.3;
        } else {
            clock = Math.max(clock, page);
            if (called && beats) painter({ do: 'strike', sent: page });
            while (n * 1000 / hz <= page) n += 1;
            page = late();
        }
    }
    if (cost) return [0, 1, 2, 3, 4, 5].map(k => paints.filter((t, i) => t >= k * 1000 && t < k * 1000 + 1000 && paints[i + 1] - t > cost + .1).length);
    const shown = [];
    for (let k = 120; k < 350; k += 1) shown.push(paints.filter(t => t > k * 1000 / 60 + 9 && t <= (k + 1) * 1000 / 60 + 9).length);
    return shown;
}
const pictures = (name, ok, shown) => { if (!ok) bad += 1; console.log(`${ok ? '✓' : '✗'} ${name}: ${shown.join('')}`); };
const tied = await safari({});
pictures('Safari, the page beats time: one new picture in every frame of the screen', tied.every(n => n === 1), tied);
const stuck = await safari({ held: [3000, 3400] });
pictures('Safari, the page is held up for 0.4 s: the motion goes on', stuck.filter(n => n !== 1).length < 9 && !/000/.test(stuck.join('')) && stuck.slice(-60).every(n => n === 1), stuck);
const saver = await safari({ hz: 30 });
// A fast screen: two beats of it may come within the time of one on an ordinary screen.
for (const hz of [120, 144, 165]) {
    const fast = await safari({ hz });
    const each = fast.reduce((sum, n) => sum + n) / fast.length * 60;
    pictures(`Safari at ${hz} Hz, a light scene: ${each.toFixed(0)} pictures a second`, Math.abs(each - hz) < hz / 20, fast);
}
pictures('Safari, the page gets 30 frames to save the battery: the painter keeps its 58', saver.filter(n => n === 1).length > 200, saver);

// A picture that takes as long as a beat leaves no time to show it when the beats follow one another: then the painter keeps its own frames.
for (const hz of [60, 75, 90, 120]) for (const cost of [5, 10, 12, 13, 14, 18, 24]) {
    const [with_, without] = [await safari({ hz, cost }), await safari({ hz, cost, beats: false })];
    const all = hz === 60 && cost < 14; // that is what an iPhone has
    pictures(`Safari, the page has ${hz} Hz, a picture takes ${cost} ms: ${all ? 'every frame shows one' : `in every second as many are shown as without the beats of the page (${without})`}`, with_.every((n, k) => n > (all ? 55 : without[k] - 9)), with_.map(n => `${n} `));
}

/**
 * Safari and a hand that goes 1 px a ms and tells of it rate times a second. Gives by how many px the last picture that was ready is behind the hand, in
 * every frame of the page.
 */
async function grip({ cost, rate }) {
    const node = { ...spin, lead: 'n', by: 9e3 };
    const [alarms, late] = [[], []];
    let pictures = [];
    let called = false;
    const painter = await hire(() => { const at = node.led ? node.led.at * 4000 : 0; clock += cost; pictures.push([clock, at]); }, { busy: () => { called = true; } }, 1, 0, node);
    const real = globalThis.setTimeout;
    globalThis.setTimeout = (work, ms, ...more) => alarms.push({ at: clock + ms + .5, work: () => work(...more) }); // never quite on time
    let [own, page, hand, n] = [17.3, 1000 / 60, 3, 1];
    while (page < 3000) {
        const alarm = alarms.sort((a, b) => a.at - b.at)[0];
        const at = Math.min(own, page, hand, alarm?.at ?? Infinity);
        clock = Math.max(clock, at);
        if (at === alarm?.at) alarms.shift().work();
        else if (at === hand) { painter({ do: 'lead', id: 1, to: { n: hand / 4000 }, time: .03, sent: hand }); hand += 1000 / rate; }
        else if (at === page) {
            const ready = pictures.filter(([end]) => end < page);
            if (page > 1000) late.push(page - ready.at(-1)[1]);
            pictures = pictures.slice(Math.max(0, ready.length - 1));
            if (called) painter({ do: 'strike', sent: page });
            page = (n += 1) * 1000 / 60;
        } else { const f = callback; callback = null; f?.(clock); own = clock + 17.3; }
    }
    globalThis.setTimeout = real;
    return late;
}
// The picture of a beat is seen at the next one, so whoever paints at once is a whole beat behind the hand, and the time of the events on top.
for (const cost of [1, 5, 9, 13]) for (const rate of [60, 125, 500]) {
    const late = await grip({ cost, rate });
    const [least, most] = [Math.min(...late), Math.max(...late)];
    const mean = late.reduce((sum, x) => sum + x) / late.length;
    // The longer a picture takes, the sooner it has to begin. Then the last of 60 events a second may be so old that the number does not go on for as long.
    const ok = mean < (cost > 5 && rate < 125 ? 24 : 15) && most - least < 4;
    if (!ok) bad += 1;
    console.log(`${ok ? '✓' : '✗'} Safari, a hand with ${rate} events a second, painting takes ${cost} ms: ${mean.toFixed(1)} ms behind it on the screen, from ${least.toFixed(1)} to ${most.toFixed(1)}`);
}

/**
 * When the painter steps down. gap(time, whether it has just painted) says after how many ms the next tick will come. page: a mock page answers a
 * doubt and a drop from full mode, like gauge() in motion.js: it silences the painters and watches whether the ticks are still rare. again: when it
 * asks for the second time.
 */
async function strain({ gap, page = true, slow = 0, dots = 1, cost = 3, gpu = 0, time = 14000, again = Infinity }) {
    const steps = [];
    let painted = false;
    let asked = 0; // how many ticks have passed since the question
    let paints = 0;
    const doubt = () => { asked ||= +page; };
    const painter = await hire(() => { painted = true; clock += cost; }, { doubt, report(to) { steps.push([Math.round(clock), to]); if (slow < 0) doubt(); } }, dots, gpu);
    if (slow >= 0) painter({ do: 'slow', to: slow });
    for (let at = 0; at < time;) {
        const pause = gap(at, painted);
        at += pause;
        clock = Math.max(clock, at);
        painted = false;
        if (at > again) [again, asked] = [Infinity, 4];
        if (asked) asked += 1;
        if (asked === 5) painter({ do: 'hush', on: true });
        if (asked > 5 && asked < 12 && (pause < 25 || asked === 11)) {
            painter({ do: 'hush', on: false });
            painter({ do: 'cap', to: pause < 25 ? 0 : pause });
            if (pause > 25) painter({ do: 'slow', to: slow });
            asked = 12;
        }
        const f = callback;
        callback = null;
        f?.(at);
        paints += painted && at > time - 1000;
    }
    return { steps, fps: paints };
}
const FAST = 1000 / 60;
const tell = (name, ok, { steps, fps }) => { if (!ok) bad += 1; console.log(`${ok ? '✓' : '✗'} ${name}: steps down ${steps.map(([t, to]) => `${(t / 1000).toFixed(1)} s to ${to}`).join(', ') || 'none'}, at the end ${fps} frames/s`); };
for (const dots of [1, 2]) for (const from of [0, 5000, 5150, 5300, 5450, 5600]) {
    const got = await strain({ dots, gap: t => (t < from ? FAST : 2 * FAST) });
    tell(`a limit of 30 frames from ${from} ms, density ${dots}: the level stays`, !got.steps.length && Math.abs(got.fps - 30) < 2, got);
}
for (const hz of [24, 28, 34]) { const got = await strain({ gap: () => 1000 / hz }); tell(`a ${hz} Hz screen: the level stays`, !got.steps.length && Math.abs(got.fps - hz) < 2, got); }
const heavy = await strain({ slow: -1, cost: 14, gap: t => (t < 5000 ? FAST : 2 * FAST) });
tell('a limit of 30 frames in full mode, painting takes 14 ms: one step down and straight back', heavy.steps.length === 1 && Math.abs(heavy.fps - 30) < 2, heavy);
// A real overload: a tick comes late only when someone was painting in the previous one. The question must not delay stepping down.
for (const [name, slow, cost, late, from] of [['compositing the page takes 33 ms', 0, 3, 2 * FAST, 5000], ['compositing the page takes 50 ms', 0, 3, 3 * FAST, 5000], ['painting takes 30 ms', -1, 30, 2 * FAST, 0]]) {
    const gap = (t, painted) => (painted && t >= from ? late : FAST);
    const [got, plain] = [await strain({ slow, cost, gap }), await strain({ slow, cost, gap, page: false })];
    tell(`${name}: steps down as fast as without asking`, got.steps.length > 1 && got.steps[0][0] < from + 4000 && got.steps.every(([t, to], i) => to === plain.steps[i][1] && t < plain.steps[i][0] + 120), got);
}
const after = await strain({ gap: (t, painted) => ((t > 5000 && t < 8000) || (painted && t > 9000) ? 2 * FAST : FAST) });
tell('the limit ended, and then came an overload: steps down', after.steps.length && after.steps[0][0] > 9000 && after.steps[0][0] < 11500, after);
// Without a single fast tick the painter cannot tell by itself that the limit is gone: the page has to ask from time to time.
const unseen = await strain({ again: 9000, gap: (t, painted) => (t < 5000 || painted ? 2 * FAST : FAST) });
tell('the limit ended, and the hardware cannot keep up straight away: steps down after asking again', unseen.steps.length && unseen.steps[0][0] > 9000 && unseen.steps[0][0] < 11500, unseen);
// Firefox with a card: painting takes a fraction of a millisecond, so only the card tells about being out of breath.
for (const [gpu, fps, down] of [[12, 60], [25, 40, true], [60, 16, true]]) {
    const got = await strain({ slow: -1, cost: .3, gpu, page: false, time: 3000, gap: () => FAST });
    tell(`the card needs ${gpu} ms per frame: ${fps} frames and nothing waits in the queue`, Math.abs(got.fps - fps) < 3, got);
    const later = await strain({ slow: -1, cost: .3, gpu, page: false, time: 5000, gap: () => FAST });
    tell(`the card needs ${gpu} ms per frame: ${down ? 'steps down' : 'the level stays'}`, !!later.steps.length === !!down, later);
}
const thrifty = await strain({ slow: -1, cost: .3, gpu: 12, gap: () => 2 * FAST });
tell('a limit of 30 frames and a card that keeps up: the level stays', !thrifty.steps.length, thrifty);
for (const [dots, to] of [[1, [2, 3]], [2, [1, 2]], [2.5, [-1, 1]]]) { // at 2.5 only the density first; here nobody sends a lighter scene, so the level follows soon
    const got = await strain({ slow: -1, dots, cost: 22, page: false, time: 8000, gap: (t, painted) => (painted ? 2 * FAST : FAST) });
    tell(`full mode, density ${dots}: steps down to ${to}`, `${got.steps.map(([, level]) => level)}` === `${to}`, got);
}
process.exit(bad ? 1 : 0);
