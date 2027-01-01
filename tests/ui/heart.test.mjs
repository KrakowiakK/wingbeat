// The heart in a browser: node tests/ui/heart.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const HEART = '<label data-ui="heart"><input type="checkbox" name="like" aria-label="Like"></label>';
const LIKED = HEART.replace('aria-label', 'checked aria-label');
const PLACE = { css: 'body{margin:60px}' };
const box = '[data-ui]';
/** The accent of a light page: #b32b15 and its lighter and darker tones. */
const red = (r, g, b) => r > 90 && r - g > 60 && r - b > 60;
/** How much of a picture is red: inside the heart, and beyond the button, where only marks can be. The film has 20 px of the page around the button. */
const seen = (picture) => {
    const { w, h, scale } = picture;
    let [heart, beyond] = [0, 0];
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (red(...picture.at(x, y))) {
        const far = Math.hypot(x + .5 - w / 2, y + .5 - h / 2) / scale;
        if (far > 23) beyond += 1; else if (far < 15) heart += 1;
    }
    return { heart: heart / scale ** 2, beyond: beyond / scale ** 2 };
};
const film = async (t, name, work, tail = 900) => (await t.film(name, work, { of: box, spare: 20, tail })).map(picture => ({ ms: picture.ms, ...seen(picture) }));
const awake = async (t) => { await t.move([5, 5]); await t.move(t.at(box)); await t.ready(); await t.sleep(120); };
/**
 * How it stands in the end. Asked anew and not taken from the last picture of a film: Firefox without a window sometimes stands still for ten seconds
 * while it is photographed, also two or three times in a row, and such a picture is empty.
 */
const ends = (t, what, test) => t.until(what, async () => test((await t.shot('', { of: box, spare: 20 }).then(seen)).heart), 45000);
const FULL = 260; // px of a full heart, a little less than it has
const most = (frames, what) => Math.max(...frames.map(f => f[what]));
/** Once it has been full, it stays full: nobody sees it filled, empty and filled again. */
const once = (t, frames) => { const from = frames.findIndex(f => f.heart > FULL); if (from < 0 || frames.slice(from).some(f => f.heart < FULL * .75)) t.fail(`${from < 0 ? 'never full' : 'filled, and then empty again'}: ${frames.map(f => Math.round(f.heart)).join(' ')}`); };
/**
 * A film from an empty heart to a full one, with marks or without. Firefox sometimes stands still for ten seconds while it is photographed, and then the
 * film is over too early or has missed the marks: such a one says nothing and is taken again, three times at most.
 */
const whole = async (t, name, work, { tail = 900, marks = true, before = () => {} } = {}) => {
    for (let more = t.kind === 'firefox' ? 3 : 0; ; more -= 1) {
        await before();
        const frames = await film(t, name, work, tail);
        if (!more || (frames.at(-1).heart > FULL && (!marks || most(frames, 'beyond') >= 8))) return frames;
    }
};

