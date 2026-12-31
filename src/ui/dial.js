/*
 * Dial: a scale, a ring, one mark that reads the value, and digits that roll like a counter. The control in the box is an <input type="range">, which
 * can be turned, or a <meter> or <progress>, which only show.
 *
 *   <div data-ui="dial" data-unit="%"><input type="range" min="0" max="100" value="68" aria-label="Humidity"><small>Humidity</small></div>
 *
 *   data-unit     stands beside the number
 *   data-arc      where the scale begins and how far it goes, in degrees clockwise from the top: "-135 270"; "0 360" is a full circle
 *   data-ticks    how many parts the scale has; by itself it fits the steps of the control and the size of the box
 *
 * What moves is drawn twice from one template: plainly, which is there at once and is right without the engine, and as a scene, which takes its place
 * when it is ready. The ring, the scale and the mark are led by the painter. The digits are led from here, a number a frame: their way has to be exact.
 */
const mod = (v, by) => ((v % by) + by) % by;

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
 * Wheels that go from number to number: stops are the numbers, at is the place among them (1.25 = a quarter past the second one), speed in numbers a
 * second. A new value changes the way only behind the next number, ahead or back, whichever is shorter, and the speed stays: a wheel that is turned
 * back first slows down.
 */
export function counter(value) {
    let [stops, at, speed] = [[value], 0, 0];
    const plan = (stops, at, speed, to, fit) => {
        const next = Math.min(Math.floor(at) + 1, stops.length - 1);
        return [[...stops.slice(0, next), ...way(stops[next], to, fit)], at, speed];
    };
    const left = ([stops, at]) => stops.length - at;
    return {
        to(value, fit) {
            const [on, back] = [plan(stops, at, speed, value, fit), plan(stops.toReversed(), stops.length - 1 - at, -speed, value, fit)];
            [stops, at, speed] = left(back) < left(on) ? back : on;
        },
        /**
         * Goes on by dt seconds, on the spring of data-lead: time seconds to 99% of the way, 0 = at once. Never faster than what can still stop at the end.
         * Returns the numbers for the engine: tens from 0 to 10, ones round and round, and whether it has arrived.
         */
        go(dt, time) {
            const [w, end] = [6.6 / time, stops.length - 1];
            const far = at - end;
            const push = Math.min(0, speed + w * far) * dt;
            speed = (Math.min(speed, -w * far) - w * push) * Math.exp(-w * dt);
            at = Math.max(0, end + (far + push) * Math.exp(-w * dt));
            const there = !(time > 0) || end - at < 2e-3 && Math.abs(speed) < .02;
            if (there) [stops, at, speed] = [stops.slice(-1), 0, 0];
            const [a, b, part] = [stops[Math.floor(at)], stops[Math.ceil(at)], at % 1];
            return { tens: Math.floor(a / 10) * (1 - part) + Math.floor(b / 10) * part, ones: a % 10 + part * (mod(b - a + 5, 10) - 5), there };
        },
    };
}

// ---------- the element ----------
const STEP = 54; // from one digit to the next on a wheel
const BASE = 139.5; // the line the digits stand on
const RAW = 'onpointerrawupdate' in globalThis ? 'pointerrawupdate' : 'pointermove'; // the first comes before the painter begins its frame
let count = 0;

