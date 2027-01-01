/*
 * The painter: composes frames from ready bitmaps. The same file works in a worker (normally) and in the main thread (as a fallback).
 * Import nothing here: import maps do not work in a worker, so motion.js sends the addresses of the other files.
 * The whole is described in motion.js and docs/guide.md.
 */

// ---------- motions ----------
// (parameters) => (t in seconds, direction of the gaze) => { x, y, turn (degrees), sx, sy, alpha, still }
// still: for how many seconds this pose is certain not to change; when the whole scene stands still, the painter sleeps. A motion that does not give
// it always goes on.
const wave = (t, every) => (1 - Math.cos(t / every * 2 * Math.PI)) / 2; // 0 → 1 → 0
const snap = (x) => x * x * (3 - 2 * x);
export const EASE = {
    linear: (x) => x, 'ease-in': (x) => x * x, 'ease-out': (x) => 1 - (1 - x) ** 2, ease: snap,
    back: (x) => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2, // overshoots by a tenth of the way and comes back
    bounce: (x) => { const [top, low] = x < 4 / 11 ? [0, 0] : x < 8 / 11 ? [6 / 11, .75] : x < 10 / 11 ? [9 / 11, .9375] : [21 / 22, .984375]; return 7.5625 * (x - top) ** 2 + low; },
    step: (x) => +(x >= 1), // stands still until the next keyframe
};
/**
 * The fields of a keyframe from data-keys and their values in the picture. To add a new field, add it here. far: the position on a path, written as
 * at in data-keys; form: the number of the shape that the author wrote as shape:#id, see morph.js.
 */
export const REST = { x: 0, y: 0, turn: 0, s: 1, sx: 1, sy: 1, alpha: 1, time: 0, far: 0, form: 0, draw: 100, wipe: 0 };
/**
 * Keyframes from data-keys: (progress 0..1) => pose. A curve given with a keyframe (ease) or with one of its values (own) applies to the segment that
 * starts there.
 */
const keyed = ({ keys }) => {
    const parts = keys.map((a, i) => {
        const b = keys[i + 1] || a;
        const from = { ...REST, ...a };
        const moves = Object.keys(REST).map(name => [name, (b[name] ?? REST[name]) - from[name], EASE[a.own?.[name] || a.ease]]).filter(([, by]) => by);
        // A segment in which nothing changes, or changes only at its end, is a standstill, and so is everything after the last keyframe.
        return { from, moves, span: b.at - a.at, idle: moves.every(([, , ease]) => ease === EASE.step) };
    });
    return (p) => {
        let i = keys.length - 1;
        while (i > 0 && keys[i].at > p) i -= 1;
        const { from, moves, span, idle } = parts[i];
        const q = { ...from, part: i, still: idle ? (keys[i + 1]?.at ?? 1) - p : 0 };
        const u = span > 0 ? Math.max(0, p - from.at) / span : 0;
        for (const [name, by, ease] of moves) q[name] += by * ease(u);
        q.sx *= q.s;
        q.sy *= q.s;
        return q;
    };
};
/** A path: (place 0..1, which way it flies) => where the element is and how it tilts there. */
export const lane = ({ points, turn }) => (p, way = 1) => {
    const n = points.length / 2 - 1;
    const i = Math.max(0, Math.min(n - 1, Math.floor(p * n)));
    const f = p * n - i;
    const [x, y, u, v] = points.slice(i * 2, i * 2 + 4);
    return { x: x + (u - x) * f, y: y + (v - y) * f, turn: turn ? Math.atan2((v - y) * way, (u - x) * way) * 180 / Math.PI : 0 };
};
/** The phase of a continuous motion: 0..1. lead: a number, which is a phase already, see paint(). */
const phase = (t, { every, lead }) => (lead ? t : ((t / every) % 1 + 1) % 1);

export const MOVES = {
    float: ({ by = 14, every }) => (t) => ({ y: -by * wave(t, every) }),
    sway: (n) => (t) => ({ turn: (n.by ?? 4) * (n.force ?? 1) * Math.sin(t / n.every * 2 * Math.PI) }),
    spin: ({ by = 360, every, lead }) => (t) => ({ turn: by * (lead ? t : (t / every) % 1) }),
    pulse: ({ by = .12, every }) => (t) => { const s = 1 + by * wave(t, every); return { sx: s, sy: s }; },
    glow: ({ by = .65, every }) => (t) => ({ alpha: 1 - by * wave(t, every) }),
    /**
     * Blinks like a person: always 230 ms, closing the eye faster than it opens (Trutoiu et al. 2011), once in every period, but each time at a
     * different moment of it, and sometimes twice in a row. The moment follows from the number of the period and the seed, that is, the author's
     * delay: eyes with the same every and delay blink together, and so do the children of data-each, only each later by its own step.
     */
    blink: ({ by = .9, every, delay = 0, seed = delay }) => {
        const long = Math.min(.23, .6 * every);
        const start = (k) => every * k + .7 * (every - long) * hash(k, seed + 1);
        return (t) => {
            const k = Math.floor(t / every);
            let p = (t - start(k)) / long;
            if (p >= 1 && every > 2 && hash(k, seed + 3) < .12) p -= 1.35; // the second one right after the first
            if (p < 0) return { still: -p * long };
            if (p >= 1) return { still: start(k + 1) - t };
            return { sy: 1 - by * (p < .33 ? snap(p / .33) : p < .43 ? 1 : ((1 - p) / .57) ** 2) };
        };
    },
    // Without angle the element is drawn at the centre of the orbit; with angle (in degrees) it is already on the orbit and starts its flight from
    // that point.
    orbit: ({ rx = 80, ry = 24, fade = 0, angle, every }) => {
        const from = (angle || 0) * Math.PI / 180;
        const [x0, y0] = angle === undefined ? [0, 0] : [rx * Math.cos(from), ry * Math.sin(from)];
        return (t) => {
            const a = from + t / every * 2 * Math.PI;
            const depth = Math.sin(a);
            const s = 1 + .16 * depth;
            return { x: rx * Math.cos(a) - x0, y: ry * depth - y0, sx: s, sy: s, alpha: 1 - fade * (1 - depth) / 2, back: depth < 0 };
        };
    },
    path: (n) => {
        const { points, turn, idle = 0, every, keys } = n;
        const at = lane(n);
        if (keys) { // the author's timetable of the flight: where it is and when, and all the rest of the pose
            const plan = keyed({ keys });
            const ways = [];
            keys.forEach((a, i) => { ways.push(Math.sign((keys[i + 1] || a).far - a.far) || ways.at(-1) || 1); }); // on the way back it flies nose first towards the start of the path
            return (t) => {
                const p = plan(phase(t, n));
                const { x, y, turn: lean } = at(p.far, ways[p.part]);
                return { ...p, x: p.x + x, y: p.y + y, turn: p.turn + lean, still: p.still * every };
            };
        }
        // On an open route the object fades out at the end and appears at the beginning instead of jumping.
        const open = Math.hypot(points[0] - points.at(-2), points[1] - points.at(-1)) > 1;
        return (t) => {
            const u = phase(t, n);
            const p = u / (1 - idle);
            if (p >= 1) return { alpha: 0, still: (1 - u) * every }; // a pause until the next flight
            return { ...at(p), alpha: open ? Math.min(1, p / .06, (1 - p) / .06) : 1 };
        };
    },
    follow: ({ by = 8, turn = 0 }) => (_, look) => ({ x: look.x * by, y: look.y * by * .7, turn: look.x * turn, still: look.still }),
    keys: (n) => { const at = keyed(n); return (t) => { const p = at(phase(t, n)); p.still *= n.every; return p; }; },
    // Successive frames of a drawing: of the group's children (parts) the one whose time it is shows.
    frames: (n) => (t) => { const { every, part = 0, parts = 1 } = n; const u = phase(t, n) * parts; return { alpha: +(Math.min(parts - 1, Math.floor(u)) === part), still: (1 - u % 1) * every / parts }; },
    // These two get a progress of 0..1 instead of time: cue starts on a play() signal, scroll follows the scrolling of the page.
    cue: keyed,
    scroll: (n) => { const at = keyed(n); return (to, look) => { const p = at(to); p.still = look.still; return p; }; },
};
export const PERIOD = { __proto__: null, wave: 5, aurora: 6, fog: 6, mesh: 12, water: 5, globe: 40, swarm: 7, fluid: 6, relief: 9, snowflake: 16, float: 6, sway: 6, spin: 20, pulse: 2.6, glow: 3, blink: 5.4, orbit: 9, path: 14, follow: 1, particles: 6, burst: 1, cue: .6, frames: 1 };

export const hash = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
/**
 * A gust (data-gust on the SVG): how many times stronger than usual something sways right now. It goes from left to right, and successive gusts
 * differ in strength and spacing. n.gust: every how many seconds, n.far: the horizontal position, 0..1.
 */
