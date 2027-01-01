// The whole set on one page in a browser: node tests/ui/set.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { readFileSync } from 'node:fs';
import { tests } from './kit.mjs';

const NAMES = ['copy', 'dial', 'heart', 'lens', 'pill', 'play', 'wave'];
const source = name => readFileSync(new URL(`../../src/ui/${name}.css`, import.meta.url), 'utf8');
const SHEETS = ['base', ...NAMES];
/** A folder of a page that keeps its libraries deep: a plain copy of dist has to work anywhere. */
const DEEP = '/shop/assets/lib/0.4/wingbeat/';

const PICTURE = `<svg viewBox="0 0 400 240" role="img" aria-label="Lines"><rect width="400" height="240" fill="#246"/>${Array.from({ length: 20 }, (_, i) => `<path d="M${i * 20} 0V240M0 ${i * 20}H400" stroke="#fc3" stroke-width="3"/>`).join('')}</svg>`;
/** An element of each kind; i sets the ids and the names of two sets apart. */
const MADE = {
    copy: i => `<button type="button" data-ui="copy" data-text="text ${i}" id="copy${i}"><span>Copy</span></button>`,
    dial: i => `<div data-ui="dial" data-unit="%" id="dial${i}"><input type="range" name="dial${i}" value="20" aria-label="Humidity"><small>Humidity</small></div>`,
    heart: i => `<label data-ui="heart" id="heart${i}"><input type="checkbox" name="heart${i}" aria-label="Like"></label>`,
    lens: i => `<figure data-ui="lens" id="lens${i}">${PICTURE}</figure>`,
    pill: i => `<fieldset data-ui="pill" id="pill${i}"><legend>View</legend>${['Day', 'Week', 'Month'].map((name, k) => `<label><input type="radio" name="pill${i}" value="${k}"${k ? '' : ' checked'}><span>${name}</span></label>`).join('')}</fieldset>`,
    play: i => `<button type="button" data-ui="play" data-for="#song${i}" aria-pressed="false" aria-label="Play" id="play${i}"></button>`,
    wave: i => `<div data-ui="wave" data-for="#song${i}" data-peaks="18 39 54 62 60 52 41 29 20 19 26 35 43 47 44 34 18 39 60 76 86 85 75 55" id="wave${i}"><input type="range" max="20" step=".01" value="0" aria-label="Position"></div>`,
};
const set = i => NAMES.map(name => MADE[name](i)).join('\n');
const songs = '<audio id="song1"></audio><audio id="song2"></audio>';
const LAYOUT = 'main{display:grid;grid-template-columns:repeat(4,240px);gap:24px;align-items:center;justify-items:center}[data-ui=dial]{inline-size:200px}[data-ui=lens],[data-ui=wave]{inline-size:240px}';
/** A clipboard of our own, a job of half a second instead of copying behind the second button, a quiet tone of 20 s for both songs, and the events of the controls. */
const HEAD = `<script>
window.copied = []; window.finished = []; window.events = [];
Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { copied.push(t); }, write: async ([item]) => { copied.push(await (await item.getType('text/plain')).text()); } } });
addEventListener('ui:run', ({ target, detail }) => { if (target.id === 'copy2') detail.wait(new Promise(done => { setTimeout(done, 500); })); });
addEventListener('ui:done', ({ target }) => { finished.push(target.id); });
for (const type of ['input', 'change']) addEventListener(type, ({ target }) => { events.push(type + ' ' + target.name); });
addEventListener('DOMContentLoaded', () => {
    const n = 8000 * 20, v = new DataView(new ArrayBuffer(44 + n)), w = (at, text) => { [...text].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0))); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
    w(36, 'data'); v.setUint32(40, n, true); for (let i = 0; i < n; i += 1) v.setUint8(44 + i, 128 + 4 * Math.sin(i / 6));
    for (const id of ['song1', 'song2']) document.getElementById(id).src = URL.createObjectURL(new Blob([v.buffer], { type: 'audio/wav' }));
});
</script>`;
/** What every element shows now: two sets side by side, so that a change of the other one is seen. */
const STATE = `(() => {
    const of = id => document.getElementById(id), middle = (e, box) => { const [a, b] = [e.getBoundingClientRect(), box.getBoundingClientRect()]; return [a.left + a.width / 2 - b.left, a.top + a.height / 2 - b.top].map(Math.round).join(); };
    return Object.fromEntries([1, 2].flatMap(i => [
        ['copy' + i, finished.includes('copy' + i)], ['dial' + i, +of('dial' + i).querySelector('input').value], ['heart' + i, of('heart' + i).querySelector('input').checked],
        ['lens' + i, middle(of('lens' + i).querySelector('.wing-own > i'), of('lens' + i))], ['pill' + i, middle(of('pill' + i).querySelector('.wing-own > i'), of('pill' + i))],
        ['play' + i, of('play' + i).getAttribute('aria-pressed')], ['wave' + i, +of('wave' + i).querySelector('input').value],
    ]));
})()`;
const state = t => t.run(STATE);
/** Uses one element of a set as a visitor would, without waiting for the end of its motion. */
const USE = {
    copy: (t, i) => t.click(`#copy${i}`),
    dial: (t, i) => t.drag(t.at(`#dial${i}`, .2, .5), t.at(`#dial${i}`, .7, .15), 200),
    heart: (t, i) => t.click(`#heart${i}`),
    lens: (t, i) => t.drag(t.at(`#lens${i} .wing-own > i`), t.at(`#lens${i}`, .8, .3), 200),
    pill: (t, i) => t.click(`#pill${i} label:nth-of-type(3)`),
    play: (t, i) => t.click(`#play${i}`),
    wave: (t, i) => t.click(t.at(`#wave${i}`, .6)),
};

