/*
 * Copy: a button that copies a text and shows how it went: idle, busy, done or fail. Only the icon is a picture, the label is HTML.
 *
 *   <button type="button" data-ui="copy" data-text="npm run build" data-done="Copied" data-fail="Not copied"><span>Copy code</span></button>
 *
 * Not finished: it copies data-text and announces the outcome, the icon wakes and falls asleep, but it shows no state yet.
 */
import { icon } from './icon.js';

const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M8 5.5V4.5h11.5V16h-1"/><rect data-move="cue" data-cue="done" data-keys="0; 40 y:-2; 100" data-every=".3" x="4.5" y="8" width="11.5" height="11.5" rx="2"/></svg>';

/** The interface of an element is described at the top of ui.js. */
export default (box, options, page) => {
    const it = icon(box, ICON, page);
    box.addEventListener('click', async () => {
        const { text = '', done = 'Copied', fail = 'Not copied' } = box.dataset;
        try { await navigator.clipboard.writeText(text); } catch { page.say(fail); return; }
        page.say(done);
        if (it.ready) (await page.engine()).play(it.svg, 'done');
    }, { signal: page.signal });
    return { update() {}, release: it.release, near: it.near, colours: it.colours };
};
