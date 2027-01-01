// Where the elements, the frame and a page meet: node tests/ui/meet.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const NAMES = ['copy', 'dial', 'heart', 'lens', 'pill', 'play', 'wave'];
const PICTURE = `<svg viewBox="0 0 400 240" role="img" aria-label="Lines"><rect width="400" height="240" fill="#246"/>${Array.from({ length: 20 }, (_, i) => `<path d="M${i * 20} 0V240M0 ${i * 20}H400" stroke="#fc3" stroke-width="3"/>`).join('')}</svg>`;
const HTML = {
    copy: '<button type="button" data-ui="copy" data-text="a text"><span>Copy</span></button>',
    dial: '<div data-ui="dial" data-unit="%"><input type="range" name="dial" value="40" aria-label="Humidity"></div>',
    heart: '<label data-ui="heart"><input type="checkbox" name="heart" aria-label="Like"></label>',
    lens: `<figure data-ui="lens">${PICTURE}<input type="range" name="across" value="50" aria-label="Across"><input type="range" name="down" value="50" aria-label="Down"></figure>`,
    pill: '<fieldset data-ui="pill"><legend>View</legend><label><input type="radio" name="pill" checked>Day</label><label><input type="radio" name="pill">Week</label><label><input type="radio" name="pill">Month</label></fieldset>',
    play: '<button type="button" data-ui="play" data-for="#song" aria-pressed="false" aria-label="Play"></button>',
    wave: '<div data-ui="wave"><input type="range" name="wave" value="40" aria-label="Volume"></div>',
};
const CSS = 'main{display:grid;gap:20px;justify-items:start}[data-ui=lens]{width:400px;margin:0}[data-ui=wave]{width:400px}[data-ui=dial]{inline-size:240px}';
/** The clipboard of the computer stays as it is, and what the controls say is noted down: "input dial", "change dial". */
const HEAD = `<script>window.copied=[];Object.defineProperty(navigator,'clipboard',{value:{writeText:async(t)=>{copied.push(t)}}});
window.events=[];for(const n of ['input','change'])addEventListener(n,e=>events.push(n+' '+e.target.name))</script>`;
/** A quiet tone of 20 s made in the page. Muted, because WebKit without a window sometimes stops for good when it uses the sound card. */
const SONG = "<audio id=\"song\" muted></audio><script>{const n=160000,v=new DataView(new ArrayBuffer(44+n)),w=(at,text)=>{[...text].forEach((c,i)=>v.setUint8(at+i,c.charCodeAt(0)))};w(0,'RIFF');v.setUint32(4,36+n,true);w(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,8000,true);v.setUint16(32,1,true);v.setUint16(34,8,true);w(36,'data');v.setUint32(40,n,true);for(let i=0;i<n;i+=1)v.setUint8(44+i,128+4*Math.sin(i/6));song.src=URL.createObjectURL(new Blob([v.buffer],{type:'audio/wav'}))}</script>";
const ALL = `${SONG}<main>${NAMES.map(name => HTML[name]).join('')}</main>`;
const box = name => `[data-ui=${name}]`;
const own = name => `document.querySelectorAll('${box(name)} > .wing-own')`;

// ---------- three that are dragged ----------
const DRAGGED = ['dial', 'lens', 'wave'];
const VALUE = "+document.querySelector('[data-ui] input').value";
/** Where on the box a value of 0 to 100 lies: on the ring, for the middle of the glass, on the handle. */
const spot = {
    dial: (t, v) => { const a = (v * 2.7 - 135) * Math.PI / 180; return t.at('[data-ui]', .5 + .383 * Math.sin(a), .5 - .383 * Math.cos(a)); },
    lens: (t, v) => t.at('[data-ui]', (52.8 + 2.944 * v) / 400, .5),
    wave: (t, v) => t.at('[data-ui]', (10 + 3.8 * v) / 400, .5),
};
/** From one value to another in 200 ms with the button down. The middle of a turn lies on the ring too, so it goes in steps. */
async function go(t, name, from, to) {
    for (const began = performance.now(); ;) {
        const part = Math.min(1, (performance.now() - began) / 200);
        await t.move(spot[name](t, from + (to - from) * part));
        if (part === 1) return;
        await t.sleep(12);
    }
}
/** The part of the scale at which the element itself shows the value: its mark, its glass, its handle. */
const SHOWS = `(()=>{const box=document.querySelector('[data-ui]'),own=box.querySelector(':scope > .wing-own'),r=box.getBoundingClientRect();
if(box.dataset.ui==='dial')return (Number(own.querySelector('svg:not([data-motion]) .wing-hand').parentNode.getAttribute('transform').match(/-?[\\d.]+/)[0])+135)/2.7;
if(box.dataset.ui==='wave')return 100*own.style.getPropertyValue('--wing-at');
const i=own.firstElementChild.getBoundingClientRect();return (i.left+i.width/2-r.left-52.8)/2.944})()`;
const CHANGES = "events.filter(e=>e.startsWith('change')).join()";
/** One of them on a page, at rest. */
async function put(t, name) {
    await t.open(HTML[name], { css: CSS, head: HEAD });
    if (name !== 'wave') { await t.ready(); await t.sleep(900); }
    await t.move([700, 500]);
}
async function shows(t, name, what, value) {
    await t.sleep(name === 'wave' ? 400 : 1400); // the glass has settled, and the drawing under the dial is a second behind
    const got = await t.run(`[${VALUE},${SHOWS},${own(name)}.length]`);
    if (Math.abs(got[0] - value) > 2 || Math.abs(got[1] - got[0]) > 1.5 || got[2] !== 1) t.fail(`${name}, ${what}: the value ${got[0]} instead of ${value}, shown ${got[1]}, ${got[2]} nodes of ours`);
}

