/*
 * Copy: a button that copies a text, or does another job, and shows how it goes: idle, busy, done or fail, and idle again.
 *
 *   <pre><code>npm run build</code></pre>
 *   <button type="button" data-ui="copy" data-done="Copied" data-fail="Not copied"><span>Copy code</span></button>
 *
 * The text: data-text, or else what data-copy="#id" points to, or else the <pre> or <code> in the same parent. ui:run comes before the job:
 * preventDefault() stops it, detail.text may be replaced, also by a promise, detail.wait(promise) waits for that instead of copying. Then ui:done or
 * ui:fail. The label is HTML and stays the name of the button; only the icon is a picture. An <svg> of the author in the button is the idle icon.
 */
import { icon } from './icon.js';

const [SOON, LEAST] = [150, 500]; // ms: a shorter job shows no spinner, and a spinner that has come stays this long
const SHOWN = { done: 1600, fail: 2400 };
const WORDS = { done: 'Copied', fail: 'Not copied', busy: 'Working' };

// ---------- the plain icon, in a frame of 20 by 20; what moves is in copy-scene.js ----------
const FRAME = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">';
const SHEETS = '<path d="M4.2 13.17A2 2 0 0 1 2.75 11.25v-6.5a2 2 0 0 1 2-2h6.5a2 2 0 0 1 1.92 1.45M6.75 8.75a2 2 0 0 1 2-2h6.5a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2h-6.5a2 2 0 0 1-2-2"/>';
const mark = (d, more = '') => `<path d="${d}" stroke="var(--wing-mark)" stroke-width="2" ${more}/>`;
/** still: nothing may move; drawn: a tick or a cross appears with one stroke, because no scene shows how it comes. */
const plain = (state, still, drawn) => ({
    // A spinner that may not turn would look broken, so three dots stand for it.
    busy: still ? mark('M4.5 10h0M10 10h0M15.5 10h0') : `<circle cx="10" cy="10" r="7" stroke-width="2" stroke-opacity=".25"/>${mark('M5.985 15.734A7 7 0 0 1 5.985 4.266')}`,
    done: mark('M4.11 10.71L8 14.6L15.96 5.76', drawn),
    fail: mark('M5.62 5.62L14.38 14.38M5.62 14.38L14.38 5.62', drawn),
})[state];

// ---------- the job ----------
/** The text of the box, or of another place: the value of a field, otherwise what a reader sees there. The value of an <li> is a number. */
function source({ dataset: { text, copy }, parentNode }, find) {
    if (text !== undefined) return text;
    const from = copy ? find(copy) : parentNode.querySelector(':scope > pre, :scope > code');
    return typeof from?.value === 'string' ? from.value : (from?.innerText ?? from?.textContent)?.replace(/\n$/, '');
}
/** Has to begin in the click itself: Safari allows nothing later, so a text that is yet to come goes in as a promise. */
async function write(text, box) {
    const { clipboard } = navigator;
    if (typeof text !== 'string') {
        const late = Promise.resolve(text).then((t) => { if (t == null) throw new Error('nothing to copy'); return `${t}`; });
        if (clipboard?.write) return clipboard.write([new ClipboardItem({ 'text/plain': late.then(t => new Blob([t], { type: 'text/plain' })) })]);
        text = await late; // a browser that takes no promise remembers the click for a few seconds
        if (!box.isConnected) throw new Error('the button has gone'); // by now the visitor may have copied something else
    }
    if (clipboard) return clipboard.writeText(text);
    // A page without https has only this. Heard before the page, which may add something to whatever is copied, and only now: the next one is the visitor's.
    let done;
    const hear = (e) => { e.clipboardData.setData('text/plain', text); e.preventDefault(); e.stopImmediatePropagation(); done = true; };
    document.addEventListener('copy', hear, true);
    try { if (!document.execCommand('copy') || !done) throw new Error('copying is not allowed here'); } finally { document.removeEventListener('copy', hear, true); }
}
const sleep = ms => new Promise((go) => { setTimeout(go, ms); });
const running = new WeakMap(); // button -> its job, [the outcome, what it gave]: one that is made again in the middle goes on with it

