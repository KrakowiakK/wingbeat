/*
 * Everything that moves in the Copy button: the scene of the icon, and the glide of the texts and the body. copy.js loads it together with the engine;
 * without it the button works, and its states change at once.
 *
 * The mark is one line: the edge of the front sheet. It folds into a tick, bends into the arc of a spinner, or doubles and opens into a cross. All
 * its poses lie on one number, "mark", so whatever changes its mind goes on from where it is and passes only through poses that make sense:
 *
 *   0 the cross   .3 the arc   .5 the edge   .9 the tick   1 the tick again, after one beat of its arms
 *
 * "sheet": the sheets close on that edge like a book seen from its spine (0) or lie open (1). "ring": the track of the spinner. "turn": its turns.
 */
const mix = (a, b, k) => a + (b - a) * k;
const cut = v => Math.max(0, Math.min(1, v));
const soft = v => cut(v) ** 2 * (3 - 2 * cut(v));
/** From 0 to 1, a little beyond it and back. */
const over = (v, by) => 1 + (by + 1) * (cut(v) - 1) ** 3 + by * (cut(v) - 1) ** 2;
const RAD = Math.PI / 180;

/** Half of the line: from the joint, at an angle, so long, and turning by so many degrees on its way. Always one curve, so any two flow into one another. */
function half([x, y], [angle, long, bend = 0]) {
    const turn = bend * RAD || 1e-3;
    const [from, along, to] = [0, .5, 1].map(k => [Math.cos(angle * RAD + turn * k), Math.sin(angle * RAD + turn * k)]);
    const grip = 4 / 3 * Math.tan(turn / 4) * long / turn;
    const end = [x, y].map((v, i) => v + 2 * long / turn * Math.sin(turn / 2) * along[i]);
    return [[x + grip * from[0], y + grip * from[1]], [end[0] - grip * to[0], end[1] - grip * to[1]], end].map(list => list.map(v => v.toFixed(2)).join(' '));
}
/** The two halves are one line: ends that only lie on each other are thicker there in WebKit. */
function line(joint, one, two) {
    const [[a, b, c], [d, e, f]] = [half(joint, one), half(joint, two)];
    return `M${c}C${b} ${a} ${joint.map(v => v.toFixed(2)).join(' ')}C${d} ${e} ${f}`;
}
const BEND = 55; // degrees of the arc on each side of its middle
const HALF = 7 * BEND * RAD; // and its length: the spinner has a radius of 7

const OPEN = .62; // where in this pose the two strokes begin to part
/** The arc becomes a straight line in the middle of the frame, and there are two of it, which open like scissors. way: which of them, 1 or -1. */
const cross = (u, way = 1) => {
    const [flat, open] = [soft((1 - u) / .35), 45 * over(1 - u / OPEN, 1.6)];
    const [long, bend] = [mix(HALF, 6.2, flat), mix(BEND, 0, flat)];
    return line([mix(3, 10, soft((1 - u) / .6)), 10], [-90 + way * open, long, bend], [90 + way * open, long, -bend]);
};
const arc = (u) => {
    const k = soft(u);
    const [long, bend] = [mix(HALF, 3.25, k), mix(BEND, 0, k)];
    return line([mix(3, 6.75, k), mix(10, 12, k)], [-90, long, bend], [90, long, -bend]);
};
const tick = (u, flap = 0) => {
    const [go, turn] = [soft(u / .62), (u - .12) / .88];
    return line([mix(6.75, 8, go), mix(12, 14.6, go)], [mix(-90, -48, over(turn, 2.2)) - flap, mix(3.25, 11.9, over(u / .9, 1.3))], [mix(90, 225, over(turn, 1.5)) + flap, mix(3.25, 5.5, go)]);
};
const beat = u => tick(1, 8 * Math.sin(Math.PI * u));

/** So many poses from one number to another, because between two of them every point goes straight. */
const poses = (pose, from, to, count) => Array.from({ length: count }, (_, i) => [mix(from, to, i / count), pose(i / count)]);
const main = [...poses(cross, 0, .3, 12), ...poses(arc, .3, .5, 5), ...poses(tick, .5, .9, 14), ...poses(beat, .9, 1, 6), [1, tick(1)]];
// The other stroke of the cross comes and goes while it lies on the first one.
const second = [...poses(u => cross(u * OPEN, -1), 0, .3 * OPEN, 8), [.3 * OPEN, cross(OPEN)], ...[.2, 1].map(at => [at, cross(.2 / .3), ' alpha:0'])];

