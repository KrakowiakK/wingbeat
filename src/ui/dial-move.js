/*
 * What the dial needs only when it moves, so it comes after the first drawing: the wheels of the counter and the finger on the ring.
 *
 * The digits are led from here, a number a frame, and not by the painter like the ring, because their way has to be exact: from 68 to 100 nobody may
 * read 189, and from 19 to 28 neither 29 nor 10.
 */
const mod = (v, by) => ((v % by) + by) % by;

/**
 * The numbers that show between two, one after another. The ones turn in the direction of the change and never more than once round. The tens are
 * spread over the steps where the ones do not carry, so what is read only grows, or only falls: 68, 99, 100 and not 68, 89, 99, 90, 100.
 * fit: Math.ceil turns the tens as soon as it can, for digits that have to keep up with a finger.
 */
export function way(from, to, fit = Math.round) {
    if (from > to) return way(to, from, fit === Math.ceil ? Math.floor : fit).reverse();
    const ones = (to - from) % 10;
    const tens = Math.floor((to - from) / 10);
    const carry = 10 - from % 10; // the step that ends with a 0
    const free = carry > ones ? ones : ones - 1;
    if (!free) return [...Array.from({ length: tens + 1 }, (_, i) => from + 10 * i), ...(ones ? [to] : [])];
    return Array.from({ length: ones + 1 }, (_, i) => from + i + 10 * fit(tens * (i < carry ? i : i - 1) / free));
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
            const [on, back] = [plan(stops, at, speed, value, fit), plan([...stops].reverse(), stops.length - 1 - at, -speed, value, fit)];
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

/** Lets a counter run until it has arrived; send gets its numbers, a frame at a time, as the parts of a turn that data-lead wants. */
export function wheels(value, send) {
    const it = counter(value);
    let [frame, then, pace] = [0, 0, 0];
    const step = (now) => {
        const { tens, ones, there } = it.go(Math.max(0, now - then) / 1000, pace);
        then = now;
        send({ tens: tens / 10, ones: ones / 10 });
        frame = there ? 0 : requestAnimationFrame(step);
    };
    const stop = () => { cancelAnimationFrame(frame); frame = 0; };
    return {
        stop,
        to(value, time, fit) {
            it.to(value, fit);
            pace = time;
            if (!time) { stop(); step(then); } else if (!frame) { then = performance.now(); frame = requestAnimationFrame(step); }
        },
    };
}

const RAW = 'onpointerrawupdate' in globalThis ? 'pointerrawupdate' : 'pointermove'; // the first comes before the painter begins its frame
/**
 * The finger on .wing-grip inside own turns an <input type="range">. scale() gives where the dial begins and how far it goes, in degrees, and the ends
 * of its values; show() is called after every move, and show(.2) once after the end. Returns a function: undefined, or, as long as a finger holds the
 * dial, the part of the scale it is at, how many seconds the mark has to get there, and how many the digits. Turned slowly, they roll from one number to
 * the next. The faster the numbers come, the shorter that is, and from 25 a second on they change at once: a wheel that turns without a stop cannot
 * be read, and it would be behind the finger.
 */
export function turning(own, control, signal, scale, show) {
    let hold; // { id of the pointer, was, turned: whether the finger has changed the value, last, turn, part, till, came: when it last did, pace: for the digits }
    const hear = (type, work) => { own.addEventListener(type, (e) => { if (e.target.matches('.wing-grip')) work(e); }, { signal }); };
    const tell = type => control.dispatchEvent(new Event(type, { bubbles: true, composed: type === 'input' }));
    /** The mark goes to the finger, and the value to the nearest step. */
    const follow = (e, first) => {
        const { left, top, width, height } = own.getBoundingClientRect();
        const [from, by, low, high] = scale();
        const angle = mod(Math.atan2(e.clientX - left - width / 2, top + height / 2 - e.clientY) * 180 / Math.PI - from, 360);
        if (!first && angle === hold.last) return; // Safari says it again when something else on the page has moved
        // Over the gap and past the ends the angle is counted on, so that nothing jumps from full to empty.
        if (first) hold.turn = angle > by / 2 + 180 ? angle - 360 : angle; else hold.turn += mod(angle - hold.last + 180, 360) - 180;
        hold.turn -= 360 * Math.trunc(hold.turn / (by + 360));
        hold.last = angle;
        hold.part = Math.max(0, Math.min(1, hold.turn / by));
        const was = control.value;
        // Through the setter of the browser: React replaces the one of the element, and would take our change for its own. Rounded, because Firefox
        // keeps a hair beside a step as it is: -3e-17.
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(control, low + Number((hold.part * (high - low)).toPrecision(9)));
        if (control.value !== was) {
            hold.pace = Math.min(.09, Math.max(0, (e.timeStamp - hold.came - 40) * .0014));
            hold.came = e.timeStamp;
            hold.turned = true;
            tell('input');
        }
        show();
    };
    const end = () => {
        const { was, turned } = hold;
        hold = undefined;
        if (turned && control.value !== was) tell('change'); // otherwise a script has set it, and the page knows
        show(.2);
    };
    hear('pointerdown', (e) => {
        if (e.button || hold || control.matches(':disabled')) return;
        control.focus({ focusVisible: false, preventScroll: true });
        if (control.matches(':disabled') || !own.isConnected) return; // by a listener of the page, just now
        e.target.setPointerCapture(e.pointerId);
        hold = { id: e.pointerId, was: control.value, till: performance.now() + 200, came: 0, pace: 0 }; // a press goes there softly, and then nothing is between the finger and the mark
        follow(e, true);
    });
    hear('mousedown', (e) => { e.preventDefault(); }); // the browser would take the focus away from the control
    // Also the end: the page has disabled the control, or the mouse was let go where the browser did not see it (over its own menu).
    hear(RAW, (e) => { if (e.pointerId === hold?.id) if (!e.buttons || control.matches(':disabled')) end(); else follow(e); });
    hear('lostpointercapture', (e) => { if (e.pointerId === hold?.id) end(); }); // after pointerup and pointercancel too
    // Made again in the middle of a drag, because a patch has thrown our node out: the control is still there, and its page hears the end.
    signal.addEventListener('abort', () => { if (hold && control.isConnected) end(); });
    return () => hold && [hold.part, Math.max(0, hold.till - performance.now()) / 1000, hold.pace];
}