/** The interface of an element is described at the top of ui.js. */
export default (box, options, page) => {
    const { signal, find, calm, say } = page;
    let state = 'idle';
    let locked = false; // from the accepted click until its outcome is visible
    let timers = [];
    let film; // what moves, once it has been loaded
    const later = (work, ms) => { timers.push(setTimeout(work, ms)); };
    const stop = () => { timers.splice(0).forEach(clearTimeout); };
    const own = (name) => {
        box.insertAdjacentHTML('beforeend', `<span class="wing-own ${name}" aria-hidden="true"></span>`);
        return box.lastElementChild;
    };

    const label = [...box.children].find(node => !node.matches('.wing-own, svg'));
    const given = box.querySelector(':scope > svg')?.cloneNode(true);
    for (const side of ['width', 'height']) given?.setAttribute(side, 20);
    const sheets = given?.outerHTML ?? SHEETS;
    const paint = drawn => (state === 'idle' ? sheets + (given ? '' : mark('M6.75 8.75v6.5')) : plain(state, calm(), drawn));
    const it = icon(box, `${FRAME}${paint()}</svg>`, page, {
        async scene() {
            const { motion } = await page.once('copy-scene', () => import('./copy-scene.js'));
            film ??= motion(box, it, body, label ? [[label, () => !box.matches('[data-said], [data-small]')], [word, () => box.matches('[data-said]')]] : [], signal);
            return film.scene(FRAME, sheets, given);
        },
        show() { film.stand(state); },
        ready() { film.begin(); },
    });
    const word = label && own('wing-word');
    const body = 'shrink' in box.dataset && own('wing-body');

    const text = to => box.dataset[to] ?? WORDS[to];
    const show = (to) => {
        const change = () => {
            state = box.dataset.state = to;
            const said = !!(word && SHOWN[to] && text(to)); // data-done="" keeps the label
            if (said) word.textContent = text(to);
            // Attributes and not classes, because a framework writes the whole class anew.
            box.toggleAttribute('data-said', said);
            box.toggleAttribute('data-small', !!body && to === 'busy' && !calm());
            it.plain.innerHTML = paint(it.ready || calm() ? '' : 'pathLength="1"');
        };
        if (it.ready) film.go(to, change); else {
            const place = node => node.getBoundingClientRect().left;
            const before = word && [label, word].map(place);
            change();
            it.sync();
            // The text that goes out does so where it was, and not in the place where it waits for the next time.
            if (word) { const out = +!box.matches('[data-said]'), x = `${before[out] - place([label, word][out])}px`; [label, word][out].animate({ translate: [x, x] }, 100); }
        }
        it.busy = to !== 'idle';
    };
    signal.addEventListener('abort', stop);
    const clean = () => { for (const name of ['state', 'said', 'small']) delete box.dataset[name]; };
    clean(); // it may be a copy of a button that was busy
    box.dataset.state = state;

    /** An outcome that comes while nobody can see the page waits for the visitor. */
    const seen = async () => { while (document.hidden && !signal.aborted) await new Promise((go) => { document.addEventListener('visibilitychange', go, { once: true, signal }); signal.addEventListener('abort', go); }); };
    const tell = (name, detail) => box.dispatchEvent(new CustomEvent(`ui:${name}`, { bubbles: true, cancelable: name === 'run', detail }));

    box.addEventListener('click', (e) => {
        if (e.defaultPrevented || locked) return;
        stop();
        const jobs = [];
        const detail = { wait(job) { jobs.push(job); Promise.resolve(job).catch(() => {}); } }; // one that nobody waits for any more may fail in silence
        let why = new Error('nothing to copy, give data-text, data-copy="#id" or a <pre> beside the button');
        try { detail.text = source(box, find); } catch (problem) { why = problem; } // no selector; the page may still give a text
        locked = true; // already now, because the page may click in its listener
        const go = tell('run', detail);
        if (signal.aborted) return; // the page has made the button again
        if (!go) {
            locked = false;
            if (state !== 'idle') show('idle');
            return;
        }
        const empty = !jobs.length && detail.text == null;
        if (empty) console.warn('wingbeat ui:', why.message, box);
        const job = (empty ? Promise.reject(why) : jobs.length ? Promise.all(jobs) : write(detail.text, box)).then(result => ['done', result], error => ['fail', error]);
        running.set(box, job);
        job.then(() => { running.delete(box); });
        finish(job, SOON);
    }, { signal });
    /** From the start of a job to its outcome, and back to rest. soon: ms until the spinner. */
    async function finish(job, soon) {
        locked = true;
        let began;
        later(() => { began = performance.now(); show('busy'); }, soon);
        later(() => { say(text('busy')); }, 1000);
        const [end, result] = await job;
        if (signal.aborted) return; // the button has left the page, or was made again
        tell(end, result);
        if (began) await sleep(began + LEAST - performance.now());
        else {
            stop();
            await it.wait(100); // a first tap wakes the scene, and the tick is worth this moment
        }
        await seen();
        if (signal.aborted) return;
        stop();
        show(end);
        say(text(end));
        locked = false;
        later(() => { show('idle'); }, SHOWN[end]);
    }
    if (running.has(box)) finish(running.get(box), 0);

    return {
        update() {},
        release() {
            it.release();
            clean();
        },
        near: it.near,
        colours: it.colours,
        calm(on) {
            it.calm(on);
            it.plain.innerHTML = paint();
        },
    };
};
