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
 * What it shows for a control is decided in one place, build(): the ends as the browser understands them, and whether the digits roll. They do when the
 * ends, the step and the number of this moment are whole and from 0 to 100. Any other number is a text, which is right at every moment.
 *
 * What moves is drawn twice from one template: plainly, which is there at once and is right without the engine, and as a scene, which takes its place
 * when it is ready. The ring, the scale and the mark are led by the painter, the digits by the counter in dial-move.js, where the finger is too.
 */
const BASE = 139.5; // the line the digits stand on
const SOFT = .03; // seconds: for the engine this is a hand, and the ring goes on with its speed until the picture is seen, see spring in painter.js
/** What a screen reader hears, and a note that it is ours, which a copy of the page has too: another text is the author's, and stays. */
const SAID = ['aria-valuetext', 'data-wing-said'];
const { fonts } = document; // held here, because Safari throws the listeners away together with an object that no script has
let count = 0;
const whole = v => Number.isInteger(v) && v >= 0 && v <= 100;
/** How many decimals a number has, also one that a script writes as 1e-7. More than 20 no browser has to show. */
const decimals = (v) => { const [digits, power = 0] = `${v}`.split('e'); return Math.min(20, Math.max(0, (digits.split('.')[1]?.length ?? 0) - power)); };