export const GUST = 2.6; // the strongest possible
export const blow = ({ gust, far }, t) => {
    if (!gust) return 1;
    const k = Math.floor(t / gust);
    const q = (t - (k + .2 * hash(k, 13)) * gust - Math.min(2, .2 * gust) * far) / Math.min(5, .6 * gust); // 0..1: the course of the gust at this place
    return 1 + (GUST - 1) * (.6 + .4 * hash(k, 14)) * snap(Math.max(0, Math.min(1, q * 4, (1 - q) / .75)));
};
/** The position of the i-th speck: it follows directly from the time, so there is no state to remember and nothing to randomise in a frame. */
export const particle = ({ kind, by = 160, spread = 240, angle = 0, every, from = 0, count, at = 0, turn = 0, fall = 0, sway }, i, t) => {
    if (kind === 'burst') { // a one-off burst: every spark has its own direction, range and lifetime
        const p = at / (.55 + .45 * hash(i, 3));
        if (!at || p >= 1) return { x: 0, y: 0, s: 1, alpha: 0 };
        const a = (i + hash(i, 5) * .7) / count * 2 * Math.PI;
        const r = from + by * (.5 + .5 * hash(i, 4)) * EASE['ease-out'](p);
        return { x: r * Math.cos(a), y: r * Math.sin(a), s: 1, long: 1 + 3 * p, turn: a * 180 / Math.PI, alpha: Math.min(1, p / .2, (1 - p) / .6) };
    }
    const life = t / (every * (.7 + .6 * hash(i, 1))) + hash(i, 2);
    const p = life - Math.floor(life);
    const k = Math.floor(life) % 997 + 3;
    const side = (hash(i, k) - .5) * spread + (sway === undefined ? Math.sin(life * 5 + i) * spread * .03 : Math.sin(p * 14 + i) * sway);
    const r = angle * Math.PI / 180;
    const go = by * p * (1 - fall * (1 - p)); // fall 1: starts from rest and accelerates like a stone
    return {
        x: side * Math.cos(r) + go * Math.sin(r),
        y: side * Math.sin(r) - go * Math.cos(r),
        turn: turn && 360 * hash(i, k + 2) + turn * p * (hash(i, k + 3) < .5 ? -1 : 1),
        s: .45 + .05 * Math.floor(12 * hash(i, k + 1)), // one of twelve sizes: each is drawn once
        alpha: fall ? Math.min(1, p / .15, (1 - p) / .15) : Math.sin(Math.PI * p), // a falling one hardly moves at first, and it should already be visible
    };
};

// ---------- matrices [a b c d e f] ----------
export const mul = (m, n) => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export const invert = ([a, b, c, d, e, f]) => {
    const k = 1 / (a * d - b * c);
    return [d * k, -b * k, -c * k, a * k, (c * f - d * e) * k, (b * e - a * f) * k];
};
export const pose = ({ x = 0, y = 0, turn = 0, sx = 1, sy = 1 }, [ox, oy]) => {
    const r = turn * Math.PI / 180;
    const cos = Math.cos(r), sin = Math.sin(r);
    const m = [cos * sx, sin * sx, -sin * sy, cos * sy, 0, 0];
    m[4] = ox + x - (m[0] * ox + m[2] * oy);
    m[5] = oy + y - (m[1] * ox + m[3] * oy);
    return m;
};
/** Whether no corner of the piece moved by more than slack pixels between positions a and b. */
const near = (p, a, b, slack) => {
    const x1 = p.x + p.w, y1 = p.y + p.h;
    for (let k = 0; k < 2; k += 1) {
        const dx = a[k] - b[k], dy = a[k + 2] - b[k + 2], d = a[k + 4] - b[k + 4];
        if (Math.max(Math.abs(dx * p.x + dy * p.y + d), Math.abs(dx * x1 + dy * p.y + d), Math.abs(dx * p.x + dy * y1 + d), Math.abs(dx * x1 + dy * y1 + d)) > slack) return false;
    }
    return true;
};
/**
 * Which bitmap to paint the piece with in pose m. A plain shift is pasted pixel for pixel from the first, and everything rotated or scaled from the
 * second, twice as dense (fine). Also when scaled down a lot, although there the first is closer to a plain SVG: swapping them mid-motion is a
 * visible jump in sharpness of a quarter.
 */
const bitmap = (p, m, view) => (p.fine && [m[0] - view[0], m[1], m[2], m[3] - view[3]].some(v => Math.abs(v) >= 1e-5) ? p.fine : p);
/** The matrix of a motion in the coordinates of the whole picture, without the parent's motion. */
export const local = (node, p) => mul(mul(node.rest, pose(p, node.origin)), node.back);

// ---------- waves ----------
/** Whether the wave swings vertically (whole columns) or horizontally (whole rows). */
export const upright = ({ pin, axis }) => pin === 'left' || pin === 'right' || (pin === 'none' && axis === 'y');
/** The furthest swing of the wave, in units of the picture. */
export const crest = ({ by = 8, gust }) => Math.abs(by) * (gust ? GUST : 1);
/**
 * The place at on the wave (in the coordinates of the picture): the delay, the largest swing in units of the picture and the strength of the shade.
 * Does not depend on time.
 */
export const knot = (n, at) => {
    const side = upright(n);
    const [from, span] = side ? [n.box[0], n.box[2]] : [n.box[1], n.box[3]];
    let u = Math.max(0, Math.min(1, (at - from) / span || 0));
    if (n.pin === 'right' || n.pin === 'bottom') u = 1 - u;
    const free = n.pin === 'none';
    return [2 * Math.PI * (n.waves ?? 1) * u, (n.by ?? 8) / 1.35 * (free ? 1 : side ? u ** .8 : u ** 1.6), side ? 256 * (n.shade ?? .2734375) * (free ? 1 : Math.min(1, u * 3)) : 0];
};
/** The swing at this place when the wave is at moment o (radians). */
export const swell = ([turn, grow], o) => grow * (Math.sin(o - turn) + .35 * Math.sin((o - turn) * 1.7 + 1.3));
/** The light on a fold, 256 = full. */
export const crease = ([turn, , dark], o) => Math.max(0, 256 - dark * (.5 + .5 * Math.cos(o - turn + .6)));
/** An element with its own motion inside a wave does not bend: it rides the wave rigidly and tilts the way the wave does at the element's pivot. */
function riding({ rest: m, origin: [x, y] }, w) {
    const spot = [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    const k = upright(w) ? 0 : 1;
    const from = w.box[k], to = from + w.box[k + 2];
    const at = Math.max(from, Math.min(to, spot[k]));
    const phase = 2 * Math.PI * w.now / w.every;
    const v = u => w.force * swell(knot(w, u), phase);
    const [a, b] = [Math.max(from, at - (to - from) / 100), Math.min(to, at + (to - from) / 100)];
    const tilt = Math.atan((v(b) - v(a)) / (b - a) || 0) * 180 / Math.PI;
    return pose(k ? { x: v(at), turn: -tilt } : { y: v(at), turn: tilt }, spot);
}

// ---------- painting the scene ----------
/**
 * Waving on a plain canvas: the bitmap is bent on a separate canvas, strip by strip, and only then turned as a whole, so there are no seams between
 * the strips. A strip has a slanted edge, because the pixel painter computes it the same way: as a straight line between the same points.
 */
function ripple({ view }, p, n) {
    const side = upright(n);
    const [total, per] = side ? [p.sw, view[3]] : [p.sh, view[0]];
    const pad = Math.ceil(crest(n) * per) + 1;
    const [w, h] = side ? [p.sw, p.sh + 2 * pad] : [p.sw + 2 * pad, p.sh];
    const g = p.bent ||= sketch(w, h);
    const hop = Math.max(1, Math.floor(total / (64 * Math.max(1, n.waves ?? 1))));
    p.knots ||= Array.from({ length: Math.ceil(total / hop) + 1 }, (_, i) => knot(n, side ? p.x + Math.min(total, i * hop) / total * p.w : p.y + Math.min(total, i * hop) / total * p.h));
    const o = 2 * Math.PI * n.now / n.every;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    const lamp = side && n.shade !== 0 && g.createLinearGradient(0, 0, total, 0);
    for (let i = 0, k = 0; i < total; i += hop, k += 1) {
        const size = Math.min(hop, total - i);
        const v = swell(p.knots[k], o) * per * n.force;
        const lean = (swell(p.knots[k + 1], o) * per * n.force - v) / size;
        if (side) g.setTransform(1, lean, 0, 1, 0, v - lean * i + pad); else g.setTransform(1, 0, lean, 1, v - lean * i + pad, 0);
        if (side) g.drawImage(p.art, i, 0, size, p.sh, i, 0, size, p.sh); else g.drawImage(p.art, 0, i, p.sw, size, 0, i, p.sw, size);
        if (lamp) lamp.addColorStop(i / total, `rgba(0,0,0,${1 - crease(p.knots[k], o) / 256})`);
    }
    if (lamp) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = lamp;
        g.globalCompositeOperation = 'source-atop';
        g.fillRect(0, 0, w, h);
        g.globalCompositeOperation = 'source-over';
    }
    return [g.canvas, 0, 0, w, h, p.x - (side ? 0 : pad / view[0]), p.y - (side ? pad / view[3] : 0), w / view[0], h / view[3]];
}
const SOFT = ['x', 'y', 'turn', 'sx', 'sy', 'alpha'];
/**
 * A motion on a cue: moves the progress on and returns the pose. Time gained on the way (time) stays with the group for good, so nothing jumps back.
 * was: the pose from before a repeated signal. The motion starts again, and the element reaches it from that pose over 0.12 s; its shape does so in
 * morph.js. k: how much of the old pose is still there.
 */
