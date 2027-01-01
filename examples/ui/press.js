/*
 * Plays a tune on an electric piano into a WAV file, faster than one could listen. A worker of index.html and record.html, so that no frame of theirs
 * waits for it: on a phone this is the work of a tenth of a second and more.
 *
 *   in    { long, tones: [[note, from, hold, loud], …], marks, dust }   note as on a keyboard (MIDI); long, from and hold in seconds; marks: how many
 *                                                                       heights the wave wants; dust: a soft hiss and here and there a speck, as on a record
 *   out   { file, peaks }   a Blob, and how loud the tune is on the way, for data-peaks. Whatever else came in goes out again, so the page knows which one it is
 */
const RATE = 32000;

/** One sine, added to the sound: full after 8 ms, held, and then it dies away. Counted from the two samples before, because that is far faster than Math.sin. */
function sing(sound, pitch, from, hold, loud, fade) {
    const begin = Math.ceil(from * RATE);
    const end = Math.min(sound.length, Math.floor((from + hold + fade * 3) * RATE));
    const turn = 2 * Math.PI * pitch / RATE;
    const [twice, soft, held, less] = [2 * Math.cos(turn), .008 * RATE, (.01 + hold) * RATE, Math.exp(-1 / (fade * .45 * RATE))];
    const late = begin - from * RATE; // a stroke falls between two samples
    let [now, last, level] = [Math.sin(turn * late), Math.sin(turn * (late - 1)), loud];
    for (let i = begin; i < end; i += 1) {
        const at = i - begin + late;
        if (at > held) level *= less;
        sound[i] += now * (at < soft ? loud * at / soft : level);
        [now, last] = [twice * now - last, now];
    }
}

/** What a filter of Web Audio with the type "lowpass" does: it takes the edge off. */
function warm(sound, pitch) {
    const turn = 2 * Math.PI * pitch / RATE;
    const [cos, soft] = [Math.cos(turn), Math.sin(turn) / 2 / 10 ** (1 / 20)];
    const [b, a1, a2] = [(1 - cos) / 2 / (1 + soft), -2 * cos / (1 + soft), (1 - soft) / (1 + soft)];
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    for (let i = 0; i < sound.length; i += 1) {
        const x = sound[i];
        const y = b * (x + 2 * x1 + x2) - a1 * y1 - a2 * y2;
        sound[i] = y;
        [x2, x1, y2, y1] = [x1, x, y1, y];
    }
}

onmessage = ({ data: { long, tones, marks, dust, ...more } }) => {
    const sound = new Float32Array(RATE * long);
    for (const [note, from, hold, loud] of tones) {
        const pitch = 440 * 2 ** ((note - 69) / 12);
        // The note, an octave that dies sooner, and a short bell at the stroke.
        for (const [times, part, fade] of [[1, 1, 1.6], [2, .22, .8], [7.01, .05, .12]]) sing(sound, pitch * times, from, hold, loud * part, fade);
    }
    if (dust) for (let i = 0; i < sound.length; i += 1) sound[i] += (Math.random() - .5) * .006 + (Math.random() < 9 / RATE ? (Math.random() - .5) * .22 : 0);
    warm(sound, 4200);

    const size = 2 * sound.length;
    const head = new DataView(new ArrayBuffer(44)); // a WAV of one channel with 16 bits
    const text = (at, words) => [...words].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'RIFF'); head.setUint32(4, 36 + size, true); text(8, 'WAVEfmt '); head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
    head.setUint32(24, RATE, true); head.setUint32(28, 2 * RATE, true); head.setUint16(32, 2, true); head.setUint16(34, 16, true); text(36, 'data'); head.setUint32(40, size, true);
    let top = 0;
    for (const v of sound) top = Math.max(top, Math.abs(v));
    const wave = Int16Array.from(sound, v => v / top * 26000);

    const step = Math.floor(sound.length / marks);
    const loud = Array.from({ length: marks }, (_, i) => Math.sqrt(sound.subarray(i * step, (i + 1) * step).reduce((sum, v) => sum + v * v, 0) / step));
    postMessage({ ...more, file: new Blob([head, wave], { type: 'audio/wav' }), peaks: loud.map(v => Math.round(100 * v / Math.max(...loud))).join(' ') });
};