/** frame: the opening tag of the picture; sheets: their outlines, the same as in the plain icon; given: they are an icon of the author, without our edge. */
const picture = (frame, sheets, given) => {
    const stroke = (name, list) => `<defs>${list.map(([, d], i) => `<path id="-${name}${i}" d="${d}"/>`).join('')}</defs>
<path data-move="keys" data-lead="mark" data-keys="${list.map(([at,, more = ''], i) => `${(at * 100).toFixed(1)} shape:#-${name}${i}${more}`).join('; ')}" d="${tick(0)}" stroke="var(--wing-mark)" stroke-width="2"/>`;
    return `${frame}<circle data-move="keys" data-lead="ring" data-keys="0 alpha:0; 100" cx="10" cy="10" r="7" stroke-width="2" stroke-opacity=".25"/>
<g data-move="keys" data-lead="sheet" data-origin="6.75 10" data-keys="0 alpha:0 sx:.05; 66 alpha:0 sx:.05; 74 sx:.3; 100">${sheets}</g>
<g ${given ? 'data-move="keys" data-lead="sheet" data-keys="0; 66; 74 alpha:0; 100 alpha:0"' : ''}><g data-move="spin" data-lead="turn loop" data-origin="10 10">${stroke('a', main)}${stroke('b', second)}</g></g></svg>`;
};

const MARK = { fail: 0, busy: .3, idle: .5, done: .9 };
const TIME = { fail: .6, busy: .4, idle: .4, done: .75 };
const [LAP, CHASE] = [.9, 3.3]; // seconds a turn, the same as in copy.css; how closely the spinner follows its number, 6.6 / 2 s

/** box: the button; it: its icon; body: the node with the painted body, when it draws in; texts: [node, whether it shows now]. */
export function motion(box, it, body, texts, signal) {
    let state;
    let [from, since] = [0, 0]; // where the spinner was, in turns, and when
    let timers = [];
    let glides = [];
    const later = (work, ms) => { timers.push(setTimeout(work, ms)); };
    const stop = () => { timers.splice(0).forEach(clearTimeout); };
    signal.addEventListener('abort', stop);
    const lead = (to, time) => { it.core.lead(it.svg, to, { time }); };
    const angle = () => { const t = (performance.now() - since) / 1000; return from + t / LAP * (1 - Math.exp(-CHASE * t)); };
    /** The number runs ahead of the spinner by a constant way, so the painter turns it evenly, and it glides on when the page has no time for us. Ends with the scene. */
    const push = () => {
        if (!it.ready) return;
        lead({ turn: from + ((performance.now() - since) / 1000 + 2 / CHASE) / LAP }, 2);
        later(push, 120);
    };
    const spin = (at) => { stop(); [from, since] = [at, performance.now()]; push(); };
    /** Every node goes on from where the eye sees it. The icon leads; the text that comes and the one that goes move along with it. */
    const glide = (change) => {
        const side = getComputedStyle(box).direction === 'rtl' ? 'right' : 'left';
        const things = [[it.plain.parentNode], ...texts];
        const place = () => things.map(([node]) => node.getBoundingClientRect());
        const shell = () => { const { left, right, top, bottom } = body.getBoundingClientRect(); return [left, right, getComputedStyle(body).borderRadius, top, bottom]; };
        const [before, was] = [place(), body && shell()];
        for (const one of glides.splice(0)) one.cancel();
        change();
        const [after, is] = [place(), body && shell()];
        const how = { duration: 380, easing: 'cubic-bezier(.35, 0, .1, 1)' };
        const way = after[0][side] - before[0][side];
        const edges = body && box.getBoundingClientRect();
        glides = things.map(([node, seen = () => true], i) => {
            const [x, y] = seen() ? [-way, 0] : [before[i][side] - after[i][side], before[i].top - after[i].top];
            const pose = (dx, dy, now) => ({
                translate: `${dx}px ${dy}px`,
                // No letter leaves the body that draws in.
                ...(i && body && { clipPath: `inset(-1em ${after[i].right + dx - now[1]}px -9em ${now[0] - after[i].left - dx}px)` }),
            });
            return node.animate([pose(x, y, was), pose(x + way, y, is)], how);
        });
        if (body) glides.push(body.animate([was, is].map(([left, right, borderRadius, top, bottom]) => ({ inset: [top - edges.top, edges.right - right, edges.bottom - bottom, left - edges.left].map(v => `${v}px`).join(' '), borderRadius })), how));
    };
    return {
        scene: picture,
        /** The state of a scene that nobody has seen yet. */
        stand(now) {
            state = now;
            // The spinner of the plain icon is turning: about here it will be when the scene comes.
            from = ((it.plain.getAnimations({ subtree: true })[0]?.currentTime ?? 0) / 1000 + .1) / LAP;
            lead({ mark: MARK[state], sheet: +(state === 'idle'), ring: +(state === 'busy'), turn: state === 'busy' ? from : 0 }, 0);
        },
        begin() { if (state === 'busy') spin(from); },
        go(to, change) {
            stop();
            const past = state;
            state = to;
            glide(change);
            lead({ ring: +(state === 'busy') }, .35);
            lead({ sheet: +(state === 'idle') }, .5);
            lead({ mark: MARK[state] }, TIME[state]);
            if (past === 'busy') { const at = angle(); lead({ turn: Math.floor(at) + (at % 1 > .35) }, .45); } // upright again by the shorter way, but rather onwards
            if (state === 'busy') spin(0);
            if (state !== 'done') return;
            later(() => { lead({ mark: 1 }, .45); }, 680);
            later(() => { lead({ mark: MARK.done }, 0); }, 1300);
        },
    };
}
