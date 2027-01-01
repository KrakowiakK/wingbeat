/*
 * The heart: liked or not. The control is a checkbox, or a <button> whose aria-pressed the page changes.
 *
 *   <label data-ui="heart"><input type="checkbox" name="like" aria-label="Like"></label>
 *   <label data-ui="heart"><input type="checkbox" name="like"><span>Like</span></label>
 *   <button type="button" data-ui="heart" aria-pressed="false" aria-label="Like"></button>
 *
 * A broad pen colours it in with one stroke, from the tip up. It is wider than the heart, so its round front is all that moves: with a thin one, which
 * went to and fro, the edge of the colour was now on the left and now on the right from one frame to the next. When the like is taken back, the same
 * pen goes back, also halfway. When a person liked, the heart beats twice, and marks like those of the dial fly out; the page itself, a form that was
 * reset and a like taken back make no such noise. The plain SVG has the same pen in CSS, so a press that comes before the scene looks almost the same.
 */
import { icon } from './icon.js';

const SHAPE = 'M12 7.4C12.9 5.3 14.7 4 16.8 4 19.7 4 21.9 6.3 21.9 9.2 21.9 13.9 17.2 17 12 20.9 6.8 17 2.1 13.9 2.1 9.2 2.1 6.3 4.3 4 7.2 4 9.3 4 11.1 5.3 12 7.4z';
const PEN = 'M17 37C18.5 30 8 26 11.5 17'; // it ends as soon as all is covered: what it did beyond that was a wait before the colour began to go
const TONE = [0, .5, .5, .8]; // the stops of the two halves, light on the left and shaded behind the fold; their colours are in the CSS
let count = 0;

/** The drawing in a frame of 24 by 24. of: the beginning of its ids; the others: what the engine is told about its parts. */
const art = (of, { beat = '', ink = '', fill = `mask="url(#${of}mask)"`, more = '' } = {}) => `<svg viewBox="0 0 24 24"><defs><linearGradient id="${of}tone" gradientUnits="userSpaceOnUse" x1="1.3" x2="22.7" y1="0" y2="0">${TONE.map((at, i) => `<stop offset="${at}" class="wing-tone-${i}"/>`).join('')}</linearGradient><mask id="${of}mask" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><path id="${of}pen" class="wing-pen" d="${PEN}" pathLength="1"/></mask></defs>${more}<g ${beat}><path class="wing-line" ${ink} d="${SHAPE}"/><g ${fill}><path class="wing-full" fill="url(#${of}tone)" stroke="url(#${of}tone)" d="${SHAPE}"/></g></g></svg>`;

const BEAT = [[0, 1], [14, .88], [34, 1.16], [52, .98], [68, 1.06], [84, .995], [100, 1]]; // per cent of the time, size. At each it comes to rest
/** For the plain drawing: the spring of data-lead, and the "ease" of data-keys. */
const [SPRING, EASE] = ['cubic-bezier(.2, .1, .2, 1)', 'cubic-bezier(.333, 0, .667, 1)'];
const MARKS = Array.from({ length: 14 }, (_, i) => `<path class="wing-spark" d="M12 -1V${i % 2 ? -9 : -14}" transform="rotate(${i * 360 / 14} 12 12.5)"/>`).join('');
const scene = () => art('-', {
    more: `<g data-move="cue" data-cue="like" data-every=".5" data-delay=".14" data-each=".002" data-draw data-keys="0 draw:0/ease-out wipe:0/ease-in; 100 draw:100 wipe:100">${MARKS}</g>`,
    beat: `data-move="cue" data-cue="like" data-every=".75" data-origin="12 13" data-keys="${BEAT.map(([at, s]) => `${at} s:${s}`).join('; ')}"`,
    ink: 'data-move="keys" data-lead="on" data-keys="0; 88; 100 alpha:0"',
    fill: 'data-move="keys" data-lead="on" data-draw="#-pen"',
});

/** The interface of an element is described at the top of ui.js. */
export default (box, options, page) => {
    const { signal, calm } = page;
    const control = box.querySelector('input') ?? box;
    const liked = () => control.checked ?? control.getAttribute('aria-pressed') === 'true';
    let shown = liked();
    let [mine, since] = [-1e4, -1e4]; // when a person pressed it last, and when the marks flew
    const it = icon(box, art(`wing-heart-${count += 1}-`), page, {
        scene,
        show(svg) {
            svg.querySelector('[data-each]').style.display = 'none'; // the marks are there only in motion. In the text of the scene a strict page would refuse it
            it.core.lead(svg, { on: +shown }, { time: 0 });
        },
    });
    it.plain.classList.toggle('is-on', shown);
    let ends; // a timer
    /** The scene keeps its place from the click until the last mark is gone, counted anew from every change. The beat, the longest of all, takes 750 ms. */
    const work = () => { clearTimeout(ends); it.busy = true; ends = setTimeout(() => { it.busy = false; }, 900); };

    async function change(e) {
        const now = performance.now();
        const person = now - mine < 1000 && (control === box || e?.type === 'change'); // a button answers later; a checkbox says it itself
        // A finger presses and lets go before there is a scene: a moment later the marks can fly.
        if (person && liked() !== shown) await it.wait(120);
        const on = liked();
        if (signal.aborted || on === shown) return;
        shown = on;
        work();
        const pen = it.plain.querySelector('.wing-pen');
        const was = getComputedStyle(pen).strokeDashoffset;
        it.plain.classList.toggle('is-on', on);
        if (it.ready) {
            // A little beyond the beginning, so that the pen does not linger in the tip on its way back.
            it.core.lead(it.svg, { on: on ? 1 : -.06 }, { time: .35 });
            if (on && person) it.core.play(it.svg, 'like');
            // Marks that are on the way go back too; a heart that has almost calmed down does not beat again.
            else if (!on && now - since < 350) it.core.play(it.svg, 'like', { back: true });
        } else {
            it.sync();
            if (!calm()) {
                pen.animate([{ strokeDashoffset: was }, {}], { duration: 350, easing: SPRING });
                if (on && person) it.plain.animate({ scale: BEAT.map(([, s]) => s), offset: BEAT.map(([at]) => at / 100), easing: EASE }, 750);
            }
        }
        if (on && person) since = now;
    }
    box.addEventListener('click', () => { mine = performance.now(); work(); }, { signal, capture: true });
    control.addEventListener('change', change, { signal });
    const watch = new MutationObserver(change);
    watch.observe(control, { attributeFilter: ['aria-pressed', 'checked'] });
    return { update: change, release() { watch.disconnect(); clearTimeout(ends); it.release(); }, near: it.near, colours: it.colours, calm: it.calm };
};