tests({
    async 'all seven, two of each, used one right after another: every one does its own work and touches no other'(t) {
        await t.open(`<main>${set(1)}${set(2)}</main>${songs}`, { css: LAYOUT, head: HEAD, from: DEEP });
        await t.ready('[data-ui="lens"]');
        await t.until('the sounds', "[song1,song2].every(s=>s.duration>19)");
        await t.sleep(900);
        await t.shot('set-still');
        const own = await t.run("document.querySelectorAll('.wing-own').length");
        let before = await state(t);
        for (const i of [1, 2]) {
            const use = async () => { for (const name of NAMES) await USE[name](t, i); };
            if (t.kind === 'chrome') await t.film(`set-${i}`, use, { tail: 100, most: 8 }); else await use(); // elsewhere pictures take so long that the song ends
            await t.until(`the job of the button ${i}`, `finished.includes('copy${i}')`);
            await t.sleep(1200);
            const after = await state(t);
            for (const name of NAMES) {
                const [mine, other] = [`${name}${i}`, `${name}${3 - i}`];
                if (`${after[mine]}` === `${before[mine]}`) t.fail(`${mine} did nothing: ${after[mine]}`);
                // The sound of the first set stops when that of the second starts, and its wave has gone on until then.
                if (`${after[other]}` !== `${before[other]}` && !(i === 2 && /play|wave/.test(name))) t.fail(`${other} changed from ${before[other]} to ${after[other]} while ${mine} was used`);
            }
            before = after;
        }
        if (before.play1 !== 'false' || before.play2 !== 'true') t.fail('the first sound goes on beside the second');
        const heard = await t.run("[...new Set(events.filter(e=>!e.endsWith(' ')).map(e=>e.split(' ')[1]))].sort().join()");
        if (heard !== 'dial1,dial2,heart1,heart2,pill1,pill2') t.fail(`events of the controls: ${heard}`);
        if (await t.run('copied.join()') !== 'text 1') t.fail('the clipboard holds something else');
        await t.click('#play2');
        const page = await t.run("({ids:[...document.querySelectorAll('[id]')].map(e=>e.id),regions:document.querySelectorAll('[role=status]').length,own:document.querySelectorAll('.wing-own').length,wide:document.documentElement.scrollWidth<=innerWidth})");
        if (new Set(page.ids).size !== page.ids.length) t.fail(`an id is there twice: ${page.ids}`);
        if (page.regions !== 1 || page.own !== own || !page.wide) t.fail(`regions: ${page.regions}, nodes of ours: ${own} and then ${page.own}, the page fits: ${page.wide}`);
        await t.sleep(2000); // the ticks of the copy buttons go back
        await t.rests();
    },
    async 'every control is reached with Tab, once and in the order of the page'(t) {
        if (t.kind !== 'chrome') return; // Safari leaves buttons out unless its user wants them, and Firefox without a window has no focus of the system
        await t.open(`<main>${set(1)}${set(2)}</main>${songs}<a href="#x">end</a>`, { css: LAYOUT, head: HEAD });
        const names = [];
        for (let i = 0; i < 15; i += 1) { await t.key('Tab'); names.push(await t.run("document.activeElement.name||document.activeElement.closest('[id]')?.id||document.activeElement.textContent")); }
        const should = [...[1, 2].flatMap(i => NAMES.filter(name => name !== 'lens').map(name => `${name}${i}`)), 'end']; // the glass is decoration without ranges
        if (`${names.slice(0, should.length)}` !== `${should}`) t.fail(`${names}`);
    },
    async 'taken off the page together, all of them stop and leave nothing behind; put back, they work again'(t) {
        await t.open(`<main>${set(1)}${set(2)}</main>${songs}`, { css: LAYOUT, head: HEAD });
        await t.ready('[data-ui="lens"]');
        for (const name of ['copy', 'dial', 'heart', 'play']) await USE[name](t, 1);
        await t.run("(window.main=document.querySelector('main'),main.remove(),1)"); // in the middle of the motion
        await t.until('no picture of the engine', "document.querySelectorAll('canvas').length===0&&main.querySelectorAll('.wing-own,canvas,.is-ui').length===0");
        await t.rests();
        if (await t.run('song1.paused')) t.fail('the sound of the page has stopped with its button');
        await t.run('(document.body.prepend(main),1)');
        await t.until('all of them again', "document.querySelectorAll('.is-ui').length===14");
        await t.ready('[data-ui="lens"]'); await t.sleep(900);
        const before = await state(t);
        if (before.play1 !== 'true') t.fail('the button does not know that its sound plays');
        for (const name of NAMES) await USE[name](t, 2);
        await t.sleep(1200);
        const after = await state(t);
        for (const name of NAMES) if (`${after[`${name}2`]}` === `${before[`${name}2`]}`) t.fail(`${name} does nothing any more`);
    },
    async 'the styles of an element reach nothing outside it, and a plain page looks as it did'(t) {
        const plain = '<nav><a href="#x">a</a></nav><button>b</button><label>c <input type="checkbox" checked></label><input type="range"><input type="radio"><fieldset><legend>d</legend><i>e</i><output>f</output></fieldset><figure><svg viewBox="0 0 9 9" width="90" height="90"><path d="M0 0L9 9" stroke="red"/></svg><figcaption>g</figcaption></figure><meter value=".4"></meter><progress value=".3"></progress><pre><code>h</code></pre><small>i</small><details open><summary>j</summary></details><select><option>k</option></select><canvas width="50" height="20"></canvas><audio controls></audio>';
        await t.open(`${plain}<main>${set(1)}</main>${songs}${plain}`, { css: LAYOUT, head: `${HEAD}${SHEETS.map(name => `<style id="${name}">${source(name)}</style>`).join('')}`, sheet: false });
        await t.ready('[data-ui="lens"]'); await t.click('#copy1'); await t.click('#heart1'); await t.sleep(150); // with their scenes
        // Every selector of every sheet: whatever it finds, in any state of the mouse or the focus, lies in a box of its own element.
        const found = await t.run(`(() => {
            const out = [], keys = [];
            let rules = 0;
            const look = (name, list) => { for (const rule of list) {
                if (rule instanceof CSSKeyframesRule) keys.push(rule.name);
                else if (window.CSSPropertyRule && rule instanceof CSSPropertyRule) keys.push(rule.name);
                else if (rule.selectorText) {
                    rules += 1;
                    const any = rule.selectorText.replace(/::[\\w-]+(\\([^)]*\\))?/g, '').replace(/:(hover|active|focus-visible|focus-within|focus|disabled|enabled|checked|indeterminate)\\b/g, ':is(*)');
                    const nodes = [...document.querySelectorAll(any)];
                    const box = name === 'base' ? '[data-ui]' : '[data-ui="' + name + '"]';
                    const strange = nodes.filter(e => !(e.closest(box) || name === 'base' && e.matches(':root, .wing-status')));
                    if (strange.length) out.push(name + '.css: ' + rule.selectorText + ' finds ' + strange[0].outerHTML.slice(0, 60));
                }
                if (rule.cssRules && !(rule instanceof CSSKeyframesRule)) look(name, rule.cssRules);
            } };
            for (const name of ${JSON.stringify(SHEETS)}) look(name, document.getElementById(name).sheet.cssRules);
            return { out, rules, twice: keys.filter((key, i) => keys.indexOf(key) !== i || !key.replace('--', '').startsWith('wing-')) };
        })()`);
        if (found.out.length || found.twice.length || found.rules < 100) t.fail(`${found.rules} rules; ${found.out.slice(0, 4).join(' | ')}; names of motions and properties: ${found.twice}`);
        const pictures = [];
        for (const sheet of [false, true]) { await t.open(plain, { sheet, ui: false, css: 'body{color:#222}' }); await t.sleep(400); pictures.push(await t.shot()); }
        const off = pictures[0].differs(pictures[1], 0);
        if (off) t.fail(`${off} pixels of a plain page changed`);
    },
    async 'an element looks the same with the styles of the whole set as with its own alone'(t) {
        for (const dark of [false, true]) for (const name of NAMES) {
            const pictures = [];
            for (const sheet of [false, true]) {
                await t.open(`<main>${MADE[name](1)}</main>${songs}`, { css: `${sheet ? '' : source('base') + source(name)}${LAYOUT}`, sheet, dark, head: HEAD });
                if (name === 'lens') await t.ready();
                await t.until('the sound', 'song1.duration>19');
                await t.sleep(name === 'lens' ? 1400 : 700); // the glass settles
                pictures.push(await t.shot(`alone-${name}-${dark ? 'dark' : 'light'}-${sheet ? 'set' : 'own'}`, { of: '[data-ui]', spare: 20 }));
            }
            const off = pictures[0].differs(pictures[1], 16); // the same page twice differs by up to 16 levels in Safari, where the glass bends the lines
            if (off || pictures[0].px.length !== pictures[1].px.length) t.fail(`${name}, ${dark ? 'dark' : 'light'}: ${off} pixels differ`);
        }
    },
    async 'the overview: the pill chooses a tune, the heart belongs to it, the dial is its volume, and play turns the disc and moves the wave'(t) {
        await t.go('/examples/ui/');
        const names = await t.run("[...new Set([...document.querySelectorAll('[data-ui]')].map(e=>e.dataset.ui))].sort().join()");
        if (names !== `${NAMES}`) t.fail(`on the page: ${names}`);
        await t.ready('#disc'); await t.ready('#chart');
        const [play, press] = ["document.querySelector('[data-ui=play]')", "document.querySelector('[data-ui=play]').getAttribute('aria-pressed')"];
        await t.until('the first tune', `!${play}.disabled`, 20000);
        const show = of => t.run(`(document.querySelector('${of}').scrollIntoView({block:'center',behavior:'instant'}),1)`);
        await show('#volume');
        await t.click('#like');
        await t.drag(t.at('[data-ui=dial]', .75, .25), t.at('[data-ui=dial]', .3, .15), 200);
        const [value, loud] = await t.run("[+document.querySelector('#volume').value,document.querySelector('#song').volume]");
        if (!(value > 5 && value < 60) || Math.abs(loud - (value / 100) ** 2) > .001) t.fail(`the dial says ${value}, the sound is ${loud} loud`);
        await show('[data-ui=play]'); await t.sleep(900);
        const still = await t.shot('', { of: '#disc', spare: 0 });
        await t.click('[data-ui=play]');
        await t.until('the wave on its way', `${press}==='true'&&+document.querySelector('#wave input').value>.5`);
        const turning = await t.shot('overview-plays');
        if ((await t.shot('', { of: '#disc', spare: 0 })).differs(still) < 300) t.fail('the disc stands');
        if (!turning.w) t.fail('no picture');
        await t.click('fieldset label:nth-of-type(2)');
        await t.until('the second tune, going on', "document.querySelector('#title').textContent==='Reeds'&&!document.querySelector('#song').paused&&document.querySelector('#song').currentTime>.1", 20000);
        if (await t.run("document.querySelector('#like').checked")) t.fail('the heart of the first tune is on the second');
        await t.click('fieldset label:nth-of-type(1)');
        await t.until('the first tune with its heart', "document.querySelector('#title').textContent==='Low Water'&&document.querySelector('#like').checked");
        await t.click('[data-ui=play]');
        await t.until('a pause', `${press}==='false'`);
        await t.run("(scrollTo(0,0),1)");
        await t.click('[data-motion-toggle]');
        await t.rests();
    },
    async 'the overview: the tunes get ready by themselves, and one that is not ready yet never lets another play under its name'(t) {
        // In this address every tune comes from its worker two and a half seconds later than it could.
        await t.b.before("if(location.search==='?late'){window.made=0;const add=Worker.prototype.addEventListener;Worker.prototype.addEventListener=function(type,work,...more){add.call(this,type,type==='message'?(e)=>{if(e.data.file)setTimeout(()=>{work(e);made+=1},2500);else work(e)}:work,...more)}}");
        const song = "document.querySelector('#song')";
        const choose = i => t.click(`fieldset label:nth-of-type(${i})`);
        const plays = (what, seconds) => t.until(what, `!${song}.paused&&${song}.currentTime>.1&&Math.abs(${song}.duration-${seconds})<.1&&document.querySelector('[data-ui=play]').getAttribute('aria-pressed')==='true'`, 15000);
        await t.go('/examples/ui/index.html?late');
        await t.until('the first tune', "!document.querySelector('[data-ui=play]').disabled", 20000);
        await t.run("(document.querySelector('fieldset').scrollIntoView({block:'center',behavior:'instant'}),1)");
        await choose(3); // and never the second one
        if (await t.run('made') > 1) t.fail('the other tunes are ready too early for this test');
        await t.run("(document.querySelector('[data-ui=play]').scrollIntoView({block:'center',behavior:'instant'}),1)");
        await t.click('[data-ui=play]'); // before its tune is there
        await t.sleep(300);
        const early = await t.run(`[made,${song}.currentTime,${song}.paused,document.querySelector('[data-ui=play]').getAttribute('aria-pressed')].join()`);
        if (early !== '1,0,false,true') t.fail(`right after the press: ${early}`);
        await plays('the third tune, which was asked for', 16.4);
        await t.until('all of them', 'made===3', 15000);
        // Now a choice finds its tune ready: the sound is another one within the very click.
        if (!await t.run(`(()=>{const was=${song}.src;document.querySelector('[name=tune][value="1"]').click();return !!was&&${song}.src!==was})()`)) t.fail('the second tune is made only when it is chosen');
        await plays('the second tune, going on', 12.08);
        await t.click('[data-ui=play]');
        await t.until('a pause', `${song}.paused`);
    },
    async 'the overview: another tune brings its own label to the disc, over the last one or from under it'(t) {
        await t.go('/examples/ui/');
        await t.ready('#disc');
        await t.until('the first tune', "!document.querySelector('[data-ui=play]').disabled", 20000);
        await t.run("(document.querySelector('fieldset').scrollIntoView({block:'center',behavior:'instant'}),1)");
        const COLOURS = [[226, 96, 63], [93, 138, 78], [88, 102, 184]];
        const seen = async () => { const disc = await t.shot('', { of: '#disc', spare: 0 }); return COLOURS.map(mine => disc.count((...one) => one.slice(0, 3).every((v, i) => Math.abs(v - mine[i]) < 14)) > 300); };
        for (const tune of [2, 1, 0, 1, 2, 0]) {
            await t.click(`fieldset label:nth-of-type(${tune + 1})`);
            await t.until(`only the label of tune ${tune}`, async () => `${await seen()}` === `${COLOURS.map((_, i) => i === tune)}`, 45000); // Firefox without a window now and then stops for ten seconds
        }
        if (await t.run("document.querySelectorAll('#about > div').length") !== 1) t.fail('an old title has stayed');
    },
    async 'a page that draws every slider of its own: no track and no thumb of it shows in the wave and the dial'(t) {
        const body = `<div data-ui="wave"><input type="range" step="any" value="40" aria-label="Position"></div>${MADE.dial(1)}`;
        const bare = async (css) => { await t.open(body, { css, engine: false }); await t.sleep(200); t.logs(); return t.shot(); };
        const was = await bare('');
        const track = 'height:4px;background:red;border:2px solid red;box-shadow:0 0 0 3px red';
        const thumb = 'width:30px;height:30px;margin-top:-13px;background:red;border:3px solid red';
        const now = await bare(['webkit-slider-runnable-track', 'moz-range-track', 'moz-range-progress'].map(part => `input[type=range]::-${part}{${track}}`).join('') + ['webkit-slider', 'moz-range'].map(part => `input[type=range]::-${part}-thumb{${thumb}}`).join(''));
        if (now.differs(was)) t.fail(`${now.differs(was)} pixels are different`);
        // Nor does it change how wide the thumb is, and so which value lies under a press: with 12 px of 1052 it is 95.5, with 36 px 96.6.
        await t.click(t.at('[data-ui=wave] input', .95));
        const value = await t.run("+document.querySelector('[data-ui=wave] input').value");
        if (Math.abs(value - 95.6) > .4) t.fail(`a press at 95% gives ${value}`);
    },
    async 'hidden on the box of any of them, or on an item of a pill: nothing is seen of it, and it comes back'(t) {
        await t.open(songs + set(1), { css: LAYOUT }); await t.sleep(300);
        const seen = on => t.run(`[...document.querySelectorAll('[data-ui]')].filter(box=>{box.hidden=${!on};return box.getClientRects().length>0}).map(box=>box.id)`);
        const left = await seen(false);
        if (left.length) t.fail(`still there: ${left}`);
        if ((await seen(true)).length !== 7) t.fail('not all of them have come back');
        const item = on => t.run(`(async()=>{const el=document.querySelector('#pill1 label:nth-of-type(2)');el.hidden=${!on};await new Promise(done=>setTimeout(done,100));const all=[el,document.querySelectorAll('#pill1>.wing-own>div>label')[1]];return all.map(one=>one.offsetWidth)})()`);
        if (`${await item(false)}` !== '0,0') t.fail(`an item of a pill and its copy: ${await item(false)} px wide`);
        const [own, copy] = await item(true);
        if (!own || own !== copy) t.fail(`back again the item is ${own} px wide and its copy ${copy}`);
    },
    async 'put by the page into a corner, absolute or fixed: what is drawn stays in its box'(t) {
        await t.open(songs + set(1) + '<label data-ui="heart" id="worded"><input type="checkbox"><span>Like it</span></label>', { css: LAYOUT }); await t.sleep(300);
        const far = await t.run(`(async()=>{const out=[];for(const box of document.querySelectorAll('[data-ui]')){
            const look=()=>{const b=box.getBoundingClientRect();return [[b.width,b.height],...[...box.querySelectorAll('*')].filter(el=>el.getClientRects().length).map(el=>{const r=el.getBoundingClientRect();return [r.x-b.x,r.y-b.y]})]};
            const was=look();for(const position of ['absolute','fixed']){Object.assign(box.style,{position,inset:'10px auto auto 10px'});await new Promise(done=>setTimeout(done,60));
            const most=Math.max(...look().map((v,i)=>Math.hypot(v[0]-was[i][0],v[1]-was[i][1])));if(most>1.5)out.push(box.id+' '+position+' '+Math.round(most)+' px');box.style.position=box.style.inset='';}}return out})()`);
        if (far.length) t.fail(`out of its place: ${far.join(', ')}`);
    },
    async 'switched off, every one of them looks like it, also the items of a pill and their copies under the marker'(t) {
        const tabs = '<div data-ui="pill" id="tabs" role="tablist"><button type="button" role="tab" aria-selected="true">Day</button><button type="button" role="tab" aria-selected="false">Week</button></div>';
        await t.open(songs + NAMES.filter(name => name !== 'lens').map(name => MADE[name](1)).join('') + tabs, { css: LAYOUT }); await t.sleep(300);
        const faint = () => t.run(`(async()=>{await new Promise(done=>setTimeout(done,400));const pale=el=>{let all=1;for(;el;el=el.parentElement)all*=getComputedStyle(el).opacity;return Math.round(100*all)/100};return [...document.querySelectorAll('#copy1>span:first-child,#dial1>.wing-own,#heart1>.wing-icon,#play1,#wave1>.wing-own,#pill1 label,#tabs button')].map(pale)})()`);
        const all = await faint();
        if (all.length !== 15 || all.some(v => v !== 1)) t.fail(`before: ${all}`);
        await t.run("(document.querySelectorAll('input,button').forEach(el=>{el.disabled=true}),1)");
        const off = await faint();
        if (off.some(v => v !== .5)) t.fail(`copy, dial, heart, play, wave, the pill and its copies, the tabs and their copies are as strong as ${off}`);
        // Firefox gives an input that is switched off a ground of its own, and the input lies over the drawing.
        const grounds = await t.run("[...document.querySelectorAll('#dial1>input,#heart1>input,#wave1>input,#pill1 label>input')].map(el=>getComputedStyle(el).backgroundColor).filter(c=>c!=='rgba(0, 0, 0, 0)').join(' ')");
        if (grounds) t.fail(`an input covers its drawing: ${grounds}`);
        const hands = await t.run("[...document.querySelectorAll('#copy1,#heart1,#play1,#pill1 label,#tabs button')].filter(el=>!el.closest('.wing-own')&&getComputedStyle(el).cursor!=='default').length");
        if (hands) t.fail(`${hands} of them still show a hand`);
        await t.run("(document.querySelectorAll('input,button').forEach(el=>{el.disabled=false}),1)");
        if ((await faint()).some(v => v !== 1)) t.fail(`switched on again: ${await faint()}`);
    },
    async 'in a flex row, a column and a grid that stretch their children the dial and the heart stay round, and the page can still align them'(t) {
        const hold = '<p style="height:300px;margin:0">Text</p>';
        for (const [css, top] of [['display:flex', 0], ['display:flex;align-items:end', 1], ['display:grid;grid-auto-flow:column', 0], ['display:flex;flex-direction:column', null]]) {
            await t.open(`<main>${hold}${MADE.dial(1)}${MADE.heart(1)}</main>`, { css: `main{${css}}` });
            const all = await t.run("['dial1','heart1'].map(id=>{const r=document.getElementById(id).getBoundingClientRect(),p=document.querySelector('p').getBoundingClientRect();return [r.width,r.height,r.top-p.top,p.bottom-r.bottom]})");
            for (const [width, height, above, below] of all) {
                if (Math.abs(width - height) > .6) t.fail(`${css}: ${width} by ${height}`);
                if (top !== null && Math.abs(top ? below : above) > .6) t.fail(`${css}: ${above} px from the top, ${below} from the bottom`);
            }
        }
    },
    async 'before the script the controls of the browser do not show in their own shape; when it does not come they do'(t) {
        const names = ['dial', 'heart', 'wave'];
        await t.open(names.map(name => MADE[name](1)).join(''), { css: LAYOUT, ui: false });
        const seen = () => t.run("[...document.querySelectorAll('[data-ui] input')].map(el=>+getComputedStyle(el).opacity).join()");
        if (await seen() !== '0,0,0') t.fail(`they are there at once: ${await seen()}`);
        await t.sleep(2200);
        if (await seen() !== '1,1,1') t.fail(`nobody came, and they still wait: ${await seen()}`);
    },
    async 'in print the browser leaves out backgrounds, but not those that are the picture itself'(t) {
        await t.open(songs + set(1), { css: LAYOUT }); await t.sleep(300);
        const all = await t.run("[['#play1',''],['#play1','::before'],['#play1','::after'],['#wave1>.wing-own>i','::before'],['#dial1','::before'],['#copy1',''],['#pill1>.wing-own>div>i',''],['#heart1','']].filter(([of,part])=>getComputedStyle(document.querySelector(of),part||null).printColorAdjust!=='exact').map(one=>one.join(''))");
        if (all.length) t.fail(`left out: ${all}`);
    },
    async 'numbers written in another way: understood where they can be, otherwise one warning and the usual look'(t) {
        const wave = peaks => `<div data-ui="wave" ${peaks}><input type="range" value="40" aria-label="a"></div>`;
        const dial = more => `<div data-ui="dial" ${more}><input type="range" value="40" aria-label="a"></div>`;
        const lens = more => MADE.lens(1).replace('<figure ', `<figure ${more} `);
        const looks = { wave: "document.querySelector('path').getAttribute('d')", dial: "document.querySelector('.wing-track').getAttribute('d')+document.querySelector('.wing-ticks').innerHTML", lens: "document.querySelector('circle').getAttribute('cx')+' '+document.querySelector('circle').getAttribute('r')" };
        const look = async (name, html) => { await t.open(html, { css: LAYOUT }); return [await t.until('the picture', `(()=>{try{return ${looks[name]}}catch{return null}})()`), t.logs()]; };
        for (const [name, make, odd, same, warns] of [
            ['wave', wave, 'data-peaks="[12, 30, 55, 80]"', 'data-peaks="12 30 55 80"', false], ['wave', wave, 'data-peaks="loud soft"', '', true],
            ['dial', dial, 'data-arc="-90,180"', 'data-arc="-90 180"', false], ['dial', dial, 'data-arc="270"', '', true], ['dial', dial, 'data-arc="0 0"', '', true], ['dial', dial, 'data-ticks="many"', '', true],
            ['lens', lens, 'data-at="(.3, .6)"', 'data-at=".3 .6"', false], ['lens', lens, 'data-size="40%"', '', true], ['lens', lens, 'data-size="120px"', '', true],
        ]) {
            const [[is, lines], [should]] = [await look(name, make(odd)), await look(name, make(same))];
            if (is !== should) t.fail(`${odd}: ${is.slice(0, 120)} instead of ${should.slice(0, 120)}`);
            if (lines.length !== +warns || lines.some(line => !line.startsWith('wingbeat ui: data-'))) t.fail(`${odd}: the console says ${lines.join(' | ') || 'nothing'}`);
        }
    },
}, { width: 1100, height: 900 });