tests({
    async 'a like of a person: it fills on the way, beats, and marks fly beyond the button'(t) {
        const frames = await whole(t, 'heart-like', () => t.click(box), { async before() { await t.open(HEART, PLACE); await awake(t); } });
        once(t, frames);
        if (t.kind.startsWith('chrome') && !frames.some(f => f.heart > 60 && f.heart < 200)) t.fail('it did not fill, it was full at once');
        if (most(frames, 'beyond') < 8) t.fail(`${most(frames, 'beyond')} px of marks beyond the button`);
        if (most(frames, 'heart') < frames.at(-1).heart * 1.1) t.fail('it did not swell');
        if (frames.at(-1).beyond) t.fail('a mark stayed');
        await t.rests();
    },
    async 'the colour rises evenly, and the beat has no corners'(t) {
        await t.open(HEART, { ...PLACE, engine: false });
        await t.sleep(300);
        await t.click(box);
        // The plain drawing has the pen and the beat of the scene, and its clock can be stopped: no speed of a computer plays a part.
        const [pen, scale] = await t.run(`(() => {
            window.all = document.querySelector('.wing-icon').getAnimations({ subtree: true });
            for (const one of all) one.pause();
            const corners = all.flatMap(one => one.effect.getKeyframes()).filter(key => key.scale && key.computedOffset < 1 && key.easing === 'linear');
            return [all.find(one => one.effect.getKeyframes().some(key => key.strokeDashoffset)).effect.getTiming().duration, corners.length];
        })()`);
        if (scale) t.fail(`${scale} parts of the beat begin and end at full speed`);
        const areas = [];
        for (let i = 0; i <= 20; i += 1) {
            await t.run(`all.forEach(one => { one.currentTime = one.effect.getKeyframes().some(key => key.strokeDashoffset) ? ${pen * .999 * i / 20} : 0; })`);
            areas.push(seen(await t.shot('', { of: box, spare: 20 })).heart);
        }
        const steps = areas.slice(1).map((v, i) => v - areas[i]);
        // A swell: it grows to the greatest step and falls after it. Whatever goes the other way is a knock.
        const top = steps.indexOf(Math.max(...steps));
        const knocks = steps.slice(1).reduce((sum, v, i) => sum + Math.max(0, i < top ? steps[i] - v : v - steps[i]), 0);
        if (knocks > FULL * .05) t.fail(`${Math.round(knocks)} px of knocks in the steps of the colour: ${steps.map(Math.round).join(' ')}`);
        t.logs(); // Firefox says that the engine is missing
    },
    async 'the pen ends where all is covered, so a like taken back is seen from the first frame on'(t) {
        await t.open(LIKED, { ...PLACE, engine: false });
        await t.sleep(300);
        const areas = [];
        for (const left of [0, .015, .1]) {
            await t.run(`document.querySelector('.wing-pen').style.strokeDashoffset = ${left}`);
            areas.push(seen(await t.shot('', { of: box, spare: 20 })).heart);
        }
        if (areas[0] < FULL || areas[1] < areas[0] - 2) t.fail(`the pen ends too soon: ${areas} px`);
        if (areas[2] > areas[0] * .97) t.fail(`a tenth of the way back changes only ${areas[0] - areas[2]} of ${areas[0]} px`);
        t.logs(); // Firefox says that the engine is missing
    },
    async 'taken back, or set by the page: no marks and no beat'(t) {
        await t.open(LIKED, PLACE);
        await awake(t);
        const back = await film(t, 'heart-back', () => t.click(box), 700);
        if (most(back, 'beyond')) t.fail('marks when the like was taken back');
        await ends(t, 'nothing red any more', heart => !heart);
        await t.sleep(1000); // a change soon after a press counts as the answer to it
        const page = await film(t, 'heart-page', () => t.run("(document.querySelector('input').checked=true,import('/wingbeat/ui/ui.js').then(m=>m.update(document.querySelector('[data-ui]'))))"), 700);
        once(t, page);
        if (most(page, 'beyond')) t.fail('marks, and nobody has pressed');
        if (most(page, 'heart') > page.at(-1).heart * 1.03) t.fail('a beat, and nobody has pressed');
    },
    async 'a tap before there is a scene fills it once'(t) {
        await t.open(HEART, PLACE);
        await t.sleep(700);
        const frames = await film(t, 'heart-tap', () => t.click(box, { finger: t.kind !== 'webkit' }), 1200);
        if (t.kind !== 'firefox') once(t, frames);
        await ends(t, 'a full heart', heart => heart >= FULL);
    },
    async 'fast clicks turn the pen back where it is, and the last one counts'(t) {
        await t.open(HEART, PLACE);
        await awake(t);
        const frames = await film(t, 'heart-fast', async () => { for (let i = 0; i < 5; i += 1) { await t.click(box); await t.sleep(130); } }, 1000);
        await ends(t, 'a like after five clicks', heart => heart >= FULL);
        const leap = Math.max(...frames.slice(1).map((f, i) => Math.abs(f.heart - frames[i].heart) / Math.max(1, (f.ms - frames[i].ms) / 16.7)));
        if (t.kind.startsWith('chrome') && leap > 110) t.fail(`${Math.round(leap)} px changed in one frame`);
    },
    async 'a button whose aria-pressed the page changes'(t) {
        const begin = async () => {
            await t.open('<button type="button" data-ui="heart" aria-pressed="false" aria-label="Like"></button>', PLACE);
            await t.run("document.querySelector('button').addEventListener('click',e=>setTimeout(b=>b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true'),150,e.currentTarget))");
            await awake(t);
        };
        const frames = await whole(t, 'heart-button', () => t.click(box), { tail: 1100, before: begin });
        once(t, frames);
        if (most(frames, 'beyond') < 8) t.fail('no marks for the like of a person');
        await t.sleep(1000);
        const page = await whole(t, 'heart-button-page', async () => { for (const on of [false, true]) { await t.run(`document.querySelector('button').setAttribute('aria-pressed','${on}')`); await t.sleep(400); } }, { tail: 500, marks: false });
        if (most(page, 'beyond') || page.at(-1).heart < FULL) t.fail('the page changed the attribute: no marks, but full');
    },
    async 'the plain drawing and the scene look the same, so nothing jumps when they change places'(t) {
        for (const html of [HEART, LIKED]) {
            await t.open(html, PLACE);
            await t.sleep(400);
            const plain = await t.shot('', { of: '.wing-icon', spare: 0 });
            await awake(t);
            const scene = await t.shot('', { of: '.wing-icon', spare: 0 });
            const n = scene.differs(plain, 24);
            if (n > 8) t.fail(`${n} px differ (${html === HEART ? 'empty' : 'full'})`);
        }
    },
    async 'many at rest have no canvas, and a scene goes to sleep'(t) {
        await t.open(`<div style="display:flex;flex-wrap:wrap;gap:8px">${HEART.repeat(40)}</div>`);
        await t.sleep(600);
        if ((await t.scenes()).canvases) t.fail('a canvas at rest');
        for (let i = 1; i < 12; i += 1) { await t.move(t.at(`${box}:nth-child(${i})`)); await t.sleep(160); }
        const { canvases } = await t.scenes();
        if (!canvases || canvases > 4) t.fail(`${canvases} canvases`);
        await t.move([5, 500]);
        await t.sleep(6600);
        const left = await t.scenes();
        if (left.canvases) t.fail(`${left.canvases} canvases after six seconds`);
        await t.rests();
    },
    async 'a heart at work keeps its scene until its last mark is gone, also when it is pressed again in the middle'(t) {
        // Five of different sizes, so that no scene can go from one to another. The first has been awake for longest when the fifth wants a place.
        const five = Array.from({ length: 5 }, (_, i) => `<span style="--ui-size:${44 + 4 * i}px">${HEART}</span>`).join('');
        const scenes = () => t.run("[...document.querySelectorAll('.wing-icon')].map(own=>+own.matches('.is-scene')).join('')");
        const wake = i => t.run(`document.querySelectorAll('[data-ui]')[${i}].dispatchEvent(new PointerEvent('pointerdown'))`);
        const press = "document.querySelector('input').click()"; // without a pointer, so it stays the one unused for longest
        for (const [name, work, keeps] of [
            ['at rest', async () => {}, false],
            ['600 ms after a like', async () => { await t.run(press); await t.sleep(600); }, true],
            ['a like taken back after 500 ms, 200 ms later', async () => { await t.run(press); await t.sleep(500); await t.run(press); await t.sleep(200); }, true],
            ['two seconds after a like', async () => { await t.run(press); await t.sleep(2000); }, false],
        ]) {
            await t.open(`<div style="display:flex;gap:20px">${five}</div>`, PLACE);
            for (let i = 0; i < 4; i += 1) { await wake(i); await t.until(`scene ${i + 1}`, async () => (await scenes())[i] === '1'); }
            await work();
            await wake(4);
            await t.until('a scene for the fifth', async () => (await scenes())[4] === '1');
            const now = await scenes();
            if (now !== (keeps ? '10111' : '01111')) t.fail(`${name}: ${now}`);
        }
    },
    async 'a page whose styles may come only from files: the marks fly, and the browser has nothing to say'(t) {
        await t.open(HEART, { ...PLACE, head: `<script>window.broken=[];document.addEventListener('securitypolicyviolation',e=>{if(e.effectiveDirective!=='style-src-elem')broken.push(e.effectiveDirective+' '+e.sourceFile+':'+e.lineNumber)})</script><meta http-equiv="Content-Security-Policy" content="style-src 'self'">` });
        await awake(t);
        const frames = await film(t, 'heart-strict', () => t.click(box));
        await ends(t, 'a full heart', heart => heart >= FULL);
        const { beyond } = seen(await t.shot('', { of: box, spare: 20 }));
        if (beyond || (t.kind !== 'firefox' && most(frames, 'beyond') < 8)) t.fail(`marks beyond the button: ${most(frames, 'beyond')} px, at the end ${beyond}`);
        if (await t.run('broken.length')) t.fail(await t.run('broken.join()')); // a <style> is one of Playwright, for its screenshots
    },
    async 'a scene at the edge of the page brings no scrollbar'(t) {
        await t.open(`<div style="display:flex;justify-content:flex-end">${HEART}</div>`, { css: 'body{margin:0}' });
        await awake(t);
        const [all, seen] = await t.run('[document.documentElement.scrollWidth,innerWidth]');
        if (all > seen) t.fail(`the page is ${all - seen} px wider than the window`);
    },
    async 'without the engine it still works, in a form too'(t) {
        await t.open(`<form>${HEART}<button type="reset">Reset</button></form>`, { ...PLACE, engine: false });
        await t.sleep(300);
        const frames = await film(t, 'heart-plain', () => t.click(box));
        once(t, frames);
        if (await t.run("new FormData(document.forms[0]).get('like')") !== 'on') t.fail('the form does not have it');
        await t.click('[type=reset]');
        await t.sleep(700);
        const { heart } = seen(await t.shot('heart-reset', { of: box, spare: 20 }));
        if (heart) t.fail(`${heart} px red after the form was reset`);
        await t.logs();
    },
    async 'data-plain never asks for the engine'(t) {
        await t.open(HEART.replace('"heart"', '"heart" data-plain'), PLACE);
        await t.click(box);
        await t.sleep(900);
        if (await t.loaded()) t.fail('it did');
        if (seen(await t.shot('', { of: box, spare: 20 })).heart < FULL) t.fail('it is not full');
    },
    async 'reduced motion and a paused page: the end state at once'(t) {
        const check = async (name) => {
            const frames = await film(t, `heart-${name}`, () => t.click(box), 500);
            if (frames.some(f => f.beyond || (f.heart > 20 && f.heart < FULL))) t.fail(`${name}: something moved: ${frames.map(f => Math.round(f.heart)).join(' ')}`);
            if (frames.at(-1).heart < FULL) t.fail(`${name}: it is not full`);
        };
        await t.open(HEART, PLACE);
        await t.run("document.documentElement.classList.add('motion-paused')");
        await t.sleep(200);
        await check('paused');
        if (t.kind === 'firefox') return;
        await t.media({ calm: true });
        await t.open(HEART, PLACE);
        await check('calm');
        await t.media({});
    },
    async 'forced colours: the outline and the full heart are seen'(t) {
        if (!t.kind.startsWith('chrome')) return; // Safari has no forced colours, and Firefox no way to switch them on from here
        for (const dark of [false, true]) {
            await t.media({ forced: true, dark });
            await t.open(HEART + LIKED, { ...PLACE, dark });
            const shot = await t.shot(`heart-forced${dark ? '-dark' : ''}`, { of: 'body', spare: 0 });
            const ground = shot.at(1, 1);
            const other = shot.count((...c) => Math.max(...c.map((v, i) => Math.abs(v - ground[i]))) > 100);
            if (other < 200) t.fail(`${other} px stand out`);
        }
        await t.media({});
    },
    async 'the size is there before the script, also with a long text and from right to left'(t) {
        const html = `${HEART}<label data-ui="heart"><input type="checkbox"><span>Zu meinen Lieblingsliedern hinzufügen</span></label>`;
        const sizes = "[...document.querySelectorAll('[data-ui]')].map(e=>{const r=e.getBoundingClientRect();return [r.height]}).join()";
        for (const dir of ['ltr', 'rtl']) {
            await t.open(html, { dir, ui: false });
            const before = await t.run(sizes);
            await t.open(html, { dir });
            if (before !== await t.run(sizes)) t.fail(`${dir}: ${before} -> ${await t.run(sizes)}`);
        }
        const order = await t.run("(()=>{const b=document.querySelectorAll('[data-ui]')[1];return b.querySelector('.wing-icon').getBoundingClientRect().left>b.querySelector('span').getBoundingClientRect().left})()");
        if (!order) t.fail('from right to left the heart comes first, on the right');
    },
    async 'taken back by a person, and the form is reset a moment later: the heart is full again without a beat'(t) {
        await t.open('<form><label data-ui="heart" data-plain><input type="checkbox" checked aria-label="Like"></label></form>');
        const BEATS = "document.querySelector('.wing-own>svg').getAnimations().filter(one=>one.effect.getKeyframes().some(key=>'scale' in key&&key.scale!=='none')).length";
        await t.click('input'); await t.sleep(400);
        await t.run("(document.querySelector('form').reset(),1)"); await t.sleep(80);
        if (!await t.run("document.querySelector('.wing-own>svg').matches('.is-on')")) t.fail('it is not full again');
        if (await t.run(BEATS)) t.fail('it beats as if a person had liked it');
        await t.click('input'); await t.sleep(400); await t.click('input'); await t.sleep(80);
        if (await t.run(BEATS) !== 1) t.fail('a like of a person does not beat any more');
    },
    async 'in a line of text it lies as high as a Copy button'(t) {
        await t.open(`<p>A line <button type="button" data-ui="copy" data-text="x"><span>Copy</span></button>
            <label data-ui="heart"><input type="checkbox" aria-label="Like"></label>
            <label data-ui="heart"><input type="checkbox"><span>Like</span></label></p>`);
        const middles = await t.run("[...document.querySelectorAll('[data-ui]')].map(e => e.getBoundingClientRect()).map(r => r.top + r.height / 2)");
        if (middles.some(m => Math.abs(m - middles[0]) > 3)) t.fail(`the middles lie at ${middles}`);
    },
});
