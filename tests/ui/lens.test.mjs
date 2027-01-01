// The lens in a browser: node tests/ui/lens.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const LINES = Array.from({ length: 20 }, (_, i) => `<path d="M${i * 20} 0V240M0 ${i * 20}H400" stroke="#fc3" stroke-width="3"/>`).join('');
const PLAIN = `<rect width="400" height="240" fill="#246"/>${LINES}`;
const figure = (attrs = '', inside = '') => `<figure data-ui="lens" ${attrs}><svg viewBox="0 0 400 240" role="img" aria-label="Lines">${PLAIN}</svg>${inside}</figure>`;
/** Where the grip lies in the picture: the middle and the width, in px. */
const PLACE = "(()=>{const a=document.querySelector('.wing-own>i').getBoundingClientRect(),b=document.querySelector('figure').getBoundingClientRect(),m=new DOMMatrix();return [a.left+a.width/2-b.left,a.top+a.height/2-b.top,a.width]})()";
/** A picture of 400 x 240 with its glass, and what it looks like without. */
async function begin(t, attrs = '', after = '', inside = '', more = {}) {
    await t.open(`<figure>${figure().match(/<svg.*<\/svg>/)[0]}</figure>`, { ui: false, css: 'figure{margin:0;width:400px}', ...more });
    const empty = await t.shot('', { of: 'figure', spare: 0 });
    await t.open(`${figure(attrs, inside)}${after}`, { css: 'figure{width:400px}', ...more });
    await t.ready(); await t.sleep(900);
    return empty;
}
/** The middle, the width and the left edge of what differs from the picture without the glass, in px. The shadow is too faint to count. */
async function where(t, empty, left = 24) {
    const now = await t.shot('', { of: [left, 24, 400, 240] });
    let [x0, y0, x1, y1] = [1e9, 1e9, -1, -1];
    for (let y = 0; y < now.h; y += 1) for (let x = 0; x < now.w; x += 1) if (Math.max(...now.at(x, y).map((v, i) => Math.abs(v - empty.at(x, y)[i]))) > 60) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return [(x0 + x1 + 1) / 2, (y0 + y1 + 1) / 2, x1 - x0, x0].map(v => v / now.scale);
}
const PHOTO = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240">${PLAIN}</svg>`)}`;
const photo = (more = '', inside = '') => `<figure data-ui="lens"><img src="${PHOTO}" width="400" height="240" alt="Lines" ${more}>${inside}</figure>`;
const ranges = (x = 'value="50"', y = 'value="50"') => `<input type="range" id="x" aria-label="Across" ${x}><input type="range" id="y" aria-label="Down" ${y}>`;
/** Notes down what the ranges say: ix = input of x, cy = change of y. */
const HEAR = "(window.events=[],addEventListener('input',e=>events.push('i'+e.target.id)),addEventListener('change',e=>events.push('c'+e.target.id)),1)";
const VALUES = "[+document.querySelector('#x').value,+document.querySelector('#y').value,events.join(' ')]";
/** Whether a pointer on the middle of the picture would take hold of the glass. */
const HOLDS = "(()=>{const r=document.querySelector('figure').getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+120).matches('.wing-own>i')})()";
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
const near = (a, b, by = 1.5) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= by;
tests({
    async 'the picture stays as the author wrote it: one group at its end, and it goes with the element'(t) {
        await t.open(`${figure()}<p>x</p>`); await t.ready(); await t.sleep(900);
        const [box, last, group] = // the picture, the canvas of the engine, ours
             await t.run("[[...document.querySelector('figure').children].map(e=>e.className.baseVal??e.className),document.querySelector('figure>svg').lastElementChild.matches('g.wing-own[aria-hidden=true]'),document.querySelectorAll('figure>svg>.wing-own').length]");
        if (box.length !== 3 || box[2] !== 'wing-own' || !last || group !== 1) t.fail(`in the box: ${box}, groups: ${group}`);
        await t.run("(window.box=document.querySelector('figure'),box.remove(),1)");
        await t.until('the picture as the author wrote it', "!box.querySelector('.wing-own')");
    },
    async 'several on one page'(t) {
        await t.open(`<div style="width:300px">${figure().repeat(3)}</div>`); await t.ready();
        if (await t.run("document.querySelectorAll('figure>svg>.wing-own').length") !== 3) t.fail('not all of them have a glass');
    },
    async 'the engine comes only when the box comes near the screen, and the picture is there before it'(t) {
        const photo = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240">${PLAIN}</svg>`)}`;
        const moving = figure().replace('<svg ', '<svg data-motion ').replace('</svg>', '<circle cx="40" cy="40" r="9" fill="#f00" data-move="float"/></svg>'); // a scene of the page: the engine may build it before the glass is in it
        for (const box of [figure(), moving, `<figure data-ui="lens"><img src="${photo}" width="400" height="240" alt="Lines"></figure>`]) {
            await t.open(`<div style="height:2000px"></div>${box}`, { css: 'figure{width:400px}' });
            await t.sleep(1200);
            if (await t.loaded()) t.fail(`the engine was asked for, and the box lies ${await t.run("document.querySelector('figure').getBoundingClientRect().top-innerHeight")} px under the window`);
            await t.run("(scrollTo(0,1e6),1)");
            const yellow = (await t.shot('', { of: 'figure' })).count((r, g, b) => r > 200 && g > 160 && b < 90);
            if (yellow < 1000) t.fail('the picture is missing while the engine is on its way');
            await t.ready();
            if (!await t.loaded()) t.fail('a scene without the engine');
            await t.sleep(900);
            if (await t.run("document.querySelectorAll('figure .wing-own circle, figure canvas').length") !== 2) t.fail('no glass, or more than one');
        }
    },
    async 'without the engine: the plain picture and one warning'(t) {
        await t.open(`<svg viewBox="0 0 400 240" style="width:400px;display:block">${PLAIN}</svg>`, { ui: false });
        const plain = await t.shot('', { of: [24, 24, 400, 240] });
        await t.open(figure(), { engine: false, wait: false, css: 'figure{width:400px}' }); await t.sleep(800);
        const lines = t.logs().filter(line => line.startsWith('wingbeat ui:'));
        if (lines.length !== 1) t.fail(`the console: ${lines}`);
        const off = (await t.shot('', { of: [24, 24, 400, 240] })).differs(plain);
        if (off) t.fail(`${off} pixels differ from the plain picture`);
    },
    async 'a drag: under the pointer, softly held back at the frame, at rest without a single frame'(t) {
        const empty = await begin(t);
        const [x, y] = await where(t, empty);
        if (Math.hypot(x - 200, y - 120) > 2) t.fail(`it lies at ${x} ${y}`);
        const small = (await where(t, empty))[2];
        await t.drag([224 + 20, 144 + 10], [324 + 20, 104 + 10], 300, { hold: true }); await t.sleep(300); // held beside its middle
        const held = await where(t, empty);
        if (Math.hypot(held[0] - 300, held[1] - 80) > 2) t.fail(`with the pointer it lies at ${held}`);
        if (held[2] < small * 1.02) t.fail(`it does not rise in the hand: ${small} and ${held[2]} px wide`);
        for (let i = 0; i < 20; i += 1) { await t.move([344 + i * 10, 114]); await t.sleep(16); }
        await t.sleep(250);
        const beyond = await where(t, empty);
        await t.lift([534, 114]); await t.sleep(600);
        const back = await where(t, empty);
        const [grip] = await t.run(PLACE);
        if (beyond[3] < back[3] + 8 || beyond[3] > back[3] + 60) t.fail(`beyond the frame it begins at ${beyond[3]}, at rest at ${back[3]}`);
        if (Math.abs(grip - back[0]) > 1.5 || back[0] > 400 - 48) t.fail(`at rest it lies at ${back[0]}, the grip at ${grip}`);
        await t.rests(500);
    },
    async 'under the pointer it goes evenly, whatever the beat of the events is'(t) {
        await begin(t, 'data-follow', '', '', { head: LEADS });
        await t.move([124, 84]); await t.sleep(500); // by now it has come to the mouse
        await t.run('(leads.length=0,1)');
        for (let i = 0; i < 20; i += 1) { await t.move([126 + i * 4, 86]); await t.sleep(8); }
        await softly(t, 'wing-x');
    },
    async 'data-follow: it follows a mouse, and goes back when the mouse leaves'(t) {
        const empty = await begin(t, 'data-follow');
        await t.move([124, 84]); await t.sleep(100); await t.move([126, 86]); await t.sleep(600);
        const [x, y] = await where(t, empty);
        if (Math.hypot(x - 102, y - 62) > 2) t.fail(`with the mouse at 102 62 it lies at ${x} ${y}`);
        await t.move([600, 500]); await t.sleep(1000);
        const [hx, hy] = await where(t, empty);
        if (Math.hypot(hx - 200, hy - 120) > 2) t.fail(`it did not go home: ${hx} ${hy}`);
        await t.rests(500);
    },
    async 'a finger on the glass moves the glass, beside it the page'(t) {
        if (t.kind === 'webkit') return; // no finger there
        await begin(t, '', '<div style="height:3000px"></div>');
        if (t.kind !== 'firefox') { // whose finger from the outside never scrolls
            await t.drag([100, 200], [100, 90], 250, { finger: true }); await t.sleep(400);
            const scrolled = await t.run('scrollY');
            if (scrolled < 60) t.fail(`beside the glass the page scrolled by ${scrolled}`);
            await t.run('(scrollTo(0,0),1)'); await t.sleep(200);
        }
        await t.drag([224, 144], [224, 84], 250, { finger: true }); await t.sleep(500);
        const [, y] = await t.run(PLACE);
        if (await t.run('scrollY') || y > 70) t.fail(`with the glass: the page by ${await t.run('scrollY')}, the glass at ${y}`);
    },
    async 'two ranges say the same: keys, drag, one change, right to left'(t) {
        for (const dir of ['ltr', 'rtl']) {
            const ranges = '<input type="range" id="x" value="20" aria-label="Across"><input type="range" id="y" value="50" aria-label="Down">';
            const empty = await begin(t, '', '', ranges, { dir });
            await t.run("(window.events=[],addEventListener('input',e=>events.push('i'+e.target.id)),addEventListener('change',e=>events.push('c'+e.target.id)),document.querySelector('#x').focus(),1)");
            const left = dir === 'ltr' ? 24 : 800 - 24 - 400;
            const before = (await where(t, empty, left))[0];
            for (let i = 0; i < 5; i += 1) await t.key('ArrowRight');
            await t.sleep(500);
            const after = (await where(t, empty, left))[0];
            const way = t.kind === 'webkit' && dir === 'rtl' ? -1 : 1; // there the right arrow makes every range larger
            if (Math.abs(after - before - way * 5 * 3.1) > 3) t.fail(`${dir}: five steps to the right moved it from ${before} to ${after}`);
            await t.run('(events.length=0,1)');
            const grip = await t.at('.wing-own>i');
            await t.drag(grip, [grip[0] + 60, grip[1] + 30], 200); await t.sleep(400);
            const [x, y, heard, active] = await t.run("[+document.querySelector('#x').value,+document.querySelector('#y').value,events.join(' '),document.activeElement.id]");
            const [px, py] = await t.run(PLACE);
            const parts = [(px - 52.8) / 294.4, (py - 52.8) / 134.4].map(v => 100 * v); // the field for the middle of a glass of 96 px
            if (Math.abs((dir === 'ltr' ? x : 100 - x) - parts[0]) > 1 || Math.abs(y - parts[1]) > 1) t.fail(`${dir}: the ranges say ${x} ${y}, the glass lies at ${parts}`);
            if ((heard.match(/cx/g) ?? []).length !== 1 || !/ix/.test(heard) || active !== 'x') t.fail(`${dir}: events ${heard}, focus on ${active}`);
        }
    },
    async 'ranges that are switched off: nobody drags the glass, and one of them holds its direction'(t) {
        await begin(t, '', '', ranges('value="50" disabled', 'value="50" disabled'));
        await t.run(HEAR);
        if (await t.run(HOLDS)) t.fail('the glass still takes the pointer');
        await t.drag([224, 144], [300, 100], 200); await t.sleep(400);
        if (`${await t.run(VALUES)}` !== '50,50,') t.fail(`both off, dragged: ${await t.run(VALUES)}`);
        await t.run("(document.querySelector('#x').disabled=false,1)");
        await t.drag([224, 144], [300, 100], 200, { hold: true }); await t.sleep(300);
        const [px, py] = await t.run(VALUES);
        if (py !== 50 || Math.abs(px - 75.8) > 2) t.fail(`only the one across works, dragged by 76 and -44 px: ${px} ${py}`);
        // Switched off under the finger: from now on nothing changes.
        await t.run("(document.querySelector('#x').disabled=true,events.length=0,1)");
        await t.move([200, 120]); await t.sleep(50); await t.lift([200, 120]); await t.sleep(500);
        const [x, y, heard] = await t.run(VALUES);
        if (x !== px || y !== 50 || /i/.test(heard)) t.fail(`switched off during the drag: ${x} ${y}, ${heard}`);
        const [gx, gy] = await t.run(PLACE);
        if (!near([gx, gy], [52.8 + 2.944 * x, 120], 2)) t.fail(`the glass lies at ${gx} ${gy}, the value is ${x}`);
    },
    async 'data-follow with ranges: a mouse that passes writes nothing, a drag does, and the glass lies where the step of the range is'(t) {
        const empty = await begin(t, 'data-follow', '', ranges('value="50" step="25"', 'value="50" step="25"'));
        await t.run(HEAR);
        for (let i = 0; i < 12; i += 1) { await t.move([124 + i * 14, 90 + i * 3]); await t.sleep(16); }
        await t.sleep(500);
        const with_ = await where(t, empty);
        if (!near(with_, [254, 99], 3)) t.fail(`the glass does not follow the mouse at 254 99: ${with_}`);
        if (`${await t.run(VALUES)}` !== '50,50,') t.fail(`a mouse that passes writes: ${await t.run(VALUES)}`);
        await t.move([600, 500]); await t.sleep(1000);
        if (!near(await where(t, empty), [200, 120], 2)) t.fail(`it did not go back: ${await where(t, empty)}`);
        await t.move([224, 144]); await t.sleep(400);
        await t.drag([224, 144], [312, 150], 250); await t.sleep(200); // 88 px: 30 of 100, the step says 25
        const [x, y, heard] = await t.run(VALUES);
        if (x !== 75 || y !== 50 || heard.replace(/(ix ?)+/, 'ix ') !== 'ix cx') t.fail(`after a drag: ${x} ${y}, ${heard}`);
        await t.move([600, 500]); await t.sleep(1000);
        const [seen, grip] = [await where(t, empty), await t.run(PLACE)];
        if (!near(seen, [52.8 + 2.944 * 75, 120], 2) || !near(grip, seen, 2)) t.fail(`the ranges say 75 and 50, the glass lies at ${seen}, the grip at ${grip}`);
        // A click is no drag, also with a hand that shakes a little.
        await t.move([124, 90]); await t.sleep(400); await t.run('(events.length=0,1)');
        await t.drag([124, 90], [126, 91], 100); await t.move([600, 500]); await t.sleep(1000);
        if (`${await t.run(VALUES)}` !== '75,50,' || !near(await t.run(PLACE), grip, 2)) t.fail(`after a click: ${await t.run(VALUES)}, the grip at ${await t.run(PLACE)}`);
    },
    async 'a range from 0 to 0: the glass stays in the middle of that direction, and no number is missing'(t) {
        const empty = await begin(t, '', '', ranges('min="0" max="0"', 'value="20"'));
        const words = await t.run("document.querySelector('figure').innerHTML");
        if (/NaN|Infinity/.test(words)) t.fail(words.match(/.{40}(?:NaN|Infinity).{20}/)[0]);
        if (!near(await where(t, empty), [200, 52.8 + 1.344 * 20], 2)) t.fail(`it lies at ${await where(t, empty)}`);
        await t.drag([224, 24 + 80], [284, 24 + 120], 200); await t.sleep(500);
        const [x, y] = await where(t, empty);
        if (Math.abs(x - 200) > 2 || Math.abs(y - 120) > 3) t.fail(`after a drag by 60 and 40 px it lies at ${x} ${y}`);
    },
    async 'no glass, nothing to hold: without the engine and without WebAssembly the picture is a plain one that scrolls, and the ranges take no focus'(t) {
        const CASES = {
            'the engine is missing': { engine: false },
            'WebAssembly is switched off': { head: '<script>WebAssembly.validate=()=>false</script>' },
            // Without workers the painter runs on the page, and there the policy of the page counts.
            'a policy without WebAssembly': { head: `<script>Object.defineProperty(window,'Worker',{value:class{constructor(){throw new Error('no worker')}}})</script><meta http-equiv="Content-Security-Policy" content="script-src 'self' 'unsafe-inline'">` },
        };
        for (const [what, more] of Object.entries(CASES)) for (const box of [figure('', ranges()), photo('', ranges())]) {
            await t.open(`<button id="first">x</button>${box}<button id="last">x</button><div style="height:3000px"></div>`, { css: 'figure{width:400px}#first{position:fixed;left:600px}', wait: false, ...more });
            await t.sleep(300);
            const from = Date.now();
            while (Date.now() - from < 2500) { if (await t.run(HOLDS)) t.fail(`${what}: something takes the pointer after ${Date.now() - from} ms`); await t.sleep(60); }
            await t.until('the ranges to go', "getComputedStyle(document.querySelector('#x')).visibility==='hidden'", 9000);
            await t.run("(document.querySelector('#first').focus(),1)"); await t.key('Tab');
            if (await t.run('document.activeElement.id') !== 'last') t.fail(`${what}: the focus lands on ${await t.run('document.activeElement.id')}`);
            if (t.kind === 'chrome') { // the only one whose finger scrolls
                await t.drag([224, 144], [224, 40], 200, { finger: true }); await t.sleep(400);
                if (await t.run('scrollY') < 60) t.fail(`${what}: the page scrolled by ${await t.run('scrollY')}`);
            }
            if (await t.run("document.querySelectorAll('canvas').length") > 1) t.fail('more than one canvas');
            t.logs();
        }
        // And with everything there: the glass takes the pointer, and the ranges the focus.
        await t.open(`<button id="first">x</button>${figure('', ranges())}`, { css: 'figure{width:400px}#first{position:fixed;left:600px}' });
        await t.until('the glass to be held', HOLDS);
        await t.run("(document.querySelector('#first').focus(),1)"); await t.key('Tab');
        if (await t.run('document.activeElement.id') !== 'x') t.fail('the range takes no focus');
    },
    async 'before the script nobody lands on a range that is not seen'(t) {
        await t.open(`<button id="first">x</button>${figure('', ranges())}<button id="last">x</button>`, { ui: false, css: 'figure{width:400px}' });
        await t.run("(document.querySelector('#first').focus(),1)"); await t.key('Tab');
        if (await t.run('document.activeElement.id') !== 'last') t.fail(`the focus lands on ${await t.run('document.activeElement.id')}`);
    },
    async 'a strict policy for styles: not one line about an inline style'(t) {
        for (const box of [figure('', ranges()), photo('', ranges())]) {
            await t.open(box, { css: 'figure{width:400px}', head: '<script>window.refused=[];addEventListener("securitypolicyviolation",e=>refused.push(e.violatedDirective+" "+e.sample),true)</script><meta http-equiv="Content-Security-Policy" content="style-src \'self\'">' });
            await t.ready(); await t.sleep(900);
            if ((await t.run('refused')).length) t.fail(`${await t.run('refused')}`);
            if (await t.run("getComputedStyle(document.querySelector('.wing-own circle')).display") !== 'none') t.fail('the circle of the glass is seen in the plain picture');
            t.b.logs.length = 0;
        }
    },
    async 'the value goes through the setter of the browser, so an input guarded by a framework hears it'(t) {
        await begin(t, '', '', ranges('value="50" step="any"'));
        // The guard of React: it remembers what a script has written, and takes an input event with the same value for its own.
        await t.run("(window.heard=[],(()=>{const el=document.querySelector('#x'),own=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');let last=el.value;Object.defineProperty(el,'value',{configurable:true,get(){return own.get.call(this)},set(v){last=''+v;own.set.call(this,v)}});el.addEventListener('input',()=>{const now=own.get.call(el);if(now!==last){last=now;heard.push(now)}})})(),1)");
        await t.drag([224, 144], [300, 144], 250); await t.sleep(300);
        const [heard, value] = await t.run("[heard,document.querySelector('#x').value]");
        if (heard.length < 3 || heard.at(-1) !== value) t.fail(`heard ${heard}, the value is ${value}`);
    },
    async 'in CSS columns the glass lies on its photo, and the photo is not cut in two'(t) {
        const text = '<p>One line of text to fill the first column.</p>'.repeat(3);
        for (const box of [photo(), photo('', '<figcaption>A caption</figcaption>'), figure()]) for (const dir of ['ltr', 'rtl']) {
            await t.open(`<div style="columns:2;column-gap:20px;width:700px">${text}<p>x</p>${box}${text}</div>`, { dir, css: 'figure{inline-size:300px}p{margin:0 0 12px}' });
            await t.ready(); await t.sleep(700);
            const [photo_, own, canvas, parts] = await t.run("(()=>{const box=el=>{const r=el.getBoundingClientRect();return [r.left,r.top,r.width,r.height]},p=document.querySelector('figure>img,figure>svg');return [box(p),box(document.querySelector('figure>.wing-own')),box(document.querySelector('figure canvas')),p.getClientRects().length+document.querySelector('figure').getClientRects().length]})()");
            for (const [what, r] of Object.entries({ ours: own, 'the canvas': canvas })) if (r.some((v, i) => Math.abs(v - photo_[i]) > 1)) t.fail(`${dir}: the photo lies at ${photo_}, ${what} at ${r}`);
            if (parts > 2) t.fail(`${dir}: the photo or its box is cut into ${parts} pieces`);
        }
    },
    async 'update() after the keys or a new value: the glass goes there, and nothing is built again'(t) {
        const empty = await begin(t, '', '', ranges());
        await t.run("(window.canvas=document.querySelector('canvas'),document.querySelector('#x').addEventListener('input',({target})=>{import('/wingbeat/ui/ui.js').then(({update})=>update(target.parentNode))}),document.querySelector('#x').focus(),1)"); // as a framework does after every change
        await t.key('ArrowRight');
        for (const ms of [60, 300]) { await t.sleep(ms); const [, , w] = await where(t, empty); if (!(w > 80)) t.fail(`the glass is ${w} px wide while it goes on by one step`); }
        await t.run("import('/wingbeat/ui/ui.js').then(({update})=>{document.querySelector('#x').value=90;update(document.querySelector('figure'));return 1})");
        await t.sleep(600);
        const there = await where(t, empty);
        if (!near(there, [52.8 + 2.944 * 90, 120], 2)) t.fail(`the value 90 is shown at ${there}`);
        if (!await t.run("canvas===document.querySelector('canvas')&&document.querySelectorAll('.wing-own circle').length===1")) t.fail('the scene was built again');
        await t.run("import('/wingbeat/ui/ui.js').then(({update})=>{const box=document.querySelector('figure');box.dataset.size='.2';update(box);return 1})");
        await t.sleep(1500);
        const [, , w] = await t.run(PLACE);
        if (Math.abs(w - 48) > 1 || (await where(t, empty))[2] > 70) t.fail(`data-size=".2" gives a glass of ${w} px`);
    },
    async 'a photo that changes its proportions: ours shows the same cut, and the glass stays where it was put'(t) {
        const css = 'figure{width:400px}img{height:200px!important;object-fit:cover}';
        await t.open(photo().replace('data-ui="lens"', ''), { ui: false, css: `${css}figure{margin:0;width:560px}img{display:block;width:100%}` });
        const plain = await t.shot('', { of: 'img', spare: 0 });
        await t.open(photo(), { css }); await t.ready(); await t.sleep(900);
        await t.drag([224, 124], [264, 104], 200); await t.sleep(500);
        const before = (await t.run(PLACE))[0] / 400;
        await t.run("(document.querySelector('figure').style.width='560px',1)"); await t.sleep(1800);
        const now = await t.shot('lens-wider', { of: 'img', spare: 0 });
        const [gx, gy, gw] = await t.run(PLACE);
        let off = 0;
        for (let y = 0; y < 200; y += 1) for (let x = 0; x < 560; x += 1) if (Math.hypot(x - gx, y - gy) > gw) off += Math.max(...now.at(x, y).map((v, i) => Math.abs(v - plain.at(x, y)[i]))) > 60;
        if (off > 200) t.fail(`${off} pixels beside the glass differ from the <img>`);
        if (Math.abs(gx / 560 - before) > .02) t.fail(`the glass was put at ${before} of the width and lies at ${gx / 560}`);
    },
    async 'a photo: ours lies exactly over the <img>, cut and rounded like it'(t) {
        const photo = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500" viewBox="0 0 400 240">${PLAIN}</svg>`)}`;
        const img = `<img src="${photo}" alt="Lines" style="width:400px;height:240px;object-fit:cover;border-radius:30px">`;
        await t.open(`<figure>${img}</figure>`, { ui: false, css: 'figure{margin:0;width:400px}' });
        const plain = await t.shot('', { of: [24, 24, 400, 240] });
        for (const inside of [img, `<picture><source media="(min-width: 9000px)" srcset="/none.png">${img}</picture><figcaption>In a &lt;picture&gt;</figcaption>`]) {
            await t.open(`<figure data-ui="lens">${inside}</figure>`, { css: 'figure{width:400px}' });
            await t.ready(); await t.sleep(1000);
            const now = await t.shot('lens-photo', { of: [24, 24, 400, 240] });
            let off = 0;
            for (let y = 0; y < 240; y += 1) for (let x = 0; x < 400; x += 1) if (Math.hypot(x - 200, y - 130) > 80) off += Math.max(...now.at(x, y).map((v, i) => Math.abs(v - plain.at(x, y)[i]))) > 60;
            if (off > 120) t.fail(`${off} pixels beside the glass differ from the <img> (${inside.slice(1, 8)})`);
        }
        if (await t.run("document.querySelector('figure').firstElementChild.localName") !== 'picture') t.fail('the picture of the author has moved');
    },
    async 'a photo in pixels: the same cut for every object-fit and object-position, also where it is narrower than its box; one with an empty band stays plain'(t) {
        // A bitmap of 250 x 150 without compression: squares whose colours say where they lie.
        const [w, h, row] = [250, 150, 752];
        const file = Buffer.alloc(54 + row * h);
        file.write('BM'); file.writeUInt32LE(file.length, 2); file.writeUInt32LE(54, 10); file.writeUInt32LE(40, 14);
        file.writeInt32LE(w, 18); file.writeInt32LE(h, 22); file.writeUInt16LE(1, 26); file.writeUInt16LE(24, 28);
        for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) file.set([60 + 30 * Math.floor(y / 25), 60 + 18 * Math.floor(x / 25), (Math.floor(x / 25) + Math.floor(y / 25)) % 2 * 160], 54 + row * (h - 1 - y) + 3 * x);
        const img = style => `<img src="data:image/bmp;base64,${file.toString('base64')}" alt="Squares" style="width:360px;height:240px;${style}">`;
        for (const style of ['object-fit:cover;object-position:0 0', 'object-fit:cover;object-position:-30px 100%', 'object-fit:none;object-position:-10px 100%;width:220px;height:140px', 'object-fit:fill', 'object-fit:cover;width:240px;margin-left:50px', 'object-fit:cover;width:200px;justify-self:center', 'object-fit:contain;width:380px']) {
            await t.open(`<figure>${img(style)}</figure>`, { ui: false, css: 'figure{margin:0;width:400px;display:grid}img{display:block}' });
            const plain = await t.shot('', { of: [24, 24, 400, 240] });
            await t.open(`<figure data-ui="lens" data-size=".3">${img(style)}</figure>`, { css: 'figure{width:400px}' });
            await t.ready(); await t.sleep(900);
            const now = await t.shot(`lens-cut-${style.replace(/\W+/g, '-')}`, { of: [24, 24, 400, 240] });
            const [cx, cy, wide] = await t.run(PLACE);
            let [off, glass] = [0, 0];
            for (let y = 0; y < now.h; y += 1) for (let x = 0; x < now.w; x += 1) {
                const far = Math.hypot(x / now.scale - cx, y / now.scale - cy) / wide;
                const other = Math.max(...now.at(x, y).map((v, i) => Math.abs(v - plain.at(x, y)[i]))) > 60;
                if (far > .8) off += other; else glass += other;
            }
            const plainly = style.includes('contain'); // a band of the box is empty, so there is nothing opaque under the glass
            if (off > 60 || plainly !== !glass || plainly !== await t.run("document.querySelector('.wing-own>i').hidden")) t.fail(`${style}: ${off} pixels beside the glass differ from the <img>, ${glass} in it`);
        }
        if (!t.logs().some(line => line.includes('a background that covers the whole picture'))) t.fail('nobody is told why there is no glass');
    },
    async 'a photo that gets another file: ours changes with it, and a file that is missing leaves the plain page'(t) {
        const plain = colour => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240"><rect width="400" height="240" fill="${colour}"/></svg>`)}`;
        const img = src => `<figure data-ui="lens"><img src="${src}" alt="A colour" style="display:block;width:400px;height:240px"></figure>`;
        const SCENES = "[document.querySelectorAll('canvas').length,document.querySelectorAll('.wing-own svg').length]";
        await t.open(img(plain('teal'))); await t.ready(); await t.sleep(900);
        await t.run(`(document.querySelector('img').src=${JSON.stringify(plain('orange'))},1)`);
        await t.sleep(300); await t.ready(); await t.sleep(900);
        const seen = await t.shot('', { of: 'img', spare: 0 });
        if (`${seen.at(10, 10)}` !== '255,165,0' || `${seen.at(200, 120)}` !== '255,165,0') t.fail(`still the old file: ${seen.at(10, 10)}`);
        if (!seen.count((r, g, b) => Math.hypot(r - 255, g - 165, b) > 20)) t.fail('there is no glass on the new one');
        if (`${await t.run(SCENES)}` !== '1,1') t.fail(`canvases and pictures of ours: ${await t.run(SCENES)}`);
        await t.open(img('/none.png')); await t.sleep(900);
        if (`${await t.run(SCENES)}` !== '0,0') t.fail('a scene without a picture');
        if (t.logs().filter(line => line.startsWith('wingbeat ui:')).length !== 1) t.fail('not one warning in the console');
        t.b.logs.length = 0;
    },
    async 'reduced motion: at once in its place'(t) {
        if (t.kind === 'firefox') return; // no media() there
        await t.media({ calm: true });
        const empty = await begin(t, 'data-follow');
        await t.move([124, 84]); await t.sleep(60); await t.move([126, 86]); await t.sleep(120);
        const [x, y] = await where(t, empty);
        await t.media({});
        if (Math.hypot(x - 102, y - 62) > 2) t.fail(`it is still on its way: ${x} ${y}`);
    },
    async 'a hidden picture gets its glass when it is shown, and one that changes its size keeps it inside'(t) {
        await t.open(`<div id="tab" style="display:none">${figure('data-at="1 1"')}</div>`); await t.sleep(300);
        await t.run("(document.querySelector('#tab').style.display='',1)"); await t.ready(); await t.sleep(900);
        await t.run("(document.querySelector('figure').style.width='300px',1)"); await t.sleep(500);
        const [x, y, w] = await t.run(PLACE);
        if (Math.abs(x + w * .55 - 300) > 1.5 || Math.abs(y + w * .55 - 180) > 1.5) t.fail(`the glass lies at ${x} ${y}, ${w} px wide, in a picture of 300 x 180`);
        const [seen] = [await t.shot('lens-shown', { of: 'figure' })];
        if (seen.count((r, g, b) => r > 200 && g > 160 && b < 90) < 1000) t.fail('the picture is not there');
    },
    async 'data-move="lens" without the element: what it shows does not end where its own canvas would'(t) {
        const scene = (attrs, more) => `<svg data-motion viewBox="0 0 400 240" style="display:block;width:400px">${PLAIN}<circle data-move="lens" cx="200" cy="120" r="40" ${attrs} fill="none"/>${more}</svg><script type="module" src="/wingbeat/ui/lens.js"></script>`;
        const far = [[2, 2], [394, 234]].map(([x, y]) => `<rect data-move="keys" data-lead="none" data-keys="0; 100 x:1" x="${x}" y="${y}" width="4" height="4" fill="#246"/>`).join(''); // these two need the whole canvas
        for (const attrs of ['data-zoom=".4" data-by=".3"', 'data-by="4" data-rim="1"', 'data-by="-3" data-rim="1"']) {
            const [small, large] = [[], []];
            for (const [more, to] of [['', small], [far, large]]) { await t.open(scene(attrs, more)); await t.ready(); await t.sleep(400); to.push(await t.shot('', { of: [144, 64, 160, 160] })); }
            const off = small[0].differs(large[0], 40);
            if (off > 20) t.fail(`${attrs}: ${off} pixels of the glass show something else than on a canvas as large as the picture`);
        }
    },
    async 'data-move="lens" without the element: two numbers carry the glass, and it keeps up with a mark of HTML moved by the same event'(t) {
        const glass = '<g data-move="keys" data-lead="x" data-keys="0 x:-400; 100 x:400"><g data-move="keys" data-lead="y" data-keys="0 y:-120; 100 y:120"><circle data-move="lens" cx="200" cy="120" r="45" fill="none"/></g></g>';
        await t.open(`<svg data-motion viewBox="0 0 400 240" style="display:block;width:400px">${PLAIN}${glass}</svg><i id="mark"></i><script type="module" src="/wingbeat/ui/lens.js"></script>`, { css: '#mark{position:fixed;left:0;top:300px;width:9px;height:12px;background:#00f}' });
        await t.ready(); // the numbers are 0, and there the glass lies beside the picture
        const seen = [24, 24, 400, 290]; // the picture and the mark under it
        const empty = await t.shot('', { of: seen });
        await t.run(`import('/wingbeat/wingbeat.js').then(({lead})=>{const svg=document.querySelector('svg'),r=svg.getBoundingClientRect();addEventListener('onpointerrawupdate' in window?'pointerrawupdate':'pointermove',e=>{lead(svg,{x:.25+(e.clientX-r.left)/r.width/2,y:(e.clientY-r.top)/r.height},{time:0});document.querySelector('#mark').style.transform='translateX('+(e.clientX-4.5)+'px)'})})`);
        const frames = await t.film('lens-drag', () => t.drag([100, 100], [360, 200], 700), { of: seen, tail: 200 });
        /** The middle, from left to right, of the columns in which enough pixels pass. */
        const middle = (f, from, to, test) => {
            const found = [];
            for (let x = 0; x < f.w; x += 1) { let n = 0; for (let y = from * f.scale; y < to * f.scale; y += 1) n += test(f.at(x, y), empty.at(x, y)); if (n > 3) found.push(x); }
            return found.length ? (found[0] + found.at(-1)) / 2 / f.scale : null;
        };
        const off = frames.map(f => [middle(f, 276, 288, ([r, g, b]) => b > 200 && r < 60 && g < 60), middle(f, 0, 240, (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i]))) > 40)])
            .filter(([mark, lens]) => mark !== null && lens !== null).map(([mark, lens]) => mark - lens).slice(1); // the pointer has come from afar
        const step = 260 / 700 * 1000 / 60; // px in a frame
        if (off.length < (t.kind === 'chrome' ? 10 : 2)) t.fail(`${off.length} frames to compare`);
        if (Math.abs(off.at(-1)) > 2) t.fail(`at the end the glass is ${off.at(-1)} px beside the mark`);
        const late = off.filter(v => Math.abs(v) > 1.5 * step + 2).length;
        if (late > off.length / 10) t.fail(`${late} of ${off.length} frames more than a frame apart: ${off.map(v => v.toFixed(1))}`);
        await t.rests(600);
    },
    async 'in a row beside something taller: ours is as large as the picture, and the grip lies on the glass'(t) {
        for (const css of ['', 'figure{align-content:stretch}', 'figure>:is(svg,img){place-self:center;width:300px;height:180px}']) for (const html of [figure(), photo()]) {
            await t.open(`<div style="display:flex">${html}<p style="height:380px;margin:0">Text</p></div>`, { css: `figure{width:400px}${css}` });
            await t.ready(); await t.sleep(900);
            const rect = of => t.run(`(()=>{const r=document.querySelector('${of}').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`);
            const [all, own, grip] = [await rect('figure>:is(svg,img)'), await rect('figure>.wing-own'), await rect('.wing-own>i')];
            if (own.some((v, i) => Math.abs(v - all[i]) > 1)) t.fail(`${css}: the picture lies at ${all}, ours at ${own}`);
            const [x, y] = [0, 1].map(i => grip[i] + grip[2] / 2 - all[i] - all[i + 2] / 2);
            if (Math.hypot(x, y) > 1) t.fail(`${css}: the grip lies ${x} ${y} beside the middle`);
        }
    },
    async 'inside something that is scaled, and in a dialog that opens with a scale: the glass lies in its place and goes with the pointer'(t) {
        const GLASS = "(()=>{const c=document.querySelector('svg [data-move=lens]');return ['cx','cy','r'].map(name=>Math.round(c.getAttribute(name)))})()";
        for (const html of [figure('', ranges()), photo('', ranges())]) {
            await t.open(`<div style="scale:.5;transform-origin:0 0">${html}</div>`, { css: 'figure{width:400px}' });
            await t.ready(); await t.sleep(900);
            if (`${await t.run(GLASS)}` !== '200,120,48') t.fail(`scaled by half it is made at ${await t.run(GLASS)}`);
            await t.run(HEAR);
            const grip = await t.at('.wing-own>i');
            await t.drag(grip, [grip[0] + 50, grip[1]], 200); await t.sleep(400);
            const [x] = await t.run(VALUES); // 100 of 294.4 px from the middle
            if (Math.abs(x - 84) > 1.5) t.fail(`dragged by a quarter of the picture the range says ${x}`);
        }
        await t.open(`<dialog id="d">${figure()}</dialog>`, { css: 'figure{width:400px}@keyframes in{from{scale:.8}}dialog[open]{animation:in .3s}' });
        await t.run('(d.showModal(),1)'); await t.ready(); await t.sleep(900);
        if (`${await t.run(GLASS)}` !== '200,120,48') t.fail(`in a dialog that opens it is made at ${await t.run(GLASS)}`);
    },
    async 'as long as the glass is on its way nobody lands on its ranges, and then they are there'(t) {
        await t.open(`<button id="first">A</button>${figure('', ranges())}<button id="last">B</button>`, { engine: 1200, css: 'figure{width:400px}' });
        const next = () => t.run("(document.querySelector('#first').focus(),1)").then(() => t.key('Tab')).then(() => t.run('document.activeElement.id'));
        if (await next() !== 'last') t.fail(`without the glass the focus is on ${await next()}`);
        await t.ready(); await t.sleep(900);
        if (await next() !== 'x') t.fail(`with the glass the focus is on ${await next()}`);
    },
    async 'a photo whose next file is missing: nothing of the old one is left, nothing to hold, and a good file brings the glass back'(t) {
        await t.open(photo('', ranges()), { css: 'figure{width:400px}' }); await t.ready(); await t.sleep(900);
        await t.run("(document.querySelector('img').src='/none.png',1)"); await t.sleep(600);
        const LEFT = "[document.querySelectorAll('canvas').length,document.querySelectorAll('.wing-own svg').length,document.querySelector('.wing-own>i').hidden,getComputedStyle(document.querySelector('#x')).visibility].join()";
        if (await t.run(LEFT) !== '0,0,true,hidden') t.fail(`canvases, pictures of ours, the grip, the ranges: ${await t.run(LEFT)}`);
        await t.run(`(document.querySelector('img').src=${JSON.stringify(PHOTO)},1)`); await t.sleep(300); await t.ready(); await t.sleep(900);
        if (await t.run(LEFT) !== '1,1,false,visible') t.fail(`a good file again: ${await t.run(LEFT)}`);
        t.b.logs.length = 0;
    },
    async 'data-ui is taken away: the drawing is as the author wrote it, for the eye too, and one that moves goes on'(t) {
        const empty = await begin(t);
        const was = figure().match(/<svg.*<\/svg>/)[0];
        await t.run("(document.querySelector('figure').removeAttribute('data-ui'),1)"); await t.sleep(700);
        const left = (await t.shot('', { of: 'figure', spare: 0 })).differs(empty, 60);
        if (left) t.fail(`${left} pixels are not as before`);
        const now = (await t.run("document.querySelector('svg').outerHTML")).replace(' class="is-shown"', ''); // the engine's note that an entrance is over
        if (await t.run("document.querySelectorAll('canvas').length") || now !== was.replaceAll('/>', `></path>`).replace('></path><path', '></rect><path')) t.fail(`the drawing is not as it was: ${now.slice(0, 200)}`);
        // The author's own scene stays one.
        await t.open(figure().replace('<svg ', '<svg data-motion ').replace('</svg>', '<circle data-move="float" cx="60" cy="60" r="20" fill="#fff"/></svg>'), { css: 'figure{width:400px}' }); await t.ready(); await t.sleep(900);
        await t.run("(document.querySelector('figure').removeAttribute('data-ui'),1)"); await t.sleep(900);
        if (await t.run("document.querySelectorAll('svg[data-motion].is-motion').length") !== 1) t.fail('the scene of the author has gone too');
        const before = await t.painted(); await t.sleep(400);
        if (await t.painted() === before) t.fail('the scene of the author stands still');
    },
    async 'the two ranges change places: the first one is the one across again'(t) {
        await begin(t, '', '', ranges('value="20"', 'value="80"'));
        await t.run("(document.querySelector('figure').insertBefore(document.querySelector('#y'),document.querySelector('#x')),1)");
        await t.sleep(300); await t.ready(); await t.sleep(900);
        const [x, y] = await t.run(PLACE);
        if (!near([x, y], [52.8 + 2.944 * 80, 52.8 + 1.344 * 20], 2)) t.fail(`the first says 80, the second 20, and the glass lies at ${x} ${y}`);
    },
});