/** The interface of an element is described at the top of ui.js. */
export default (box, options, { signal, numbers: read, once, engine, calm }) => {
    const control = box.querySelector('input, meter, progress');
    if (!control) throw new Error('data-ui="dial" needs an <input>, a <meter> or a <progress>');
    const turns = control.matches('input'); // the others only show
    box.insertAdjacentHTML('beforeend', '<div class="wing-own" aria-hidden="true"></div>');
    const own = box.lastElementChild;
    const id = `wing-dial-${count += 1}`;
    let [close, look, seen, wing, svg] = []; // whether the box is near the screen, what the drawing was made for and how wide, the engine, our scene
    let [low, high, from, by, rolls, write, unit, art, now, text, wide, fit, value] = []; // see build
    let [later, wheels, digits, held] = [0]; // see move
    let changed = 0; // when a text last gave way to another one

    const part = () => Math.max(0, Math.min(1, (value - low) / (high - low) || 0));
    const shape = () => [control.min, control.max, control.step, control.position < 0, ...['unit', 'arc', 'ticks'].map(name => box.dataset[name])].join();
    const move = once('dial-move', () => import('./dial-move.js')).then((file) => {
        if (signal.aborted) return;
        wheels = () => file.wheels(value, (numbers) => { wing?.lead(svg, numbers, { time: 0 }); });
        if (turns) held = file.turning(own, control, signal, () => [from, by, low, high], update);
    });

    function build() {
        look = shape();
        digits?.stop();
        digits = undefined;
        // As the browser reads them: '' is an end that is not there, a word none at all, and when they stand upside down, the lower one is both.
        low = Number(control.min) || 0;
        high = Math.max(low, control.max === '' || Number.isNaN(Number(control.max)) ? 100 : control.max);
        [from, by] = read('arc', '-135 270', (v, i) => !i || (v > 0 && v <= 360)) ?? [-135, 270];
        unit = box.dataset.unit ?? '';
        const any = /^any$/i.test(control.step);
        // 0 = none: any, and what only shows on a scale of 0 to 1. On a longer one that counts in ones.
        const step = any || (!turns && high - low <= 1) ? 0 : control.step > 0 ? Number(control.step) : 1;
        rolls = step && !(control.position < 0) && [low, high, step, value].every(whole);
        // As many decimals as the step has, or the number where the steps begin. With any it is a thousandth of the scale, so that the number does not
        // change its length under a finger.
        const fine = Math.max(0, Math.ceil(3 - Math.log10(high - low || 1)));
        const least = any ? fine : Math.max(decimals(step), turns ? decimals(value) : 0);
        const numbers = lang => new Intl.NumberFormat(lang, { minimumFractionDigits: least, maximumFractionDigits: Math.max(any ? 0 : 3, fine, least) }).format;
        try { write = numbers(box.closest('[lang]')?.lang || undefined); } catch { write = numbers(); } // en_US is not a language
        fit = Math.min(54, ...[low, high].map(v => 200 / (write(v) + unit).length));
        const signs = Array.from({ length: 11 }, (_, i) => write(i % 10));

        const point = (r, turn) => `${(120 + r * Math.sin(turn * Math.PI / 180)).toFixed(2)} ${(120 - r * Math.cos(turn * Math.PI / 180)).toFixed(2)}`;
        /** The scale from its beginning to a part of it, as three arcs: one cannot go further than half round. spare: degrees more at both ends. */
        const arc = (r, to = 1, spare = 0) => `M${[0, 1, 2, 3].map(k => point(r, from - spare + k / 3 * (by * to + 2 * spare))).join(`A${r} ${r} 0 0 1 `)}`;
        // A few marks for one step, or one, or one for a few steps, so that they never crowd. The long ones stand at round steps.
        seen = own.clientWidth; // 0 in a hidden part of the page, see near
        const size = seen / 240 || 1;
        const steps = Number(((high - low) / step).toFixed(6)); // three times .1 is not quite .3
        const dense = [5, 4, 2, 1, .5, .2, .1, .05, .02, .01].find(k => Number.isInteger(steps * k) && steps * k < by * size * .42);
        const marks = read('ticks', '40', v => v > 0)?.[0] ?? (steps * dense || 100);
        const thin = Math.max(1.3, 1.3 / size);
        const scale = to => [[6, 1], [11, dense > 2 ? dense : marks % 10 ? 5 : 10]].map(([tall, every]) => {
            const r = 111 - tall / 2;
            return `<path stroke-width="${tall}" stroke-dasharray="${thin} ${by / marks * every * r * Math.PI / 180 - thin}" d="${arc(r, to, thin / r * 28.6)}"/>`;
        }).join('');

        svg = undefined;
        own.innerHTML = `<svg viewBox="0 0 240 240"><defs>
<linearGradient id="${id}-along" x1="40" x2="200" y1="150" y2="90" gradientUnits="userSpaceOnUse"><stop class="wing-from"/><stop class="wing-to" offset="1"/></linearGradient>
<radialGradient id="${id}-across" cx="120" cy="120" r="88" gradientUnits="userSpaceOnUse"><stop class="wing-clear" offset=".83"/><stop class="wing-lit" offset=".93"/><stop class="wing-clear" offset="1"/></radialGradient>
<pattern id="${id}" width="240" height="240" patternUnits="userSpaceOnUse"><path fill="url(#${id}-along)" d="M0 0H240V240H0z"/><path fill="url(#${id}-across)" d="M0 0H240V240H0z"/></pattern></defs>
<g class="wing-ticks">${scale()}</g><path class="wing-track" d="${arc(80)}"/><g class="wing-now"></g><text x="120" y="${BASE}">0</text><path class="wing-grip" d="${arc(92)}"/></svg>`;
        const [, , , now_, text_, grip] = own.firstElementChild.children;
        [now, text] = [now_, text_];
        wide = width();
        // The number and its unit stand in the middle together. A long one moves the number to the left, and when both are wider than the ring, they get
        // smaller: small is how much.
        const long = unit ? width(unit) : 0;
        const aside = unit ? wide / 4 + Math.max(0, long - 20) / 2 : 0;
        const far = write(high).length * wide / 2;
        const small = Math.min(1, 66 / Math.max(far + aside, far + 2 + long - aside));
        // From digit to digit in whole pixels of the screen, so that they are sharp where they stop: across, half a digit, and down a wheel, where the
        // next one is just out of sight, also in a tall typeface.
        const dots = size * small * devicePixelRatio;
        const [half, down] = [wide / 2, 58].map(v => Math.round(v * dots) / dots);

        /** What moves, for the engine, or plainly at a part of the scale. */
        art = (at) => {
            const live = at === undefined;
            const led = (name, keys, inside, here = '') => (live ? `<g data-move="keys" data-lead="${name}" data-origin="120 120" data-keys="${keys}">${inside}</g>` : `<g transform="${here}">${inside}</g>`);
            const sign = (x, y, text_) => `<text x="${x}" y="${BASE + y * down}">${text_}</text>`;
            /** A wheel with its digits under each other, plainly only the one that is seen. least: the first digit that shows. */
            const wheel = (x, digit, least) => (live ? signs.map((text_, k) => (k < least ? '' : sign(x, k, text_))).join('') : sign(x, 0, digit < least ? '' : signs[digit]));
            const tens = Math.floor(value / 10);
            // The pen begins a little before the scale and ends a little after it, otherwise a pixel past its end would shift the moments of all others.
            const spare = by < 360 ? thin : thin / 2; // where a circle closes, what lies before the beginning is seen at once
            const skip = 100 * spare / (by + 2 * spare);
            return (live ? `<defs><path id="${id}-brush" stroke-width="44" d="${arc(92, 1, spare)}"/>
<linearGradient id="${id}-fade" x2="0" y2="1"><stop/><stop offset=".2" stop-color="#fff"/><stop offset=".84" stop-color="#fff"/><stop offset="1"/></linearGradient>
<mask id="${id}-soft" maskUnits="userSpaceOnUse" x="${120 - 70 / small}" y="88" width="${140 / small}" height="62"><path fill="url(#${id}-fade)" d="M${120 - 70 / small} 88h${140 / small}v62H${120 - 70 / small}z"/></mask></defs>` : '')
                // The round start of the ring is a dot of its own: data-draw would cut it out of a closed ring like stairs.
                + led('value', '0 alpha:0; 1; 100', at === 0 ? '' : `<path class="wing-ring wing-root" stroke="url(#${id})" d="${arc(80, 1e-4)}"/>`)
                // One pen draws the ring and the scale, so they are one bitmap.
                + `<g ${live ? `data-move="keys" data-lead="value" data-draw="#${id}-brush" data-keys="0 draw:${skip}; 100 draw:${100 - skip}"` : ''}><g class="wing-ticks wing-done">${scale(at)}</g><path class="wing-ring" stroke="url(#${id})" d="${arc(80, at)}"/></g>`
                + led('value', `0 turn:${from}; 100 turn:${from + by}`, '<path class="wing-hand" d="M119 8h2V27.2a3 3 0 0 1 2 2.8V50a3 3 0 0 1-6 0V30a3 3 0 0 1 2-2.8z"/>', `rotate(${from + by * at} 120 120)`)
                + (rolls ? `<g ${live ? `mask="url(#${id}-soft)"` : ''} transform="translate(${120 - 120 * small} ${120 - 120 * small}) scale(${small})"><g transform="translate(${120 - aside} 0)">${led('tens', `0; 10 x:${half}; 90 x:${half}; 100 x:${2 * half}`,
                    led('ones loop', `0; 100 y:${-10 * down}`, wheel(0, value % 10, 0))
                    + led('tens', `0; 100 y:${-10 * down}`, wheel(-2 * half, tens, 1))
                    + led('tens', `0; 90; 100 y:${-down}`, sign(-4 * half, +live, live || tens > 9 ? signs[1] : ''))
                    + `<text class="wing-unit" x="${half + 2}" y="115.5">${new Option(unit).innerHTML}</text>`, `translate(${(`${value}`.length - 1) * half} 0)`)}</g></g>` : '');
        };
        if (!turns) grip.remove();
        tell();
        still();
        if (close) wake();
    }
    /** Of one digit, or of the unit. */
    function width(words = 0) {
        text.textContent = words;
        text.style.fontSize = '';
        text.classList.toggle('wing-unit', !!words);
        const px = text.getComputedTextLength();
        text.classList.remove('wing-unit');
        return px || 34;
    }
    /** The number, for the eye and for the ear. */
    function tell(soft) {
        const words = control.position < 0 ? '' : write(value) + unit;
        const next = rolls ? '' : words || '…';
        // A text that changes now and then does so softly: the right one is there at once, and the old one goes out. One that runs is only right.
        if (text.textContent && text.textContent !== next) {
            const now = performance.now();
            if (soft && now - changed > 150) {
                const was = text.cloneNode(true);
                text.after(was);
                was.animate({ opacity: [.7, 0] }, 120).onfinish = () => { was.remove(); };
                text.animate({ opacity: [.3, 1] }, 120);
            }
            changed = now;
        }
        text.textContent = next;
        text.style.fontSize = `${fit = Math.min(fit, 200 / text.textContent.length)}px`;
        speak(unit && words);
    }
    function speak(words) {
        const [old, ours] = SAID.map(name => control.getAttribute(name));
        if (old !== null && old !== ours) return;
        for (const name of SAID) if (words) control.setAttribute(name, words); else control.removeAttribute(name);
    }
    /** What lies under the scene. It has to be right only when the scene is put away. */
    function still() {
        clearTimeout(later);
        later = 0;
        now.innerHTML = art(held?.()?.[0] ?? part());
    }
    async function wake() {
        try { [wing] = await Promise.all([engine(), move]); } catch { return; } // the plain drawing does without it
        if (signal.aborted || svg) return;
        own.insertAdjacentHTML('beforeend', `<svg data-motion="canvas" viewBox="0 0 240 240">${art()}</svg>`);
        svg = own.lastElementChild;
        update(0); // before scan(), so the first frame already has it
        wing.scan();
    }

    /**
     * The control may have another value: the ring gets there in time seconds, and the digits with it. As long as a finger holds the ring, it has a place
     * and a time of its own, and what has to be built anew waits until it is gone.
     */
    function update(time = .6) {
        if (signal.aborted) return; // by a listener of the page, in the middle of a drag
        const finger = held?.();
        value = Number(Number(control.value).toPrecision(15)); // .07 * 100 is meant to be 7
        if (!finger && (look !== shape() || (rolls && !whole(value)))) { build(); return; }
        let at = part();
        let pace = 0;
        if (finger) [at, time, pace] = finger;
        const scene = svg?.matches('.is-motion');
        const now = !scene || calm();
        if (now) time = 0;
        tell(!now);
        if (rolls && whole(value)) (digits ??= wheels?.())?.to(value, now ? 0 : Math.max(time, pace), finger && Math.ceil);
        wing?.lead(svg, { value: at }, { time: finger && !now ? Math.max(time, SOFT) : time });
        if (scene) later ||= setTimeout(still, 1000); else still();
    }

    control.addEventListener('input', () => { update(.3); }, { signal });
    const watch = new MutationObserver(() => { update(); }); // <meter> and <progress> write their value into the attribute
    watch.observe(control, { attributes: true, attributeFilter: ['value', 'min', 'max', 'step'] });
    update();
    // The font of the page may come later, with digits of another width.
    fonts.addEventListener('loadingdone', () => { if (width() !== wide) look = ''; update(); }, { signal });
    return {
        update() { if (!held?.()) update(); }, // after a finger the value is read anyway
        release() { watch.disconnect(); clearTimeout(later); digits?.stop(); speak(''); },
        near(on) { close = on; if (on && !svg) return seen ? wake() : build(); },
        colours: () => wing?.refresh(svg),
        calm() { update(0); }, // the digits are led from here, so nobody else stops them
    };
};
