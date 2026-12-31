// The dial in a browser: node tests/ui/dial.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { counter, way } from '../../src/ui/dial-move.js';
import { tests } from './kit.mjs';

const dial = (value, { attrs = 'data-unit="%"', more = '', caption = '<small>Humidity</small>' } = {}) => `<div data-ui="dial" ${attrs}><input type="range" min="0" max="100" value="${value}" aria-label="Humidity" ${more}>${caption}</div>`;
const box = '[data-ui]';
const set = value => `import('/wingbeat/ui/ui.js').then(m=>{const i=document.querySelector('input');i.value=${value};m.update(i.closest('[data-ui]'))})`;
const NOTE = "window.log=[],['input','change'].forEach(n=>document.addEventListener(n,e=>log.push(n+e.target.value)))";
const value = t => t.run("document.querySelector('input').value");
const accent = (r, g, b) => r > 120 && r - g > 70 && r - b > 70; // #b32b15 of a light page
const mod = (v, by) => ((v % by) + by) % by;
/** Where the mark points, in degrees clockwise from the top; the picture is the box and nothing else. */
const mark = (picture) => {
    const { w, h } = picture;
    let [x, y] = [0, 0];
    for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) if (accent(...picture.at(i, j))) { x += i + .5 - w / 2; y += j + .5 - h / 2; }
    if (!x && !y) throw new Error('no mark in the picture');
    return Math.atan2(x, -y) * 180 / Math.PI;
};
const at = async t => mark(await t.shot('', { of: box, spare: 0 }));
const off = (a, b) => Math.abs(mod(a - b + 180, 360) - 180);
/** A point of the dial: degrees clockwise from the top, and how far from the centre, of 120. */
const point = (t, turn, r = 92) => t.at(box, .5 + r / 240 * Math.sin(turn * Math.PI / 180), .5 - r / 240 * Math.cos(turn * Math.PI / 180));
/** Turns by hand from one angle to another in ms, and lets go, unless hold. */
const turn = async (t, from, to, ms, { hold = false, finger = false } = {}) => {
    await t.press(point(t, from), finger);
    for (const began = performance.now(); ;) {
        const part = Math.min(1, (performance.now() - began) / ms);
        await t.move(point(t, from + (to - from) * part), finger);
        if (part === 1) break;
        await t.sleep(8);
    }
    if (!hold) await t.lift(point(t, to), finger);
};
/**
 * How far two pictures lie apart, in levels of 255, where they differ most: in squares of 3 px, because the edges of letters and arcs are smoothed a
 * little differently on a canvas, and nobody sees that; a shift of one pixel or another colour is seen in the squares as well.
 */
const apart = (a, b) => {
    let most = 0;
    for (let y = 0; y + 3 <= a.h; y += 3) for (let x = 0; x + 3 <= a.w; x += 3) for (const k of [0, 1, 2]) {
        let sum = 0;
        for (let i = 0; i < 9; i += 1) { const at = ((y + Math.floor(i / 3)) * a.w + x + i % 3) * 3 + k; sum += a.px[at] - b.px[at]; }
        most = Math.max(most, Math.abs(sum / 9));
    }
    return Math.round(most);
};
const open = async (t, html, how) => { await t.open(html, how); await t.ready(); await t.sleep(250); };