function advance(n, dt) {
    const { run } = n;
    if (run) {
        run.wait -= dt;
        if (run.wait < 0) {
            // Called back on the way, it first loses the speed it has: in .06 s from one direction to the other.
            const was = run.pace;
            run.pace = Math.max(-1, Math.min(1, was + run.way * dt / .03));
            n.at = Math.max(0, Math.min(1, n.at + (was + run.pace) / 2 * Math.min(dt, -run.wait) / Math.abs(n.every)));
            if (n.at === (run.way > 0 ? 1 : 0)) {
                n.run = null;
                if (n.keys && run.way > 0) n.banked = (n.banked || 0) + n.move(1).time;
            }
        }
    }
    const p = n.kind === 'burst' ? {} : n.move(n.at);
    if (n.was) {
        n.was.left -= dt / .12;
        if (n.was.left > 0) {
            p.was = n.was;
            n.was.k = snap(n.was.left);
            for (const name of SOFT) p[name] += (n.was[name] - p[name]) * n.was.k;
        } else n.was = null;
    }
    return { ...p, time: n.run?.way > 0 ? p.time : 0, still: n.run || n.was ? 0 : Infinity };
}
/**
 * A number set by the page (data-lead) goes to its target like a spring that does not swing: q.time seconds to 99% of the way, 0 = at once. When the
 * target changes on the way, it goes on with the speed it has, so nothing jerks. It is counted from the formula and not step by step, so it is the
 * same motion at 20 and at 144 frames. lead() in motion.js lets no other times through than 0 and those from a thousandth of a second to an hour.
 * Asked on the way to be slower, or to stop sooner, it may have more speed than the spring can lose before the end. That is why there are two rates,
 * the solution of x'' + (w + brake)·x' + w·brake·x = 0: the way is covered at the rate w of the new time, and the speed is lost at the rate it was
 * gained with, or at the one with which it just stops at a target that lies ahead. Then the speed never exceeds brake times the distance to the
 * furthest target there has been, so the number cannot pass it, nor one that it is heading for. From the first frame in which w alone is enough, both
 * rates are the same again.
 * A hand (a time below .05 s) sets a new target every few ms, in a beat that is not the one of the screen. So there the target does not stand between
 * two events, but moves on as fast as the hand: to where it will be when the picture is seen, see steer. That is a guess, and a hand that stops dead has
 * been overtaken by it, so it goes no further beyond the last event than to where the next one is due, 8 to 17 ms. Less would make one picture stand and
 * the next one jump whenever an event comes just after the picture and not just before it. Without news it comes back, after 25 to 43 ms, to that event.
 * aim: the target of the last frame; hand: the speed; gap: seconds between two events; age: seconds since the last one.
 */
const spring = (q, dt) => {
    const w = 6.6 / q.time;
    const reach = Math.min(.017, Math.max(.008, q.gap));
    const held = q.hand && q.age < 2 * reach + .009;
    const goal = held ? q.to + q.hand * Math.min(reach, q.age, 2 * reach + .009 - q.age) : q.to;
    const drift = (goal - q.aim) / dt;
    const { far } = q; // how much is left, kept beside the place, because in a huge number the last steps would be lost in rounding
    const speed = q.speed - drift; // as the target sees it
    if (!(held || Math.abs(far) + Math.abs(speed / w) > 1e-4)) { land(q); return; }
    const lean = speed + w * far; // of the same sign as the speed: away from the target, or so fast that it would run past it
    const brake = lean * speed > 0 ? Math.max(w, q.brake, far && -speed / far) : w;
    if (!drift && speed * far > 0) { // where it turns round inside this frame, the second rate ends: counted apart, or a long frame would brake for longer
        const turn = Math.log(brake * lean / (w * (brake * far + speed))) / (brake - w); // 0 / 0: one rate
        if (turn < dt) { spring(Object.assign(q, { far: (far + speed / brake) * Math.exp(-w * turn), speed: 0 }), dt - turn); return; }
    }
    const less = (w - brake) * dt;
    const fade = Math.exp(-w * dt);
    const left = (far + lean * dt * (Math.expm1(less) / less || 1)) * fade; // here too
    Object.assign(q, { aim: goal, at: goal + left, far: left, speed: drift + lean * fade * Math.exp(less) - w * left, brake });
};
/** Straight to the target, to rest there. */
const land = q => Object.assign(q, { at: q.to, aim: q.to, far: 0, speed: 0, time: 0, brake: 0, age: Infinity });
/** The gaze and the scrolling chase their target; over the last fraction of the way, which cannot be seen anyway, they stop. */
const chase = (from, to, k) => (Math.abs(to - from) < 1e-4 ? to : from + (to - from) * k);

function paint(scene, dt = 0, exact = false, half = false) {
    const { screen, look, data: { nodes, pieces, h, engine } } = scene;
    const t = scene.time;
    const ease = 1 - .92 ** (dt * 60); // when time stands still, so do the gaze and the scrolling
    look.x = chase(look.x, look.tx, ease);
    look.y = chase(look.y, look.ty, ease);
    scene.scroll = chase(scene.scroll, scene.scrolled, ease);
    look.still = look.x === look.tx && look.y === look.ty && scene.scroll === scene.scrolled ? Infinity : 0;
    const step = dt && Math.max(dt, scene.head); // of what a command has started, see hurry
    scene.head = 0;
    if (step) for (const q of scene.heard) { q.age += dt; spring(q, step); }
    for (const n of nodes) {
        const { led } = n;
        const up = nodes[n.parent];
        n.moved = !dt || scene.stirred || t >= n.until;
        if (!n.moved) continue; // neither this motion nor anything above it stirred: the previous pose stays
        n.now = n.delay + (led ? led.at : t + (up?.gain || 0));
        if (led) n.now = n.ends ? Math.max(0, Math.min(1, n.now)) : (n.now - Math.floor(n.now)) % 1; // the last one for -1e-20
        n.force = blow(n, t);
        let p = {};
        if (n.when) p = { alpha: n.when.includes(scene.state) ? 1 : 0, still: Infinity };
        else if (n.cue) p = advance(n, step);
        else if (n.move) p = n.move(n.kind === 'scroll' ? scene.scroll : n.now, look, scene.scroll);
        n.gain = (up?.gain || 0) + (n.banked || 0) + (p.time || 0);
        const m = n.ride >= 0 ? mul(riding(n, nodes[n.ride]), local(n, p)) : local(n, p);
        n.matrix = up ? mul(up.matrix, m) : m;
        // The back curve goes above 1, and glow with a large by goes below 0.
        n.alpha = Math.max(0, Math.min(1, p.alpha ?? 1)) * (up ? up.alpha : 1);
        n.hidden = !!p.back;
        n.pose = p;
        // Until when nothing is certain to change here. In an invisible group the motion cannot be seen, but a signal has to run to its end, and a
        // number to its target. Whoever watches the cursor does not sleep until the gaze has caught up with it. The pose may belong to the page (its
        // own motion), so nothing is written into it.
        n.until = Math.min(up ? up.until : Infinity, up?.alpha === 0 && !n.run && !n.was && !led?.time ? Infinity : t + (look.still || !(n.move?.length > 1) ? (led ? (led.time ? 0 : Infinity) : p.still || 0) : 0));
    }
    scene.stirred = false;
    // An effect in a hidden group stops being computed once it has had time to vanish from the image: the glow of a swarm and a fluid are a few
    // frames behind the rest.
    let until = look.still;
    for (const p of pieces) {
        if (p.fx) {
            p.faded = nodes[p.node]?.alpha === 0 ? (p.faded || 0) + 1 : 0;
            p.gone = p.faded > 12;
        }
        if (look.still) until = Math.min(until, p.fx && !p.gone && !p.idle ? 0 : nodes[p.node]?.until ?? Infinity);
    }
    scene.until = until; // the last frame before the scene falls asleep computes every effect
    if (screen) screen.fresh = rolling;
    if (engine) engine.paint(scene.rest ? null : screen, t, dt, { exact, half: half && until <= t, from: scene.band[0] * h, to: scene.band[1] * h });
    else paste(scene, exact);
}

/**
 * A window on a plain canvas. The group is painted on a copy of what lies under it, and then whatever is seen through the window replaces the image
 * below: this gives under + (group - under)·opacity, as in the pixel painter. on: the canvas the window lies on, and its top left corner.
 */
