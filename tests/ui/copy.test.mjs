// The Copy button in a browser: node tests/ui/copy.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { motion } from '../../src/ui/copy-scene.js';
import { tests } from './kit.mjs';

const button = (attributes = '', label = '<span>Copy code</span>') => `<button type="button" data-ui="copy" ${attributes}>${label}</button>`;
const COPY = button('data-text="npm run build"');
/**
 * The clipboard of the computer stays as it is: the page writes to window.copied. A job comes from data-job: so many ms, never when it is -1, and it
 * fails with data-bad. window.states: [text of the button, state, ms]; window.events: the names of ours, in order.
 */
const HEAD = `<script>
window.copied = []; window.states = []; window.events = []; window.free = [];
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    writeText: async (t) => { copied.push(t); },
    write: async ([item]) => { copied.push(await (await item.getType('text/plain')).text()); },
} });
new MutationObserver((list) => { for (const { target } of list) states.push([target.id, target.dataset.state, performance.now()]); }).observe(document, { subtree: true, attributeFilter: ['data-state'] });
for (const name of ['run', 'done', 'fail']) addEventListener('ui:' + name, () => { events.push(name); });
addEventListener('ui:run', ({ target: { dataset: { job, bad } }, detail }) => {
    if (job) detail.wait(new Promise((good, no) => { const end = bad === undefined ? good : no; if (job > 0) setTimeout(end, job); else free.push(end); }));
});
</script>`;
const state = (id = '') => `document.querySelector('button${id}').dataset.state`;
const ACCENT = (r, g, b) => r > 190 && g < 130 && b < 110; // the mark on a dark body
/** How much of the mark there is, in whole px, with the soft edges in parts: a count of full ones jumps while the mark turns. */
const red = ({ px }) => { let sum = 0; for (let i = 0; i < px.length; i += 3) sum += Math.max(0, px[i] - Math.max(px[i + 1], px[i + 2])) / 150; return sum; };

/** From outside, because Firefox sends nothing when the mouse is already there. */
const hover = async (t, of) => { await t.move([1, 1]); await t.move(t.at(of)); };

/** How many pixels lie far apart when the two pictures are laid on each other as well as they go: each was cut out at a whole pixel of its own. */
function apart(a, b, by) {
    const at = [-1, 0, 1].flatMap(dx => [-1, 0, 1].map((dy) => {
        let n = 0;
        for (let y = 1; y < Math.min(a.h, b.h) - 1; y += 1) for (let x = 1; x < Math.min(a.w, b.w) - 1; x += 1) { const other = b.at(x + dx, y + dy); n += a.at(x, y).some((v, i) => Math.abs(v - other[i]) > by); }
        return n;
    }));
    return Math.min(...at);
}

/** The states a button went through and how long each of them lasted, from the click on: { busy: 520, done: 1604 }, and the time until the first one. */
async function course(t, id) {
    const list = await t.run(`states.filter(([name]) => name === '${id}').slice(-4)`);
    const lasted = {};
    list.forEach(([, name, at], i) => { if (list[i + 1]) lasted[name] = Math.round(list[i + 1][2] - at); });
    return { names: list.map(([, name]) => name).join(), lasted, list };
}
const between = (t, what, value, from, to) => { if (!(value >= from && value <= to)) t.fail(`${what}: ${value}, not ${from} to ${to}`); };

/** The poses of the mark in the scene: [number from 0 to 100, the twelve coordinates of its line and two more]. */
function poses() {
    const text = motion({}, {}, null, [], new AbortController().signal).scene('<svg>', '');
    const lines = new Map([...text.matchAll(/id="-(a\d+)" d="([^"]+)"/g)].map(([, id, d]) => [id, d.match(/-?[\d.]+/g).map(Number)]));
    return text.match(/data-lead="mark" data-keys="([^"]+)"/)[1].split(';').map(key => key.trim().split(/ shape:#-/)).map(([at, id]) => [+at, lines.get(id)]);
}

