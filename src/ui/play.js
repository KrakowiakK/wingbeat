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
/** sound -> what its buttons share: boxes, those buttons; controls, whether its author gave it the browser's; on, whether it plays and its start was heard. */
const sounds = new Map();
const plays = sound => !sound.paused && !sound.ended;

/** What is true now, on all the buttons of a sound. */
const show = (sound) => { for (const box of sounds.get(sound).boxes) box.setAttribute('aria-pressed', plays(sound)); };
/** One button that hides the browser's own controls is enough; when the last of them goes, they are as the author had them. */
const tidy = (sound, { boxes, controls }) => { sound.controls = controls && [...boxes].every(box => 'keep' in box.dataset); };
const hear = ({ type, target: sound }) => {
    const mine = sounds.get(sound);
    mine.on = false;
    show(sound);
    if (type !== 'play' || !plays(sound)) return; // the event comes later than play(), and by then a pause() may have undone it
    // One that plays and was not heard yet was asked for after this one, so it stays, and pauses this one in a moment.
    for (const [other, { on }] of sounds) if (on) other.pause();
    mine.on = true;
};

/** The interface of an element is described at the top of ui.js. */
export default (box, options, { signal, find }) => {
    let sound = null; // without data-for there is none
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
            sounds.set(sound, { boxes: new Set(), controls: sound.controls, on: plays(sound) });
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
    update();
    return { update, release: leave };
};
