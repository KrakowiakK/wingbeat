/*
 * Dial: a ring with a scale, one mark that reads the value, and digits that roll like a counter. The control in the box is an <input type="range">,
 * which can be turned, or a <meter> or <progress>, which only show.
 *
 *   <div data-ui="dial" data-unit="%"><input type="range" min="0" max="100" value="68" aria-label="Humidity"><small>Humidity</small></div>
 *
 *   data-unit     stands beside the number
 *   data-arc      where the scale begins and how far it goes, in degrees clockwise from the top: "-135 270". "0 360" is a full circle
 *   data-ticks    how many parts the scale has; by itself it fits the steps of the control and the size of the box
 *
 * There are two drawings of what moves. The plain one is there at once and is right without the engine; the scene takes its place when it is ready.
 * The ring, the scale and the mark are led by the painter. The digits are led from here, a number a frame, because their way has to be exact.
 */
const mod = (v, by) => ((v % by) + by) % by;
const mix = (a, b, part) => a + (b - a) * part;
const MID = 120; // the picture is 240 wide
const RING = 80; // the middle of the ring, and its width
const WIDE = 15;
const RIM = 111; // where the marks of the scale begin
const STEP = 54; // from one digit to the next on a wheel
const BASE = 139.5; // the line the digits stand on

// ---------- the counter ----------
/**
 * The numbers that show between two, one after another. The ones turn in the direction of the change and never more than once round; the tens go
 * along, spread evenly, and carry together with them. Every number on the way lies between the two, so nobody reads a value that never was.
 * fit: Math.ceil turns the tens as soon as it can, for digits that have to keep up with a finger.
 */
export function way(from, to, fit = Math.round) {
    if (from > to) return way(to, from, fit === Math.ceil ? Math.floor : fit).reverse();
    const ones = (to - from) % 10;
    const tens = Math.floor((to - from) / 10);
    return Array.from({ length: (ones || tens) + 1 }, (_, i) => from + (ones ? i + 10 * fit(tens * i / ones) : 10 * i));
}

/**
 * Wheels that go from number to number. at: the place on the way, 1.25 = a quarter past its second number. A new value changes the way only behind the
 * next number, ahead or back, whichever is shorter, and the speed stays; so a wheel that is turned back first slows down.
 */
export function counter(value) {
    let [stops, at, speed] = [[value], 0, 0];
    const turned = () => ({ stops: stops.toReversed(), at: stops.length - 1 - at, speed: -speed });
    const plan = (old, to, fit) => {
        const next = Math.min(Math.floor(old.at) + 1, old.stops.length - 1);
        const first = old.speed < 0 ? 0 : Math.floor(old.at); // what lies behind is needed only while it still runs back there
        return { ...old, stops: [...old.stops.slice(first, next), ...way(old.stops[next], to, fit)], at: old.at - first };
    };
    return {
        to(value, fit) {
            if (value === stops.at(-1)) return;
            const [on, back] = [plan({ stops, at, speed }, value, fit), plan(turned(), value, fit)];
            ({ stops, at, speed } = back.stops.length - back.at < on.stops.length - on.at ? back : on);
        },
        /** dt seconds later, on a spring that does not swing (as in painter.js): time seconds to 99% of the way, 0 = at once. */
        go(dt, time) {
            const [w, end] = [6.6 / time, stops.length - 1];
            const far = at - end;
            const push = Math.min(0, speed + w * far) * dt; // never faster than what still stops at the end
            const fade = Math.exp(-w * dt);
            speed = (Math.min(speed, -w * far) - w * push) * fade;
            at = end + (far + push) * fade;
            if (at < 0) [at, speed] = [0, 0];
            if (!(time > 0) || end - at < 2e-3 && Math.abs(speed) < .02) [stops, at, speed] = [stops.slice(-1), 0, 0];
        },
        get still() { return stops.length === 1; },
        /** Where the wheels stand. */
        get tens() { const i = Math.floor(at); return mix(Math.floor(stops[i] / 10), Math.floor((stops[i + 1] ?? 0) / 10), at - i); },
        get ones() { const i = Math.floor(at); return stops[i] % 10 + (at - i) * (mod((stops[i + 1] ?? 0) - stops[i] + 5, 10) - 5); },
    };
}