tests({
    async 'the line of the mark goes on evenly while its number does, without a stop between two states'(t) {
        const keys = poses();
        const pose = (at) => {
            const i = Math.max(1, keys.findIndex(([end]) => end >= at));
            const [[from, a], [to, b]] = [keys[i - 1], keys[i]];
            return a.map((v, k) => v + (b[k] - v) * (at - from) / (to - from));
        };
        // The cross .. the tick, in thirty equal steps of the number; how far the joint or an end of the line goes in each.
        const steps = Array.from({ length: 30 }, (_, i) => [pose(i * 3), pose(i * 3 + 3)]).map(([a, b]) => Math.max(...[0, 6, 12].map(k => Math.hypot(a[k] - b[k], a[k + 1] - b[k + 1]))));
        const typical = [...steps].sort((a, b) => a - b)[15];
        if (Math.max(...steps) > typical * 2 || Math.min(...steps) < typical * .1) t.fail(`uneven: ${steps.map(v => v.toFixed(2)).join(' ')}`);
    },
    async 'it copies and says so'(t) {
        await t.open(COPY, { head: HEAD });
        await t.click('[data-ui]');
        await t.until('the announcement', "said.join()==='Copied'");
        if (`${await t.run('copied')}` !== 'npm run build') t.fail(`copied: ${await t.run('copied')}`);
    },
    async 'where the text comes from'(t) {
        const blocks = ['npm run build', 'one\n  two', '<b>'].map(text => `<section><pre><code>${text.replaceAll('<', '&lt;')}\n</code></pre>${button()}</section>`).join('');
        await t.open(`${blocks}<input id="link" value="https://example.com"><p id="says">as <i>a reader</i> sees<style>i{}</style> it</p>
            ${button('data-copy="#link"')}${button('data-copy="#says"')}${button('data-copy="#link" data-text="its own"')}${button('id="later" data-text="now"')}`, { head: HEAD });
        await t.run("(document.querySelector('#later').addEventListener('ui:run',e=>{e.detail.text=new Promise(go=>setTimeout(go,60,e.detail.text+', later'))}),1)");
        const count = await t.run("document.querySelectorAll('button').length");
        for (let i = 0; i < count; i += 1) { await t.click(t.run(`(()=>{const r=document.querySelectorAll('button')[${i}].getBoundingClientRect();return [r.x+20,r.y+20]})()`)); await t.until('a copy', `copied.length===${i + 1}`); }
        const [copied, wanted] = [await t.run('copied'), ['npm run build', 'one\n  two', '<b>', 'https://example.com', 'as a reader sees it', 'its own', 'now, later']];
        wanted.forEach((text, i) => { if (copied[i] !== text) t.fail(`${JSON.stringify(copied[i])} instead of ${JSON.stringify(text)}`); });
    },
    async 'a job of 10 ms, 200 ms, 10 s and one that fails'(t) {
        await t.open([['short', 10], ['middle', 200], ['long', 10000], ['wrong', '300" data-bad data-fail="Not sent']].map(([id, job]) => button(`id="${id}" data-job="${job}"`)).join(' '), { head: HEAD });
        const began = await t.run("(document.querySelectorAll('button').forEach(b=>b.click()),performance.now())");
        await t.until('three ends', `states.filter(([,name])=>name==='idle').length===7`); // four at the start
        const slack = 250; // a busy computer
        const short = await course(t, 'short');
        if (short.names !== 'idle,done,idle') t.fail(`10 ms: ${short.names}`);
        between(t, 'the wait for the outcome of 10 ms', short.list[1][2] - began, 9, 150 + slack);
        const middle = await course(t, 'middle');
        if (middle.names !== 'idle,busy,done,idle') t.fail(`200 ms: ${middle.names}`);
        between(t, 'the wait for the spinner', middle.list[1][2] - began, 149, 150 + slack);
        between(t, 'the spinner of 200 ms', middle.lasted.busy, 495, 500 + slack);
        between(t, 'done', middle.lasted.done, 1590, 1600 + slack);
        const wrong = await course(t, 'wrong');
        if (wrong.names !== 'idle,busy,fail,idle') t.fail(`rejected: ${wrong.names}`);
        between(t, 'fail', wrong.lasted.fail, 2390, 2400 + slack);
        if (await t.run(state('#long')) !== 'busy') t.fail('the long job is not busy');
        await t.until('the long job', `${state('#long')}==='done'`, 9000);
        between(t, '10 s', (await course(t, 'long')).lasted.busy, 9700, 10400);
        await t.sleep(700);
        const said = await t.run('said');
        for (const text of ['Not sent', 'Working', 'Copied']) if (!said.includes(text)) t.fail(`said: ${said}`);
    },
    async 'preventDefault() stops it silently, wait() replaces copying, several are waited for together'(t) {
        await t.open(`${button('id="stop" data-text="a"')} ${button('id="wait" data-text="b"')}`, { head: HEAD });
        await t.run("(document.querySelector('#stop').addEventListener('ui:run',e=>{e.preventDefault();e.detail.wait(Promise.reject(1).catch(()=>{}))}),document.querySelector('#wait').addEventListener('ui:run',e=>{for(const ms of [50,260])e.detail.wait(new Promise(go=>setTimeout(go,ms,ms)))}),document.addEventListener('ui:done',e=>{window.gave=e.detail}),1)");
        await t.click('#stop'); await t.sleep(400);
        if (await t.run(state('#stop')) !== 'idle' || `${await t.run('events')}` !== 'run' || (await t.run('said')).length) t.fail(`stopped: ${await t.run(state('#stop'))}, ${await t.run('events')}, said ${await t.run('said')}`);
        await t.click('#wait'); await t.sleep(180);
        if (await t.run(state('#wait')) !== 'busy') t.fail('it did not wait for both');
        await t.until('the end of both', "events.includes('done')");
        if (`${await t.run('gave')}` !== '50,260' || (await t.run('copied')).length) t.fail(`gave ${await t.run('gave')}, copied ${await t.run('copied')}`);
    },
    async 'hover and press are soft, and without a scene one text comes while the other still goes out, each in its place'(t) {
        for (const more of ['', 'data-shrink', 'data-shrink data-plain']) {
            await t.open(`<div style="padding:90px">${button(`data-text="x" ${more}`)}</div>`, { head: HEAD });
            await t.move(t.at('button'));
            const moves = () => t.run("[...new Set(document.getAnimations().map(a=>a.transitionProperty))]");
            await t.until(`${more}: the colour under the pointer comes softly`, "document.getAnimations().some(a=>a.transitionProperty==='background-color')", 2000).catch(async () => t.fail(`${more}: the colour under the pointer changes at once: ${await moves()}`));
            await t.press(t.at('button'));
            if (!(await t.run("getComputedStyle(document.querySelector('button')).transitionProperty.includes('translate')"))) t.fail(`${more}: pressed, it goes down in one frame`);
            await t.move([5, 5]); await t.lift([5, 5]);
        }
        await t.open(`<div style="padding:90px">${button('data-text="x" data-plain data-done="Copied to the clipboard"')}</div>`, { head: HEAD });
        // The clock of the animations is turned by hand, so the speed of the computer does not matter.
        const film = await t.run(`(async()=>{const b=document.querySelector('button'),label=b.querySelector('span'),word=b.querySelector('.wing-word');
            const turn=(to)=>{const list=b.getAnimations({subtree:true});list.forEach(a=>{a.pause();a.currentTime=to});const r=[label,word].map(n=>[+getComputedStyle(n).opacity,n.getBoundingClientRect().left]);return r};
            const ways=[];for(const state of ['done','idle']){const was=[label,word].map(n=>n.getBoundingClientRect().left);b.dataset.state==='idle'?b.click():0;for(let i=0;i<300&&b.dataset.state!==state;i+=1)await new Promise(r=>setTimeout(r,10));ways.push({state,was,frames:[0,16,33,50,66,83,100,116].map(turn)});b.getAnimations({subtree:true}).forEach(a=>a.finish())}return ways})()`);
        for (const { state, was, frames } of film) {
            const out = +(state === 'idle'); // the word goes, or the label does
            for (const [i, both] of frames.entries()) {
                if (both[0][0] + both[1][0] < .3) t.fail(`to ${state}, frame ${i}: no text is left: ${both.map(([v]) => v.toFixed(2))}`);
                if (both[out][0] > .02 && Math.abs(both[out][1] - was[out]) > .6) t.fail(`to ${state}, frame ${i}: the text that goes out jumps by ${both[out][1] - was[out]} px`);
            }
        }
    },
    async 'a body that draws in ends its way where it then stands, so it never pops'(t) {
        await t.open(`<div style="padding:60px">${button('data-job="900" data-shrink')}</div>`, { head: HEAD });
        await hover(t, 'button'); await t.ready('button'); await t.sleep(200);
        await t.run("document.querySelector('button').click()");
        for (const to of ['busy', 'done']) {
            await t.until(to, `${state()}==='${to}'`, 6000);
            const ends = await t.run("(()=>{const body=document.querySelector('.wing-body'),wide=()=>body.getBoundingClientRect().width,was=wide();const all=body.getAnimations();all.forEach(a=>{a.pause();a.currentTime=a.effect.getComputedTiming().endTime-.01});const end=wide();all.forEach(a=>a.finish());return [was,end,wide()]})()");
            if (Math.abs(ends[1] - ends[2]) > .5 || Math.abs(ends[0] - ends[2]) < 30) t.fail(`to ${to}: from ${ends[0]} px it goes to ${ends[1]}, and then it stands at ${ends[2]}`);
        }
    },
    async 'nothing to copy is a fail and one line in the console'(t) {
        await t.open(button(), { head: HEAD });
        await t.click('[data-ui]');
        await t.until('the cross', `${state()}==='fail'`);
        const lines = t.logs();
        if (lines.length !== 1 || !/nothing to copy/.test(lines[0])) t.fail(`the console: ${lines}`);
    },
    async 'clicks during the job are ignored, a click on the outcome starts again'(t) {
        await t.open(button('id="x" data-job="-1"'), { head: HEAD });
        await t.click('#x'); await t.until('busy', `${state()}==='busy'`);
        for (let i = 0; i < 3; i += 1) await t.click('#x');
        await t.run('(free.shift()(),1)'); await t.until('done', `${state()}==='done'`);
        if (`${await t.run('events')}` !== 'run,done') t.fail(`events: ${await t.run('events')}`);
        await t.sleep(1000);
        await t.click('#x'); await t.until('busy again', `${state()}==='busy'`);
        await t.sleep(900); // the timers of the first run would have ended here
        if (await t.run(state()) !== 'busy') t.fail('a timer of the first run is still alive');
        if (await t.run("document.activeElement.id") !== 'x' && t.kind !== 'webkit') t.fail('the focus is lost');
    },
    async 'five fast clicks are one announcement'(t) {
        await t.open(COPY, { head: HEAD });
        for (let i = 0; i < 5; i += 1) { await t.click('[data-ui]'); await t.sleep(40); }
        await t.sleep(1200);
        if (`${await t.run('said')}` !== 'Copied') t.fail(`said: ${await t.run('said')}`);
    },
    async 'the button keeps its size and its place in every state, and its texts stay inside'(t) {
        const kinds = {
            plain: button('data-job="-1"'), shrink: button('data-job="-1" data-shrink'), bare: button('data-job="-1"', 'Copy'), only: button('data-job="-1" aria-label="Copy"', ''),
            own: button('data-job="-1"', '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="5" y="4" width="14" height="17"/></svg><span>Copy</span>'),
            longer: button('data-job="-1" data-done="It lies in the clipboard now"', '<span>Copy</span>'),
            german: `<span class="narrow">${button('data-job="-1" data-done="In die Zwischenablage kopiert" data-fail="Kopieren fehlgeschlagen"', '<span>Installationsbefehl in die Zwischenablage kopieren</span>')}</span>`,
            arabic: `<span dir="rtl" lang="ar">${button('data-job="-1" data-done="تم النسخ" data-fail="لم يتم النسخ"', '<span>نسخ الرمز</span>')}</span>`,
        };
        const css = '.narrow{display:inline-block;width:240px}p{margin:8px 0}';
        await t.open(Object.entries(kinds).map(([id, html]) => `<p id="${id}">before ${html} after</p>`).join(''), { head: HEAD, css });
        // Where the box and the text around it are, and whether a text that shows leaves the box.
        const look = `[...document.querySelectorAll('p')].map(p=>{const b=p.querySelector('button'),r=b.getBoundingClientRect(),g=document.createRange();g.selectNodeContents(p);g.setStart(b.parentNode,b.parentNode.childNodes.length-(b.parentNode===p?1:0));const a=g.getBoundingClientRect();
            const out=[...b.querySelectorAll('span:not(.wing-own),.wing-word')].filter(e=>getComputedStyle(e).opacity>0).some(e=>{const g=document.createRange();g.selectNodeContents(e);const q=g.getBoundingClientRect();return q.width&&(q.left<r.left+4||q.right>r.right-4||q.top<r.top||q.bottom>r.bottom)});
            return [p.id,[r.x,r.y,r.width,r.height,a.x,a.y].map(v=>v.toFixed(1)).join(' '),out]})`;
        const before = await t.run(look);
        const same = async (when) => { (await t.run(look)).forEach(([id, now, out], i) => { if (now !== before[i][1]) t.fail(`${when}, ${id}: ${now}, before ${before[i][1]}`); if (out) t.fail(`${when}, ${id}: a text leaves the button`); }); };
        const all = to => t.until(to, `[...document.querySelectorAll('button')].every(b=>b.dataset.state==='${to}')`);
        const press = () => t.run("(document.querySelectorAll('button').forEach(b=>b.click()),1)");
        await press(); await all('busy'); await same('busy'); await t.sleep(450); await same('busy, later');
        await t.run('(free.splice(0).forEach(go=>go()),1)'); await all('done'); await t.sleep(400); await t.shot('places-done'); await same('done');
        await t.run("(document.querySelectorAll('button').forEach(b=>{b.dataset.bad=''}),1)"); await press(); await all('busy');
        await t.run('(free.splice(0).forEach(go=>go()),1)'); await all('fail'); await t.sleep(400); await t.shot('places-fail'); await same('fail');
        await all('idle'); await t.sleep(400); await same('idle again');
    },
    async 'the plain icon and the scene are the same picture'(t) {
        for (const dpr of t.b.view ? [1, 2, 3] : [1]) {
            if (t.b.view) await t.b.view(300, 200, dpr); // small, so that a screenshot is quick
            for (const [what, bad, at] of [['idle', '', 0], ['done', '', 1320], ['fail', 'data-bad', 1300]]) {
                await t.open(`<p>${button(`id="scene" data-job="20" ${bad}`)}</p><p>${button(`id="plain" data-plain data-job="20" ${bad}`)}</p>`, { head: HEAD, css: 'button:hover{--wing-near:0%!important}' });
                await hover(t, '#scene'); await t.until('the scene', "document.querySelector('#scene .is-scene')"); await t.sleep(300);
                let [a, b] = [];
                for (let i = 0; i < 4 && !(b && await t.run(state('#scene')) === what); i += 1) { // the outcome lasts too short for a busy computer: once more
                    if (at) { await t.run("(document.querySelectorAll('button').forEach(b=>b.click()),1)"); await t.until(what, `${state('#scene')}==='${what}'&&${state('#plain')}==='${what}'`); await t.sleep(at); }
                    [a, b] = [await t.shot(`same-${what}-${dpr}x-scene`, { of: '#scene .wing-icon', zoom: 6 }), await t.shot(`same-${what}-${dpr}x-plain`, { of: '#plain .wing-icon', zoom: 6 })];
                }
                const far = apart(a, b, 90);
                if (await t.run(state('#scene')) !== what) t.fail(`too late for ${what}`);
                if (far > 4 * dpr) t.fail(`${what} at ${dpr}x: ${far} pixels differ`);
            }
        }
        if (t.b.view) await t.b.view(800, 600, 1);
    },
    async 'a cold first press shows its end once'(t) {
        for (const engine of [true, 250, 500]) {
            let marks = [];
            // Firefox sometimes stops for ten seconds while it is photographed, and misses the tick: such a film says nothing and is taken again.
            for (let more = t.kind === 'firefox' ? 4 : 1; more && Math.max(0, ...marks) < 25; more -= 1) {
                await t.open(COPY, { head: HEAD, engine });
                marks = (await t.film(`cold-${engine}`, () => t.click('[data-ui]'), { of: '.wing-icon', spare: 30, tail: 1500 })).map(red);
            }
            const [most, first] = [Math.max(...marks), marks.findIndex((n, i) => i && n > Math.max(...marks) * .7)];
            const gone = marks.findIndex((n, i) => i > first && n < most * .45);
            if (most < 25) t.fail(`no tick (${most} px)`);
            if (gone >= 0) t.fail(`engine ${engine}: the tick was there and went away: ${marks.map(Math.round)}`);
        }
    },
    async 'a button that is taken away while it works leaves nothing behind'(t) {
        await t.open(`${button('id="x" data-job="-1"')}<p id="home"></p>`, { head: HEAD });
        await t.click('#x'); await t.until('busy, with a scene', `${state()}==='busy'&&document.querySelector('.is-scene')`);
        await t.run("(window.box=document.querySelector('#x'),box.remove(),1)"); await t.sleep(50);
        await t.run('(free.shift()(),1)'); await t.sleep(900);
        const left = await t.run("({said:said.join(),events:events.join(),canvases:document.querySelectorAll('canvas').length+box.querySelectorAll('canvas').length,own:box.querySelectorAll('.wing-own').length,classes:box.className,state:box.dataset.state??'none'})");
        if (`${Object.values(left)}` !== ',run,0,0,,none') t.fail(`left behind: ${JSON.stringify(left)}`);
        if (await t.engine('stats()').then(s => s.scenes ?? 0)) t.fail('the engine still holds the scene');
        await t.run("(box.dataset.job=10,document.querySelector('#home').append(box),1)"); await t.until('it to work again', "box.classList.contains('is-ui')");
        await t.click('#x'); await t.until('done', "box.dataset.state==='done'");
    },
    async 'without the file of the engine it copies, shows and says the same'(t) {
        await t.open(`${button('id="a" data-text="x"')} ${button('id="b" data-job="300" data-bad data-shrink')}`, { head: HEAD, engine: false });
        await t.click('#a'); await t.click('#b');
        await t.until('both ends', `${state('#a')}==='done'&&${state('#b')}==='fail'`);
        await t.sleep(400);
        if ((await t.shot('', { of: '#a .wing-icon' })).count(ACCENT) < 15) t.fail('no tick');
        await t.until('both announcements', "said.join()==='Copied,Not copied'");
        const ours = t.logs().filter(line => line.startsWith('wingbeat')); t.b.logs.length = 0; // the browser says something of its own too
        if (ours.length) t.fail(`the console: ${ours}`);
    },
    async 'data-plain and a button nobody touches do not load the engine'(t) {
        await t.open(button('data-plain data-text="x"'), { head: HEAD });
        await t.click('[data-ui]'); await t.until('done', `${state()}==='done'`); await t.sleep(600);
        if (await t.loaded() || (await t.scenes()).canvases) t.fail('the engine came');
        await t.open(`<div style="height:4000px"></div>${COPY}`, { head: HEAD }); await t.sleep(600);
        if (await t.loaded()) t.fail('the engine came for a button far away');
    },
    async 'a page that stands still: three dots, no scene, the end at once'(t) {
        const quiet = async (how) => {
            await t.until(`dots (${how})`, `${state()}==='busy'&&document.querySelectorAll('.wing-icon svg:not([data-motion]) circle').length===0`);
            const now = await t.run("({moving:document.getAnimations().filter(a=>a.effect.getComputedTiming().endTime===Infinity).length,canvases:document.querySelectorAll('canvas').length,small:document.querySelectorAll('.is-small').length})");
            if (Object.values(now).some(Boolean)) t.fail(`${how}: ${JSON.stringify(now)}`);
        };
        await t.open(button('data-job="-1" data-shrink'), { head: `${HEAD}<script>document.documentElement.classList.add('motion-paused')</script>` });
        await t.click('[data-ui]'); await quiet('paused before');
        if (await t.loaded()) t.fail('the engine came for nothing');
        await t.run('(free.shift()(),1)'); await t.until('done', `${state()}==='done'`);
        if (!t.b.media) return;
        await t.open(button('data-job="-1"'), { head: HEAD });
        await t.click('[data-ui]'); await t.until('a spinner', `${state()}==='busy'&&document.querySelector('.is-scene')`); await t.sleep(200);
        await t.media({ calm: true }); await quiet('reduced motion in the middle');
        await t.shot('dots', { of: '[data-ui]', zoom: 3 });
        await t.media({});
    },
    async 'forced colours: an edge, and a mark in a colour of the system'(t) {
        if (!t.b.media) return;
        await t.media({ forced: true, dark: true });
        await t.open(`${button('id="a" data-text="x"')} ${button('id="b" data-shrink data-text="x"')}`, { head: HEAD, css: ':root{--ui-accent:#123!important;--ui-cap:#321}' });
        await t.click('#a'); await t.until('done', `${state('#a')}==='done'`); await t.sleep(500);
        await t.shot('forced', { zoom: 2, of: 'body' });
        const colours = await t.run("(()=>{const probe=document.createElement('i');document.body.append(probe);probe.style.color='Highlight';const wanted=getComputedStyle(probe).color;return [wanted,getComputedStyle(document.querySelector('#a .wing-icon svg:not([data-motion]) path')).stroke,...['#a','#b .wing-body'].map(s=>getComputedStyle(document.querySelector(s)).borderTopWidth)]})()");
        if (colours[0] !== colours[1] || colours[2] !== '1px' || colours[3] !== '1px') t.fail(colours.join(' | '));
        await t.media({});
    },
    async 'an outcome that nobody can see waits for the visitor'(t) {
        await t.open(button('data-job="250"'), { head: `${HEAD}<script>window.away=false;Object.defineProperty(document,'hidden',{get:()=>away})</script>` });
        const turn = on => t.run(`(window.away=${on},document.dispatchEvent(new Event('visibilitychange')),1)`);
        await t.click('[data-ui]'); await t.sleep(100); await turn(true); await t.sleep(2600);
        if (await t.run(state()) !== 'busy' || (await t.run('said')).join().includes('Copied')) t.fail(`${await t.run(state())} on a hidden page, said ${await t.run('said')}`);
        await turn(false); await t.until('done', `${state()}==='done'`); await t.sleep(1200);
        if (await t.run(state()) !== 'done') t.fail('its time was counted from before the return');
    },
    async 'colours that change while a scene is being built'(t) {
        await t.open(COPY, { head: HEAD, engine: 300 });
        await hover(t, '[data-ui]'); await t.sleep(250);
        await t.run("(document.documentElement.style.setProperty('--ui-accent','#1040ff'),1)");
        await t.until('the scene', "document.querySelector('.is-scene')"); await t.sleep(150);
        const shot = await t.shot('', { of: '.wing-icon' });
        if (shot.count(ACCENT) || shot.count((r, g, b) => b > 200 && r < 160) < 4) t.fail(`${shot.count(ACCENT)} px of the old accent, ${shot.count((r, g, b) => b > 200 && r < 160)} of the new one`);
    },
    async 'five buttons work at once: four scenes, and the fifth turns in CSS'(t) {
        await t.open(Array.from({ length: 5 }, (_, i) => `<p>${button(`id="n${i}" data-job="-1"`)}</p>`).join(''), { head: HEAD });
        for (let i = 0; i < 5; i += 1) await t.click(`#n${i}`);
        await t.until('four scenes', "document.querySelectorAll('.is-scene').length===4"); await t.sleep(700);
        const now = await t.run("({scenes:document.querySelectorAll('.is-scene').length,canvases:document.querySelectorAll('canvas').length,turning:document.querySelector('#n4 .wing-icon').getAnimations({subtree:true}).length})");
        if (now.scenes !== 4 || now.canvases !== 4 || now.turning !== 1) t.fail(JSON.stringify(now));
        await t.run('(free.splice(0).forEach(go=>go()),1)');
        await t.until('all done', "[...document.querySelectorAll('button')].every(b=>b.dataset.state==='done')");
    },
    async 'a mouse that goes slowly through a list takes one scene along'(t) {
        const go = async (dpr, real) => {
            await t.b.view(500, 420, dpr);
            // Texts of different lengths, so that the icons lie differently on the pixels; the last one has colours of its own. Where the density is
            // only imitated, the browser lays boxes on whole CSS px, so there the icons stand on whole CSS px.
            const css = `button:hover{--wing-near:0%!important}${dpr > 1 && !real ? 'button{inline-size:140px;padding:10px!important}button>span:first-child{inline-size:50px;white-space:nowrap}#n1{margin-left:7px}#n2{margin-left:12px}' : ''}`;
            await t.open(['Copy', 'Copy it', 'Copy this', 'Copy all'].map((text, i) => `<p>${button(`id="n${i}" data-text="x"`, `<span>${text}</span>`)}</p>`).join('') + `<p style="--ui-accent:#0a0">${button('id="n4" data-text="x"')}</p>`, { head: HEAD, css });
            await t.run("(window.made=0,new MutationObserver(list=>{for(const{addedNodes}of list)for(const node of addedNodes)if(node.localName==='canvas')made+=1}).observe(document,{childList:true,subtree:true}),1)");
            for (let i = 0; i < 4; i += 1) {
                const plain = await t.shot(`moved-${i}-${dpr}x-plain`, { of: `#n${i} .wing-icon`, zoom: 6 }); // of the same button: another one lies differently on the pixels
                await hover(t, `#n${i}`); await t.until('the scene', `document.querySelector('#n${i} .is-scene canvas')`); await t.sleep(250);
                const far = apart(await t.shot(`moved-${i}-${dpr}x-scene`, { of: `#n${i} .wing-icon`, zoom: 6 }), plain, 60);
                if (far > 3 * dpr) t.fail(`${i} at ${dpr}x: ${far} pixels differ from the plain icon`);
            }
            const now = await t.run("({made,canvases:document.querySelectorAll('canvas').length,own:[...document.querySelectorAll('button')].map(b=>b.querySelectorAll('.wing-icon').length+':'+b.querySelectorAll('svg').length+':'+b.lastElementChild.className).join()})");
            if (now.made !== 1 || now.canvases !== 1) t.fail(`${now.made} scenes built, ${now.canvases} left`);
            // The scene plays the state of the button it is in, and the button that gave it away still works.
            await t.click('#n3'); await t.until('done', `${state('#n3')}==='done'`); await t.sleep(600);
            if ((await t.shot('', { of: '#n3 .wing-icon' })).count(ACCENT) < 15) t.fail('no tick after the exchange');
            await hover(t, '#n0'); await t.until('a second scene, because the first one is busy', "document.querySelector('#n0 .is-scene')");
            await t.click('#n0'); await t.until('done', `${state('#n0')}==='done'`);
            if (await t.run('made') !== 2) t.fail(`${await t.run('made')} scenes built for two that work`);
            await t.until('both idle', `${state('#n0')}==='idle'&&${state('#n3')}==='idle'`); await t.sleep(1600);
            await hover(t, '#n4'); await t.until('a scene in other colours', "document.querySelector('#n4 .is-scene')"); await t.sleep(200);
            if ((await t.shot('', { of: '#n4 .wing-icon' })).count(ACCENT)) t.fail('the scene kept the colours of another button');
        };
        await go(1);
        for (const dpr of [2, 3]) if (t.kind === 'webkit') await go(dpr); else await t.dense(dpr, () => go(dpr, true));
        await t.b.view(t.size.width, t.size.height, t.size.dpr);
    },
    async 'keys, and the name of the button'(t) {
        await t.open(`${button('data-text="x" data-done="In the clipboard"')}`, { head: HEAD });
        if (t.kind.startsWith('chrome')) {
            const name = async () => (await t.b.send('Accessibility.getFullAXTree')).nodes.filter(n => n.role?.value === 'button').map(n => n.name.value).join();
            if (await name() !== 'Copy code') t.fail(`the name: ${await name()}`);
            await t.key('Tab'); await t.key('Enter'); await t.until('done', `${state()}==='done'`);
            if (await name() !== 'Copy code') t.fail(`the name when it is done: ${await name()}`);
            await t.until('idle', `${state()}==='idle'`); await t.key(' '); await t.until('done', `${state()}==='done'`);
        }
        const hidden = await t.run("[...document.querySelectorAll('.wing-own')].every(e=>e.ariaHidden==='true'||e.getAttribute('aria-hidden')==='true')");
        if (!hidden) t.fail('a node of ours can be read');
    },
    async 'at most four scenes are awake, and a mouse that only passes wakes none'(t) {
        await t.open(`<div style="columns:4">${`<p>${COPY}</p>`.repeat(20)}</div>`, { head: HEAD });
        if ((await t.scenes()).canvases) t.fail('a scene at rest');
        const spots = await t.run("[...document.querySelectorAll('button')].map(e=>{const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})");
        for (const p of spots) { await t.move(p); await t.sleep(20); }
        if (t.kind.startsWith('chrome') && (await t.scenes()).canvases) t.fail('the passing mouse woke somebody');
        for (const p of spots.slice(0, 7)) { await t.move(p); await t.sleep(180); }
        await t.until('scenes', async () => (await t.scenes()).scenes > 0);
        const { canvases } = await t.scenes();
        if (canvases > 4) t.fail(`${canvases} awake`);
        await t.rests(600);
        await t.move([1, 1]);
        await t.until('all of them asleep again', async () => (await t.scenes()).canvases === 0, 9000);
    },
    async 'a page without https: the old way hears only its own copying, and says whether it worked'(t) {
        // The real command would write into the clipboard of the computer. how: 'yes' = the browser sends the event, 'deaf' = it says yes and sends none, 'no'.
        const old = `${HEAD}<script>Object.defineProperty(navigator,'clipboard',{value:undefined});window.how='yes';window.send=()=>{const e=new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});document.body.dispatchEvent(e);return [e.defaultPrevented,e.clipboardData.getData('text/plain')].join()};
            document.execCommand=()=>{if(how==='yes')copied.push(send());return how!=='no'}</script>`;
        await t.open(COPY, { head: old });
        // The page adds a line of its own to whatever is copied from it.
        await t.run("(document.addEventListener('copy',e=>{e.clipboardData.setData('text/plain','from our site');e.preventDefault()}),1)");
        await t.click('button'); await t.until('done', `${state()}==='done'`);
        if (`${await t.run('copied')}` !== 'true,npm run build') t.fail(`copied: ${await t.run('copied')}`);
        for (const how of ['no', 'deaf']) {
            await t.run(`(window.how='${how}',1)`); await t.click('button'); await t.until(`fail (${how})`, `${state()}==='fail'`);
            if (await t.run('send()') !== 'true,from our site') t.fail(`the next copying of the visitor (${how}): ${await t.run('send()')}`);
        }
        await t.run(`(window.how='yes',document.querySelector('button').addEventListener('ui:run',e=>{e.detail.text=Promise.resolve('later')}),1)`);
        await t.click('button'); await t.until('done', `${state()}==='done'`);
        if ((await t.run('copied')).at(-1) !== 'true,later') t.fail(`a promised text: ${await t.run('copied')}`);
    },
    async 'a promised text in a browser that cannot take a promise, and one that turns out to be nothing'(t) {
        await t.open(COPY, { head: `${HEAD}<script>const all=navigator.clipboard;Object.defineProperty(all,'write',{value:undefined,writable:true});addEventListener('ui:run',e=>{e.detail.text=new Promise(go=>setTimeout(go,20,text))});window.text='later'</script>` });
        await t.click('button'); await t.until('done', `${state()}==='done'`);
        if (`${await t.run('copied')}` !== 'later') t.fail(`copied: ${await t.run('copied')}`);
        await t.run('(window.text=undefined,1)'); await t.click('button'); await t.until('fail', `${state()}==='fail'`);
        if ((await t.run('copied')).length > 1) t.fail(`copied: ${await t.run('copied')}`);
    },
    async 'a source that is no HTML, is no field, or cannot be read as a selector'(t) {
        await t.open(`<svg width="99" height="20"><text id="svg" y="15">of a drawing</text></svg><ul><li id="item">an item</li></ul>
            ${['#" data-text="its own', '#svg', '#item', '#'].map((copy, i) => button(`id="b${i}" data-copy="${copy}"`)).join('')}`, { head: HEAD });
        for (const i of [0, 1, 2]) { await t.click(`#b${i}`); await t.until(`a copy (${i})`, `copied.length===${i + 1}`); }
        if (await t.run('copied.join()') !== 'its own,of a drawing,an item') t.fail(`copied: ${await t.run('copied')}`);
        await t.click('#b3'); await t.until('fail', `${state('#b3')}==='fail'`);
        const lines = t.logs();
        if (lines.length !== 1 || !/selector/.test(lines[0]) || await t.run("events.filter(e=>e==='fail').length") !== 1) t.fail(`the console: ${lines}; events: ${await t.run('events')}`);
        await t.run("(document.querySelector('#b3').addEventListener('ui:run',e=>{e.detail.text='of a script'}),1)");
        await t.click('#b3'); await t.until('done, because the page gave a text', `${state('#b3')}==='done'`);
    },
    async 'a button that the page makes again in ui:run: the old one does nothing more'(t) {
        await t.open(button('id="x"'), { head: HEAD });
        await t.run("import('/wingbeat/ui/ui.js').then(({mount})=>{document.querySelector('#x').addEventListener('ui:run',e=>{e.detail.wait(new Promise(()=>{}));mount(e.target)},{once:true})})");
        await t.click('#x'); await t.sleep(1700);
        if (await t.run(state()) !== 'idle' || (await t.run('said')).length) t.fail(`${await t.run(state())}, said: ${await t.run('said')}`);
        await t.run("(document.querySelector('#x').dataset.text='x',1)");
        await t.click('#x'); await t.until('the new one to work', "copied.length===1&&document.querySelector('.is-scene')"); // the next page would hear of a file that was still on the way
    },
    async 'a page that is stopped in the middle of a job: nothing goes on behind the picture'(t) {
        await t.open(button('data-job="-1"'), { head: `${HEAD}<script>window.beats=0;const wait=setTimeout;window.setTimeout=(work,ms,...rest)=>wait(()=>{if(ms===120)beats+=1;work(...rest)},ms)</script>` });
        const beats = async () => { await t.sleep(200); await t.run('(window.beats=0,1)'); await t.sleep(800); return t.run('beats'); };
        await t.click('button'); await t.until('a spinner', `${state()}==='busy'&&document.querySelector('.is-scene')`);
        if (await beats() < 3) t.fail('the spinner is not led'); // so the test sees what it wants to see
        await t.run("(document.documentElement.style.setProperty('--ui-accent','#00f'),1)"); await t.until('another scene', "document.querySelector('.is-scene')"); await t.sleep(300);
        const once = await beats();
        if (once > 7) t.fail(`${once} calls in 0.8 s: the spinner of the old scene goes on beside the new one`);
        await t.run("(document.documentElement.classList.add('motion-paused'),1)"); await t.until('no scene', "!document.querySelector('.is-scene')");
        if (await beats()) t.fail('the spinner turns on without a scene');
    },
    async 'a class written anew by a framework keeps the outcome'(t) {
        await t.open(`${button('id="a" data-text="x"')} ${button('id="b" data-job="-1" data-shrink')}`, { head: HEAD });
        await t.click('#b'); await t.click('#a'); await t.until('both', `${state('#a')}==='done'&&${state('#b')}==='busy'`); await t.sleep(450);
        const look = "['#a .wing-word','#a > span','#b .wing-body','#b > span'].map(s=>{const e=document.querySelector(s);return [getComputedStyle(e).opacity,e.offsetWidth].join()}).join(' | ')";
        const before = await t.run(look);
        await t.run("(document.querySelectorAll('button').forEach(b=>{b.className='of-the-page'}),1)"); await t.sleep(250);
        if (await t.run(look) !== before) t.fail(`${await t.run(look)}, before ${before}`);
    },
    async 'a fifth icon takes the place of the one idle for longest, never of one that somebody is using'(t) {
        await t.open(Array.from({ length: 6 }, (_, i) => `<p style="--ui-accent:#${i}${i}a">${button(`id="n${i}" data-text="x"`)}</p>`).join(''), { head: HEAD }); // colours of their own, so no scene can be handed over
        const send = (i, type) => t.run(`(document.querySelector('#n${i}').dispatchEvent(new ${type.startsWith('focus') ? 'Focus' : 'Pointer'}Event('${type}',{bubbles:${type.startsWith('focus')}})),1)`);
        const awake = () => t.run("[...document.querySelectorAll('button')].filter(b=>b.querySelector('.is-scene')).map(b=>b.id).join()");
        const wake = async (i, type) => { await send(i, type); await t.until(`a scene of ${i}`, `document.querySelector('#n${i} .is-scene')`); };
        await wake(0, 'focusin'); // with the keys
        for (const i of [1, 2, 3]) await wake(i, 'pointerenter');
        await send(4, 'pointerenter'); await t.sleep(500);
        if (await awake() !== 'n0,n1,n2,n3') t.fail(`all four are in use, and a fifth has taken a place: ${await awake()}`);
        await send(4, 'pointerleave'); await send(2, 'pointerleave');
        await wake(4, 'pointerenter');
        if (await awake() !== 'n0,n1,n3,n4') t.fail(`only n2 was free: ${await awake()}`);
        await send(0, 'focusout');
        await wake(5, 'pointerenter');
        if (await awake() !== 'n1,n3,n4,n5') t.fail(`only n0 was free: ${await awake()}`);
    },
    async 'a drawing of the page in a box with a class like ours stays visible'(t) {
        await t.open('<div class="is-scene"><svg width="20" height="20"><rect width="20" height="20"/></svg></div>', { ui: false });
        if ((await t.shot('', { of: '.is-scene svg', spare: 0 })).count(r => r < 40) < 300) t.fail('it has gone');
    },
    async 'a page that clicks the button again inside ui:run: one job'(t) {
        await t.open(COPY, { head: `${HEAD}<script>addEventListener('ui:run',({target})=>{if(events.length<5)target.click()})</script>` });
        await t.click('button'); await t.until('done', `${state()}==='done'`);
        if (await t.run('[events,copied.length].join()') !== 'run,done,1') t.fail(`events and copies: ${await t.run('[events,copied.length].join()')}`);
        // After one that the page has stopped, the next click counts.
        await t.open(COPY, { head: `${HEAD}<script>addEventListener('ui:run',e=>{if(events.length===1)e.preventDefault()})</script>` });
        await t.click('button'); await t.sleep(50); await t.click('button'); await t.until('done', `${state()}==='done'`);
    },
    async 'stopped with preventDefault(), and the promise given to wait() fails all the same: the console stays empty'(t) {
        await t.open(COPY, { head: `${HEAD}<script>addEventListener('ui:run',e=>{e.detail.wait(new Promise((_,no)=>setTimeout(no,50,new Error('no answer'))));e.preventDefault()})</script>` });
        await t.click('button'); await t.sleep(400);
        if (`${await t.run('events')}` !== 'run') t.fail(`events: ${await t.run('events')}`);
    },
    async 'copied with its HTML while it says "Copied", or while it is small: the new one is at rest'(t) {
        await t.open(`${button('id="a" data-text="x"')}<br><br>${button('id="b" data-shrink data-job="-1"')}<p></p>`, { head: HEAD });
        await t.click('#a'); await t.click('#b'); await t.until('both states', `${state('#a')}==='done'&&document.querySelector('#b').matches('[data-small]')`);
        await t.run("(document.querySelector('p').innerHTML=(a.outerHTML+b.outerHTML).replaceAll(' id=\"',' id=\"new-'),1)");
        await t.until('the new ones', "document.querySelectorAll('p .is-ui').length===2"); await t.sleep(300);
        const seen = await t.run("[...document.querySelectorAll('p button')].map(el=>[el.dataset.state,'said' in el.dataset,'small' in el.dataset,getComputedStyle(el.firstElementChild).opacity].join(' ')).join(', ')");
        if (seen !== 'idle false false 1, idle false false 1') t.fail(`state, said, small, the label: ${seen}`);
        await t.run('(free.shift()(),1)');
    },
    async 'a promised text that comes when the button has left the page does not reach the clipboard'(t) {
        await t.open(COPY, { head: `${HEAD}<script>Object.defineProperty(navigator.clipboard,'write',{value:undefined});addEventListener('ui:run',e=>{e.detail.text=new Promise(go=>setTimeout(go,300,'late'))})</script>` });
        await t.click('button'); await t.sleep(50);
        await t.run("(document.querySelector('button').remove(),1)"); await t.sleep(600);
        if ((await t.run('copied')).length) t.fail(`copied: ${await t.run('copied')}`);
    },
    async 'a patch throws our nodes out in the middle of a job: no second job, and the page hears the end of the first'(t) {
        await t.open(button('id="x" data-job="700" data-done="Saved"'), { head: HEAD });
        await t.click('#x'); await t.until('busy', `${state()}==='busy'`);
        await t.run("(document.querySelectorAll('#x>.wing-own').forEach(el=>el.remove()),1)"); await t.sleep(50);
        await t.until('made again, and busy', `${state()}==='busy'&&document.querySelector('#x>.wing-own')`);
        await t.click('#x');
        await t.until('done', `${state()}==='done'`);
        if (await t.run('events.join()') !== 'run,done') t.fail(`events: ${await t.run('events')}`);
        await t.until('at rest', `${state()}==='idle'`);
        await t.click('#x'); await t.until('a second job', "events.join()==='run,done,run,done'");
    },
    async 'only an icon, and the visitor has doubled the size of all texts: the icon stays well inside the square'(t) {
        const sizes = [];
        for (const size of [16, 32]) {
            await t.open(button('aria-label="Copy" data-text="x"', ''), { css: `body{font-size:${size}px}`, head: HEAD });
            sizes.push(await t.run("(()=>{const a=document.querySelector('button').getBoundingClientRect(),b=document.querySelector('.wing-icon').getBoundingClientRect();return [a.width,b.width,b.left-a.left,a.right-b.right]})()"));
        }
        const [[, usual], [wide, icon, left, right]] = sizes;
        if (usual !== 20) t.fail(`at the usual size it is ${usual} px wide`);
        if (wide !== 44 || icon > 26 || Math.abs(left - right) > 1) t.fail(`the square has ${wide} px, the icon ${icon}, with ${left} and ${right} beside it`);
    },
});