tests({
    async 'digits: the number that is read always lies between the old one and the new one'(t) {
        const read = ({ tens, ones }) => 10 * Math.round(tens) + mod(Math.round(ones), 10);
        const see = (from, to) => { // every number that is read on the way, at 60 frames
            const it = counter(from);
            it.to(to);
            const seen = [];
            for (let i = 0; i < 80; i += 1) { const now = read(it.go(1 / 60, .6)); if (seen.at(-1) !== now) seen.push(now); }
            return seen;
        };
        for (const [from, to] of [[19, 28], [68, 100], [12, 31], [100, 0], [99, 3]]) {
            const seen = see(from, to);
            const step = Math.sign(to - from);
            if (seen.at(-1) !== to || seen.some((v, i) => (v - from) * step < 0 || (to - v) * step < 0 || (i && (v - seen[i - 1]) * step <= 0))) t.fail(`${from} -> ${to}: ${seen.join(' ')}`);
        }
        if (way(19, 28).join() !== '19,20,21,22,23,24,25,26,27,28') t.fail(`19 -> 28 goes ${way(19, 28)}`);
        // Hundreds of sequences with new values on the way: always between the lowest and the highest one since the last rest, and at the end exactly there.
        let seed = 5;
        const random = (n) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return Math.floor(seed / 2 ** 31 * n); };
        for (let k = 0; k < 600; k += 1) {
            let to = random(101);
            const it = counter(to);
            let [low, high, time] = [to, to, [.14, .3, .6][k % 3]];
            const story = [to];
            for (let i = 0; i < 300; i += 1) {
                if (i < 150 && !random(k % 2 ? 4 : 20)) { to = random(101); it.to(to, k % 4 > 1 ? Math.ceil : undefined); story.push(to); low = Math.min(low, to); high = Math.max(high, to); }
                const now = it.go([1 / 60, 1 / 120, 1 / 25][k % 3], time);
                if (read(now) < low || read(now) > high) t.fail(`${read(now)} on the way ${story.join(' ')}`);
                if (now.there) low = high = to;
                if (i === 299 && (!now.there || read(now) !== to)) t.fail(`it stopped at ${read(now)}, not at ${to}`);
            }
        }
    },
    async 'a new value: the mark goes there without going past, and the digits land with it'(t) {
        for (const [from, to] of [[19, 28], [68, 100], [12, 31]]) {
            await open(t, dial(from));
            const frames = await t.film(`dial-${from}-${to}`, () => t.run(set(to)), { of: box, spare: 0, tail: 900 });
            const marks = frames.map(mark);
            const goal = -135 + 2.7 * to;
            await t.sleep(300); // on a busy computer the last picture of a film may come before the end
            if (off(await at(t), goal) > 1) t.fail(`it stands at ${await at(t)}, not at ${goal}`);
            if (marks.some((m, i) => i && m < marks[i - 1] - 1.2)) t.fail(`it went back: ${marks.map(m => m.toFixed(1)).join(' ')}`);
            // The digits in the middle still change as long as the mark goes, and not later than 80 ms after it.
            const middle = ({ w, px }) => { let sum = 0; for (let y = Math.floor(w * .38); y < w * .62; y += 1) for (let x = Math.floor(w * .28); x < w * .72; x += 1) sum = (sum * 31 + px[(y * w + x) * 3]) % 1e9; return sum; };
            const last = list => list.findLastIndex((v, i) => i && v !== list[i - 1]);
            const [a, b] = [last(marks.map(m => m.toFixed(1))), last(frames.map(middle))].map(i => frames[Math.max(0, i)].ms);
            if (t.kind.startsWith('chrome') && Math.abs(a - b) > 250) t.fail(`the mark lands after ${a} ms, the digits after ${b}`);
        }
        await t.rests();
    },
    async 'the scale is lit exactly as far as the mark, in every size'(t) {
        for (const [size, arc, from, by] of [[150, '-135 270', -135, 270], [220, '-135 270', -135, 270], [330, '-135 270', -135, 270], [220, '0 360', 0, 360]]) {
            await open(t, dial(0, { attrs: `data-arc="${arc}"` }), { css: `[data-ui]{inline-size:${size}px}.wing-hand{display:none}.wing-ticks{stroke:#0a0!important}.wing-done{stroke:#f00!important}` });
            for (const value of [10, 50, 90]) {
                await t.run(set(value));
                await t.sleep(800);
                const picture = await t.shot('', { of: box, spare: 0 });
                let far = from; // the last red place of the scale
                for (let a = from; a <= from + by - 2; a += .25) if ([106, 107, 108, 109].some((r) => { const [r_, g] = picture.at(...[Math.sin, k => -Math.cos(k)].map(f => Math.floor((.5 + r / 240 * f(a * Math.PI / 180)) * picture.w))); return r_ - g > 100; })) far = a;
                const goal = from + by / 100 * value;
                if (Math.abs(far - goal) > by / (size < 200 ? 50 : 100) + .6) t.fail(`${size} px, ${arc}, ${value}: lit as far as ${far}, the mark is at ${goal}`);
            }
        }
    },
    async 'turned back halfway it never leaves the scale, and a second value counts'(t) {
        await open(t, dial(68));
        const frames = await t.film('dial-back', async () => { await t.run(set(100)); await t.sleep(160); await t.run(set(40)); }, { of: box, spare: 0, tail: 900 });
        await t.sleep(300);
        if (off(await at(t), -135 + 2.7 * 40) > 1) t.fail('it does not end at 40');
        if (frames.some(f => mark(f) > 135.7)) t.fail('it went past the scale');
    },
    async 'under the finger: the mark stays there, input on the way, one change at the end'(t) {
        await open(t, dial(40));
        await t.run(NOTE);
        const frames = t.kind.startsWith('chrome') ? await t.film('dial-drag', () => turn(t, -27, 80, 700, { hold: true }), { of: box, spare: 0, tail: 0 }) : [await turn(t, -27, 80, 700, { hold: true })];
        await t.sleep(250);
        if (off(await at(t), 80) > 1.2) t.fail(`the finger is at 80 degrees, the mark at ${await at(t)}`);
        if (t.kind.startsWith('chrome') && frames.length < 30) t.fail(`${frames.length} frames`);
        if (!await t.run("document.activeElement.matches('input')")) t.fail('the focus is not on the control');
        await t.lift(point(t, 80));
        await t.sleep(500);
        const log = await t.run('log');
        if (await value(t) !== '80' || log.filter(e => /change/.test(e)).join() !== 'change80' || log.at(-1) !== 'change80' || log.length < 8) t.fail(`${await value(t)}: ${log.join(' ')}`);
        if (off(await at(t), 81) > 1) t.fail('after the finger it stands at the value');
        await t.rests();
    },
    async 'a press goes there softly, and a press without a turn changes nothing twice'(t) {
        await open(t, dial(10));
        await t.run(NOTE);
        await t.click(point(t, 60));
        await t.sleep(400);
        if (await value(t) !== '72' || await t.run('log.join()') !== 'input72,change72') t.fail(`${await value(t)}: ${await t.run('log.join()')}`);
        await t.click(point(t, 60));
        if (await t.run('log.length') !== 2) t.fail('events without a new value');
    },
    async 'over the gap nothing jumps from full to empty'(t) {
        await open(t, dial(90));
        await turn(t, 108, 200, 400, { hold: true });
        if (await value(t) !== '100') t.fail(`in the gap: ${await value(t)}`);
        await turn2(t, 200, 260);
        if (await value(t) !== '100') t.fail(`on the other side: ${await value(t)}`);
        await turn2(t, 260, 90);
        if (await value(t) !== '83') t.fail(`back again: ${await value(t)}`);
        await t.lift(point(t, 90));
        // A full circle has no gap, and still nothing jumps.
        await open(t, dial(95, { attrs: 'data-arc="0 360"' }));
        await turn(t, 342, 380, 300, { hold: true });
        if (await value(t) !== '100') t.fail(`a full circle: ${await value(t)}`);
        await t.lift(point(t, 20));
    },
    async 'a value that a script sets during a drag does not fight the finger'(t) {
        await open(t, dial(40));
        await turn(t, -27, 30, 300, { hold: true });
        await t.sleep(250);
        await t.run(set(5));
        await t.sleep(700);
        if (off(await at(t), 30) > 1.2) t.fail('the mark left the finger');
        await t.lift(point(t, 30));
        await t.sleep(700);
        if (off(await at(t), -135 + 2.7 * Number(await value(t))) > 1) t.fail('after the finger it does not show the value of the control');
    },
    async 'keys work as in the browser, and the mark follows softly'(t) {
        await open(t, dial(50));
        await t.run("document.querySelector('input').focus()");
        const frames = await t.film('dial-keys', () => t.key('ArrowRight'), { of: box, spare: 0, tail: 500 });
        if (await value(t) !== '51' || off(mark(frames.at(-1)), 2.7) > .8) t.fail(`${await value(t)}, the mark at ${mark(frames.at(-1))}`);
        if (await t.run("document.querySelector('input').getAttribute('aria-valuetext')") !== '51%') t.fail('the unit is not said');
    },
    async 'a finger beside the ring scrolls the page, on the ring it turns'(t) {
        if (!t.kind.startsWith('chrome')) return; // in Firefox a finger made by a script scrolls nothing, and WebKit has none here
        await open(t, `${dial(40)}<div style="height:3000px"></div>`);
        const swipe = async (from, to) => { await t.press(from, true); for (let i = 1; i <= 12; i += 1) { await t.move([from[0], from[1] + (to - from[1]) * i / 12], true); await t.sleep(16); } await t.lift([from[0], to], true); await t.sleep(300); };
        const side = await point(t, 90);
        await swipe(side, side[1] - 60);
        if (await t.run('scrollY') || await value(t) === '40') t.fail(`on the ring: scrolled ${await t.run('scrollY')}, value ${await value(t)}`);
        const was = await value(t);
        const middle = await point(t, 0, 0);
        await swipe(middle, middle[1] - 90);
        if (!await t.run('scrollY') || await value(t) !== was) t.fail(`in the middle: scrolled ${await t.run('scrollY')}, value ${await value(t)}`);
    },
    async 'meter and progress only show, and follow their attribute'(t) {
        for (const [tag, attrs] of [['meter', 'min="0" max="50" value="10"'], ['progress', 'max="50" value="10"']]) {
            await open(t, `<div data-ui="dial"><${tag} ${attrs} aria-label="Load"></${tag}></div>`);
            if (off(await at(t), -135 + 270 * .2) > 1) t.fail(`${tag}: ${await at(t)}`);
            await t.run(`document.querySelector('${tag}').setAttribute('value',25)`);
            await t.sleep(900);
            if (off(await at(t), 0) > 1) t.fail(`${tag} does not follow: ${await at(t)}`);
            await t.click(point(t, 90));
            if (await t.run(`document.querySelector('${tag}').value`) !== 25) t.fail(`${tag} was turned`);
        }
    },
    async 'other ends, steps and arcs, also when they change later'(t) {
        await open(t, dial(21, { attrs: 'data-unit="°"', more: '' }).replace('min="0" max="100"', 'min="15" max="25" step=".5"'));
        if (off(await at(t), -135 + 270 * .6) > 1) t.fail(`21 of 15 to 25: ${await at(t)}`);
        await t.run("(e=>{e.min=0;e.max=42;e.step=1;e.parentNode.dataset.arc='0 360'})(document.querySelector('input'))");
        await t.run(set(21));
        await t.sleep(200); await t.ready(); await t.sleep(900);
        if (off(await at(t), 180) > 1) t.fail(`half of a full circle: ${await at(t)}`);
    },
    async 'the plain drawing and the scene look the same, so nothing jumps when they change places'(t) {
        for (const html of [dial(68), dial(0), dial(100), dial(7, { attrs: 'data-arc="0 360"' }), dial(1234, { more: 'max="9999"' }).replace('max="100"', '')]) {
            await t.open(html, { engine: false });
            await t.sleep(300);
            t.logs();
            const plain = await t.shot('', { of: box, spare: 0 });
            await open(t, html);
            const far = apart(plain, await t.shot('', { of: box, spare: 0 }));
            if (far > 40) t.fail(`${far} levels apart: ${html}`);
        }
    },
    async 'without the engine it shows the value and turns'(t) {
        await t.open(dial(30), { engine: false });
        await t.sleep(300);
        await t.run(set(50));
        if (off(await at(t), 0) > 1) t.fail('a new value does not show');
        await turn(t, 0, 81, 200);
        await t.sleep(300);
        if (await value(t) !== '80' || off(await at(t), 81) > 1) t.fail(`${await value(t)}, the mark at ${await at(t)}`);
        t.logs();
    },
    async 'reduced motion and a paused page: the end state at once'(t) {
        const check = async (name) => {
            const frames = await t.film(`dial-${name}`, () => t.run(set(90)), { of: box, spare: 0, tail: 500 });
            const between = frames.map(mark).filter(m => off(m, -108) > 1 && off(m, 108) > 1);
            if (between.length || off(mark(frames.at(-1)), 108) > 1) t.fail(`${name}: ${frames.map(f => mark(f).toFixed(0)).join(' ')}`);
        };
        await open(t, dial(10));
        await t.run("import('/wingbeat/wingbeat.js').then(m=>m.pause(true))");
        await t.sleep(300);
        await check('paused');
        await t.run("import('/wingbeat/wingbeat.js').then(m=>m.pause(false))");
        if (t.kind === 'firefox') return;
        await t.media({ calm: true });
        await t.open(dial(10));
        await t.sleep(900);
        await check('calm');
        await t.media({});
        await t.sleep(500); // the scene is made anew now; a page that is left meanwhile complains in WebKit
    },
    async 'a dark theme set on <html> reaches a scene that is already there'(t) {
        await open(t, dial(60), { css: '.dark{color-scheme:dark}' });
        await t.run("document.documentElement.classList.add('dark')");
        await t.until('the light accent of a dark page', async () => (await t.shot('', { of: box, spare: 0 })).count((r, g, b) => r > 230 && g > 110 && g < 160 && b > 80 && b < 130) > 40);
    },
    async 'forced colours: the scale, the ring and the digits are seen'(t) {
        if (t.kind !== 'chrome') return;
        for (const dark of [false, true]) {
            await t.media({ forced: true, dark });
            await t.open(dial(60), { dark });
            await t.ready();
            await t.sleep(300);
            const shot = await t.shot(`dial-forced${dark ? '-dark' : ''}`, { of: box, spare: 4 });
            const ground = shot.at(1, 1);
            const n = shot.count((...c) => Math.max(...c.map((v, i) => Math.abs(v - ground[i]))) > 100);
            if (n < 6000) t.fail(`${n} px stand out`);
        }
        await t.media({});
    },
    async 'the size is there before the script; clockwise from right to left too; a disabled one stays'(t) {
        const size = "(r=>[r.width,r.height].join())(document.querySelector('[data-ui]').getBoundingClientRect())";
        await t.open(dial(20), { ui: false });
        const before = await t.run(size);
        await open(t, dial(20), { dir: 'rtl' });
        if (before !== await t.run(size)) t.fail(`${before} -> ${await t.run(size)}`);
        if (off(await at(t), -81) > 1) t.fail(`from right to left: ${await at(t)}`);
        await t.run("document.querySelector('input').focus()");
        await t.key('ArrowRight');
        if (await value(t) !== '21') t.fail(`ArrowRight from right to left: ${await value(t)}`);
        await open(t, dial(20, { more: 'disabled' }));
        await turn(t, -81, 60, 200);
        if (await value(t) !== '20') t.fail('a disabled dial was turned');
    },
}, { width: 500, height: 420 });

/** Goes on turning with the button down. */
async function turn2(t, from, to) { for (let i = 1; i <= 12; i += 1) { await t.move(point(t, from + (to - from) * i / 12)); await t.sleep(16); } }
