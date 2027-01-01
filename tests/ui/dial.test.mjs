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
/** Notes down every number that the page sends to the painter: [its name, the seconds it may take]. */
const LEADS = "<script>window.leads=[];{const{postMessage:send}=Worker.prototype;Worker.prototype.postMessage=function(m,...more){if(m?.do==='lead')for(const name in m.to)leads.push([name,m.time]);return send.call(this,m,...more)}}</script>";
/**
 * The events of a mouse and the frames of a screen do not go in step: what is put under the pointer at once stands still in one frame and goes twice as
 * far in the next. So it has to take a moment, and not so long that it would fall behind.
 */
const softly = async (t, name) => {
    const times = (await t.run('leads')).filter(([which]) => which === name).map(([, time]) => time);
    if (times.length < 8 || times.some(time => time < .02 || time > .05)) t.fail(`${name} under the pointer, in seconds: ${times.join(' ')}`);
};
const open = async (t, html, how) => { await t.open(html, how); await t.ready(); await t.sleep(250); };
/**
 * The number that the page itself shows, put together from left to right: a text, or the digits of the plain drawing (they are read under a scene too, a
 * second later). Without an old one that is just going out.
 */
const shown = t => t.run("[...document.querySelectorAll('.wing-own > svg:not([data-motion]) text')].filter(e=>e.textContent&&e.getAnimations().every(a=>a.effect.getKeyframes().at(-1).opacity!=='0')).sort((a,b)=>a.getBoundingClientRect().left-b.getBoundingClientRect().left).map(e=>e.textContent).join('')");
const heard = t => t.run("document.querySelector('[data-ui] > :is(input, meter, progress)').getAttribute('aria-valuetext')");
/** An event of another pointer on the ring, at an angle. */
const other = async (t, type, turn, more = '') => { const [x, y] = await point(t, turn); return t.run(`document.querySelector('.wing-grip').dispatchEvent(new PointerEvent('${type}',{pointerId:77,bubbles:true,buttons:1,clientX:${x},clientY:${y}${more}}))`); };
const events = async t => (await t.run('log')).filter(e => /change/.test(e)).join();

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
        for (let from = 0; from <= 100; from += 1) for (let to = 0; to <= 100; to += 1) if (way(from, to).length > 11) t.fail(`${from} -> ${to}: ${way(from, to).length} numbers`);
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
            if (marks.some((m, i) => i && m < marks[i - 1] - .7)) t.fail(`it went back: ${marks.map(m => m.toFixed(1)).join(' ')}`);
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
    async 'under the finger the mark goes evenly, whatever the beat of the events is'(t) {
        await open(t, dial(40), { head: LEADS });
        await t.press(point(t, -27)); await t.sleep(400); // the press itself goes there more slowly
        await t.run('(leads.length=0,1)');
        for (let i = 0; i < 20; i += 1) { await t.move(point(t, -25 + i * 3)); await t.sleep(8); }
        await softly(t, 'value');
        await t.lift(point(t, 32));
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
    async 'under a finger the digits roll from number to number, and stand when it stands'(t) {
        await open(t, dial(20));
        await t.press(point(t, -135 + 2.7 * 20)); await t.sleep(600);
        await t.run("(()=>{window.ones=[];const tell=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...more){for(const n in m.to)if(/ones$/.test(n))ones.push(m.to[n]*10);return tell.call(this,m,...more)}})()");
        for (let v = 20; v < 29; v += .1) { await t.move(point(t, -135 + 2.7 * v)); await t.sleep(12); } // so slowly that each number is seen
        await t.move(point(t, -135 + 2.7 * 29));
        await t.sleep(600);
        const ones = await t.run('ones');
        const between = ones.filter(v => Math.abs(v - Math.round(v)) > .1).length;
        if (between < 9) t.fail(`between two numbers: ${between} of ${ones.length}, ${ones.map(v => v.toFixed(2)).join(' ')}`);
        if (ones.at(-1) !== 9) t.fail(`at the end: ${ones.at(-1)}`);
        await t.lift(point(t, -135 + 2.7 * 29));
    },
    async 'turned fast, the digits are whole at every moment and say what the control says'(t) {
        // The time of the events is set by hand, so that a busy computer does not make the finger slower.
        await open(t, dial(20), { head: "<script>window.now=1e4;Object.defineProperty(Event.prototype,'timeStamp',{get(){return window.now}})</script>" });
        await t.press(point(t, -135 + 2.7 * 20)); await t.sleep(600);
        await t.run("(()=>{window.wrong=[];window.seen=0;const last={};const tell=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...more){for(const n in m.to){const k=n.match(/(ones|tens)$/)?.[1];if(k)last[k]=m.to[n]*10}return tell.call(this,m,...more)};const i=document.querySelector('input');for(const type of ['pointerrawupdate','pointermove'])document.addEventListener(type,()=>{if(last.ones===undefined)return;seen+=1;const v=Number(i.value);if(Math.abs(last.ones-v%10)>.01||Math.abs(last.tens-Math.floor(v/10))>.01)wrong.push([v,last.tens.toFixed(2),last.ones.toFixed(2)].join(' '))})})()");
        for (let v = 21; v < 95; v += 1.5) { await t.run('(now+=12,1)'); await t.move(point(t, -135 + 2.7 * v)); }
        await t.sleep(200);
        const [wrong, seen] = await t.run('[wrong,seen]');
        if (seen < 30 || wrong.length > 1) t.fail(`${wrong.length} of ${seen} times the digits were on their way: ${wrong.slice(0, 12).join(' | ')}`);
        await t.lift(point(t, 120));
    },
    async 'let go in full motion, the mark brakes and never goes past its value'(t) {
        if (!t.kind.startsWith('chrome')) return; // the film is fast enough only there; the spring itself is in tests/painter.test.mjs
        await open(t, dial(68));
        const frames = await t.film('dial-let-go', async () => {
            await t.press(point(t, -135 + 2.7 * 68)); await t.sleep(300);
            for (let i = 1; i <= 16; i += 1) { await t.move(point(t, 48.6 - 5 * i)); await t.sleep(7); }
            await t.lift(point(t, 48.6 - 80));
        }, { of: box, spare: 0, tail: 500 });
        const goal = -135 + 2.7 * Number(await value(t));
        const beyond = goal - Math.min(...frames.map(mark));
        if (beyond > 1.5) t.fail(`${beyond.toFixed(1)} degrees past its value ${await value(t)}: ${frames.map(f => mark(f).toFixed(1)).join(' ')}`);
    },
    async 'a text number that changes now and then gives way softly, and one that runs is changed at once'(t) {
        await open(t, dial(21).replace('value="21"', 'step=".5" value="21.5"'));
        const texts = () => t.run("[...document.querySelectorAll('.wing-own > svg:not([data-motion]) > text')].filter(e=>e.textContent).map(e=>[e.textContent,+getComputedStyle(e).opacity])");
        const two = await t.run(`(async()=>{await ${set(18)};const all=[...document.querySelectorAll('.wing-own > svg:not([data-motion]) > text')].filter(e=>e.textContent);return all.map(e=>[e.textContent,e.getAnimations().length])})()`);
        if (JSON.stringify(two) !== '[["18.0%",1],["21.5%",1]]') t.fail(`the old number does not go out softly: ${JSON.stringify(two)}`);
        await t.sleep(600);
        if (JSON.stringify(await texts()) !== '[["18.0%",1]]') t.fail(`afterwards: ${JSON.stringify(await texts())}`);
        const fast = await t.run(`(()=>{const n=[];for(const v of [30,31.5,40]){const i=document.querySelector('input');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}));n.push(document.querySelectorAll('.wing-own > svg:not([data-motion]) > text').length)}return n.join()})()`);
        if (fast !== '2,2,2') t.fail(`three changes at once leave ${fast} texts`);
        // A press on the ring too: what is counted is how often the text was told to come softly.
        await t.sleep(600);
        await t.run("(()=>{window.soft=0;const own=SVGElement.prototype.animate;SVGElement.prototype.animate=function(...of){if(this.matches('text'))soft+=1;return own.apply(this,of)}})()");
        await t.press(await point(t, 60));
        await t.sleep(100);
        await t.lift(await point(t, 60));
        if (await t.run('window.soft') !== 2) t.fail(`a press on the ring changes the number ${await t.run('window.soft')} times softly`);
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
        await t.engine('pause(true)');
        await t.sleep(300);
        await check('paused');
        await t.engine('pause(false)');
        if (t.kind === 'firefox') return;
        await t.media({ calm: true });
        await t.open(dial(10));
        await t.sleep(900);
        await check('calm');
        await t.media({});
        await t.sleep(500); // the scene is made anew now; a page that is left meanwhile complains in WebKit
    },
    async 'stopped in the middle of a motion: the ring and the digits stand at once'(t) {
        const stop = async (name, work) => {
            await t.run(set(98));
            await t.sleep(130);
            await work();
            await t.sleep(130);
            const now = await t.shot('', { of: box, spare: 0 });
            await t.sleep(700);
            const end = await t.shot('', { of: box, spare: 0 });
            if (apart(now, end) > 10 || off(mark(end), -135 + 2.7 * 98) > 1) t.fail(`${name}: ${apart(now, end)} levels apart, the mark at ${mark(end)}`);
        };
        await open(t, dial(9));
        await stop('paused', () => t.engine('pause(true)'));
        if (t.kind === 'firefox') return;
        await open(t, dial(9));
        await stop('reduced motion', () => t.media({ calm: true }));
        await t.media({});
        await t.sleep(500);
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
    async 'every scale a control can have: what is shown, what is heard, where the mark points'(t) {
        const all = [ // the control, the number, the part of the scale; the unit is °
            ['input min="-10" max="10" value="-5"', '-5°', .25],
            ['input min="-300" max="-100" step="50" value="-150"', '-150°', .75],
            ['input min="0" max="1" step=".25" value=".5"', '0.50°', .5],
            ['input min="0" max="100" step="any" value="12.3456789"', '12.3°', .123],
            ['input min="0" max="0.00001" step="any" value="0.0000025"', '0.00000250°', .25],
            ['input min="5" max="5" value="7"', '5°', 0],
            ['input min="50" max="10" value="30"', '50°', 0], // the browser takes the lower end for both
            ['input min="0" max="100" step="0" value="25"', '25°', .25], // and 1 for a step that makes no sense
            ['input min="none" max="" step="-2" value="25"', '25°', .25],
            ['input min="0" max="1000000000000" value="500000000000"', '500,000,000,000°', .5],
            ['meter min="-10" max="0" value="-5"', '-5°', .5],
            ['meter value="0.5"', '0.5°', .5],
            ['meter min="0" max="100" value="36.65"', '36.65°', .3665],
            ['meter min="0" max="0.001" value="0.00025"', '0.00025°', .25],
            ['meter min="0" max="100" low="30" high="70" optimum="50" value="80"', '80°', .8],
            ['progress value="0.5"', '0.5°', .5],
            ['progress max="3" value="1"', '1°', 1 / 3],
            ['progress max="100"', '…', 0, null], // nobody knows how far it is
        ];
        for (const engine of [false, true]) for (const [control, number, part, words = number] of all) {
            const html = `<div data-ui="dial" data-unit="°"><${control} aria-label="Level">${control.startsWith('input') ? '' : `</${control.split(' ')[0]}>`}</div>`.replace('<input', '<input type="range"');
            await t.open(html, { engine });
            if (engine) { await t.ready(); await t.sleep(150); } else await t.sleep(250);
            const got = [await shown(t), await heard(t), await at(t)];
            if (got[0] !== number || got[1] !== words || off(got[2], -135 + 270 * part) > 1) t.fail(`${control}${engine ? '' : ', without the engine'}: shows ${got[0]}, says ${got[1]}, the mark at ${got[2].toFixed(1)} instead of ${(-135 + 270 * part).toFixed(1)}`);
        }
        t.logs();
    },
    async 'a scale of a million millions: from one end to the other at once, and by hand'(t) {
        await open(t, dial(0).replace('max="100"', 'max="1000000000000"'));
        await t.run(set(1e12));
        await t.sleep(1200);
        if (await shown(t) !== '1,000,000,000,000%' || off(await at(t), 135) > 1) t.fail(`${await shown(t)}, the mark at ${await at(t)}`);
        await turn(t, 130, 0, 300);
        await t.sleep(400);
        if (!Number(await value(t)) || await shown(t) !== `${Number(await value(t)).toLocaleString('en')}%`) t.fail(`by hand: ${await value(t)}, shown ${await shown(t)}`);
    },
    async 'a number between whole ones, or the end of not knowing: the digits give way to a text and nothing is undefined'(t) {
        await open(t, '<div data-ui="dial" data-unit="%"><progress max="100" aria-label="Load"></progress></div>');
        const go = async (value, number) => {
            await t.run(`document.querySelector('progress').${value === null ? "removeAttribute('value')" : `value=${value}`}`);
            await t.sleep(300); await t.ready(); await t.sleep(900);
            const goal = -135 + 2.7 * value;
            if (await shown(t) !== number || await heard(t) !== (value === null ? null : number) || off(await at(t), goal) > 1) t.fail(`${value}: shows ${await shown(t)}, says ${await heard(t)}, the mark at ${await at(t)}`);
            if (/undefined|NaN/.test(await t.run("document.querySelector('.wing-own').innerHTML"))) t.fail(`${value}: undefined in the drawing`);
        };
        await go(40, '40%'); await go(41, '41%'); await go(52.5, '52.5%'); await go(60, '60%'); await go(null, '…'); await go(7, '7%');
    },
    async 'a number that is a plain text is right at every moment: updates without a break, under a finger, in reduced motion'(t) {
        const stairs = () => t.run("(async()=>{const {update}=await import('/wingbeat/ui/ui.js'),box=document.querySelector('[data-ui]'),i=box.querySelector('input'),wrong=[];for(let v=-50;v<=50;v+=10){i.value=v;update(box);const now=box.querySelector('.wing-own > svg > text').textContent;if(now!==v+'%')wrong.push(v+': '+now);await new Promise(r=>setTimeout(r,120))}return wrong.join()})()");
        await open(t, dial(-50).replace('min="0" max="100"', 'min="-50" max="50"'));
        if (await stairs()) t.fail(`updates: ${await stairs()}`);
        await t.run("window.wrong=[],document.querySelector('input').addEventListener('input',e=>requestAnimationFrame(()=>{const now=document.querySelector('.wing-own > svg > text').textContent;if(now!==e.target.value+'%')wrong.push(e.target.value+': '+now)}))");
        await turn(t, 130, -100, 1300);
        if (await t.run('wrong.length')) t.fail(`under the finger: ${await t.run('wrong.join()')}`);
        if (t.kind === 'firefox') return;
        await t.media({ calm: true });
        await t.sleep(400);
        if (await stairs()) t.fail(`reduced motion: ${await stairs()}`);
        await t.media({});
        await t.sleep(500);
    },
    async 'the size of a text number does not jump while it is turned'(t) {
        for (const [ends, step] of [['min="0" max="8000"', 50], ['min="0" max="10"', '"any"']]) {
            await open(t, dial(1).replace('min="0" max="100"', `${ends} step=${step}`));
            await t.run("window.sizes=new Set,document.querySelector('input').addEventListener('input',()=>requestAnimationFrame(()=>sizes.add(getComputedStyle(document.querySelector('.wing-own > svg > text')).fontSize)))");
            await turn(t, -130, 130, 600);
            if (await t.run('sizes.size') !== 1) t.fail(`${ends}: ${await t.run("[...sizes].join(' ')")}`);
        }
    },
    async 'a second pointer changes nothing: it does not turn the dial and does not end the drag'(t) {
        await open(t, dial(40));
        await t.run(NOTE);
        await turn(t, -27, 27, 300, { hold: true });
        for (const type of ['pointerdown', 'pointerrawupdate', 'pointermove', 'lostpointercapture', 'pointerup']) await other(t, type, 100);
        await t.sleep(250);
        if (await value(t) !== '60' || off(await at(t), 27) > 1.2 || await events(t)) t.fail(`${await value(t)}, the mark at ${await at(t)}, ${await events(t)}`);
        await turn2(t, 27, 54);
        await t.lift(point(t, 54));
        await t.sleep(400);
        if (await value(t) !== '70' || await events(t) !== 'change70') t.fail(`after it: ${await value(t)}, ${await events(t)}`);
        await turn(t, 54, 0, 200);
        await t.sleep(100);
        if (await events(t) !== 'change70,change50') t.fail(`the next drag: ${await events(t)}`);
        if (!t.kind.startsWith('chrome')) return;
        // Two real fingers. The second one comes down on the ring, moves and goes away (it is not in the list any more) before the first.
        const touch = async (type, ...turns) => t.b.send('Input.dispatchTouchEvent', { type, touchPoints: await Promise.all(turns.map(async ([id, turn_]) => { const [x, y] = await point(t, turn_); return { id, x, y }; })) });
        await touch('touchStart', [1, -80]);
        for (const a of [-70, -60, -54]) await touch('touchMove', [1, a]);
        await touch('touchStart', [1, -54], [2, 90]);
        for (const a of [95, 100, 108]) await touch('touchMove', [1, -54], [2, a]);
        if (await value(t) !== '30') t.fail(`two fingers: ${await value(t)}`);
        for (const a of [-54, -60, -70, -81]) await touch('touchMove', [1, a]);
        await touch('touchEnd');
        await t.sleep(400);
        if (await value(t) !== '20' || await events(t) !== 'change70,change50,change20') t.fail(`after two fingers: ${await value(t)}, ${await events(t)}`);
    },
    async 'a rebuild waits until the drag is over: another font, another scale'(t) {
        const wide = "(document.querySelector('[data-ui]').style.fontFamily='Courier New, monospace',document.fonts.dispatchEvent(new Event('loadingdone')))";
        const half = "(e=>{e.max=50;e.parentNode.dataset.unit='°'})(document.querySelector('input'))";
        for (const [change, end, number] of [[wide, 80, '80%'], [half, 50, '50°']]) {
            await open(t, dial(40));
            await t.run(NOTE);
            await turn(t, -27, 27, 300, { hold: true });
            await t.run(`(window.grip=document.querySelector('.wing-grip'),${change})`);
            await t.sleep(400);
            if (!await t.run('grip.isConnected')) t.fail('what the finger holds was thrown away');
            await turn2(t, 27, 81);
            await t.sleep(250);
            if (off(await at(t), 81) > 1.2) t.fail(`the mark left the finger: ${await at(t)}`);
            await t.lift(point(t, 81));
            await t.sleep(300); await t.ready(); await t.sleep(1100);
            if (await t.run('grip.isConnected')) t.fail('it was not made again after the drag');
            if (await shown(t) !== number || await events(t) !== `change${end}` || off(await at(t), end === 50 ? 135 : 81) > 1) t.fail(`${await shown(t)}, ${await events(t)}, the mark at ${await at(t)}`);
            await turn(t, 81, 0, 200);
            await t.sleep(100);
            if (await events(t) !== `change${end},change${end === 50 ? 25 : 50}`) t.fail(`the next drag: ${await events(t)}`);
        }
    },
    async 'disabled in the middle of a drag, also by a fieldset: the finger changes nothing more, and the end comes once'(t) {
        for (const off_ of ["document.querySelector('input').disabled=true", "document.querySelector('fieldset').disabled=true"]) {
            await open(t, `<fieldset style="border:0;padding:0;margin:0">${dial(40)}</fieldset>`, { css: '[data-ui]>*{opacity:1!important}.wing-hand{fill:#b32b15}' });
            await t.run(NOTE);
            await turn(t, -27, 27, 300, { hold: true });
            await t.run(off_);
            await turn2(t, 27, 108);
            await t.sleep(400);
            if (await value(t) !== '60' || off(await at(t), 27) > 1) t.fail(`${off_}: ${await value(t)}, the mark at ${await at(t)}`);
            await t.lift(point(t, 108));
            await t.sleep(200);
            if (await events(t) !== 'change60') t.fail(`${off_}: ${await events(t)}`);
            await t.run("document.querySelector('fieldset').disabled=document.querySelector('input').disabled=false");
            await turn(t, 27, 54, 200);
            await t.sleep(100);
            if (await events(t) !== 'change60,change70') t.fail(`${off_}, and then enabled again: ${await events(t)}`);
        }
    },
    async 'coarse steps: the mark stays under the finger, without the engine too, and the number is the value'(t) {
        for (const engine of [false, true]) {
            await t.open(dial(0).replace('max="100"', 'max="4"'), { engine });
            if (engine) await t.ready();
            await t.sleep(300);
            await turn(t, -130, -90, 300, { hold: true });
            await t.sleep(250);
            if (await value(t) !== '1' || off(await at(t), -90) > 1.2) t.fail(`engine ${engine}: ${await value(t)}, the mark at ${await at(t)}`);
            await t.lift(point(t, -90));
            await t.sleep(400);
            if (off(await at(t), -67.5) > 1) t.fail(`engine ${engine}, let go: ${await at(t)}`);
        }
        t.logs();
    },
    async 'what a screen reader hears: from the start, after every change, and nothing of ours is left behind'(t) {
        await t.open(dial(68), { engine: false });
        await t.sleep(200);
        if (await heard(t) !== '68%') t.fail(`before anything has moved: ${await heard(t)}`);
        await t.run("document.querySelector('[data-ui]').dataset.unit=' per cent'");
        await t.run(set(70));
        if (await heard(t) !== '70 per cent') t.fail(`another unit: ${await heard(t)}`);
        await t.run("delete document.querySelector('[data-ui]').dataset.unit");
        await t.run(set(71));
        if (await heard(t) !== null) t.fail(`without a unit: ${await heard(t)}`);
        await t.run("document.querySelector('[data-ui]').dataset.unit='%'");
        await t.run("import('/wingbeat/ui/ui.js').then(m=>m.mount(document.querySelector('[data-ui]'))).then(()=>{})");
        await t.run(set(72));
        if (await heard(t) !== '72%') t.fail(`made again: ${await heard(t)}`);
        // A page put away and brought back as a copy (Turbo, the cache of a router), with the value of the beginning.
        await t.run("(b=>b.outerHTML=b.outerHTML)(document.querySelector('[data-ui]'))");
        await t.sleep(200);
        await t.run(set(73));
        if (await heard(t) !== '73%') t.fail(`a copy: ${await heard(t)}`);
        await t.run("(window.old=document.querySelector('[data-ui]'),old.remove())");
        await t.sleep(100);
        const left = await t.run("[old.querySelector('input').getAttributeNames().join(' '),old.querySelectorAll('.wing-own').length,old.className].join('|')");
        if (left !== 'type min max value aria-label|0|') t.fail(`left behind: ${left}`);
        await t.open(dial(20, { more: 'aria-valuetext="cool"' }), { engine: false });
        await t.sleep(200);
        await t.run(set(30));
        if (await heard(t) !== 'cool') t.fail(`the text of the author is gone: ${await heard(t)}`);
        await t.open(dial(20), { engine: false });
        await t.sleep(200);
        await t.run("document.querySelector('input').setAttribute('aria-valuetext','warm')"); // a script of the page takes it over
        await t.run(set(30));
        if (await heard(t) !== 'warm') t.fail(`the text of a script is gone: ${await heard(t)}`);
        t.logs();
    },
    async 'another control in the same box: nothing holds the old one'(t) {
        await open(t, dial(40), { head: `<script>window.broken=[];document.addEventListener('securitypolicyviolation',e=>{if(e.effectiveDirective!=='style-src-elem')broken.push(e.effectiveDirective+' '+e.sourceFile+':'+e.lineNumber)})</script><meta http-equiv="Content-Security-Policy" content="style-src 'self'">` });
        await t.run(set(50)); // the digits, the ring and the drawing under the scene are on their way
        await turn(t, 0, 27, 100, { hold: true });
        await t.run(`(async()=>{const {mount}=await import('/wingbeat/ui/ui.js'),box=document.querySelector('[data-ui]'),old=box.querySelector('input'),next=old.cloneNode();next.value=20;window.old=new WeakRef(old);old.replaceWith(next);await mount(box);window.log=[];next.addEventListener('input',()=>log.push('input'))})()`);
        await turn2(t, 27, 90); // the finger is still down, but what it held is gone
        await t.lift(point(t, 90));
        await t.ready(); await t.sleep(300);
        if (await value(t) !== '20' || off(await at(t), -81) > 1 || await t.run('log.length')) t.fail(`the new one: ${await value(t)}, the mark at ${await at(t)}`);
        await turn(t, -81, -27, 200);
        await t.sleep(1200);
        if (await value(t) !== '40' || await heard(t) !== '40%') t.fail(`the new one, turned: ${await value(t)}, ${await heard(t)}`);
        if (await t.run('broken.length')) t.fail(await t.run('broken.join()')); // styles only from files: nothing of ours is refused
        if (!t.kind.startsWith('chrome')) return;
        await t.until('the old control to be collected', async () => { await t.b.send('HeapProfiler.collectGarbage'); return t.run('!old.deref()'); }, 4000);
    },
    async 'made in a hidden part of the page, it looks the same as any other when it shows'(t) {
        const css = '[data-ui]{inline-size:136px}.gone{display:none}';
        await open(t, dial(68), { css });
        const right = await t.shot('', { of: box, spare: 0 });
        await t.open(`<div class="gone">${dial(68)}</div>`, { css });
        await t.sleep(300);
        await t.run("document.querySelector('.gone').classList.remove('gone')");
        await t.ready(); await t.sleep(400);
        const far = apart(right, await t.shot('dial-hidden', { of: box, spare: 0 }));
        if (far > 20) t.fail(`${far} levels apart`);
    },
    async 'a font that comes long after the start is noticed'(t) {
        await open(t, dial(9));
        await t.run("(async()=>{for(let i=0;i<60;i+=1){window.junk=Array.from({length:3e5},(_, k)=>({k}));await new Promise(r=>setTimeout(r,5))}window.junk=null})()"); // the browser cleans up its memory
        await t.run("(window.grip=document.querySelector('.wing-grip'),document.querySelector('[data-ui]').style.fontFamily='Courier New, monospace',document.fonts.dispatchEvent(new Event('loadingdone')))");
        await t.sleep(200);
        if (await t.run('grip.isConnected')) t.fail('the digits keep the places of the old font');
    },
    async 'numbers that are a hair beside a whole one, as computers get them'(t) {
        await open(t, dial(3));
        await t.run(set('.07*100')); // 7.000000000000001
        await t.sleep(1200);
        if (await shown(t) !== '7%' || await heard(t) !== '7%' || !await t.run("!!document.querySelector('svg.is-motion g[mask]')")) t.fail(`${await shown(t)}, ${await heard(t)}, or the digits do not roll any more`);
        await open(t, '<div data-ui="dial"><progress max="100" value="3" aria-label="Load"></progress></div>');
        await t.run("document.querySelector('progress').value=.07*100");
        await t.sleep(1200);
        if (await shown(t) !== '7' || !await t.run("!!document.querySelector('svg.is-motion g[mask]')")) t.fail(`progress: ${await shown(t)}, or the digits do not roll any more`);
        await open(t, dial(-20).replace('min="0" max="100"', 'min="-50" max="50"'));
        await t.run(NOTE);
        for (const a of [0, 30, 0, -40, 0]) {
            await turn(t, a - 5, a, 60);
            await t.sleep(30);
            if (!/^-?\d+$/.test(await value(t)) || await shown(t) !== `${await value(t)}%`) t.fail(`at ${a} degrees: ${await value(t)}, shown ${await shown(t)}`);
        }
        if (await t.run("log.some(e=>!/^[a-z]+-?\\d+$/.test(e))")) t.fail(await t.run('log.join()'));
    },
    async 'a language that is written wrong does not stop it'(t) {
        await open(t, dial(1234).replace('max="100"', 'max="9999"'), { lang: 'en_US' });
        if (await shown(t) !== '1,234%') t.fail(await shown(t));
    },
    async 'steps that do not fit into the numbers of a computer still have their marks'(t) {
        await t.open(dial(.1).replace('max="100"', 'max=".3" step=".1"'), { engine: false });
        await t.sleep(200);
        const [, gap] = await t.run("document.querySelector('.wing-ticks path').getAttribute('stroke-dasharray').split(' ')");
        const parts = Math.round(108 * 270 * Math.PI / 180 / (Number(gap) + 1.3));
        if (parts !== 15) t.fail(`${parts} marks for three steps`);
        t.logs();
    },
    async 'a dial that the page has pulled out of its shape: a press gives the value that lies under it'(t) {
        await open(t, dial(20), { css: '[data-ui]{width:220px;height:300px;aspect-ratio:auto}' });
        const [x, y] = await t.run("(()=>{const r=document.querySelector('[data-ui]').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()");
        await t.click([x + 84, y]); // 90 degrees on a scale from -135 to 135
        if (Math.abs(await value(t) - 83) > 1) t.fail(`a press on the right gives ${await value(t)}`);
    },
    async 'a unit of any length stands whole beside the number, inside the ring, in the scene too'(t) {
        for (const unit of ['km/h', 'rpm', 'minutes']) for (const number of [7, 100]) {
            const html = dial(number, { attrs: `data-unit="${unit}"` });
            await t.open(html, { engine: false }); await t.sleep(300); t.logs();
            const far = await t.run("(()=>{const r=document.querySelector('[data-ui]').getBoundingClientRect(),of=el=>el.getBoundingClientRect(),all=[...document.querySelectorAll('.wing-now text')].filter(el=>el.textContent).map(of);return Math.max(...all.flatMap(({left,right,top,bottom})=>[left,right].map(x=>Math.hypot(x-r.left-r.width/2,(top+bottom)/2-r.top-r.height/2)*240/r.width)))})()");
            if (far > 72.5) t.fail(`${number} ${unit}: it reaches ${far} from the middle, and the ring begins at 72.5`);
            const plain = await t.shot('', { of: box, spare: 0 });
            await open(t, html);
            const scene = await t.shot(`dial-${number}-${unit.replace('/', '')}`, { of: box, spare: 0 });
            if (apart(plain, scene) > 80) t.fail(`${number} ${unit}: the scene is ${apart(plain, scene)} levels apart from the plain drawing`);
        }
    },
    async 'a script sets another value while a finger rests on the ring: ring and number stay, and no event tells of it'(t) {
        await open(t, dial(50), { head: `<script>${NOTE}</script>` });
        await t.press(point(t, 0)); await t.sleep(300);
        await t.run(set(5)); await t.sleep(1300); // the plain drawing under the scene is right a second later
        if (await shown(t) !== '50%') t.fail(`held at 50 it shows ${await shown(t)}`);
        await t.lift(point(t, 0)); await t.sleep(1600);
        if (await shown(t) !== '5%' || await value(t) !== '5') t.fail(`let go it shows ${await shown(t)}, and the control holds ${await value(t)}`);
        if ((await t.run('log')).length) t.fail(`events: ${await t.run('log')}`);
    },
    async 'the page switches it off when it gets the focus: the press that gave it changes nothing'(t) {
        if (t.kind === 'firefox') return; // without a window it says nothing about the focus
        await open(t, dial(20), { head: `<script>${NOTE};addEventListener('focusin',e=>{e.target.disabled=true})</script>` });
        await turn(t, 0, 60, 200); await t.sleep(200);
        if (await value(t) !== '20' || (await t.run('log')).length) t.fail(`the value is ${await value(t)}, events: ${await t.run('log')}`);
    },
    async 'steps written as a power of ten, and a scale that begins beside a whole number: no decimal is lost'(t) {
        for (const [attrs, should] of [['min="0" max="1" step="0.0000001" value="0.0000001"', '0.0000001 s'], ['min="0" max="1" step="0.00000025" value="0.5"', '0.50000000 s'], ['min="1.0001" max="9.0001" step="1" value="2.0001"', '2.0001 s'], ['min="0" max="1" step="1e-30" value="0.5"', '0.50000000000000000000 s']]) {
            await t.open(`<div data-ui="dial" data-unit=" s"><input type="range" ${attrs} aria-label="Time"></div>`); await t.sleep(100);
            if (await shown(t) !== should || await heard(t) !== should) t.fail(`${attrs}: it shows ${await shown(t)} and says ${await heard(t)}`);
        }
    },
    async 'the ring of focus goes round the plate and not round a square'(t) {
        if (t.kind === 'firefox') return; // without a window no ring of focus shows there
        await t.open(`<button type="button">A</button><p></p>${dial(40)}`, { css: 'button{opacity:0}' }); await t.sleep(300);
        const without = await t.shot('', { of: box, spare: 8 });
        await t.run("(document.querySelector('button').focus(),1)"); await t.key('Tab'); await t.sleep(200);
        if (!await t.run("document.querySelector('input').matches(':focus-visible')")) t.fail('the focus is not there');
        const ring = await t.shot('dial-focus', { of: box, spare: 8 });
        const [corner, top] = [[2, 2, 26, 26], [110, 0, 30, 12]].map(([x0, y0, w, h]) => { let n = 0; for (let y = y0; y < y0 + h; y += 1) for (let x = x0; x < x0 + w; x += 1) n += ring.at(x, y).some((v, i) => Math.abs(v - without.at(x, y)[i]) > 40); return n; });
        if (corner > 20 || top < 30) t.fail(`pixels of the ring in the corner: ${corner}, at the top: ${top}`);
    },
    async 'the caption of a small dial can still be read, and stays between the ends of the ring'(t) {
        for (const wide of [120, 160, 220]) {
            await t.open(dial(40, { caption: '<small>Humidity</small>' }), { css: `[data-ui]{width:${wide}px}` });
            const [size, width, at] = await t.run("(()=>{const el=document.querySelector('small'),r=el.getBoundingClientRect(),b=el.parentNode.getBoundingClientRect();return [parseFloat(getComputedStyle(el).fontSize),el.scrollWidth,(r.left+r.right)/2-b.left]})()");
            if (size < 12) t.fail(`${wide} px: the caption has ${size} px`);
            if (Math.abs(at - wide / 2) > 1 || width > .55 * wide) t.fail(`${wide} px: the caption is ${width} px wide, its middle at ${at}`);
        }
    },
}, { width: 500, height: 420 });

/** Goes on turning with the button down. */
async function turn2(t, from, to) { for (let i = 1; i <= 12; i += 1) { await t.move(point(t, from + (to - from) * i / 12)); await t.sleep(16); } }
