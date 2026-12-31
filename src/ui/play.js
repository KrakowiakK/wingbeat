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
 * of a headset and a script of the page show too. A sound that starts pauses the others that have such a button.
 */
const sounds = new Map(); // box -> its sound

/** The interface of an element is described at the top of ui.js. */
export default (box, options, { signal }) => {
    const { for: name, keep } = box.dataset;
    if (!name) return { update() {}, release() {} };
    const sound = document.querySelector(name);
    if (!sound?.play) throw new Error(`data-for="${name}" of a play button leads to no <audio> or <video>`);
    const show = () => { box.setAttribute('aria-pressed', !sound.paused && !sound.ended); };
    const { controls } = sound;
    if (keep === undefined) sound.controls = false;
    sounds.set(box, sound);
    for (const type of ['play', 'pause', 'ended', 'emptied']) sound.addEventListener(type, show, { signal });
    sound.addEventListener('play', () => { for (const other of sounds.values()) if (other !== sound) other.pause(); }, { signal });
    box.addEventListener('click', async () => {
        if (!sound.paused && !sound.ended) { sound.pause(); return; }
        try { await sound.play(); } catch (problem) {
            if (problem.name === 'AbortError') return; // paused before it had begun
            sound.pause(); // a file that cannot be played counts as playing until somebody says otherwise
            console.warn('wingbeat ui:', problem.message, sound);
        }
    }, { signal });
    show();
    return {
        update: show,
        release() { sounds.delete(box); sound.controls = controls; },
    };
};