/** The interface of an element is described at the top of ui.js. */
export default (box, options, { signal, engine }) => {
    const control = box.querySelector('input, meter, progress');
    const spoken = control.matches('input:not([aria-valuetext])');
    box.insertAdjacentHTML('beforeend', '<div class="wing-own" aria-hidden="true"></div>');
    const own = box.lastElementChild;
    const id = `wing-dial-${count += 1}`;
    let [close, look, wing, svg] = []; // whether the box is near the screen, what the drawing was made for, the engine, our scene
    let [low, high, from, by, rolls, write, unit, art, now, text, digits] = []; // see build
    let hold; // the finger: { was, last, turn, till }
    let [frame, then, pace, later] = [0, 0, 0, 0];

    const part = () => Math.max(0, Math.min(1, (control.value - low) / (high - low) || 0));
    const shape = () => [control.min, control.max, control.step, ...['unit', 'arc', 'ticks'].map(name => box.dataset[name])].join();
    const ready = () => svg?.matches('.is-motion');

    function build() {
        look = shape();
        [low, high] = [Number(control.min || 0), Number(control.max || 100)]; // an <input> without them says '', and a <progress> has no min at all
        [from, by] = (box.dataset.arc ?? '-135 270').split(' ').map(Number);
        unit = box.dataset.unit ?? '';
        const step = Number(control.step || 1); // NaN for any
        const places = { minimumFractionDigits: `${step}`.split('.')[1]?.length ?? 0 };
        write = value => Number(value).toLocaleString(box.closest('[lang]')?.lang || undefined, places);
        rolls = [low, high, step].every(v => Number.isInteger(v) && v >= 0 && v <= 100); // the others are a text
        const signs = Array.from({ length: 11 }, (_, i) => write(i % 10));

        const point = (r, turn) => `${(120 + r * Math.sin(turn * Math.PI / 180)).toFixed(2)} ${(120 - r * Math.cos(turn * Math.PI / 180)).toFixed(2)}`;
        /** The scale from its beginning to a part of it, as two arcs, because one cannot go all the way round. spare: degrees more at both ends. */
        const arc = (r, to = 1, spare = 0) => `M${[0, .5, 1].map(k => point(r, from - spare + k * (by * to + 2 * spare))).join(`A${r} ${r} 0 0 1 `)}`;
        // A few marks for one step, or one, or one for a few steps, so that they never crowd. The long ones stand at round steps.
        const size = own.clientWidth / 240 || 1;
        const steps = (high - low) / step;
        const dense = [5, 4, 2, 1, .5, .2, .1, .05, .02, .01].find(k => Number.isInteger(steps * k) && steps * k < by * size * .42);
        const marks = Number(box.dataset.ticks) || steps * dense || 100;
        const thin = Math.max(1.3, 1.3 / size);
        const scale = to => [[6, 1], [11, dense > 2 ? dense : marks % 10 ? 5 : 10]].map(([tall, every]) => {
            const r = 111 - tall / 2;
            return `<path stroke-width="${tall}" stroke-dasharray="${thin} ${by / marks * every * r * Math.PI / 180 - thin}" d="${arc(r, to, thin / r * 28.6)}"/>`;
        }).join('');

        svg = undefined;
        own.innerHTML = `<svg viewBox="0 0 240 240"><defs>
<linearGradient id="${id}-along" x1="40" x2="200" y1="150" y2="90" gradientUnits="userSpaceOnUse"><stop class="wing-from"/><stop class="wing-to" offset="1"/></linearGradient>
<radialGradient id="${id}-across" cx="120" cy="120" r="88" gradientUnits="userSpaceOnUse"><stop class="wing-clear" offset=".83"/><stop class="wing-lit" offset=".93"/><stop class="wing-clear" offset="1"/></radialGradient>
<pattern id="${id}" width="240" height="240" patternUnits="userSpaceOnUse"><path fill="url(#${id}-along)" d="M0 0H240V240H0z"/><path fill="url(#${id}-across)" d="M0 0H240V240H0z"/></pattern>
<linearGradient id="${id}-fade" x2="0" y2="1"><stop/><stop offset=".2" stop-color="#fff"/><stop offset=".8" stop-color="#fff"/><stop offset="1"/></linearGradient>
<mask id="${id}-soft" maskUnits="userSpaceOnUse" x="50" y="88" width="140" height="65"><path fill="url(#${id}-fade)" d="M50 88H190V153H50z"/></mask>
<clipPath id="${id}-pane"><path d="M50 88H190V153H50z"/></clipPath><path id="${id}-brush" stroke-width="16" d="${arc(106)}"/></defs>
<g class="wing-ticks">${scale()}</g><path class="wing-track" d="${arc(80)}"/><g class="wing-now"></g><text x="120" y="${BASE}">0</text><path class="wing-grip" d="${arc(92)}"/></svg>`;
        const [, , , now_, text_, grip] = own.firstElementChild.children;
        [now, text] = [now_, text_];
        const wide = text.getComputedTextLength() || 34; // of one digit
        const strip = (x, i) => signs.map((sign, k) => (k < i ? '' : `<text x="${x}" y="${BASE + k * STEP}">${sign}</text>`)).join('');

        /** What moves, for the engine, or plainly at a part of the scale. */
        art = (at) => {
            const live = at === undefined;
            const led = (name, keys, inside, here) => (live ? `<g data-move="keys" data-lead="${name}" data-origin="120 120" data-keys="${keys}">${inside}</g>` : `<g transform="${here}">${inside}</g>`);
            const drawn = (brush = '') => (live ? `data-move="keys" data-lead="value" data-draw="${brush}"` : '');
            const [ones, tens] = [control.value % 10, Math.floor(control.value / 10)];
            return `<g class="wing-ticks wing-done" ${drawn(`#${id}-brush`)}>${scale(at)}</g>`
                // The round start of the ring is a dot of its own: data-draw would cut it out of a closed ring like stairs.
                + led('value', '0 alpha:0; 1; 100', at === 0 ? '' : `<path class="wing-ring wing-root" stroke="url(#${id})" d="${arc(80, 1e-4)}"/>`)
                + `<path class="wing-ring" stroke="url(#${id})" ${drawn()} d="${arc(80, at)}"/>`
                + led('value', `0 turn:${from}; 100 turn:${from + by}`, '<path class="wing-hand" d="M119 8h2V27.2a3 3 0 0 1 2 2.8V50a3 3 0 0 1-6 0V30a3 3 0 0 1 2-2.8z"/>', `rotate(${from + by * at} 120 120)`)
                + (rolls ? `<g clip-path="url(#${id}-pane)" mask="url(#${id}-soft)"><g transform="translate(${120 - (unit && wide / 4)} 0)">${led('tens', `0; 10 x:${wide / 2}; 90 x:${wide / 2}; 100 x:${wide}`,
                    led('ones loop', `0; 100 y:${-10 * STEP}`, strip(0, 0), `translate(0 ${-ones * STEP})`)
                    + led('tens', `0; 100 y:${-10 * STEP}`, strip(-wide, 1), `translate(0 ${-tens * STEP})`)
                    + led('tens', `0; 90; 100 y:${-STEP}`, `<text x="${-2 * wide}" y="${BASE + STEP}">${signs[1]}</text>`, `translate(0 ${tens > 9 ? -STEP : 0})`)
                    + `<text class="wing-unit" x="${wide / 2 + 2}" y="115.5">${new Option(unit).innerHTML}</text>`, `translate(${(control.value.toString().length - 1) * wide / 2} 0)`)}</g></g>` : '');
        };
        digits = counter(Number(control.value));
        if (control.matches('input')) handle(grip); else grip.remove();
        still();
        if (close) wake();
    }
    function still() {
        now.innerHTML = art(part());
        text.textContent = rolls ? '' : write(control.value) + unit;
        text.style.fontSize = `${Math.min(54, 200 / text.textContent.length)}px`;
    }
    async function wake() {
        try { wing = await engine(); } catch { return; } // the plain drawing does without it
        if (signal.aborted || svg) return;
        own.insertAdjacentHTML('beforeend', `<svg data-motion="canvas" viewBox="0 0 240 240">${art()}</svg>`);
        svg = own.lastElementChild;
        show(0); // before scan(), so the first frame already has it
        wing.scan();
    }

    // ---------- showing ----------
    function roll(now) {
        const { tens, ones, there } = digits.go(Math.max(0, now - then) / 1000, pace);
        then = now;
        wing?.lead(svg, { tens: tens / 10, ones: ones / 10 }, { time: 0 });
        frame = there ? 0 : requestAnimationFrame(roll);
    }
    /** The ring gets there in time seconds, and the digits in a little more under a finger. */
    function show(time, at = part()) {
        if (spoken && unit) control.setAttribute('aria-valuetext', write(control.value) + unit);
        const moves = ready() && !matchMedia('(prefers-reduced-motion: reduce)').matches && !document.documentElement.matches('.motion-paused, .fx-still');
        wing?.lead(svg, { value: at }, { time: moves ? time : 0 });
        if (rolls) {
            digits.to(Number(control.value), hold ? Math.ceil : undefined);
            pace = moves && Math.max(time, hold ? .14 : 0);
            if (!pace) roll(then); else if (!frame) { then = performance.now(); frame = requestAnimationFrame(roll); }
        }
        clearTimeout(later);
        if (ready()) later = setTimeout(still, 1000); else still(); // under the scene it has to be right only when the scene is put away
    }
    function update() { if (!hold) if (look === shape()) show(.6); else build(); }

    // ---------- the finger ----------
    function handle(grip) {
        const hear = (type, work) => { grip.addEventListener(type, work, { signal }); };
        const tell = type => control.dispatchEvent(new Event(type, { bubbles: true, composed: type === 'input' }));
        /** The mark goes to the finger, and the value to the nearest step. */
        const follow = (e, first) => {
            const { left, top, width } = own.getBoundingClientRect();
            const angle = mod(Math.atan2(e.clientX - left - width / 2, top + width / 2 - e.clientY) * 180 / Math.PI - from, 360);
            // Over the gap and past the ends the angle is counted on, so that nothing jumps from full to empty.
            if (first) hold.turn = angle > by / 2 + 180 ? angle - 360 : angle; else hold.turn += mod(angle - hold.last + 180, 360) - 180;
            hold.turn -= 360 * Math.trunc(hold.turn / (by + 360));
            hold.last = angle;
            const at = Math.max(0, Math.min(1, hold.turn / by));
            const was = control.value;
            // Through the setter of the browser: React replaces the one of the element, and would take our change for its own.
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(control, low + at * (high - low));
            if (control.value !== was) tell('input');
            show(Math.max(0, hold.till - performance.now()) / 1000, at);
        };
        hear('pointerdown', (e) => {
            if (e.button || hold || control.matches(':disabled')) return;
            grip.setPointerCapture(e.pointerId);
            control.focus({ focusVisible: false, preventScroll: true });
            hold = { was: control.value, till: performance.now() + 200 }; // a press goes there softly, and then nothing is between the finger and the mark
            follow(e, true);
        });
        hear('mousedown', (e) => { e.preventDefault(); }); // the browser would take the focus away from the control
        hear(RAW, (e) => { if (hold) follow(e); });
        hear('lostpointercapture', () => { // after pointerup and pointercancel too
            const { was } = hold;
            hold = undefined;
            if (control.value !== was) tell('change');
            show(.2);
        });
    }

    control.addEventListener('input', () => { if (!hold) show(.3); }, { signal });
    const watch = new MutationObserver(update); // <meter> and <progress> write their value into the attribute
    watch.observe(control, { attributes: true, attributeFilter: ['value', 'min', 'max', 'step'] });
    build();
    return {
        update,
        release() { watch.disconnect(); clearTimeout(later); cancelAnimationFrame(frame); },
        near(on) { close = on; if (on && !svg) return wake(); },
        colours: () => wing?.refresh(svg),
    };
};
