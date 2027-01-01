/*
 * Wave: a slider in the shape of a sound. The control is an <input type="range">, which lies over the picture without a look of its own and does the
 * pointer, the keys and the finger. Made with HTML and CSS, without the engine, because that was measured to be cheaper.
 *
 *   <div data-ui="wave" data-for="#song" data-format="time" data-peaks="12 30 55 80 60 42 33 70 95"><input type="range" max="214" value="0" aria-label="Position in the song"></div>
 *
 *   data-peaks    how loud the sound is from the beginning to the end, 0 to 100, 48 to 120 numbers; without them the marks are even
 *   data-for      a selector of the <audio> or <video>: the wave goes with it, and what a person sets is where it goes on
 *   data-format   "time": screen readers hear "1 minute, 23 seconds" instead of 83, in the language of the page
 *
 * While somebody holds the handle it is under the pointer, whatever the sound says in the meantime, and between the steps of the input too. Everything else
 * that moves it, a press further away, a key, a script, is made up softly in about 0.2 s. After another data-for, or another <audio> under the same name,
 * update() takes that sound and lets the old one go.
 * A narrower wave has fewer marks, not thinner ones. While a sound plays, the handle moves only when it has gone a third of a pixel of the screen, so a
 * song of three minutes takes few paints a second, and nothing is laid out anew.
 */
const HARD = 42; // how hard the handle is drawn to its place: like the edge ahead in pill.js, which says more about it
const GROW = .25; // s: the marks take the heights of another sound

/** 83 -> "1 minute, 23 seconds". */
const spoken = (seconds, lang) => {
    const [m, s] = [Math.floor(seconds / 60), Math.floor(seconds % 60)];
    const part = (n, unit) => new Intl.NumberFormat(lang, { style: 'unit', unit, unitDisplay: 'long' }).format(n);
    return new Intl.ListFormat(lang, { type: 'unit' }).format([m && part(m, 'minute'), (s || !m) && part(s, 'second')].filter(Boolean));
};