const enter = (w, on, { view, w: wide, h: high }) => {
    const [x, y] = w.sw ? [Math.round(w.x * view[0] + view[4]), Math.round(w.y * view[3] + view[5])] : [0, 0];
    const g = w.desk ||= sketch(w.sw || wide, w.sh || high);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'copy';
    g.drawImage(on.g.canvas, on.x - x, on.y - y);
    return { g, x, y, w };
};
const leave = ({ g, x, y, w }, on) => {
    const { width, height } = g.canvas;
    const to = on.g;
    for (const c of [g, to]) { c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; }
    if (w.sw) { g.globalCompositeOperation = 'destination-in'; g.drawImage(w.art, 0, 0); }
    to.globalAlpha = w.alpha;
    to.globalCompositeOperation = 'destination-out';
    if (w.sw) to.drawImage(w.art, x - on.x, y - on.y); else to.fillRect(0, 0, width, height);
    to.globalCompositeOperation = 'lighter';
    to.drawImage(g.canvas, x - on.x, y - on.y);
};

/**
 * The page is moving in a Firefox without a card. A canvas has five buffers there, and one is taken by each of our frames and by each compositing of
 * the page. They come back only when the browser shows the image, so when it cannot keep up they run out, and Firefox holds up the whole page until
 * it has composited the overdue frames: while scrolling, 50–130 ms, several times a second. That is why every frame is then painted on new ones: the
 * old ones stay taken for as long as needed, and nobody waits for anybody. Only a change of size gives new ones, and it makes the main thread
 * composite the page again (about 2 ms). In motion it does that anyway, and on a page that stands still, where it would be a constant cost, the
 * buffers do not run out.
 */
let rolling = false;

/** The fallback without the pixel painter: the whole image anew on a plain canvas, but only when something has stirred enough to be seen. */
function paste(scene, exact) {
    if (scene.rest) return; // there is a thumbnail on the canvas
    const { ctx, time, data: { nodes, pieces, view, w, h, dots } } = scene;
    const list = [];
    const loose = scene.until > time ? 0 : 1; // in motion we wait for a tenth of a pixel, but the pose in which the scene stops is exact
    let drawn = false; // more of a line has been drawn, or a shape has changed
    const add = (p) => {
        const n = nodes[p.node];
        let m = n ? mul(view, n.matrix) : view;
        if (p.frame) m = mul(m, p.frame);
        const alpha = n ? n.alpha : 1;
        if (alpha <= .003) return; // what cannot be seen does not change its bitmap either
        for (const [x, y] of p.veil?.show(nodes[p.veil.node].pose, exact || !loose) || []) { if (p.image) p.page.putImageData(p.image, 0, 0, x, y, 16, 16); drawn = true; }
        if (n?.kind !== 'particles' && n?.kind !== 'burst') { list.push({ p, m, alpha }); return; }
        for (let i = 0; i < n.count; i += 1) {
            const q = particle(n, i, n.now);
            if (alpha * q.alpha > .003) list.push({ p, m: mul(m, pose({ x: q.x, y: q.y, turn: q.turn, sx: q.s * (q.long || 1), sy: q.s }, [p.x + p.w / 2, p.y + p.h / 2])), alpha: alpha * q.alpha });
        }
    };
    pieces.forEach((p, i) => {
        // Objects on the far half of their orbit go under their planet.
        for (const q of scene.passing) if (q.anchor === i && nodes[q.flip].hidden) add(q);
        if (!(p.flip >= 0 && nodes[p.flip].hidden)) add(p);
    });
    const old = scene.pasted;
    const same = ({ p, m, alpha }, i) => p === old[i].p && !(p.wave >= 0) && Math.abs(alpha - old[i].alpha) <= .008 * loose && near(p, m, old[i].m, .1 * loose * Math.max(1, dots));
    if (!exact && !drawn && old?.length === list.length && list.every(same)) return;
    scene.pasted = list;
    if (scene.glue) { scene.glue.put(list, scene.data); return; }
    if (rolling) { scene.canvas.width = 1; scene.canvas.width = w; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, h);
    const open = [{ g: ctx, x: 0, y: 0 }]; // the canvases of open windows, with the image at the bottom
    const look = (glass) => {
        let n = 0;
        while (glass[n] && open[n + 1]?.w === glass[n]) n += 1;
        while (open.length > n + 1) leave(open.pop(), open.at(-1));
        for (; n < glass.length; n += 1) open.push(enter(glass[n], open.at(-1), scene.data));
    };
    for (const { p, m, alpha } of list) {
        // On its way behind a planet a moon may have to go in the middle of a group that it does not belong to. It is painted on the group and on
        // what lies under it: this is the same as under the whole group, and the group stays one whole.
        const own = p.glass || [];
        const from = nodes[p.flip]?.hidden && own.at(-1) === open[own.length]?.w ? own.length : -1;
        if (from < 0) look(own);
        const art = p.wave >= 0 ? ripple(scene.data, p, nodes[p.wave]) : [bitmap(p, m, view).art, p.x, p.y, p.w, p.h];
        for (const { g, x, y } of open.slice(from)) {
            g.globalAlpha = alpha;
            g.globalCompositeOperation = p.blend === 'plus-lighter' ? 'lighter' : p.blend || 'source-over';
            g.setTransform(m[0], m[1], m[2], m[3], m[4] - x, m[5] - y);
            g.drawImage(...art);
        }
    }
    look([]);
}

/**
 * Firefox paints a 2D canvas in a worker on the CPU, even when it has a card: on a dense screen 15–22 ms per frame. Here the card pastes the same
 * pieces as in paste(), each as two triangles with a part of the atlas. Windows, waves, drawn lines and the other blend modes stay on the plain
 * canvas. null: the browser gives no WebGL.
 */
function createGlue(canvas, lost) {
    const gl = canvas.getContext('webgl2', { antialias: false, depth: false, failIfMajorPerformanceCaveat: true });
    if (!gl) return null;
    canvas.addEventListener('webglcontextlost', () => lost('the card took the WebGL context away', true));
    const program = gl.createProgram();
    for (const [type, code] of [
        [gl.VERTEX_SHADER, 'layout(location = 0) in vec3 to; layout(location = 1) in vec2 from; out vec3 v; void main() { v = vec3(from, to.z); gl_Position = vec4(to.xy, 0, 1); }'],
        [gl.FRAGMENT_SHADER, 'uniform sampler2D sheet; in vec3 v; out vec4 color; void main() { color = texture(sheet, v.xy) * v.z; }'],
    ]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, `#version 300 es\nprecision highp float;\n${code}`);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    for (const [i, size, at] of [[0, 3, 0], [1, 2, 12]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, 20, at); }
    gl.enable(gl.BLEND);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    let texture = null;
    let [wide, high] = [1, 1];
    const waiting = []; // frames the card has not finished yet
    const free = () => gl.deleteTexture(texture);
    return {
        free,
        /** The card is two frames behind: another one would only lengthen a queue in which the whole page is waiting too. */
        late() {
            while (waiting.length && gl.getSyncParameter(waiting[0], gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(waiting.shift());
            return waiting.length > 1;
        },
        /** The atlas goes to the card, and the bitmap gives its memory back at once. */
        load(sheet) {
            free();
            [wide, high] = [sheet.width, sheet.height];
            if (Math.max(wide, high) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) lost('the atlas does not fit into the card\'s texture', 'memory');
            gl.bindTexture(gl.TEXTURE_2D, texture = gl.createTexture());
            for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
            sheet.close();
            return { width: wide, height: high };
        },
        /** list: as in paste(); w, h: the size of the scene. A smaller canvas gets the whole image scaled down. */
        put(list, { w, h, view }) {
            const spots = new Float32Array(list.length * 30);
            let at = 0;
            for (const { p, m, alpha } of list) {
                const { sx, sy, sw, sh } = bitmap(p, m, view);
                for (const [u, v] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) {
                    const [x, y] = [p.x + u * p.w, p.y + v * p.h];
                    for (const value of [(m[0] * x + m[2] * y + m[4]) / w * 2 - 1, 1 - (m[1] * x + m[3] * y + m[5]) / h * 2, alpha, (sx + u * sw) / wide, (sy + v * sh) / high]) spots[at++] = value;
                }
            }
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.bufferData(gl.ARRAY_BUFFER, spots, gl.STREAM_DRAW);
            for (let from = 0, to = 0; to < list.length; from = to) { // all pieces that blend the same way at once
                const { blend } = list[from].p;
                while (to < list.length && list[to].p.blend === blend) to += 1;
                gl.blendFunc(gl.ONE, blend === 'plus-lighter' ? gl.ONE : blend === 'screen' ? gl.ONE_MINUS_SRC_COLOR : gl.ONE_MINUS_SRC_ALPHA);
                gl.drawArrays(gl.TRIANGLES, from * 6, (to - from) * 6);
            }
            const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
            if (done) waiting.push(done); // null: the context has just been lost
            gl.flush();
        },
    };
}

// ---------- bitmaps from the main thread ----------
const sketch = (width, height, options) => (globalThis.OffscreenCanvas ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height })).getContext('2d', options);
/** Bitmaps from the main thread, one on top of another. All at once: with strips the browser copies the source again for each. */
function stack(layers) {
    const g = sketch(layers[0].width, layers[0].height, { willReadFrequently: true });
    for (const l of layers) { g.drawImage(l, 0, 0); l.close(); }
    g.getImageData(0, 0, 1, 1); // WebKit waits for the drawing to finish only within the same frame, and we read the sprites later: without this they were sometimes empty
    return g;
}
/**
 * A plain canvas keeps the bitmap of every piece and window by itself, because much of the common one is empty room between them, and whatever is
 * drawn bit by bit or changes its shape has a canvas of its own. Returns how much they take, and what lets go of them all. Cut out by the browser,
 * because Safari pastes a bitmap that was painted here half as fast.
 */
