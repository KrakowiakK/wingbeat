// The pill in a browser: node tests/ui/pill.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 12h16M12 4v16"/></svg>';
const NAMES = ['Home', 'Search', 'Library', 'Settings'];
const links = (names = NAMES, at = 0) => names.map((name, i) => `<a href="#${name}"${i === at ? ' aria-current="page"' : ''}>${ICON}<span>${name}</span></a>`).join('');
const nav = (inside = links(), attrs = '') => `<nav data-ui="pill" aria-label="Main" ${attrs}>${inside}</nav>`;
/** The page marks the link that was pressed, as a router does. */
const ROUTER = "<script>addEventListener('click',e=>{const a=e.target.closest('nav a');if(!a)return;for(const other of a.closest('nav').querySelectorAll('a'))other.removeAttribute('aria-current');a.setAttribute('aria-current','page')})</script>";
/** How far the edges of the marker lie from the edges of an element, at most. */
const beside = (of, box = '[data-ui]') => `(()=>{const m=document.querySelector('${box}>.wing-own>i').getBoundingClientRect(),r=document.querySelector('${of}').getBoundingClientRect();return Math.max(...['left','top','right','bottom'].map(side=>Math.abs(m[side]-r[side])))})()`;
const there = async (t, of, box) => { await t.sleep(700); const off = await t.run(beside(of, box)); if (off > .6) t.fail(`the marker lies ${off} px beside ${of}`); };
/** A clock in the hand of the test: once stopped, time goes only with tick(ms), and every tick is one frame of a screen that never comes late. */
const CLOCK = '<script>{const frame=requestAnimationFrame.bind(window);let now=1000,all=[],free=true;performance.now=()=>now;window.requestAnimationFrame=work=>all.push(work);const tick=ms=>{now+=ms;const list=all;all=[];for(const work of list)work(now)};(function run(){if(free){tick(16);frame(run)}})();window.stop=()=>{free=false;return 1};window.tick=ms=>{tick(ms);return new Promise(done=>frame(()=>frame(()=>done(1))))}}</script>';
/** Marks another link as the chosen one. */
const choose = i => `(document.querySelectorAll('nav a').forEach((a,i)=>{if(i===${i})a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')}),1)`;
/** The two edges of the marker along a line through its middle, in px of the page, out of the darkness of the pixels: also between two of them. */
const painted = (shot) => {
    const dark = Array.from({ length: shot.w }, (_, x) => 1 - shot.at(x, shot.h >> 1)[0] / 255);
    const from = dark.findIndex(v => v > .02), to = dark.findLastIndex(v => v > .02);
    const light = list => list.slice(0, 2).reduce((sum, v) => sum + 1 - v, 0);
    return [(from + light(dark.slice(from))) / shot.scale, (to + 1 - light(dark.slice(0, to + 1).reverse())) / shot.scale];
};
tests({
    async 'before the script the chosen one looks the same as under the marker'(t) {
        const page = `${nav()}<br><br>${nav(links(['A', 'Suchergebnisse'], 1))}`;
        await t.open(page, { ui: false });
        const before = await t.shot('', { of: [0, 0, 700, 170] });
        await t.open(page); await t.sleep(100);
        const off = (await t.shot('pill-still', { of: [0, 0, 700, 170] })).differs(before, 30);
        if (off > (t.kind === 'webkit' ? 60 : 12)) t.fail(`${off} pixels differ`);
        if (await t.loaded()) t.fail('it asked for the engine');
    },
    async 'a click: the edge ahead is there first, the marker lies on the new choice, and nothing goes on at rest'(t) {
        await t.open(`${nav()}${ROUTER}`);
        await t.run("(window.seen=[],(function look(){const c=document.querySelector('.wing-own>i').style;seen.push([parseFloat(c.translate),parseFloat(c.translate)+parseFloat(c.width)]);requestAnimationFrame(look)})(),window.writes=0,new MutationObserver(l=>{writes+=l.length}).observe(document.querySelector('.wing-own>i'),{attributes:true}),1)");
        await t.film('pill', () => t.click('a:nth-child(3)'), { of: 'nav', zoom: 2 });
        if (await t.run('location.hash') !== '#Library') t.fail('the link leads nowhere');
        await there(t, 'a:nth-child(3)');
        const seen = await t.run('seen');
        const [from, to] = [seen[0], seen.at(-1)];
        const wide = Math.max(...seen.map(([a, z]) => z - a));
        if (wide < (to[1] - to[0]) * 1.15) t.fail(`it does not stretch: ${wide} px at most`);
        if (seen.some(([a, z]) => a < from[0] - .1 || a > to[0] + .1 || z > to[1] + .1)) t.fail('it goes too far');
        const step = seen.findIndex(([a]) => a > from[0]); // while it is on the way
        if (seen.slice(step).some(([a, z], i, all) => i && (a < all[i - 1][0] - .01 || z < all[i - 1][1] - .01))) t.fail('it goes back on the way');
        await t.run('(writes=0,1)'); await t.sleep(400);
        if (await t.run('writes')) t.fail(`${await t.run('writes')} changes at rest`);
    },
    async 'a clock of the frames that goes back a little, as in Firefox: the marker does not'(t) {
        await t.open(`${nav()}${ROUTER}`, { head: '<script>{const frame=requestAnimationFrame;let i=0;window.requestAnimationFrame=work=>frame(now=>work(now-(i++%3===1?25:0)))}</script>' });
        await t.run("(window.seen=[],new MutationObserver(()=>{seen.push(parseFloat(document.querySelector('.wing-own>i').style.translate))}).observe(document.querySelector('.wing-own>i'),{attributes:true}),1)");
        await t.click('a:nth-child(3)'); await there(t, 'a:nth-child(3)');
        const seen = await t.run('seen');
        const back = seen.findIndex((at, i) => at < seen[i - 1] - .01);
        if (seen.length < 5 || back > 0) t.fail(`from ${seen[back - 1]} to ${seen[back]}`);
    },
    async 'turned back on the way it keeps its speed, and the second row is cut where the marker is'(t) {
        await t.open(`${nav()}${ROUTER}`);
        await t.run("(window.seen=[],(function look(){const [cap,row]=document.querySelector('.wing-own').children;const r=cap.getBoundingClientRect(),z=row.getBoundingClientRect();const cut=getComputedStyle(row).clipPath;seen.push([r.left-z.left,r.right-z.left,cut]);requestAnimationFrame(look)})(),1)");
        await t.click('a:nth-child(4)'); await t.sleep(110); await t.click('a:nth-child(1)');
        await t.sleep(150);
        const way = (await t.run('seen.filter(([,,c],i,all)=>all[i-1]?.[2]!==c)')).slice(1, -1); // at rest the cut lies a pixel beside the marker, so that the box alone draws the edge
        await there(t, 'a:nth-child(1)');
        const right = (await t.run('seen')).map(([, z]) => z);
        const top = right.indexOf(Math.max(...right));
        const [a, b, c] = [right[top - 1], right[top], right[top + 1]];
        if (t.kind === 'chrome' && b - a > 1 && b - c > 60) t.fail(`it leaps back: ${a}, ${b}, ${c}`);
        const cuts = way.map(([l, , c]) => [l, Number(c.match(/([-\d.e]+)px round/)?.[1])]).filter(([, c]) => c);
        if (!cuts.length || cuts.some(([l, c]) => Math.abs(l - c) > .1)) t.fail(`the cut is beside the marker: ${cuts.find(([l, c]) => Math.abs(l - c) > .1)}`);
    },
    async 'turned at any moment the marker is not squeezed, and it never goes past the ends of the row'(t) {
        await t.open(nav(), { head: CLOCK }); await t.run('stop()');
        const look = "(()=>{const r=document.querySelector('.wing-own>i').getBoundingClientRect();return [r.left,r.right]})()";
        const item = i => t.run(`(()=>{const r=document.querySelectorAll('nav>a')[${i}].getBoundingClientRect();return [r.left,r.right]})()`);
        const [first, last] = [await item(0), await item(3)];
        const narrow = Math.min(first[1] - first[0], last[1] - last[0]);
        for (let frames = 2; frames < 24; frames += 3) {
            const seen = [];
            const go = async (i, count) => { await t.run(choose(i)); seen.push(...await t.run(`(()=>{const seen=[];for(let k=0;k<${count};k+=1){tick(16.667);seen.push(${look})}return seen})()`)); };
            await go(3, frames); await go(0, 36);
            const least = Math.min(...seen.map(([a, z]) => z - a));
            if (least < narrow * .85) t.fail(`turned after ${frames} frames it is ${least.toFixed(1)} px wide, the items ${narrow.toFixed(1)}`);
            if (seen.some(([a, z]) => a < first[0] - .6 || z > last[1] + .6)) t.fail(`turned after ${frames} frames it goes past the end`);
        }
    },
    async 'it starts softly and lands softly, and a first frame that comes late is no leap'(t) {
        const way = async (hz, late = 0) => {
            await t.open(nav(), { head: CLOCK }); await t.run('stop()');
            const edges = "(()=>{const r=document.querySelector('.wing-own>i').getBoundingClientRect();return [r.left,r.right]})()";
            const seen = [await t.run(edges)];
            await t.run(choose(3));
            for (let i = 0; i < hz * .6; i += 1) { await t.run(`tick(${i ? 1000 / hz : 1000 / hz + late})`); seen.push(await t.run(edges)); }
            return [0, 1].map(k => seen.slice(1).map((edge, i) => edge[k] - seen[i][k])); // the steps of the edge behind and of the one ahead
        };
        for (const hz of [60, 120]) for (const [name, steps] of Object.entries(await way(hz))) {
            const most = Math.max(...steps);
            const top = steps.indexOf(most);
            if (steps[0] < 20 / hz) t.fail(`${hz} Hz, edge ${name}: the first frame shows nothing, ${steps[0]} px`);
            if (steps[0] > most * .25) t.fail(`${hz} Hz, edge ${name}: it leaps off with ${steps[0]} px of ${most}`);
            if (steps.some((step, i) => i && (i <= top ? step < steps[i - 1] - .1 : step > steps[i - 1] + .1))) t.fail(`${hz} Hz, edge ${name}: uneven steps ${steps.map(v => v.toFixed(1))}`);
            if (steps.findLast(step => step > 0) > .15) t.fail(`${hz} Hz, edge ${name}: it snaps into its place by ${steps.findLast(step => step > 0)} px`);
        }
        const [, ahead] = await way(60, 200);
        if (ahead[0] > Math.max(...ahead) * .25) t.fail(`the first frame came 200 ms late and the marker leapt by ${ahead[0]} px`);
    },
    async 'on the way both edges are painted between the pixels of the screen too, and the second row is cut there'(t) {
        const css = '[data-ui]{position:absolute;left:24.3px;box-shadow:none;--ui-lift:0;--ui-round:0px;--ui-body:#fff;--ui-cap:#000}[data-ui] a *{color:transparent}';
        const seen = [];
        for (const more of ['', '[data-ui] .wing-own i{visibility:hidden}[data-ui] .wing-own>div{background:#000}']) { // the marker, and the cut alone
            await t.open(nav(links().replace(/<svg.*?<\/svg>/g, '')), { head: CLOCK, css: css + more }); await t.run('stop()');
            await t.run(choose(3));
            const list = [];
            for (let i = 0; i < 34; i += 1) { await t.run('tick(16.667)'); if (i > 9 && i < 28) list.push(painted(await t.shot('', { of: 'nav', spare: 0 }))[0]); }
            seen.push(list);
        }
        const [cap, cut] = seen;
        const apart = Math.max(...cap.map((at, i) => Math.abs(at - cut[i])));
        if (apart > .06) t.fail(`the marker and its cut lie ${apart.toFixed(2)} px apart`);
        const steps = cap.slice(1).map((at, i) => at - cap[i]);
        const uneven = Math.max(...steps.slice(1).map((step, i) => step - steps[i]));
        if (uneven > (t.kind === 'firefox' ? .6 : .12)) t.fail(`on the last pixels it goes in stairs: ${steps.map(v => v.toFixed(2))}`); // Firefox puts a cut on a whole pixel when it lies close to one
    },
    async 'tabs, radio buttons with their keys, a list, right to left'(t) {
        const tabs = '<div data-ui="pill" id="tabs" role="tablist"><button type="button" role="tab" aria-selected="true">Day</button><button type="button" role="tab" aria-selected="false">Week</button></div>';
        const radios = '<fieldset data-ui="pill" id="radios"><legend>View</legend><label><input type="radio" name="v" value="map" checked>Map</label><label><input type="radio" name="v" value="list">List</label></fieldset>';
        const list = `<nav data-ui="pill" id="list"><ul>${links().replace(/<a.*?<\/a>/g, '<li>$&</li>')}</ul></nav>`;
        for (const dir of ['ltr', 'rtl']) {
            await t.open(`${tabs}<br>${radios}<br>${list}${ROUTER}`, { dir });
            await there(t, '#tabs button', '#tabs'); await there(t, '#radios label', '#radios'); await there(t, '#list a', '#list');
            await t.run("(document.querySelectorAll('#tabs button').forEach((b,i)=>b.setAttribute('aria-selected',!!i)),1)"); await there(t, '#tabs button:last-of-type', '#tabs');
            await t.run("(document.querySelector('#radios input').focus(),1)"); await t.key('ArrowDown'); await there(t, '#radios label:last-of-type', '#radios');
            if (await t.run("document.querySelector('#radios :checked').value") !== 'list') t.fail('the arrows do not reach the radio buttons');
            await t.click('#radios label'); await there(t, '#radios label', '#radios');
            await t.click('#list li:nth-child(3) a'); await there(t, '#list li:nth-child(3) a', '#list');
        }
        if (await t.run("document.querySelectorAll('.wing-own :is(input,[id],[role],[href])').length")) t.fail('a copy is a control too');
    },
    async 'too many for the width: they scroll and the choice comes into sight; or they wrap'(t) {
        const many = links(Array.from({ length: 12 }, (_, i) => `Entry ${i + 1}`)).replace(/href="#Entry (\d+)"/g, 'href="#x$1"');
        for (const dir of ['ltr', 'rtl']) {
            await t.open(`<div style="width:420px">${nav(many)}</div>${ROUTER}`, { dir });
            await t.run("(document.querySelector('a').removeAttribute('aria-current'),document.querySelector('a:nth-child(9)').setAttribute('aria-current','page'),1)");
            await there(t, 'a:nth-child(9)');
            const [a, z] = await t.run("(()=>{const r=document.querySelector('a:nth-child(9)').getBoundingClientRect(),v=document.querySelector('nav').getBoundingClientRect();return [r.left-v.left,v.right-r.right]})()");
            if (a < 0 || z < 0) t.fail(`${dir}: the choice lies outside: ${a}, ${z}`);
        }
        await t.open(`<div style="width:420px">${nav(many, 'style="flex-wrap:wrap"')}</div>${ROUTER}`);
        await t.film('pill-wrap', () => t.click('a:nth-child(8)'), { of: 'nav', tail: 500 });
        await there(t, 'a:nth-child(8)');
    },
    async 'what the page changes: a text, a size, no choice at all'(t) {
        await t.open(`${nav()}${ROUTER}`);
        await t.run("(document.querySelector('a:nth-child(1) span').textContent='A much longer name',1)"); await there(t, 'a:nth-child(1)');
        if (!(await t.run("document.querySelector('.wing-own').textContent")).includes('A much longer name')) t.fail('the copy keeps the old text');
        await t.run("(document.querySelector('nav').style.fontSize='22px',1)"); await there(t, 'a:nth-child(1)');
        const gone = await t.run("(document.querySelector('a').removeAttribute('aria-current'),new Promise(done=>{const seen=[];(function look(){seen.push(+getComputedStyle(document.querySelector('.wing-own')).opacity);if(seen.at(-1)&&seen.length<200)requestAnimationFrame(look);else done(seen)})()}))");
        if (!gone.some(v => v > .05 && v < .95)) t.fail(`without a choice the marker disappears at once: ${gone}`);
        await t.sleep(300);
        if (await t.run("getComputedStyle(document.querySelector('.wing-own')).opacity") !== '0') t.fail('a marker without a choice');
        await t.click('a:nth-child(2)'); await there(t, 'a:nth-child(2)');
        for (const [i, by] of [[3, .36], [2, .8], [4, .45], [1, .1]]) { // the row has moved by a part of a pixel, which nobody announces
            await t.run(`(document.querySelector('nav').style.marginLeft='${by}px',1)`);
            await t.click(`a:nth-child(${i})`); await there(t, `a:nth-child(${i})`);
        }
    },
    async 'other elements inside: they are no items and look as they do elsewhere, and the copies carry nothing that works'(t) {
        const inside = `<a href="#a" aria-current="page">First</a><button type="button" data-ui="copy" data-text="x"><span>Copy</span></button><button type="button" data-ui="play" data-for="#s" aria-pressed="false" aria-label="Play"></button><label data-ui="heart"><input type="checkbox" checked><span>Like</span></label><a href="#b"><button type="button" data-ui="copy" data-text="y" aria-label="Copy"></button>Second</a>`;
        await t.open('<button type="button" data-ui="play" aria-pressed="false" aria-label="Play"></button>');
        const alone = await t.shot('', { of: 'button', spare: 0 });
        await t.open(`<audio id="s" controls></audio>${nav(inside)}`, { wait: false }); await t.sleep(900);
        const found = await t.run("[...document.querySelectorAll('nav>.wing-own *')].filter(e=>e.matches('[data-ui],.is-ui,.wing-own,canvas,input')).map(e=>e.outerHTML.slice(0,80))");
        if (found.length) t.fail(`in the copies: ${found}`);
        if (await t.run('s.controls')) t.fail('the play button in the pill does not work');
        await t.run("(document.querySelector('nav [data-ui=play]').remove(),1)"); await t.sleep(200);
        if (!await t.run('s.controls')) t.fail('a copy still holds the sound of a button that is gone');
        await t.open(nav(inside.replace(/ data-for="#s"/, ''))); await t.sleep(900);
        const off = (await t.shot('pill-others', { of: 'nav [data-ui=play]', spare: 0 })).differs(alone, 60);
        if (off > 80) t.fail(`the play button looks different in the pill: ${off} pixels`);
        await there(t, 'nav>a');
        await t.run("(document.querySelector('nav>a').removeAttribute('aria-current'),document.querySelector('nav>a:last-of-type').setAttribute('aria-current','page'),1)");
        await there(t, 'nav>a:last-of-type'); // and not on the heart, although it is checked
    },
    async 'an icon that is a scene of the engine: under the marker it is there too, as a still picture'(t) {
        const moving = '<svg data-motion viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><rect data-move="pulse" data-by=".2" x="4" y="4" width="16" height="16" fill="currentColor"/></svg>';
        await t.open(`${nav(`<a href="#a" aria-current="page">${moving}<span>First</span></a><a href="#b">${moving}<span>Second</span></a>`)}${ROUTER}<script type="module">import('/wingbeat/wingbeat.js')</script>`);
        await t.until('the scenes in the items', "document.querySelectorAll('nav>a>svg.is-motion').length===2"); await t.sleep(200);
        await t.run("(window.made=0,new MutationObserver(l=>{made+=l.length}).observe(document.querySelector('.wing-own>div'),{childList:true}),1)");
        const seen = (await t.shot('pill-icon', { of: 'nav>a>svg', spare: 0 })).count((r, g, b) => Math.min(r, g, b) > 200);
        if (seen < 200) t.fail(`the icon under the marker has ${seen} light pixels`);
        const parts = await t.run("document.querySelectorAll('.wing-own :is(canvas,[data-motion],.is-motion)').length");
        if (parts) t.fail(`${parts} parts of the engine in the copies`);
        await t.sleep(500);
        if (await t.run('made')) t.fail('the copies are made again and again');
    },
    async 'reduced motion: at once'(t) {
        if (t.kind === 'firefox') return; // no media() there
        await t.media({ calm: true });
        await t.open(`${nav()}${ROUTER}`);
        await t.click('a:nth-child(4)');
        const off = await t.run(`new Promise(done=>requestAnimationFrame(()=>done(${beside('a:nth-child(4)')})))`);
        await t.media({});
        if (off > .6) t.fail(`it is still ${off} px away`);
    },
    async 'laid out in another way: under the marker everything is as if the page had begun like this'(t) {
        const css = 'div{container-type:inline-size;width:600px}nav{margin:20px}@container (width<400px){nav>a>span{display:none}nav.small>a>span{display:block;font-size:11px}nav.small>a{flex-direction:column;gap:0;padding:0 4px}}';
        const wide = on => t.run(`(document.querySelector('div').style.width='${on ? 600 : 360}px',new Promise(done=>setTimeout(done,200,1)))`);
        for (const kind of ['', 'small']) for (const on of [false, true]) {
            await t.open(`<div style="width:${on ? 600 : 360}px">${nav(links(), `class="${kind}"`)}</div>`, { css }); await t.sleep(200);
            const should = await t.shot('', { of: 'nav' });
            await t.open(`<div style="width:${on ? 360 : 600}px">${nav(links(), `class="${kind}"`)}</div>`, { css }); await t.sleep(200);
            await wide(on);
            const off = (await t.shot(`pill-anew-${kind}-${on}`, { of: 'nav', zoom: 2 })).differs(should);
            if (off) t.fail(`${kind || 'without texts'}, ${on ? 'wide' : 'narrow'} again: ${off} pixels differ`);
        }
    },
    async 'in a dialog that opens with a scale, on a page with zoom: the marker and the texts lie on their items'(t) {
        const OFF = "(()=>{const all=[...document.querySelectorAll('.wing-own>div>a')],items=[...document.querySelectorAll('nav>a')],rect=el=>el.getBoundingClientRect(),off=(a,b)=>Math.max(...['left','top','right','bottom'].map(side=>Math.abs(rect(a)[side]-rect(b)[side])));return [off(document.querySelector('.wing-own>div>i'),document.querySelector('[aria-current]')),...all.map((a,i)=>off(a,items[i]))].map(v=>Math.round(10*v)/10)})()";
        for (const css of ['@keyframes in{from{scale:.5}}#in{animation:in .3s}', 'body{zoom:1.25}', '#in{scale:1.5;transform-origin:0 0}']) {
            await t.open(`<div id="in">${nav()}</div>${ROUTER}`, { css }); await t.sleep(700);
            for (const i of [1, 3]) {
                if (i > 1) { await t.click(`nav>a:nth-child(${i})`); await t.sleep(700); }
                const off = await t.run(OFF);
                if (Math.max(...off) > 1) t.fail(`${css}, item ${i}: the marker and the copies lie ${off} px beside`);
            }
        }
    },
    async 'the page turns dark: the text on the marker changes together with the marker, so it can be read in every frame'(t) {
        await t.open(nav()); await t.sleep(200);
        const [now, then] = await t.run("(async()=>{const color=()=>getComputedStyle(document.querySelector('.wing-own>div>a')).color;document.documentElement.style.colorScheme='dark';await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));const now=color();await new Promise(done=>setTimeout(done,400));return [now,color()]})()");
        if (now !== then) t.fail(`two frames later the text is ${now} on its way to ${then}`);
    },
    async 'a marker that a script moves is no jump of the layout for the browser'(t) {
        if (t.kind !== 'chrome' && t.kind !== 'chrome-gpu') return; // nobody else counts them
        for (const dir of ['ltr', 'rtl']) {
            await t.open(`${nav()}<p>Text</p>`, { dir }); await t.sleep(600);
            await t.run("(window.jumps=0,new PerformanceObserver(list=>{for(const {value} of list.getEntries())jumps+=value}).observe({type:'layout-shift',buffered:false}),1)");
            for (const i of [3, 1, 2]) { await t.run(choose(i)); await t.sleep(600); }
            if (await t.run('jumps')) t.fail(`${dir}: a layout shift of ${await t.run('jumps')}`);
            await there(t, 'a:nth-child(3)');
        }
    },
    async 'the chosen item is hidden: no marker until it is back; and a name for tests is on the page once'(t) {
        await t.open(nav(links().replaceAll('<a ', '<a data-testid="link" ')));
        if (await t.run("document.querySelectorAll('[data-testid]').length") !== 4) t.fail('the copies carry the test id too');
        const seen = on => t.run(`(async()=>{document.querySelector('nav>a').hidden=${!on};await new Promise(done=>setTimeout(done,400));return getComputedStyle(document.querySelector('.wing-own')).opacity})()`);
        if (await seen(false) !== '0') t.fail('a marker where nothing is');
        if (await seen(true) !== '1') t.fail('the item is back without its marker');
        await there(t, 'nav>a');
    },
});