/** The interface of an element is described at the top of ui.js. */
export default (box, options, { signal, calm, find, warn }) => {
    const input = box.querySelector('input[type="range"]');
    if (!input) throw new Error('data-ui="wave" needs an <input type="range"> inside');
    box.insertAdjacentHTML('beforeend', '<div class="wing-own" aria-hidden="true"><svg><path/></svg><svg><path/></svg><i></i></div>');
    const own = box.lastElementChild;
    const on = (el, types, work, stop = signal) => { for (const type of types.split(' ')) el.addEventListener(type, work, { signal: stop }); };
    let sound; // null without data-for
    let deaf; // stops the listeners on the sound
    let other = false; // it is another one than the value of the input belongs to
    let [wide, tall] = [0, 0]; // the room for the marks, in px
    let [aim, to] = [0, 0]; // where the handle belongs, 0..1, and the whole pixel of the screen there
    let [off, speed, turn] = [0, 0, 0]; // how far from there it is drawn, in the same measure; how fast this changes, and how fast that does
    let held = input.matches(':active') ? -1 : null; // the pointer that somebody has on it; -1: made again in the middle of a drag, its number is not known yet
    let [finger, touch, grip] = [0, 0, 0]; // where that pointer is, 0..1 and beyond; where it was when the handle went with it last; how far from it the handle belongs
    let room = null; // where the marks lie in the window, and their direction, when it was taken
    let near = false;
    let [timer, frame, last] = [0, 0, 0]; // what comes next; the time of the last frame, 0 = at rest
    let [time, said, heard, moved, ran] = [0, 0, 0, 0, false]; // our own clock of the sound; what the sound said last, when, when that was new, and whether it went on
    let waits = 0; // frames in which the sound stood still although it plays
    let written = 0; // when the value was written while playing
    let spelt = false; // aria-valuetext is ours
    let [drawn, start, wanted, grown] = [[], [], [], 1]; // the heights of the marks: now, at the start of a change, and at its end; how much of it is done

    const range = () => { const min = Number(input.min); return [min, (Number(input.max || 100) - min) || 1]; };
    const within = (v, low = 0, high = 1) => Math.max(low, Math.min(high, v));
    const part = (value) => { const [min, all] = range(); return within((value - min) / all); };
    const plays = () => near && held === null && sound && !sound.paused && !sound.ended;
    /** Where it stands it lies on a whole pixel of the screen, because there its line is sharp. */
    const sharp = (at) => { const dots = wide * devicePixelRatio; return dots && held === null && !plays() ? Math.round(at * dots) / dots : at; };

    const paint = () => { own.style.setProperty('--wing-at', within(to + off)); };
    /** From now on the handle belongs there. Softly: it is drawn where it was, and makes up the rest; otherwise it is there at once. */
    const draw = (at, softly = true) => {
        const next = sharp(aim = at);
        if (calm()) [off, speed, turn] = [0, 0, 0]; else if (softly && wide) off += to - next;
        to = next;
        if (off) wake();
        paint();
    };
    /** Where the sound is. Browsers say it in steps (Firefox 25 times a second) or some ms beside the truth, so a clock of ours goes evenly and follows them. */
    const listen = (now) => {
        const pause = (now - heard) / 1000;
        heard = now;
        if (said !== (said = sound.currentTime)) moved = now;
        const runs = now - moved < 100; // otherwise it waits for its file
        const step = runs && ran ? pause * sound.playbackRate : 0;
        time += step;
        ran = runs;
        waits = runs ? 0 : waits + 1;
        const beside = said - time;
        const leap = Math.abs(beside) > .3;
        time += leap ? beside : Math.max(-step, beside * (1 - Math.exp(-3 * pause))); // it waits for a sound that is late, and does not go back to it
        draw(part(time), leap);
    };
    /** One frame. The handle makes up its way like the edges of a pill, and the marks grow. */
    const go = (now) => {
        frame = 0;
        const step = within((now - last) / 1000, 0, 1 / 30);
        last = now;
        if (plays()) { listen(now); note(now); }
        const push = speed + HARD * off;
        const bend = (turn + HARD * (speed + push)) / 2;
        const left = Math.exp(-HARD * step);
        off = (off + (push + bend * step) * step) * left;
        speed = (push + 2 * bend * step) * left - HARD * off;
        turn = 2 * bend * left - HARD * (2 * speed + HARD * off);
        if (Math.abs(off) * wide < .05 && Math.abs(speed) * wide < 5) [off, speed, turn] = [0, 0, 0];
        if (grown < 1) { grown = Math.min(1, grown + step / GROW); rows(); }
        paint();
        follow();
    };
    const wake = () => {
        clearTimeout(timer);
        last ||= performance.now();
        frame ||= requestAnimationFrame(go);
    };
    /** When to look again: in every frame on the way, and when the handle has gone a third of a pixel of the screen while a sound plays. */
    const follow = () => {
        clearTimeout(timer);
        if (off || grown < 1) { wake(); return; }
        if (!plays()) { if (!frame) last = 0; return; }
        const rest = waits > 60 ? 250 : 333 / Math.abs(wide * devicePixelRatio * sound.playbackRate / range()[1]) - 8; // ms
        if (rest < 12) wake(); else timer = setTimeout(wake, Math.min(500, rest));
    };
    const say = () => {
        const time = box.dataset.format === 'time';
        const text = lang => { input.setAttribute('aria-valuetext', spoken(input.valueAsNumber, lang)); };
        if (time) try { text(box.closest('[lang]')?.lang || undefined); } catch { text(); } else if (spelt) input.removeAttribute('aria-valuetext'); // en_US is not a language
        spelt = time;
    };
    /**
     * The value is for forms and screen readers, and once a second is enough for them; into a song that somebody listens to with the focus here they say
     * nothing. It is written with the setter of the element, so that React knows this value and hears every other one.
     */
    const note = (now = Infinity) => {
        if (now - written < 1000) return;
        written = performance.now();
        input.value = sound.currentTime;
        if (now === Infinity || !input.matches(':focus')) say();
    };
    /** Takes the sound that data-for leads to now. */
    const tune = () => {
        const { for: name } = box.dataset;
        const next = name ? find(name) : null;
        if (next === sound) return;
        deaf?.abort();
        sound = next?.play ? next : null;
        if (name && !sound) throw new Error(`data-for="${name}" of a wave leads to no <audio> or <video>`);
        if (!sound) return;
        other = true;
        deaf = new AbortController();
        on(sound, 'play playing pause ended ratechange seeked durationchange', again, deaf.signal);
    };
    /** What is true now: the sound says it, or the input, when nothing is known about the sound yet or when a script may have set the value (mine). */
    const show = (mine) => {
        tune();
        if (held !== null) return; // it comes again when the pointer goes
        if (Number.isFinite(sound?.duration)) input.max = sound.duration;
        if (other) input.value = sound.currentTime;
        other = false;
        if (mine || !sound?.duration) { draw(part(input.valueAsNumber)); say(); } else { time = said = sound.currentTime; heard = performance.now(); draw(part(time)); note(); }
        waits = 0;
        follow();
    };

    /** show() when nobody listens for its mistakes: data-for leads nowhere any more. */
    const again = () => { if (!signal.aborted) try { show(); } catch (problem) { warn(problem); } };

    /** The marks: 2 px wide, 3 px apart, on whole pixels; each one as high as the loudest moment it stands for. */
    const mark = () => {
        const count = Math.floor((wide + 3) / 5);
        if (count < 2) return;
        const peaks = (box.dataset.peaks || '50').trim().split(/[\s,]+/).map(Number);
        const end = peaks.length - 1;
        const high = (at) => { const i = within(at, 0, end), from = Math.floor(i); return peaks[from] + (peaks[Math.ceil(i)] - peaks[from]) * (i - from); };
        const spread = Math.max(0, peaks.length / count - 1) / 2;
        wanted = Array.from({ length: count }, (_, i) => {
            const at = i * end / (count - 1);
            const top = Math.max(high(at - spread), high(at + spread), ...peaks.slice(Math.max(0, Math.ceil(at - spread)), Math.floor(at + spread) + 1));
            return Math.max(0, top / 100 * (tall / 2 - 2) - 1);
        });
        // Another sound: they grow. Another size, or the first time: at once.
        grown = drawn.length === count && near && !calm() && wanted.some((half, i) => half !== drawn[i]) ? 0 : 1;
        if (grown) rows(); else { start = drawn; wake(); }
    };
    const rows = () => {
        const part = grown * grown * (3 - 2 * grown);
        drawn = part < 1 ? wanted.map((half, i) => start[i] + (half - start[i]) * part) : wanted;
        const from = Math.round((wide - drawn.length * 5 + 3) / 2) + 1;
        const marks = drawn.map((half, i) => `M${from + i * 5} ${(tall / 2 - half).toFixed(1)}v${(2 * half + .01).toFixed(2)}`).join('');
        for (const path of own.querySelectorAll('path')) path.setAttribute('d', marks);
    };
    const size = new ResizeObserver(([{ contentRect: { width, height } }]) => { [wide, tall, drawn] = [width, height, []]; mark(); to = sharp(aim); paint(); });
    size.observe(own.firstElementChild);

    const take = (e) => {
        held = e.pointerId;
        room = { ...own.getBoundingClientRect().toJSON(), back: getComputedStyle(own).direction === 'rtl' };
        reach(e);
        [touch, grip] = [within(finger), 0];
    };
    const reach = ({ clientX }) => { const x = (clientX - room.left) / (room.width || 1); finger = room.back ? 1 - x : x; };
    /**
     * Under the pointer, and not in the steps of the input: browsers put the middle of their thumb there, so the value says where the handle is to half a
     * step, and the pointer says the rest. On its way out of this half step the pointer comes before the value. The handle goes as far as the pointer
     * goes, at once; only what lay between them when somebody took it is made up softly, and so is the way to a press somewhere else.
     */
    const pull = (sure) => {
        const at = part(input.valueAsNumber);
        const half = input.step === 'any' ? 0 : (Number(input.step) || 1) / range()[1] / 2;
        const next = within(finger + grip);
        if (!sure && Math.abs(next - at) > half) return;
        const there = within(next, at - half, at + half);
        if (at > 0 && at < 1) grip = there - finger; // not 0 only where a browser holds its thumb in another way
        to += within(finger) - touch;
        touch = within(finger);
        draw(within(there));
    };

    // A finger and a mouse are both primary, and the first one keeps it.
    on(input, 'pointerdown', (e) => { if (e.isPrimary && !e.button && (held === null || held === e.pointerId)) take(e); });
    on(window, 'pointermove', (e) => {
        if (held === -1 && e.target === input && e.isPrimary && e.buttons & 1) take(e);
        if (e.pointerId === held) { reach(e); pull(false); }
    });
    on(window, 'pointerup pointercancel', (e) => {
        if (held !== -1 && e.pointerId !== held) return;
        held = null;
        setTimeout(again); // what has changed in the meantime; the change event, which sets the sound, comes before that
    });
    on(input, 'input', () => {
        if (held === null) draw(part(input.valueAsNumber)); else pull(true);
        say();
        if (sound?.videoWidth) sound.currentTime = input.value;
    });
    on(input, 'change', () => { if (sound) sound.currentTime = input.value; });
    on(input, 'focus', again);
    tune();
    other = false; // the first sound takes nothing from the value that the author has written
    if (held === null) show(); else draw(part(input.valueAsNumber));
    return {
        update() { mark(); show(sound?.paused); },
        release() { size.disconnect(); clearTimeout(timer); cancelAnimationFrame(frame); deaf?.abort(); if (spelt) input.removeAttribute('aria-valuetext'); },
        near(close) { near = close; show(); },
    };
};