// ---------- the drawing ----------
/** A point r away from the middle, at an angle in degrees clockwise from the top. */
const spot = (angle, r) => [Math.sin(angle * Math.PI / 180), -Math.cos(angle * Math.PI / 180)].map(v => +(MID + r * v).toFixed(2)).join(' ');
/** A part of a circle, in pieces of at most half of it, because one arc cannot be a whole circle. */
const arc = (r, from, by) => { const n = Math.ceil(Math.abs(by) / 180) || 1; return `M${spot(from, r)}${Array.from({ length: n }, (_, i) => `A${r} ${r} 0 0 1 ${spot(from + by * (i + 1) / n, r)}`).join('')}`; };
/** How many parts the scale has, and every which mark is a long one: one mark for a step, or for a few, or a few for one, so that they never crowd. */
function scale(steps, most) {
    if (!(steps < 1e6)) return scale(100, most);
    let [count, each] = [steps, 1];
    for (const by of [2, 5, 10, 20, 50, 100, 200, 500, 1000, 1e4, 1e5]) if (count > most && Number.isInteger(steps / by)) count = steps / by;
    if (count > most) count = 10;
    if (count < 40) each = [5, 4, 2, 1].find(by => count * by <= most) ?? 1;
    return [count * each, each > 2 ? each : count * each > 80 ? 10 : 5];
}
let drawn = 0;
/** Whether nothing may move now: the painter knows it by itself, but the digits are led from here. */
const quiet = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.matches('.motion-paused, .fx-still');
/** Through the setter of the browser: React replaces the one of the element, and would take our change for its own. */
const put = (control, value) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(control, value);
const RAW = 'onpointerrawupdate' in globalThis ? 'pointerrawupdate' : 'pointermove'; // the first comes before the painter begins its frame

