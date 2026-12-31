// What ui.js does for every element: node tests/ui/frame.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const DIAL = '<div data-ui="dial"><input type="range" value="20" aria-label="Volume"></div>';
const COPY = '<button type="button" data-ui="copy" data-text="x" data-done="Copied"><span>Copy</span></button>';
const UI = "import('/wingbeat/ui/ui.js')";
const own = "document.querySelectorAll('.wing-own').length";
const HEART = '<label data-ui="heart"><input type="checkbox" aria-label="Like"></label>';
/** The clipboard of the computer stays as it is. */
const CLIP = "<script>window.copied=[];Object.defineProperty(navigator,'clipboard',{value:{writeText:async(t)=>{copied.push(t)}}})</script>";
/** Whether a heart shows that it is liked, on whatever node its picture is now. */
const FULL = "document.querySelector('[data-ui=heart] > .wing-own > svg').matches('.is-on')";
tests({
    async 'boxes added later, copied with innerHTML and taken away'(t) {
        await t.open(DIAL); await t.ready();
        await t.run(`(document.body.insertAdjacentHTML('beforeend',${JSON.stringify(`<section>${DIAL}</section>`)}),1)`);
        await t.until('the second dial', `${own}===2&&document.querySelectorAll('svg.is-motion').length===2`);
        await t.run("(()=>{const copy=document.createElement('section');copy.innerHTML=document.querySelector('section').innerHTML;document.body.append(copy)})()");
        await t.until('the copy', "document.querySelectorAll('svg.is-motion').length===3");
        if (await t.run(own) !== 3) t.fail(`${await t.run(own)} pictures in 3 boxes`);
        await t.run("(window.box=document.querySelector('section [data-ui]'),box.parentNode.remove(),1)");
        await t.until('the box taken away to be as the author wrote it', "!box.querySelector('.wing-own')&&!box.classList.contains('is-ui')");
        await t.run("(document.body.append(box),1)");
        await t.until('it to work again', "box.querySelector('svg.is-motion')");
    },
    async 'mount() makes a box again, update() shows what a script has set'(t) {
        await t.open(DIAL); await t.ready();
        await t.run(`(window.box=document.querySelector('[data-ui]'),${UI}.then(({mount})=>Promise.all([mount(box),mount(box,{})])).then(all=>{window.given=all.map(it=>typeof it?.update)}))`);
        await t.ready();
        if (`${await t.run('given')}` !== 'undefined,function' || await t.run(own) !== 1) t.fail(`two calls gave ${await t.run('given')}, ${await t.run(own)} pictures`);
        const before = await t.shot('', { of: '.wing-own' });
        await t.run(`(box.querySelector('input').value=90,${UI}.then(({update})=>update(box)))`); await t.sleep(700);
        if ((await t.shot('', { of: '.wing-own' })).differs(before) < 300) t.fail('update() changed nothing');
    },
    async 'the kit: on a dense screen a box lies on whole pixels of the screen, not of the page'(t) {
        const edges = async () => { const { w, scale, at } = await t.shot('', { of: [0, 0, 40, 30] }); const dark = Array.from({ length: w }, (_, x) => at(x, Math.round(20 * scale))[0] < 40); return [w, dark.indexOf(true), dark.lastIndexOf(true) + 1].join(); };
        const box = () => t.open('<i style="position:fixed;left:10.34px;top:10px;width:9.34px;height:20px;background:#000"></i>', { ui: false });
        for (const [dpr, want] of t.kind === 'webkit' ? [] : [[2, '80,21,39'], [3, '120,31,59']]) await t.dense(dpr, async () => {
            await box();
            if (await t.run('devicePixelRatio') !== dpr) t.fail(`the page learns ${await t.run('devicePixelRatio')} instead of ${dpr}`);
            if (await edges() !== want) t.fail(`at ${dpr} the width, the left and the right edge are ${await edges()} instead of ${want}`);
        });
        await box();
        if (await edges() !== '40,10,20') t.fail(`afterwards ${await edges()}`); // the usual browser again
    },
    async 'an unknown name is one warning, and the rest of the page works'(t) {
        await t.open(`<div data-ui="dail">x</div>${DIAL}`, { wait: false }); await t.ready();
        await t.run("(document.body.append(document.createElement('p')),1)"); await t.sleep(100);
        const lines = t.logs();
        if (lines.length !== 1 || !/unknown data-ui="dail" \(known: copy, dial/.test(lines[0])) t.fail(`the console: ${lines}`);
    },
    async 'without the file of the engine the native control works on'(t) {
        await t.open(DIAL, { engine: false }); await t.sleep(700);
        // The browser itself says that the file is missing; an element may add one line or be silent.
        const lines = t.logs().filter(line => line.startsWith('wingbeat ui:'));
        if (lines.length > 1) t.fail(`the console: ${lines}`);
        await t.click(t.at('input', .8));
        if (await t.run("document.querySelector('input').value") < 60) t.fail('the slider does not move');
        t.b.logs.length = 0;
    },
    async 'colours: once for several changes, and only when they really differ'(t) {
        await t.open(DIAL); await t.ready();
        await t.run("(window.made=0,new MutationObserver(list=>{for(const {addedNodes} of list)for(const node of addedNodes)made+=node.localName==='canvas'}).observe(document.querySelector('.wing-own'),{childList:true}),1)");
        const seen = async () => { await t.sleep(400); return t.painted(); };
        const from = await seen();
        await t.run("(document.documentElement.classList.add('scrolled'),document.body.dataset.menu='open',1)");
        if (await seen() !== from) t.fail('an attribute that changes no colour rebuilt the scene');
        await t.run("(document.documentElement.style.setProperty('--ui-accent','#00f'),document.body.className='x',document.documentElement.classList.add('y'),1)");
        await t.until('the new accent', async () => (await t.shot('', { of: '.wing-own' })).count((r, g, b) => b > 200 && r < 60 && g < 60) > 50);
        await t.sleep(300);
        if (await t.run('made') !== 1) t.fail(`the scene was built again ${await t.run('made')} times`);
    },
    async 'one announcement of several fast clicks, inside the open modal dialog'(t) {
        await t.open(`${COPY}<dialog>${COPY.replace('Copied', 'Copied in the dialog')}</dialog>`, { head: CLIP });
        for (let i = 0; i < 4; i += 1) { await t.click('[data-ui]'); await t.sleep(40); }
        await t.sleep(500);
        await t.run("(document.querySelector('dialog').showModal(),1)");
        await t.click('dialog [data-ui]'); await t.sleep(1200);
        if (`${await t.run('said')}` !== 'Copied,Copied in the dialog') t.fail(`said: ${await t.run('said')}`);
        if (await t.run("[...document.querySelectorAll('[role=status]')].map(e=>e.parentNode.localName).join()") !== 'dialog') t.fail('the region is not in the dialog');
    },
    async 'outcomes of different buttons are said one after another; a button that left says nothing'(t) {
        await t.open(['one', 'two', 'three'].map(name => COPY.replace('Copied', `Copied ${name}`).replace('data-ui', `id="${name}" data-ui`)).join(' '), { head: CLIP });
        await t.run("(document.querySelectorAll('button').forEach(b=>b.click()),1)");
        await t.until('the outcomes', "[...document.querySelectorAll('button')].every(b=>b.dataset.state==='done')");
        await t.run("(document.querySelector('#two').remove(),1)");
        await t.sleep(2200);
        if (`${await t.run('said')}` !== 'Copied one,Copied three') t.fail(`said: ${await t.run('said')}`);
        await t.sleep(3500);
        if (await t.run("document.querySelector('[role=status]').textContent")) t.fail('the words stay in the region, so the same ones could not be said again');
    },
    async 'a patch from a server that throws our nodes out, and a new <body>'(t) {
        await t.open(`<main>${COPY}</main>`);
        await t.run("(document.querySelector('.wing-own').remove(),1)");
        await t.until('the icon again', "document.querySelectorAll('.wing-icon').length===1");
        await t.run("(document.querySelector('button').innerHTML='<span>Copy it</span>',1)");
        await t.until('the icon after new content', "document.querySelectorAll('.wing-icon').length===1&&document.querySelectorAll('.wing-word').length===1");
        await t.run(`(()=>{const body=document.createElement('body');body.innerHTML=${JSON.stringify(COPY)};document.body.replaceWith(body)})()`);
        await t.until('a box in the new body', "document.querySelector('[data-ui]').classList.contains('is-ui')");
        await t.run("(document.body.style.setProperty('--ui-accent','#00f'),1)"); await t.sleep(200); // the new body is watched for colours; nothing may be thrown
    },
    async 'without the stylesheet: one line that says so'(t) {
        await t.open(DIAL, { head: "<script>document.querySelector('link').remove()</script>" }); await t.sleep(3300);
        const lines = t.logs();
        if (lines.length !== 1 || !/ui\.css is missing/.test(lines[0])) t.fail(`the console: ${lines}`);
    },
    async 'the stop button of the page reaches the elements'(t) {
        await t.open(COPY);
        await t.move([1, 1]); await t.move(t.at('[data-ui]')); await t.until('a scene', "document.querySelector('.is-scene')");
        await t.run("(document.documentElement.classList.add('motion-paused'),1)");
        await t.until('no scene', "!document.querySelector('.is-scene')&&!document.querySelector('canvas')");
        await t.run("(document.documentElement.classList.remove('motion-paused'),1)"); await t.sleep(60);
        await t.move([1, 1]); await t.move(t.at('[data-ui]')); await t.until('a scene again', "document.querySelector('.is-scene')");
    },
    async 'a second copy of the script does nothing by itself and hands on to the first one'(t) {
        await t.open(`${COPY}${HEART}`, { head: CLIP });
        await t.run("import('/dist/ui/ui.js').then(second=>{window.second=second})"); await t.sleep(300);
        await t.click('button'); await t.sleep(300);
        if (await t.run('copied.length') !== 1) t.fail(`one click copied ${await t.run('copied.length')} times`);
        await t.run("(document.querySelector('input').checked=true,second.update(document.querySelector('label')),1)");
        await t.until('update() of the second copy', FULL);
        const given = await t.run("second.mount(document.querySelector('label')).then(it=>typeof it?.update)");
        if (given !== 'function' || await t.run(own) !== 3) t.fail(`mount() of the second copy gave ${given}, and there are ${await t.run(own)} nodes instead of 3`);
        if (await t.run("performance.getEntriesByType('resource').filter(e=>/dist.ui.(copy|heart)/.test(e.name)).length")) t.fail('the second copy has brought its own elements');
    },
    async 'what mount() gave still works after the element was made again'(t) {
        await t.open(HEART);
        await t.run(`${UI}.then(({mount})=>mount(document.querySelector('label'))).then(it=>{window.it=it})`);
        await t.run("(document.querySelector('.wing-own').remove(),1)"); await t.until('another picture', "document.querySelector('.wing-icon')");
        await t.run("(document.querySelector('input').checked=true,it.update(),1)"); await t.sleep(200);
        if (!await t.run(FULL)) t.fail('it.update() speaks to the element that has gone');
    },
});
