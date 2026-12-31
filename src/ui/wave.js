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
 * A narrower wave has fewer marks, not thinner ones. While a sound plays, the handle moves only when it has gone a third of a pixel, so a song of three
 * minutes takes a few paints a second, and nothing is laid out anew.
 */
const TRAVEL = 280; // ms: the way of the handle to a place further away, for example after a click

/** 83 -> "1 minute, 23 seconds". */
const spoken = (seconds, lang) => {
    const [m, s] = [Math.floor(seconds / 60), Math.floor(seconds % 60)];
    const part = (n, unit) => new Intl.NumberFormat(lang, { style: 'unit', unit, unitDisplay: 'long' }).format(n);
    return new Intl.ListFormat(lang, { type: 'unit' }).format([m && part(m, 'minute'), (s || !m) && part(s, 'second')].filter(Boolean));
};

/** The interface of an element is described at the top of ui.js. */
export default (box, options, { signal, calm }) => {
    const input = box.querySelector('input[type="range"]');
    if (!input) throw new Error('data-ui="wave" needs an <input type="range"> inside');
    const { for: name, format } = box.dataset;
    const sound = name ? document.querySelector(name) : null;
    if (name && !sound?.play) throw new Error(`data-for="${name}" of a wave leads to no <audio> or <video>`);
    box.insertAdjacentHTML('beforeend', '<div class="wing-own" aria-hidden="true"><svg><path/></svg><svg><path/></svg><i></i></div>');
    const own = box.lastElementChild;
    const on = (el, types, work) => { for (const type of types.split(' ')) el.addEventListener(type, work, { signal }); };
    let [wide, tall] = [0, 0]; // the room for the marks, in px
    let at = 0; // where the handle is drawn, 0..1
    let held = false; // somebody has the pointer on it
    let fresh = false; // and has not moved it yet
    let until = 0; // when the handle will have arrived
    let near = false;
    let wait = 0;
    let written = 0; // when the value was written while playing

    const range = () => { const min = Number(input.min); return [min, (Number(input.max || 100) - min) || 1]; };
    /** A place far away is travelled to, wherever the change comes from. What somebody drags is under the pointer, also while it is still on its way. */
    const draw = (value) => {
        const now = performance.now();
        const [min, all] = range();
        const to = Math.max(0, Math.min(1, (value - min) / all));
        if ((fresh || !held) && Math.abs(to - at) * wide > 12) until = now + TRAVEL;
        fresh = false;
        at = to;
        own.style.transitionDuration = `${calm() ? 0 : Math.max(0, until - now)}ms`;
        own.style.setProperty('--wing-at', at);
    };
    const say = () => { if (format === 'time') input.setAttribute('aria-valuetext', spoken(input.valueAsNumber, box.closest('[lang]')?.lang || undefined)); };
    const show = () => { if (!held) draw(input.valueAsNumber); };
    /** The sound says where it is. The value is for forms and screen readers, and once a second is enough for them. */
    const hear = (now = Infinity) => {
        draw(sound.currentTime);
        if (now - written > 1000) { written = performance.now(); input.value = sound.currentTime; }
    };
    /** Follows the sound for as long as it plays: the next look comes when the handle has gone a third of a pixel. */
    const follow = () => {
        clearTimeout(wait);
        if (!near || sound.paused || sound.ended) return;
        const speed = wide * sound.playbackRate / range()[1]; // px in a second
        wait = setTimeout(() => requestAnimationFrame((now) => { if (signal.aborted) return; if (!held) hear(now); follow(); }), Math.min(500, 333 / Math.abs(speed) - 8));
    };

    /** The marks: 2 px wide, 3 px apart, on whole pixels; each one as high as the loudest moment it stands for. */
    const mark = () => {
        const count = Math.floor((wide + 3) / 5);
        if (count < 2) return;
        const peaks = (box.dataset.peaks || '50').trim().split(/[\s,]+/).map(Number);
        const last = peaks.length - 1;
        const high = (at) => { const i = Math.max(0, Math.min(last, at)), from = Math.floor(i); return peaks[from] + (peaks[Math.ceil(i)] - peaks[from]) * (i - from); };
        const spread = Math.max(0, peaks.length / count - 1) / 2;
        const from = Math.round((wide - count * 5 + 3) / 2) + 1;
        const marks = Array.from({ length: count }, (_, i) => {
            const at = i * last / (count - 1);
            const top = Math.max(high(at - spread), high(at + spread), ...peaks.slice(Math.max(0, Math.ceil(at - spread)), Math.floor(at + spread) + 1));
            const half = Math.max(0, top / 100 * (tall / 2 - 2) - 1);
            return `M${from + i * 5} ${(tall / 2 - half).toFixed(1)}v${(2 * half + .01).toFixed(2)}`;
        }).join('');
        for (const path of own.querySelectorAll('path')) path.setAttribute('d', marks);
    };
    const size = new ResizeObserver(([{ contentRect: { width, height } }]) => { [wide, tall] = [width, height]; mark(); });
    size.observe(own.firstElementChild);

    on(input, 'pointerdown', () => { held = fresh = true; });
    on(window, 'pointerup pointercancel', () => { held = false; });
    on(input, 'input', () => {
        draw(input.valueAsNumber);
        say();
        if (sound?.videoWidth) sound.currentTime = input.value;
    });
    on(input, 'focus', () => { if (sound && !held) hear(); say(); });
    if (sound) {
        const learn = () => { if (Number.isFinite(sound.duration)) input.max = sound.duration; hear(); follow(); };
        on(input, 'change', () => { sound.currentTime = input.value; });
        on(sound, 'play playing pause ended ratechange', () => { if (!held) hear(); follow(); });
        on(sound, 'seeked', () => { if (!held) { hear(); say(); } });
        on(sound, 'durationchange', learn);
        if (sound.duration) learn(); else show();
    } else show();
    say();
    return {
        update() { mark(); show(); },
        release() { size.disconnect(); clearTimeout(wait); },
        near(close) { near = close; if (sound) { if (close && !held && sound.duration) hear(); follow(); } },
    };
};