/** The interface of an element is described at the top of ui.js. */
export default (box, { format }, { signal, engine }) => {
    const control = box.querySelector('input, meter, progress');
    if (!control) throw new Error('data-ui="dial" needs an <input type="range">, a <meter> or a <progress> in it');
    box.insertAdjacentHTML('beforeend', '<div class="wing-own" aria-hidden="true"></div>');
    const own = box.lastElementChild;
    const id = `wing-dial-${drawn += 1}`;
    const spoken = control.matches('input:not([aria-valuetext])');
    let [wing, svg, close] = []; // the engine, our scene, and whether the box is near the screen
    let [low, high, from, by, rolls, write, still, digits] = []; // see build
    let look = ''; // what the drawing was made for
    let hold = null; // the finger: { was, last, turn, till }

    const part = () => Math.max(0, Math.min(1, (control.value - low) / (high - low) || 0));
    const shape = () => [control.min, control.max, control.step, ...['unit', 'arc', 'ticks'].map(name => box.dataset[name])].join();
    const ready = () => svg?.matches('.is-motion');

    function build() {
        look = shape();
        const { unit = '', arc: turn = '', ticks } = box.dataset;
        [low, high] = [Number(control.min || 0), Number(control.max || 100)]; // an <input> without them says '', and a <progress> has no min at all
        [from, by] = (/^\s*(-?[\d.]+)[\s,]+([\d.]+)\s*$/.exec(turn)?.slice(1) ?? [-135, 270]).map(Number);
        by = Math.max(30, Math.min(360, by));
        const step = Number(control.step || 1); // NaN for any
        const places = Math.min(3, `${step}`.split('.')[1]?.length ?? 0);
        write = format ?? (value => Number(value).toLocaleString(box.closest('[lang]')?.lang || undefined, { minimumFractionDigits: places, maximumFractionDigits: places }));
        // Only whole numbers from 0 to 100 roll. The others are a text.
        rolls = !format && [low, high, step].every(v => Number.isInteger(v) && v >= 0 && v <= 100);
        const signs = Array.from({ length: 11 }, (_, i) => (rolls ? write(i % 10) : ''));

        svg = undefined;
        own.innerHTML = `<svg viewBox="0 0 240 240"><g></g><g class="wing-now"></g><text x="${MID}" y="${BASE}">${signs[0] || 0}</text><path class="wing-grip" d="${arc(92, from - 5, by === 360 ? by : by + 10)}"/></svg>`;
        const [face, now, text, grip] = own.firstElementChild.children;
        const wide = text.getComputedTextLength() || 34; // of one digit
        const [count, long] = scale(ticks || (high - low) / step, by / 360 * 2 * Math.PI * RIM * (own.clientWidth || 240) / 240 / 4.6);
        const marks = to => Array.from({ length: count + (by < 360) }, (_, i) => (i / count <= to + 1e-6 ? `M${spot(from + by * i / count, RIM)}L${spot(from + by * i / count, RIM - (i % long ? 6 : 11))}` : '')).join('');
        const place = n => MID - (unit && 3 + 5 * unit.length) + (n - 1) * wide / 2; // the middle of the ones in a number of n digits
        const beside = unit && `<text class="wing-unit" x="${wide / 2 + 2}" y="${BASE - 24}"></text>`;
        // The paint of the ring: it darkens along the way, and across it is lit like a tube. Two gradients in one pattern, so the ring stays one line.
        const paint = `<defs><linearGradient id="${id}-along" gradientUnits="userSpaceOnUse" x1="40" x2="200" y1="150" y2="90"><stop class="wing-from"/><stop class="wing-to" offset="1"/></linearGradient>
<radialGradient id="${id}-across" gradientUnits="userSpaceOnUse" cx="${MID}" cy="${MID}" r="88"><stop class="wing-clear" offset=".83"/><stop class="wing-lit" offset=".93"/><stop class="wing-clear" offset="1"/></radialGradient>
<pattern id="${id}" patternUnits="userSpaceOnUse" width="240" height="240"><path fill="url(#${id}-along)" d="M0 0H240V240H0z"/><path fill="url(#${id}-across)" d="M0 0H240V240H0z"/></pattern></defs>`;
        const hand = `<path class="wing-gap" d="M${MID} ${MID - RING - 11}V${MID - RIM - 1}"/><path class="wing-gap wing-wide" d="M${MID} 50V30"/><path class="wing-line" d="M${MID} ${MID - RING}V${MID - RIM - 1}"/><path class="wing-hand" d="M${MID} 50V30"/>`;
        const [x, y] = spot(from, RING).split(' ');
        const root = `<circle fill="url(#${id})" cx="${x}" cy="${y}" r="${WIDE / 2}"/>`; // the round start of the ring

        const track = arc(RING, from, by); // it lies in a groove: a shadow under the edge towards the lamp, a light one on the other side
        face.innerHTML = `<defs><linearGradient id="${id}-groove" gradientUnits="userSpaceOnUse" x1="70" y1="50" x2="170" y2="190"><stop class="wing-shade"/><stop class="wing-clear" offset=".55"/></linearGradient></defs><path class="wing-ticks" d="${marks(1)}"/><path class="wing-band wing-edge" transform="translate(.7 1)" d="${track}"/><path class="wing-band wing-track" d="${track}"/><path class="wing-band" stroke="url(#${id}-groove)" d="${track}"/><path class="wing-band wing-track wing-bed" transform="translate(.5 .8)" d="${track}"/>`;
        still = () => {
            const at = part();
            const value = `${control.value}`;
            text.textContent = rolls ? '' : write(control.value) + unit;
            text.style.fontSize = `${Math.min(54, 200 / text.textContent.length)}px`;
            now.innerHTML = `${paint}<path class="wing-ticks wing-done" d="${marks(at)}"/>${at ? `${root}<path class="wing-ring" stroke="url(#${id})" d="${arc(RING, from, by * at)}"/>` : ''}<g transform="rotate(${from + by * at} ${MID} ${MID})">${hand}</g>`
                + (rolls ? `<g transform="translate(${place(value.length)} 0)">${[...value].map((d, i) => `<text x="${(i + 1 - value.length) * wide}" y="${BASE}">${signs[d]}</text>`).join('')}${beside}</g>` : '');
            for (const el of now.querySelectorAll('.wing-unit')) el.textContent = unit;
        };
        const led = (name, keys, inside, more = '') => `<g data-move="keys" data-lead="${name}" data-keys="${keys}" ${more}>${inside}</g>`;
        const strip = (x, first) => signs.map((sign, i) => (i < first ? '' : `<text x="${x}" y="${BASE + i * STEP}">${sign}</text>`)).join('');
        scene = () => `<svg data-motion="canvas" viewBox="0 0 240 240">${paint}<defs>
<linearGradient id="${id}-fade" x2="0" y2="1"><stop stop-color="#000"/><stop offset=".2" stop-color="#fff"/><stop offset=".8" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
<mask id="${id}-soft" maskUnits="userSpaceOnUse" x="50" y="${BASE - 52}" width="140" height="65"><rect x="50" y="${BASE - 52}" width="140" height="65" fill="url(#${id}-fade)"/></mask>
<clipPath id="${id}-pane"><rect x="50" y="${BASE - 52}" width="140" height="65"/></clipPath><path id="${id}-brush" stroke-width="16" d="${arc(RIM - 5, from, by)}"/></defs>
<path class="wing-ticks wing-done" data-move="keys" data-lead="value" data-draw="#${id}-brush" d="${marks(1)}"/>
${led('value', '0 alpha:0; 1; 100', root)}<path class="wing-ring" data-move="keys" data-lead="value" data-draw stroke="url(#${id})" d="${arc(RING, from, by)}"/>
${led('value', `0 turn:${from}; 100 turn:${from + by}`, hand, `data-origin="${MID} ${MID}"`)}
${rolls ? `<g clip-path="url(#${id}-pane)" mask="url(#${id}-soft)"><g transform="translate(${place(1)} 0)">${led('tens', `0; 10 x:${wide / 2}; 90 x:${wide / 2}; 100 x:${wide}`,
        led('ones loop', `0; 100 y:${-10 * STEP}`, strip(0, 0)) + led('tens', `0; 100 y:${-10 * STEP}`, strip(-wide, 1)) + led('tens', `0; 90; 100 y:${-STEP}`, `<text x="${-2 * wide}" y="${BASE + STEP}">${signs[1]}</text>`) + beside)}</g></g>` : ''}</svg>`;
        digits = counter(rolls ? Number(control.value) : 0);
        if (control.matches('input')) handle(grip); else grip.remove();
        still();
        if (close) wake();
    }
    let scene;

    async function wake() {
        try { wing = await engine(); } catch { return; } // the plain drawing goes on without it
        if (signal.aborted || svg) return;
        own.insertAdjacentHTML('beforeend', scene());
        svg = own.lastElementChild;
        for (const el of svg.querySelectorAll('.wing-unit')) el.textContent = box.dataset.unit;
        show(0); // before scan(), so the first frame already has it
        wing.scan();
    }

    // ---------- showing ----------
    let [frame, last, pace, later] = [0, 0, 0, 0];
    const wheels = () => wing?.lead(svg, { tens: digits.tens / 10, ones: digits.ones / 10 }, { time: 0 });
    const roll = (now) => {
        digits.go(Math.max(0, now - last) / 1000, pace);
        last = now;
        wheels();
        frame = digits.still ? 0 : requestAnimationFrame(roll);
    };
    /** time: how long the ring goes, slack: how much longer the digits may. */
    function show(time, slack = 0, at = part()) {
        if (spoken && box.dataset.unit) control.setAttribute('aria-valuetext', write(control.value) + box.dataset.unit);
        const moves = ready() && !quiet();
        if (!moves) time = slack = 0;
        wing?.lead(svg, { value: at }, { time });
        if (rolls) {
            digits.to(Number(control.value), hold ? Math.ceil : undefined);
            pace = time + slack;
            if (!pace) { digits.go(0, 0); wheels(); } else if (!frame) { last = performance.now(); frame = requestAnimationFrame(roll); }
        }
        clearTimeout(later);
        if (ready()) later = setTimeout(still, 1000); else still(); // under the scene it only has to be right by the time the scene is put away
    }
    function update() {
        if (hold) return;
        if (look !== shape()) build(); else show(.6);
    }

    // ---------- the finger ----------
    function handle(grip) {
        const angle = (e) => { const r = own.getBoundingClientRect(); return mod(Math.atan2(e.clientX - r.left - r.width / 2, r.top + r.height / 2 - e.clientY) * 180 / Math.PI - from, 360); };
        /** The mark goes to the finger, and the value to the nearest step. */
        const follow = () => {
            const at = Math.max(0, Math.min(1, hold.turn / by));
            const was = control.value;
            put(control, low + at * (high - low));
            if (control.value !== was) control.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
            show(Math.max(0, hold.till - performance.now()) / 1000, .14, at);
        };
        grip.addEventListener('pointerdown', (e) => {
            if (e.button || hold || control.matches(':disabled')) return;
            grip.setPointerCapture(e.pointerId);
            control.focus({ focusVisible: false, preventScroll: true });
            const at = angle(e);
            hold = { was: control.value, last: at, turn: at > by + (360 - by) / 2 ? at - 360 : at, till: performance.now() + 200 }; // a press goes there softly, and then nothing is between the finger and the mark
            follow();
        }, { signal });
        grip.addEventListener('mousedown', (e) => { e.preventDefault(); }, { signal }); // the browser would take the focus away from the control
        grip.addEventListener(RAW, (e) => {
            if (!hold) return;
            const at = angle(e);
            hold.turn += mod(at - hold.last + 180, 360) - 180; // over the gap and past the ends it is counted on, so that nothing jumps from full to empty
            hold.last = at;
            if (hold.turn > by + 360) hold.turn -= 360; else if (hold.turn < -360) hold.turn += 360;
            follow();
        }, { signal });
        grip.addEventListener('lostpointercapture', () => { // also after pointerup and pointercancel
            const { was } = hold;
            hold = null;
            if (control.value !== was) control.dispatchEvent(new Event('change', { bubbles: true }));
            show(.2);
        }, { signal });
    }
    control.addEventListener('input', () => { if (!hold) show(.3); }, { signal });
    const watch = new MutationObserver(update);
    watch.observe(control, { attributes: true, attributeFilter: ['value', 'min', 'max', 'step'] });
    build();
    return {
        update,
        release() { watch.disconnect(); clearTimeout(later); cancelAnimationFrame(frame); },
        near(on) { close = on; if (on && !svg) return wake(); },
        colours: () => wing?.refresh(svg),
    };
};