tests({
    async 'another control in the middle of a drag: that drag is over, and the new one shows its value and can be dragged'(t) {
        for (const name of DRAGGED) {
            await put(t, name);
            const from = name === 'lens' ? 50 : 40;
            await t.press(spot[name](t, from));
            await go(t, name, from, 60);
            await t.run("(document.querySelectorAll('[data-ui] input').forEach((e)=>{const next=e.cloneNode();next.value=e.name==='down'?50:20;e.replaceWith(next)}),events.length=0,1)");
            await go(t, name, 60, 80); // the same finger goes on
            await t.lift(spot[name](t, 80));
            await shows(t, name, 'the new control', 20);
            if (await t.run('events.length')) t.fail(`${name}: the finger of the old control spoke for the new one: ${await t.run('events')}`);
            await t.press(spot[name](t, 20)); await go(t, name, 20, 70); await t.lift(spot[name](t, 70));
            await shows(t, name, 'dragged again', 70);
            const changes = await t.run(CHANGES);
            if (changes !== `change ${name === 'lens' ? 'across' : name}`) t.fail(`${name}, dragged again: ${changes}`);
        }
    },
    async 'a patch that throws our node out in the middle of a drag: the page hears the end of it, and the picture is right'(t) {
        for (const name of DRAGGED) {
            await put(t, name);
            const from = name === 'lens' ? 50 : 40;
            await t.press(spot[name](t, from));
            await go(t, name, from, 60);
            await t.run(`(${own(name)}[0].remove(),1)`);
            await go(t, name, 60, 80);
            await t.lift(spot[name](t, 80));
            await shows(t, name, 'after the patch', name === 'wave' ? 80 : 60); // the slider of the browser is held on
            const changes = await t.run(CHANGES);
            if (changes !== `change ${name === 'lens' ? 'across' : name}`) t.fail(`${name}: ${changes || 'no change'} at the end`);
            await t.press(spot[name](t, name === 'wave' ? 80 : 60)); await go(t, name, name === 'wave' ? 80 : 60, 30); await t.lift(spot[name](t, 30));
            await shows(t, name, 'dragged again', 30);
        }
    },
    async 'a page that writes the class and calls update() at every step of a drag does not disturb it'(t) {
        for (const name of DRAGGED) {
            await put(t, name);
            await t.run(`(async()=>{const {update}=await import('/wingbeat/ui/ui.js'),box=document.querySelector('[data-ui]');window.node=box.querySelector('.wing-own');box.addEventListener('input',e=>{box.className='at-'+Math.round(e.target.value);update(box)})})()`);
            const from = name === 'lens' ? 50 : 40;
            await t.press(spot[name](t, from));
            await go(t, name, from, 75);
            await t.lift(spot[name](t, 75));
            await shows(t, name, 'after the drag', 75);
            const [changes, same, names] = await t.run(`[${CHANGES},node.isConnected,document.querySelector('[data-ui]').className]`);
            if (changes !== `change ${name === 'lens' ? 'across' : name}` || !same || !/^at-7\d is-ui$/.test(names)) t.fail(`${name}: ${changes}, the same node: ${same}, the class: ${names}`);
        }
    },

    // ---------- all seven ----------
    async 'a framework that writes the class of every element: nothing is made again, and everything looks as before'(t) {
        await t.open(ALL, { css: CSS, head: HEAD });
        await t.ready(box('lens')); await t.sleep(1200);
        // Play has faded in, and where Chrome repaints a part of a page only, it draws a round corner next to it a little differently: all of it once more.
        for (const value of ['.999', '']) { await t.run(`(document.body.style.opacity='${value}',1)`); await t.sleep(200); }
        const before = {};
        for (const name of NAMES) before[name] = await t.shot('', { of: box(name), spare: 2 });
        await t.run(`(window.nodes=[...document.querySelectorAll('[data-ui] > .wing-own')],document.querySelectorAll('[data-ui]').forEach(e=>{e.className='theirs'}),1)`);
        await t.run('new Promise(done=>requestAnimationFrame(()=>done(1)))');
        const names = await t.run("[...new Set([...document.querySelectorAll('[data-ui]')].map(e=>e.className))].join()");
        if (names !== 'theirs is-ui') t.fail(`the classes at the next paint: ${names}`);
        await t.sleep(500);
        if (!await t.run('nodes.every(n=>n.isConnected)')) t.fail('an element was made again');
        for (const name of NAMES) {
            const off = (await t.shot('', { of: box(name), spare: 2 })).differs(before[name]);
            if (off) t.fail(`${name}: ${off} px differ`);
        }
    },
    async 'the class of a pill written while its marker is on the way: the marker goes on'(t) {
        await t.open(HTML.pill, { css: CSS });
        await t.run("(window.lefts=[],window.cap=document.querySelector('.wing-own > i'),(function look(){lefts.push(cap.getBoundingClientRect().left);requestAnimationFrame(look)})(),document.querySelectorAll('input')[2].click(),setTimeout(()=>{document.querySelector('fieldset').className='theirs'},70),1)");
        await t.sleep(900);
        const lefts = (await t.run('lefts')).filter((v, i, all) => v !== all[i - 1]);
        const [from, to] = [lefts[0], lefts.at(-1)];
        if (!(to > from + 60) || lefts.length < 5 || lefts.some((v, i) => i && v < lefts[i - 1])) t.fail(`its left edge: ${lefts.map(Math.round)}`);
    },
    async 'two copies of the script and all seven elements: each is made once, and one press is one'(t) {
        await t.open(ALL, { css: CSS, head: `${HEAD}<script type="module" src="/dist/ui/ui.js"></script>` });
        await t.ready(box('lens')); await t.sleep(900);
        const nodes = await t.run("[...document.querySelectorAll('[data-ui]')].map(e=>e.dataset.ui+e.querySelectorAll('.wing-own:not(.wing-own *)').length).join()");
        if (nodes !== 'copy2,dial1,heart1,lens2,pill1,play0,wave1') t.fail(`nodes of ours: ${nodes}`); // Copy has its icon and its word, the lens a group in the picture too
        const addresses = await t.run("[...new Set(performance.getEntriesByType('resource').map(e=>e.name.match(/\\/(wingbeat|dist)\\/ui\\/(?!ui\\.)\\w+/)?.[1]).filter(Boolean))].join()");
        if (!/^(wingbeat|dist)$/.test(addresses)) t.fail(`the elements come from ${addresses}`);
        await t.until('the sound', 'song.duration>19');
        await t.click(box('copy')); await t.click(box('heart')); await t.click(box('play'));
        await t.click(`${box('pill')} label:nth-of-type(3)`);
        await t.press(t.at(box('dial'), .5, .117)); await t.lift(t.at(box('dial'), .5, .117));
        await t.sleep(700);
        const now = await t.run("[copied.length,document.querySelector('[name=heart]').checked,!song.paused,document.querySelector('[name=dial]').value,events.filter(e=>e.startsWith('change')).join()]");
        if (`${now}` !== '1,true,true,50,change heart,change pill,change dial') t.fail(`copied, liked, plays, the dial, the events: ${now}`);
        await t.click(box('play')); await t.sleep(200);
        if (!await t.run('song.paused') || await t.run("document.querySelectorAll('[role=status]').length") !== 1) t.fail('the second press does not stop the sound, or there are two regions');
    },
    async 'styles only from files: the browser refuses nothing of all seven, at rest and in use'(t) {
        const policy = "style-src 'self'; media-src blob:";
        await t.open(ALL, { css: CSS, head: `${HEAD}<script>window.broken=[];document.addEventListener('securitypolicyviolation',e=>{if(e.effectiveDirective!=='style-src-elem')broken.push(e.effectiveDirective+' '+e.sourceFile+':'+e.lineNumber)})</script><meta http-equiv="Content-Security-Policy" content="${policy}">` });
        await t.ready(box('lens')); await t.sleep(900);
        for (const name of ['copy', 'heart', 'play']) await t.click(box(name));
        await t.click(`${box('pill')} label:nth-of-type(3)`);
        await t.press(t.at(box('dial'), .5, .117)); await t.lift(t.at(box('dial'), .5, .117));
        await t.click(t.at(box('wave'), .7));
        await t.drag(t.at(`${box('lens')} > .wing-own > i`), t.at(box('lens'), .3, .4), 200);
        await t.sleep(900);
        if (await t.run('broken.length')) t.fail(await t.run('[...new Set(broken)].join()'));
        t.b.logs.length = 0; // a <style> of the test itself
    },

    // ---------- the frame ----------
    async 'a control that goes away and comes later: the element is made when it is there'(t) {
        for (const name of ['heart', 'dial', 'wave', 'lens']) {
            if (name === 'heart') await t.open(HTML.heart); else await put(t, name);
            const part = name === 'lens' ? 'svg' : 'input';
            await t.run(`(window.part=document.querySelector('[data-ui] > ${part}'),part.remove(),1)`);
            await t.sleep(100);
            const without = await t.run("[document.querySelectorAll('.wing-own').length,document.querySelectorAll('.is-ui').length].join()");
            const lines = t.logs();
            if (without !== (name === 'heart' ? '1,1' : '0,0') || lines.length !== (name === 'heart' ? 0 : 1)) t.fail(`${name} without its control: ${without}; the console: ${lines}`);
            await t.run("(document.querySelector('[data-ui]').prepend(part),1)");
            await t.until(`${name} with its control`, `${own(name)}.length>0&&document.querySelector('[data-ui]').matches('.is-ui')`);
            if (name === 'heart') { await t.click('[data-ui]'); await t.until('the heart to hear the control that came back', "document.querySelector('.wing-own > svg').matches('.is-on')"); }
        }
    },
    async 'a heart in a pill whose checkbox a framework replaces: the heart is made again, the marker goes on'(t) {
        await t.open(HTML.pill.replace('</fieldset>', `${HTML.heart}</fieldset>`), { css: CSS });
        await t.run("(window.node=document.querySelector('[data-ui=pill] > .wing-own'),window.icon=document.querySelector('.wing-icon'),document.querySelectorAll('[type=radio]')[2].click(),document.querySelector('[type=checkbox]').replaceWith(document.querySelector('[type=checkbox]').cloneNode()),1)");
        await t.sleep(300);
        if (await t.run('[node.isConnected,icon.isConnected].join()') !== 'true,false') t.fail(`the node of the pill, that of the heart are the old ones: ${await t.run('[node.isConnected,icon.isConnected]')}`);
    },

    // ---------- the four places for scenes ----------
    async 'five hearts under a mouse: one in the middle of its beat keeps its scene, and the others share the rest'(t) {
        const five = Array.from({ length: 5 }, () => HTML.heart).join('');
        const scenes = () => t.run("[...document.querySelectorAll('.wing-icon')].map(own=>+own.matches('.is-scene')).join('')");
        await t.open(`<div style="display:flex;gap:30px">${five}</div>`, { css: 'body{margin:60px}' });
        const at = i => t.at(`[data-ui]:nth-child(${i})`);
        await t.move(at(1)); await t.until('the first scene', async () => (await scenes())[0] === '1');
        await t.click(at(1));
        for (const i of [2, 3, 4, 5]) {
            await t.move(at(i)); await t.sleep(130);
            const now = await scenes();
            if (now[0] !== '1') t.fail(`the mouse is on number ${i}: ${now}`);
        }
        await t.until('a scene for the fifth', async () => (await scenes())[4] === '1');
        const canvases = await t.run("document.querySelectorAll('canvas').length");
        if (canvases > 4) t.fail(`${canvases} canvases`);
    },
    async 'Copy on its way back to idle gives its scene to nobody'(t) {
        await t.open(`<div style="display:flex;gap:30px">${HTML.copy.repeat(2)}</div>`, { head: HEAD, css: 'body{margin:60px}' });
        const at = i => t.at(`[data-ui]:nth-child(${i})`);
        const scenes = "[...document.querySelectorAll('.wing-icon')].map(own=>+own.matches('.is-scene')).join('')";
        await t.move(at(1)); await t.until('the first scene', `${scenes}==='10'`);
        await t.click(at(1)); await t.move([5, 5]); await t.run('(document.activeElement.blur(),1)');
        // The mouse comes to the second one a moment before the first one goes back.
        await t.run("(window.first=document.querySelector('[data-ui]'),new Promise(done=>new MutationObserver(()=>{if(first.dataset.state==='idle')done(1)}).observe(first,{attributeFilter:['data-state']})))");
        await t.run("(document.querySelectorAll('[data-ui]')[1].dispatchEvent(new PointerEvent('pointerdown')),1)");
        await t.sleep(250);
        const now = await t.run(scenes);
        if (now[0] !== '1') t.fail(`250 ms after the outcome: ${now}`);
        await t.until('a scene for the second', `${scenes}[1]==='1'`);
    },
}, { width: 800, height: 1100 });