async function carve({ sheet, pieces, panes = [] }) {
    const all = [...pieces, ...pieces.map(p => p.fine), ...panes].filter(o => o?.sw && !o.art);
    await Promise.all(all.map(async (o) => { o.art = await createImageBitmap(sheet, o.sx, o.sy, o.sw, o.sh); }));
    sheet?.close();
    return { width: all.reduce((sum, { sw, sh }) => sum + sw * sh, 0), height: 1, close: () => { for (const { art } of all) art.close(); } };
}
/** Raw pixels { data, width, height }. The canvas gives its memory back at once, without waiting for the browser to clean up. */
const read = (g) => { const px = g.getImageData(0, 0, g.canvas.width, g.canvas.height); g.canvas.width = 0; return px; };
/**
 * A PNG for an <img>. In a worker, because in the main thread of Chrome toBlob waits with the packing until the page is idle: at the start for as
 * long as a second.
 */
async function pack({ canvas }) {
    const file = await (canvas.convertToBlob ? canvas.convertToBlob() : new Promise((done) => { canvas.toBlob(done); }));
    canvas.width = 0;
    return file;
}
/**
 * Whether the background covers the whole frame. Rounding sometimes leaves the last row and column translucent, so we close them: a pixel at least
 * half covered keeps its colour, and a weaker one takes it from its neighbour. We leave opaque ones alone, because they are often a border or a line
 * right at the edge.
 */
function solid({ data, width: w, height: h }) {
    if (w < 3 || h < 3) return false;
    const px = new Uint32Array(data.buffer);
    for (let y = 0; y < h - 1; y += 1) for (let i = y * w, end = i + w - 1; i < end; i += 1) if (px[i] < 0xff000000) return false;
    const close = (i, near) => { if (px[i] < 0xff000000) px[i] = px[i] >>> 31 ? px[i] | 0xff000000 : px[near]; };
    for (let y = 0; y < h; y += 1) close(y * w + w - 1, y * w + w - 2);
    for (let x = 0; x < w; x += 1) close((h - 1) * w + x, (h - 2) * w + x);
    return true;
}
/** A cut-out of the pixels. */
function trim({ data, width, height }, { x, y, w, h }) {
    if (w === width && h === height) return { data, width, height };
    const out = new Uint8ClampedArray(w * h * 4);
    for (let r = 0; r < h; r += 1) { const from = ((y + r) * width + x) * 4; out.set(data.subarray(from, from + w * 4), r * w * 4); }
    data.buffer.transfer?.(0);
    return { data: out, width: w, height: h };
}

// ---------- the clock ----------
// The levels of relief. Smoothness first: a dense screen goes down to normal density (four times fewer pixels), then only the effects are computed
// every other frame, while the sprites still glide at 60. Only at the end does the whole scene lose frames.
// 0 = no card, 1 = normal density, 2 = effects every other frame, 3 = 30 frames, 4 = 20, 5 = stands still.
const STEPS = [60, 60, 60, 30, 20];
// This many frames per second have to come out at levels from -1 to 4. When painting takes 17–22 ms, Chrome gives exactly 45 frames, alternately
// after 17 and 33 ms: the threshold has to lie clearly beside that, or chance would decide about stepping down, and 30 even frames look better than
// 45 uneven ones.
const LEAST = [47, 47, 47, 47, 25, 14];
// A gap between ticks in ms, longer than on an ordinary screen (50 Hz is 20 ms). One that is even and this long is either overload or a frame limit,
// see gauge in motion.js.
export const SPARSE = 25;

/** Whether the browser draws without a graphics card. null: it gave no WebGL context, so there is no card, or WebGL does not work in this thread. */
export function cardless() {
    const canvas = globalThis.document ? document.createElement('canvas') : new OffscreenCanvas(1, 1);
    const gl = canvas.getContext('webgl', { failIfMajorPerformanceCaveat: true });
    if (!gl) return null;
    // Without a card Chrome on Windows substitutes WARP, a software renderer that pretends to be an ordinary card.
    const name = String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /basic render|warp|swiftshader|llvmpipe|softpipe/i.test(name);
}

/**
 * report(level): the hardware cannot keep up, we go to the given level (-1: to the same one, only with density 2 instead of 2.5);
 * doubt(): at the light level the ticks come so rarely that we are about to step down, and that may be a limit of the browser rather than weak
 * hardware.
 * shown(id, job, bytes): the first frame of this build is on the canvas, and the finished scene takes this much memory;
 * problem(id, description, lost, job): the pixel painter did not start; with lost = true the card merely took its WebGL context away, with lost = 'memory'
 * this one scene ran out of memory, with lost = 'again' it waits here for one build from scratch, and with lost = 'scene' it failed altogether;
 * answer(ticket, result, error): the answer to the message with the number ticket;
 * busy(): it is painting, said twice a second as long as it does, see conduct() in motion.js.
 */
