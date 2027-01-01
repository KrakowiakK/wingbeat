/*
 * Play: a button that plays and pauses the <audio> or <video> named in data-for. The sign is drawn by CSS alone: a triangle of two halves that part into
 * two bars. Made without the engine, because that was measured to be cheaper.
 *
 *   <audio id="song" src="/song.mp3" controls></audio>
 *   <button type="button" data-ui="play" data-for="#song" aria-pressed="false" aria-label="Play"></button>
 *
 *   data-for    a selector of the sound or the film. Without it the page itself changes aria-pressed, and the sign follows
 *   data-keep   the browser's own controls stay beside the button
 *
 * The name stays "Play" in both states, because aria-pressed already says the rest. The state comes from the sound itself, so the end of a song, the keys
 * of a headset and a script of the page show too. A sound that starts pauses the others that have such a button; of several started at once the last one
 * plays on. After another data-for, or another <audio> under the same name, update() lets the old sound go: it plays on without the button.
 */
const EVENTS = ['play', 'pause', 'ended', 'emptied'];
/** How far the two halves of the sign have parted, 0..1: numbers, so that a browser can add them up. One that cannot changes the sign at once. */
const HALVES = ['--wing-left', '--wing-right'];
const SOFT = 'registerProperty' in CSS;
if (SOFT) for (const name of HALVES) try { CSS.registerProperty({ name, syntax: '<number>', inherits: true, initialValue: '0' }); } catch { /* there is another copy of this file */ }
/** sound -> what its buttons share: boxes, those buttons; controls, whether its author gave it the browser's; on, the number of its start, 0 = it does not play. */
const sounds = new Map();
let starts = 0;
const plays = sound => !sound.paused && !sound.ended;

/** What is true now, on all the buttons of a sound. */
const show = (sound) => { for (const box of sounds.get(sound).boxes) box.setAttribute('aria-pressed', plays(sound)); };
/** One button that hides the browser's own controls is enough; when the last of them goes, they are as the author had them. */
const tidy = (sound, { boxes, controls }) => { sound.controls = controls && [...boxes].every(box => 'keep' in box.dataset); };
/** Of those that play, the one that started last goes on. */
const settle = () => { const last = Math.max(...[...sounds.values()].map(({ on }) => on)); for (const [sound, { on }] of sounds) if (on && on < last) sound.pause(); };
const hear = ({ type, target: sound }) => {
    const mine = sounds.get(sound);
    const on = type === 'play' && plays(sound); // the event comes later than play(), and by then a pause() may have undone it
    mine.on = on ? starts += 1 : 0;
    show(sound);
    if (on) setTimeout(settle); // the news of others, which the page has stopped or started in the same moment, is still on its way
};

/** The interface of an element is described at the top of ui.js. */
export default (box, options, { signal, find, calm }) => {
    let sound = null; // without data-for there is none
    const pressed = () => box.getAttribute('aria-pressed') === 'true';
    let parted;
    let busy = 0; // until when a half is on its way
    /**
     * The sign is the new one at once, and what is added to it, the way back to the old one, melts away; the left half goes a little ahead. Pressed
     * again on the way, the new way is added to what is left of the old one, so the halves turn round with the speed they have; it begins faster then,
     * otherwise they would first go almost to the end. A transition would stop them dead.
     */
    const part = () => {
        if (parted === (parted = pressed()) || !SOFT || calm()) return;
        const now = performance.now();
        const easing = now < busy ? 'cubic-bezier(.15, 0, .3, 1)' : 'cubic-bezier(.4, 0, .2, 1)';
        busy = now + 200;
        HALVES.forEach((name, i) => { box.animate({ [name]: [parted ? -1 : 1, 0] }, { duration: 180, delay: 20 * i, fill: 'backwards', easing, composite: 'add' }); });
    };
    const watch = new MutationObserver(part);
    const leave = () => {
        const mine = sounds.get(sound);
        if (!mine?.boxes.delete(box)) return;
        tidy(sound, mine);
        if (mine.boxes.size) return;
        sounds.delete(sound);
        for (const type of EVENTS) sound.removeEventListener(type, hear);
    };
    const update = () => {
        const name = box.dataset.for;
        const next = name ? find(name) : null;
        if (next !== sound) leave();
        sound = next?.play ? next : null;
        if (!sound) {
            if (!name) return;
            box.setAttribute('aria-pressed', false);
            throw new Error(`data-for="${name}" of a play button leads to no <audio> or <video>`);
        }
        if (!sounds.has(sound)) {
            sounds.set(sound, { boxes: new Set(), controls: sound.controls, on: plays(sound) ? starts += 1 : 0 });
            for (const type of EVENTS) sound.addEventListener(type, hear);
        }
        const mine = sounds.get(sound);
        mine.boxes.add(box);
        tidy(sound, mine);
        show(sound);
    };
    box.addEventListener('click', async () => {
        const mine = sound;
        if (!mine) return;
        if (plays(mine)) { mine.pause(); return; }
        try { await mine.play(); } catch (problem) {
            if (problem.name === 'AbortError') return; // paused before it had begun
            mine.pause(); // a file that cannot be played counts as playing until somebody says otherwise
            console.warn('wingbeat ui:', problem.message, mine);
        }
    }, { signal });
    update(); // may throw, so nothing watches before it
    parted = pressed();
    watch.observe(box, { attributeFilter: ['aria-pressed'] });
    return { update, release() { watch.disconnect(); leave(); } };
};