export function createPainter({ report = () => {}, doubt = () => {}, problem = () => {}, shown = () => {}, answer = () => {}, busy } = {}) {
    const scenes = new Map();
    const backs = new Map(); // id -> a finished background that waits for its scene
    let level = -1;
    let hold = false;
    let away = false; // nobody sees the page: time stands still, but a new scene gets its first frame
    let raf = 0;
    let nap = 0; // the alarm clock of a sleeping painter
    let dozed = 0; // when it fell asleep
    let last = 0; // the tick up to which time has been counted; a nap moves it
    let seen = 0; // the tick of the last picture
    let drawn = 0;
    let spent = 0; // the average time of painting one frame, in ms
    let long = 0; // the same of the last few, see strike
    let heavy = false;
    let brisk = 0; // until when a motion counts as short, see hurry
    let fine = true; // before we leave the full level, the extra density of 2.5 can be given up once: the page will send the scenes at 2, see density in motion.js
    // The rhythm of the screen: the median of the gaps between ticks. A single tick is sometimes early or late and says nothing about the screen.
    let beat = 1000 / 60;
    let hop = 1000 / 120; // the first step of a motion: a gap between ticks, and until that is known one of a fast screen, because half a step is soft and a double one is not
    let tick = 0;
    const gaps = [];
    let cap = 0; // the browser limits the frames: it gives one every this many ms
    // When it said busy(), when the page last beat time, by how much the clocks of the page and of this worker differ, whether the page beats evenly, and
    // when it sent the message that we are reading. That one may have waited until a picture was painted, so it says so by the clock of the page. The
    // difference is what is left of the way of the quickest message: performance.timeOrigin would be wrong after a sleep of the computer.
    let [told, struck, skew, even, sent] = [-1e9, -1e9, 1e9, false];
    let hush = false; // the page is measuring the screen alone: ticks go on, but for a moment nobody paints
    const pace = { since: 0, frames: 0, busy: 0, late: false, bad: 0, last: 0, born: performance.now() };
    /** The clock stands still: whatever changes has to be painted at once. While the page scrolls, only scenes not led by the scrolling stand still. */
    const stops = (s) => hold === true || level >= STEPS.length || (hold && !!s && !s.scrolls);
    const awake = (s) => s.on && !s.frozen && !away && !stops(s);
    const live = (s) => s.data && awake(s);
    const active = () => [...scenes.values()].filter(live);
    const [next, cancel] = globalThis.requestAnimationFrame ? [(f) => requestAnimationFrame(f), (id) => cancelAnimationFrame(id)] : [(f) => setTimeout(() => f(performance.now()), 16), clearTimeout];

    /** The end of a nap. Time went on during it, so the scenes are at the same moment as with a painter that watched them all along. */
    function wake() {
        if (!nap) return;
        clearTimeout(nap);
        nap = 0;
        const gone = performance.now() - dozed;
        for (const s of active()) s.time += gone / 1000;
        last += gone;
        pace.since = 0; // the measuring window is not made up of several short bursts
        tick = 0;
        raf = next(frame);
    }
    function start() {
        if (raf || !active().length) return;
        last = 0;
        tick = 0;
        pace.since = 0;
        raf = next(frame);
    }
    /** Every how many ticks of the screen to paint. Counted in ticks, not milliseconds: 75 Hz means 75 frames, 120 Hz with a heavy scene an even 60. */
    function every(now) {
        if (tick && gaps.push(now - tick) === 15) {
            beat = hop = Math.min(100, Math.max(1, gaps.sort((a, b) => a - b)[7]));
            gaps.length = 0;
            if (beat < SPARSE) cap = 0; // the limit is over
            else if (!cap && level >= 0 && now - pace.born > 2000) doubt();
        }
        tick = now;
        // On a fast screen a scene that goes on for ever saves the battery. What answers a person is over before that counts, and there only what would
        // not fit between two ticks goes at half the speed. Without a card the browser needs the rest of the tick itself. Two thresholds, so that a
        // borderline scene does not jump between rhythms.
        const asked = now < brisk;
        heavy = spent > (heavy ? .72 : 1) * (asked && level < 0 ? .6 * beat : 2.5);
        const wanted = level >= +asked ? STEPS[level] : heavy ? 60 : 1000;
        return Math.max(1, Math.floor(1000 / wanted / beat + .1));
    }
    /**
     * The page beats time, because Safari does not, see conduct() in motion.js. We follow as long as it is even: a page that is held up, or that gets
     * only 30 frames to save the battery, would slow us down. And only with pictures that leave some of the beat free: after a longer one the next beat
     * is waiting already, and Safari, which shows a picture only when a worker has nothing to do, would hardly show any.
     * Whatever is painted between two beats is seen at the second one. So under a hand we do not paint at once, but so late that the picture is ready 7 ms
     * before that one: by then the hand has told where it went meanwhile. With 6 ms a loaded computer gave one picture in fifty to the page too late. The
     * clock of the motion is the beat all the same.
     */
    function strike(now) {
        const gap = now - struck;
        if (gap < 500) even = long < Math.min(13, gap - 2) + even && gap < SPARSE; // the first beat after a rest counts as the last ones did
        struck = now;
        const wait = now + Math.min(gap, 2 * beat - gap) - 7 - long - performance.now();
        if (even) if (wait > 0 && now < brisk) setTimeout(frame, wait, now, true); else frame(now, true);
    }
    function frame(now, beaten) {
        if (!raf) return;
        if (beaten) cancel(raf); // never the one that is running: in Firefox the next one would come with the time of this one
        raf = 0;
        const all = active();
        if (!all.length) return;
        raf = next(frame);
        if (busy && now - told > 500) { told = now; busy(); }
        if (even && tick + long > 3 && (beaten ? performance.now() - seen < 4 : now - struck < SPARSE)) return; // right after a picture of our own; the next beat is on its way. Only a light one after a rest does not wait for it
        watch(now);
        // A fast screen: light scenes go at full frequency, heavier ones every second (fourth) tick, never below 60.
        const step = every(now);
        if (step > 1 && now - seen < (step - .5) * beat) return;
        // The time of a tick may be older than the message that ended the nap. Next to nothing and not 0, which would mean that the clock stands still.
        const dt = last ? Math.max(1e-99, Math.min(.1, (now - last) / 1000)) : beat / 1000;
        last = seen = now;
        pace.frames += 1;
        if (hush) return;
        const began = performance.now();
        let [painted, late] = [false, false];
        for (const s of all) {
            s.time += dt;
            if (s.time < s.until && !s.stirred) continue;
            if (s.glue?.late()) { late = true; continue; }
            draw(s, dt, false, level > 1);
            painted = true;
        }
        const took = performance.now() - began;
        if (painted) { drawn += 1; spent += Math.min(took - spent, 4) * .1; } // one frame that the computer has held up says nothing about the scene
        long += (took - long) * .3;
        pace.busy += took;
        if (late) { pace.frames -= 1; pace.late = true; }
        // For a while nothing will change anywhere: we sleep instead of waking the CPU and the browser at every tick.
        const rest = Math.min(...all.map(s => s.until - s.time));
        if (rest > .1 && !late) { cancel(raf); raf = 0; dozed = performance.now(); nap = setTimeout(wake, Math.min(rest * 1000 - 2 * beat, 1e9)); }
    }
    function watch(now) {
        if (now - pace.born < 2500) return;
        if (!pace.since || now - pace.last > 1000) Object.assign(pace, { since: now, frames: 0, busy: 0, late: false, bad: 0 });
        pace.last = now;
        if (now - pace.since < 700) return;
        const fps = pace.frames * 1000 / (now - pace.since);
        // Few frames with short painting and a card that keeps up is not weakness but a browser saving the battery.
        const tired = pace.busy / (now - pace.since) > .4 || pace.late || level >= 0;
        const share = fps / Math.min(LEAST[level + 1], 780 / cap); // with a limit of 30 frames, 23 are enough
        pace.bad = share < 1 && tired ? pace.bad + (level >= 0 && share < .6 ? 2 : 1) : 0; // whoever loses half of the frames does not wait for a second proof
        Object.assign(pace, { since: now, frames: 0, busy: 0, late: false });
        if (pace.bad >= 2) slower();
    }
    function slower() {
        const all = [...scenes.values()].flatMap(s => s.data || []);
        const dots = Math.max(1, ...all.map(data => data.dots));
        const softer = level < 1 && fine && all.reduce((sum, { dots, w, h }) => sum + (dots > 2 ? w * h : -w * h), 0) > 0; // half of the pixels are denser than 2
        fine &&= !softer;
        set(softer ? level : level < 1 ? (dots > 1 ? 1 : 2) : level + 1, softer);
        report(level);
    }
    function set(to, redraw = false) {
        const rebuilt = redraw || (level < 1) !== (to < 1) && (to < 1 || [...scenes.values()].some(s => s.data?.dots > 1));
        level = to;
        pace.bad = pace.since = 0;
        pace.born = Math.max(pace.born, performance.now() - (rebuilt ? 500 : 2200)); // when the density changes, the scenes are rebuilt: a moment to catch the pace
    }

    /**
     * How far the page is scrolled. When the clock stands still nothing will travel there, so the motion is put there at once; one stopped halfway,
     * without any scrolling, stays where it is.
     */
    const aim = (s, to) => { if (stops(s) && to !== s.scrolled) s.scroll = to; s.scrolled = to; };
    /** Nobody sees the numbers of the scene on their way, so the next frame shows them where they were going. */
    const settle = (s) => { for (const q of s.leads.values()) land(q); };
    /**
     * A command sets something in motion. Just woken, we may get the next frame so soon that it would show nothing yet: it takes a whole step, as in a
     * painter that was awake.
     */
    const hurry = (s) => { brisk = performance.now() + 1000; if (!tick) s.head = hop / 1000; };
    const number = (s, name) => s.leads.get(name) || s.leads.set(name, { to: 0 }).get(name);
    /**
     * New targets of the numbers. At once, and before the next frame, because a soft target may still come before it: when that is asked for, and when
     * nobody would see the way there, that is when the clock stands still, the scene is off screen, or nothing listens to this number yet.
     */
    const steer = (s, to, time) => {
        for (const name in to) {
            const q = number(s, name);
            if (!(q.time > .1)) hurry(s); // from rest, or under a finger; what the page leads for minutes is neither
            // Its frames are counted from the last one, which is not long ago, or there was none yet. A picture is seen about a beat after its time. We do
            // not go all the way there, because the further a guess reaches, the more it trembles: the number stays as far behind the hand as 20 ms
            // in the browsers whose workers keep to the screen, and 15 in Safari, where the last events come after the beat, see strike.
            const age = Math.max(-.05, ((last || sent) - sent + beat / 2 - (busy ? 4.5 : 9)) / 1000);
            // The speed is a mean, the older the lighter, because the events come in whole pixels and a little late, and two of them may be one that an
            // element has answered twice. It reaches back further than the last event of a phone: a step of 2 px and then one of 3 are the same speed, and
            // the guess would double the difference. After a pause it begins anew, and after a soft way too: the hand does not come from the end of that one.
            const gap = Math.max(1e-4, q.age - age);
            const rate = (to[name] - q.to) / gap;
            const old = Math.exp(-60 * gap);
            Object.assign(q, { to: to[name], time, age, gap: gap + (q.hand && (q.gap - gap) * old), hand: time < .05 && q.time < .05 && gap < .05 && rate + (q.hand - rate) * old });
            if (!q.hand) q.far = q.at - (q.aim = q.to);
            if (!(q.time && awake(s) && s.heard?.has(q))) land(q);
        }
    };
    /**
     * An error in one scene: a plain SVG is left in its place, and the others go on painting. Safari, however, can miscompile a kernel that has been
     * running for a while, so after the first error in a kernel the scene is built anew on a fresh one. Everything but the image waits here, and the
     * last frame stays on the canvas.
     */
    const draw = (s, ...how) => {
        try { paint(s, ...how); return true; } catch (error) {
            const again = s.data.engine && !s.healed && error instanceof WebAssembly.RuntimeError;
            // A build already under way still took the old kernel: it is dropped, and the page is about to send the next one anyway.
            if (again) { s.data.engine.forget(); Object.assign(s, { healed: true, data: null, job: s.job + 1 }); } else commands.drop(s);
            problem(s.id, String(error.stack || error), again ? 'again' : 'scene', s.data?.job);
            return false;
        }
    };
    const free = (s) => { s?.data?.sheet?.close?.(); s?.screen?.free(); s?.glue?.free(); };
    const extra = ({ veil, sw, sh }) => (veil ? veil.bytes + sw * sh * 8 : 0); // on a plain canvas: the map of moments and two copies of the bitmap, or the shape and its paint
    const weigh = ({ engine, sheet, pieces }) => (engine ? engine.size() : pieces.reduce((n, p) => n + extra(p), sheet.width * sheet.height * 4));
    /**
     * The first picture of a build is painted. From a worker it reaches the screen by a separate route, usually a refresh later. Only the worker
     * knows that it has left: the frames of the page say nothing about it, and on a slow computer an empty place showed after four of them. So the
     * page hears about it after the second tick from here. Nobody sees a hidden page, and there are no ticks there. seek() paints it once more.
     */
    const ready = ({ id, data }) => {
        if (data.told) return;
        data.told = true;
        const how = [id, data.job, weigh(data)];
        if (away) shown(...how); else next(() => next(() => shown(...how)));
    };
    /**
     * A browser keeps as many as five full images for a canvas, even when the scene is far off screen. Such a scene (bed) gives them back and leaves
     * a thumbnail: whoever jumps straight to it sees a blurred image for a frame or two instead of an empty space.
     */
    function doze(s, lost = false) {
        if (!s.data || (s.rest === s.bed && !lost)) return;
        const { canvas, screen, ctx, data: { w, h, engine } } = s;
        s.rest = false;
        if (lost || !s.bed) {
            Object.assign(canvas, { width: w, height: h });
            if (engine) engine.show(screen); else { s.pasted = null; draw(s); }
        }
        if (!s.bed) return;
        s.rest = true;
        if (s.glue) { Object.assign(canvas, { width: Math.ceil(w / 16), height: Math.ceil(h / 16) }); s.glue.put(s.pasted, s.data); return; }
        const { canvas: small } = sketch(Math.ceil(w / 16), Math.ceil(h / 16));
        small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height);
        if (screen) { screen.rest(small); return; }
        Object.assign(canvas, { width: small.width, height: small.height });
        ctx.drawImage(small, 0, 0);
    }
    /** A motion on a cue goes straight to its final pose. The time it has already added to the group stays, so whatever stands still does not jump. */
    const finish = (n, at) => { if (n.run?.way > 0) n.banked += n.move?.(n.at).time || 0; Object.assign(n, { at, run: null, was: null }); };
    const commands = {
        cardless,
        /** Loads the pixel painter and the extras in advance, all at once. When something fails, the scene will try by itself and report it. */
        warm({ pixels, extras }) {
            const main = pixels && import(pixels);
            for (const url of [pixels, ...extras]) if (url) Promise.all([main, import(url)]).then(([m, one]) => { if (one.KERNEL) m.compile(one); }).catch(() => {});
        },
        /**
         * The background of the full frame (layers from the bottom up). When it covers everything, it waits here for its scene, and for framed it
         * also returns as a file for an <img>.
         */
        async back({ id, layers, framed }) {
            const g = stack(layers);
            const back = g.getImageData(0, 0, g.canvas.width, g.canvas.height);
            if (!solid(back)) { // how much it covers, every hundredth pixel
                const px = new Uint32Array(back.data.buffer); let most = 0;
                for (let i = 0; i < px.length; i += 97) most += px[i] >= 0xff000000;
                return { most: most * 97 / px.length };
            }
            backs.set(id, back);
            if (!framed) { g.canvas.width = 0; return { solid: true }; }
            g.putImageData(back, 0, 0);
            return { solid: true, file: await pack(g) };
        },
        still({ layers }) { return pack(stack(layers)); },
        async scene({ id, canvas, data }) {
            let s = scenes.get(id);
            if (!s && !canvas) return; // just removed after an error, the page is about to learn of it
            if (canvas) {
                // Also in place of an old one (from transparent to opaque): the motion then goes on from the same moment.
                free(s);
                s = { look: { x: 0, y: 0, tx: 0, ty: 0 }, time: stops() ? data.still || 0 : 0, until: 0, on: true, head: 0, band: [0, 1], scroll: 0, late: [], leads: new Map(), ...data.past, ...s, id, canvas, rest: false, data: null, screen: null, glue: null, ctx: null };
                scenes.set(id, s);
                // The browser lost the canvas (the card failed) and gave back an empty one: a scene that stands still or sleeps would not fill it by
                // itself.
                canvas.addEventListener?.('contextrestored', () => { if (scenes.get(id) === s) { wake(); doze(s, true); } });
            }
            aim(s, data.scrolled);
            Object.assign(s, { state: data.state, cues: { __proto__: null, ...data.cues }, bed: !!data.bed }); // at once: whatever comes while building is newer
            // The numbers of a scene taken over are in past, and newer ones wait in the queue of the page with their times. If the page was hidden in the
            // meantime, neither painter has settled them. One that is known here already goes on as it does, also under a hand.
            if (data.past) { if (away) settle(s); } else for (const name in data.leads) if (!s.leads.has(name)) number(s, name).to = data.leads[name];
            const job = s.job = (s.job || 0) + 1;
            const stale = () => scenes.get(id) !== s || s.job !== job;
            const back = backs.get(id); // at once too: the background of the next build may arrive any moment
            backs.delete(id);
            for (const o of data.panes || []) o.chain = [...(data.panes[o.up]?.chain || []), o]; // from the widest window down to this one
            for (const p of data.pieces) p.glass = data.panes?.[p.pane]?.chain;
            if (data.extras?.length) {
                if (data.pixels) commands.warm(data);
                try {
                    const files = data.files = await Promise.all(data.extras.map(url => import(url)));
                    for (const name of ['unfold', 'reshape']) data[name] = files.find(file => file[name])?.[name];
                } catch (error) {
                    if (!stale()) problem(id, String(error), 'scene', data.job);
                    return;
                }
                if (stale()) return;
            }
            if (data.pixels) {
                try {
                    data.back = trim(back, data);
                    if (data.sheet) data.sheet = stack([data.sheet]);
                    for (const p of data.pieces) {
                        if (p.fx && p.map) p.map = read(stack([p.map]));
                        if (p.fx && p.bump) p.bump = read(stack([p.bump]));
                        if (p.shapes) p.shapes = p.shapes.map(q => (typeof q === 'string' ? q : read(stack([q]))));
                    }
                    const { createPixels, createScreen } = await import(data.pixels);
                    data.engine = await createPixels(Object.assign(data, { hash, mul, invert, pose, near, bitmap, particle, crest, upright, knot, swell, crease }));
                    // Only now: an opaque canvas is black as long as nothing is on it.
                    if (stale()) return;
                    s.screen ||= createScreen(s.canvas, data.card, () => problem(id, 'the card took the WebGL context away', true));
                } catch (error) {
                    // An effect from outside may be faulty itself, so that says nothing about the other scenes; after a repair only this one can be to
                    // blame too.
                    if (!stale()) problem(id, String(error), error instanceof RangeError || data.pieces.some(p => p.fx && !families[p.fx]) ? 'memory' : s.healed && 'scene', data.job);
                    return;
                }
            } else {
                if (data.glued) s.glue ||= createGlue(s.canvas, (...why) => problem(id, ...why));
                if (!s.glue) s.ctx ||= s.canvas.getContext('2d');
                for (const p of data.pieces) if (p.draw || p.morph) {
                    const place = [p.x, p.y, p.w / p.sw, p.h / p.sh, .1 * Math.max(1, data.dots)];
                    p.page = sketch(p.sw, p.sh, { willReadFrequently: !p.morph });
                    p.page.drawImage(data.sheet, p.sx, p.sy, p.sw, p.sh, 0, 0, p.sw, p.sh);
                    p.art = p.page.canvas;
                    if (p.morph) { p.veil = data.reshape(p.page, p.sw, p.sh, p.morph, place); continue; }
                    p.image = p.page.getImageData(0, 0, p.sw, p.sh);
                    const px = new Uint32Array(p.image.data.buffer);
                    p.veil = data.unfold(px, p.sw, p.sh, p.draw, place);
                    p.page.putImageData(p.image, 0, 0);
                }
                data.sheet = s.glue ? s.glue.load(data.sheet) : await carve(data);
            }
            if (stale()) return;
            wake();
            if (s.point) data.engine?.point(...s.point);
            s.data?.sheet?.close?.();
            const before = s.nodes?.filter(n => n.cue) || [];
            const heard = new Set(); // the numbers that lead something here: a frame counts no others, although they are all kept for later
            for (const n of data.nodes) {
                n.move ||= MOVES[n.kind]?.(n);
                if (typeof n.lead === 'string') { // not a number that a motion of the page calls so
                    heard.add(n.led = number(s, n.lead));
                    if (!s.heard?.has(n.led)) land(n.led); // it may have lost its last listener on the way
                }
                if (!n.cue) continue;
                // A rebuilt scene picks up a motion on a cue where it was.
                const { at = +!!s.cues[n.cue], run = null, was = null, banked = 0 } = before.splice(before.findIndex(o => o.cue === n.cue && o.kind === n.kind) >>> 0, 1)[0] || {};
                Object.assign(n, { at, run, was, banked });
            }
            // Nothing has followed the scrolling yet, so there is nowhere to come from.
            if (!s.scrolls) s.scroll = s.scrolled;
            s.scrolls = data.scrolls;
            if (s.canvas.width !== data.w || s.canvas.height !== data.h) Object.assign(s.canvas, { width: data.w, height: data.h });
            s.data = data;
            s.nodes = data.nodes;
            s.heard = heard;
            s.rest = false;
            s.passing = data.pieces.filter(p => p.flip >= 0);
            if (!draw(s)) return;
            // The cues from the time of the takeover: only now are the poses known from which they are to start.
            for (const signal of s.late.splice(0)) { commands.play(signal); s.stirred = true; }
            pace.since = 0; // building stopped the clock, and that is not being out of breath
            doze(s);
            start();
            ready(s);
        },
        /** The scene is far from the screen (on) or near it again. */
        rest({ id, on }) { const s = scenes.get(id); if (s) { s.bed = on; doze(s); } },
        /** from, to: which part of the scene's height is on screen (0..1). Nobody sees the rest, so it is not painted. */
        show({ id, on, from = 0, to = 1 }) {
            const s = scenes.get(id);
            if (!s) return;
            Object.assign(s, { on, band: [from, to] });
            if (!on) settle(s);
            if (on && s.data && stops()) draw(s); // the uncovered part remembers an earlier moment
            start();
        },
        look({ id, x, y, px, py }) {
            const s = scenes.get(id);
            if (!s) return;
            Object.assign(s.look, { tx: x, ty: y });
            s.point = [px, py];
            s.data?.engine?.point(px, py);
        },
        /** Shows those parts of the picture that have the given state in data-when. */
        state({ id, to }) { const s = scenes.get(id); if (!s || s.state === to) return; s.state = to; if (s.data && !live(s)) draw(s, 0, true); },
        /**
         * A motion on a cue: from the start, or with back = true back from where it is. jump: the clock stands still, so straight to the final pose.
         * The signal stays in cues: a scene still being built will start from its end.
         */
        play(signal) {
            const { id, name, back } = signal;
            const s = scenes.get(id);
            if (!s) return;
            s.cues[name] = !back;
            hurry(s);
            // Taken over from another painter and not built yet.
            if (s.nodes && !s.data) { s.late.push(signal); return; }
            const jump = signal.jump || level >= STEPS.length;
            for (const n of s.nodes || []) {
                if (n.cue !== name) continue;
                if (jump) { finish(n, +!back); continue; }
                const time = n.move?.(n.at).time || 0;
                if (n.run?.way > 0) n.banked += time;
                if (n.run?.way > 0 && !back && n.keys) { const { turn } = n.move(0); n.was = { ...n.pose, was: 0, turn: turn + ((n.pose.turn - turn) % 360 + 540) % 360 - 180, left: 1 }; } // the shorter way round
                if (back) { n.run = { way: -1, wait: 0, pace: n.at && n.run ? n.run.pace : -1 }; continue; } // one that still waits has no speed to lose
                const turns = n.run?.way === -1 && n.at > 0;
                if (turns) n.banked -= time; else n.at = 0;
                n.run = turns ? { way: 1, wait: 0, pace: n.run.pace } : { way: 1, wait: n.delay, pace: 1 };
            }
            if (jump && s.data) draw(s, 0, true);
        },
        scroll({ id, to }) { const s = scenes.get(id); if (!s) return; aim(s, to); if (s.data && stops(s)) draw(s); },
        /** The page sets the numbers that lead motions, see steer. */
        lead({ id, to, time }) {
            const s = scenes.get(id);
            if (!s) return;
            steer(s, to, time);
            if (s.data && (s.frozen || stops(s))) draw(s, 0, s.frozen); // a stopped scene gets no other frame, so all of it at once
        },
        /** The page has started moving or stopped, see rolling. */
        roll({ on }) { rolling = on; },
        /** on: true stops everything, 'brief' only while the page scrolls. */
        hold({ on }) { hold = on; start(); },
        away({ on }) { away = on; if (on) scenes.forEach(settle); start(); },
        hush({ on }) { hush = on; },
        cap({ to }) { cap = to; gaps.length = 0; }, // ticks from the time of the measurement, when nobody painted, say nothing
        /** Stops the scene at the given second (null: at the current one), paints it exactly and returns that second; time = false lets it go on. */
        seek({ id, time }) {
            const s = scenes.get(id);
            if (!s) return null;
            s.frozen = time !== false;
            if (!s.frozen) { start(); return null; }
            settle(s);
            s.time = time ?? s.time;
            // A scene that is still being built is stopped by its very first frame.
            if (s.data) {
                s.bed = false; // for screenshots, also of the whole page at once
                doze(s);
                if (draw(s, 0, true)) ready(s);
            }
            return s.time;
        },
        /** redraw: the page is about to send the scenes in another density. */
        slow({ to, redraw }) {
            if (to !== level) set(to, redraw);
            // The image stops for good: a motion on a cue goes straight to its final position, and one led by scrolling to where the page is, not to
            // half of the way.
            if (to >= STEPS.length) for (const s of scenes.values()) {
                for (const n of s.nodes || []) if (n.run) finish(n, +(n.run.way > 0));
                s.scroll = s.scrolled;
                settle(s);
                if (s.on && s.data && !s.frozen) draw(s, 0, true);
            }
            start();
        },
        /** The build was broken off: the background that waited for it is not needed any more. */
        forget({ id }) { backs.delete(id); },
        /** Returns what the scene can go on with at another painter. */
        drop({ id }) {
            const s = scenes.get(id);
            free(s);
            scenes.delete(id);
            backs.delete(id);
            return s && { time: s.time, frozen: s.frozen, scroll: s.scroll, scrolled: s.scrolled, scrolls: s.scrolls, look: s.look, point: s.point, late: s.late, leads: s.leads, heard: s.heard, nodes: s.nodes?.filter(n => n.cue).map(({ cue, kind, delay, at, run, was, banked }) => ({ cue, kind, delay, at, run, was, banked })) };
        },
        /** See stats(svg). Whatever counts is in meter.js, because only those who measure download it. */
        async cost({ id, file }) { const { count } = await import(file); return count(scenes.get(id), weigh, extra); },
        count() { return { drawn, spent, bytes: [...scenes.values()].reduce((sum, { data, canvas }) => sum + (data ? weigh(data) + (data.engine ? 0 : canvas.width * canvas.height * 4) : 0), 0) }; },
    };
    // A message with a number is a question: the result of the command returns with the same number. Each one wakes the painter and makes it repaint
    // its scene, so no command has to remember about that.
    return (message) => {
        skew = Math.min(skew, performance.now() - message.sent);
        sent = message.sent + skew || performance.now(); // a painter in the page itself reads at once
        if (message.do === 'strike') return strike(sent); // no news, so nobody wakes up
        wake();
        const s = scenes.get(message.id);
        if (s) s.stirred = true;
        const work = async () => commands[message.do](message);
        return message.ticket ? work().then(value => answer(message.ticket, value), error => answer(message.ticket, null, String(error)))
            : message.do === 'scene' ? work().catch(error => problem(message.id, String(error), 'scene', message.data.job)) : commands[message.do](message); // whatever else goes wrong in a build, the page does not wait for it
    };
}

// The list for the main thread and the tests. Soft fields need the shared grid first.
const families = {
    __proto__: null, // an add-on may call its effect "constructor"
    aurora: ['fields', 'effects'],
    fog: ['fields', 'effects'],
    mesh: ['fields', 'effects'],
    water: ['water'],
    globe: ['globe'],
    swarm: ['fields', 'swarm'],
    fluid: ['fields', 'fluid'],
    relief: ['relief'],
    snowflake: ['fields', 'snowflake'],
};
export const EFFECTS = Object.keys(families);
export const files = { __proto__: null, ...families, draw: 'draw', shape: 'morph' }; // data-draw, and shape: in data-keys; addEffect in motion.js adds more, with whole addresses. No prototype: data-move="constructor" has no file
/** The files for what a picture uses: names of effects, draw and shape. Other names are left out. */
export const extras = names => [...new Set(names.flatMap(name => name && files[name] || []))];

// ---------- work in a worker ----------
if (typeof document === 'undefined') {
    const run = createPainter({
        report: level => postMessage({ level }),
        doubt: () => postMessage({ doubt: true }),
        problem: (id, text, lost, job) => postMessage({ id, problem: text, lost, job }),
        shown: (id, job, bytes) => postMessage({ id, shown: job, bytes }),
        answer: (ticket, value, error) => postMessage({ ticket, value, error }),
        busy: /AppleWebKit(?!.*Chrome)/.test(navigator.userAgent) && (() => postMessage({ busy: true })),
    });
    onmessage = ({ data }) => run(data);
}
