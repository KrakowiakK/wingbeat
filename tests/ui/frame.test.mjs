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
    async 'an element that breaks while it is made leaves the box as the author wrote it'(t) {
        await t.open('<p></p>');
        await t.run(`(()=>{const home=document.createElement('div');home.innerHTML=${JSON.stringify(HEART)};window.box=home.firstElementChild;box.addEventListener=()=>{throw new Error('wingbeat: broken')};document.body.append(home)})()`);
        await t.sleep(300);
        const now = await t.run("[box.children.length,box.classList.contains('is-ui')].join()");
        if (now !== '1,false' || t.logs().length !== 1) t.fail(`nodes in the box, the class: ${now}`);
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
    async 'a control, or a node of ours, whose place another one of its kind has taken'(t) {
        const pill = '<div data-ui="pill" role="tablist"><button role="tab" aria-selected="true"><svg width="9" height="9"></svg>Day</button><button role="tab">Week</button><label><input type="radio" name="r"></label></div>';
        await t.open(`${HEART}${DIAL}<div data-ui="wave"><input type="range" aria-label="Volume"></div><figure data-ui="lens"><img alt="" width="90" height="60" src="/examples/ui/tiles.svg"></figure>${pill}`);
        const fresh = "(()=>{const now=[...document.querySelectorAll('.wing-own:not(.wing-own *)')],old=window.nodes??[];window.nodes=now;return now.map(n=>(old.includes(n)?'':'new ')+n.parentNode.dataset.ui).join()})()";
        const change = async (what, code, want) => { await t.run(fresh); await t.run(`(${code},1)`); await t.sleep(60); const got = await t.run(fresh); if (got !== want) t.fail(`${what}: ${got}`); };
        await change('another control in every one', "document.querySelectorAll('input,img').forEach(e=>e.replaceWith(e.cloneNode()))", 'new heart,new dial,new wave,new lens,pill');
        await t.click('[data-ui=heart]'); await t.until('the heart to hear its new control', FULL);
        await change('a node of ours that is a copy of the old one', "document.querySelectorAll('.wing-own').forEach(e=>e.replaceWith(e.cloneNode(true)))", 'new heart,new dial,new wave,new lens,new pill');
        await t.click('[data-ui=heart]'); await t.until('the heart to show it on its new node', `!${FULL}`);
        await change('other items of the pill, which looks after them itself', "document.querySelector('[role=tab] svg').replaceWith(document.createElementNS('http://www.w3.org/2000/svg','svg')),document.querySelector('[data-ui=pill] label').replaceWith(document.createElement('label'))", 'heart,dial,wave,lens,pill');
    },
    async 'data-ui that is added to a box on the page, changed, or taken away'(t) {
        await t.open('<div id="box"><input type="range" value="20" aria-label="Volume"></div>');
        const now = "({name:[...box.classList].join(),own:box.querySelectorAll('.wing-own').length,texts:box.querySelectorAll('.wing-own text').length>0,handle:!!box.querySelector('.wing-own > i')})";
        const look = async (what, want) => { await t.sleep(400); const got = JSON.stringify(Object.values(await t.run(now))); if (got !== want) t.fail(`${what}: ${got}`); };
        await t.run("(box.dataset.ui='dial',1)"); await look('added', '["is-ui",1,true,false]');
        await t.run("(window.node=box.querySelector('.wing-own'),box.dataset.ui='dial',1)"); await t.sleep(100);
        if (!await t.run("node===box.querySelector('.wing-own')")) t.fail('the same name written again makes it again');
        await t.run("(box.dataset.ui='wave',1)"); await look('another one', '["is-ui",1,false,true]');
        await t.run("(box.removeAttribute('data-ui'),1)"); await look('taken away', '["",0,false,false]');
    },
    async 'a framework that writes the whole class attribute, also one that insists'(t) {
        await t.open(HEART);
        const wrote = name => t.run(`(async()=>{const box=document.querySelector('label');box.className='${name}';await new Promise(go=>requestAnimationFrame(go));return box.className})()`);
        for (const name of ['one', 'two']) if (await wrote(name) !== `${name} is-ui`) t.fail(`before the next paint: ${await t.run("document.querySelector('label').className")}`);
        // Somebody who insists on his own class, or throws out every node that is not his, gets the box as he wrote it, and the page does not hang.
        for (const [first, undo, watched] of [["box.className='mine'", "if(box.className!=='mine')box.className='mine'", 'attributes'], ["box.querySelector('.wing-own').remove()", "box.querySelector('.wing-own')?.remove()", 'childList']]) {
            await t.open(HEART);
            await t.run(`(window.box=document.querySelector('label'),window.times=0,window.guard=new MutationObserver(()=>{times+=1;${undo}}),guard.observe(box,{${watched}:true}),${first},1)`);
            await t.sleep(400);
            const now = await t.run("[times<40,box.children.length,box.classList.contains('is-ui')].join()");
            const lines = t.logs();
            if (now !== 'true,1,false' || lines.length !== 1 || !/another script/.test(lines[0])) t.fail(`${watched}: ${now}; the console: ${lines}`);
            await t.run(`(guard.disconnect(),${UI}.then(({mount})=>mount(box)))`);
            await t.until('a picture again', "box.querySelector('.wing-icon')&&box.classList.contains('is-ui')");
        }
    },
    async 'a shadow root and another document: one warning, and the native control stays'(t) {
        await t.open(`<div id="host"></div><iframe id="frame"></iframe>${HEART}`);
        await t.run(`(()=>{host.attachShadow({mode:'open'}).innerHTML=${JSON.stringify(HEART)};frame.contentDocument.body.innerHTML=${JSON.stringify(HEART)};window.boxes=[host.shadowRoot,frame.contentDocument].map(r=>r.querySelector('label'))})()`);
        const given = await t.run(`${UI}.then(async({mount})=>{const all=[];for(const box of [...boxes,...boxes])all.push(typeof await mount(box));return all.join()})`);
        const lines = t.logs();
        if (given !== 'undefined,undefined,undefined,undefined' || lines.length !== 2 || !lines.every(line => /shadow root/.test(line))) t.fail(`gave ${given}; the console: ${lines}`);
        if (await t.run("boxes.some(b=>b.className||b.children.length!==1)")) t.fail('the box has changed');
        // One that goes there later is let go.
        await t.run("(window.box=document.querySelector('label'),host.shadowRoot.append(box),1)");
        await t.until('the box to be as the author wrote it', "!box.classList.contains('is-ui')&&box.children.length===1");
    },
    async 'a selector is looked for first where the box lies'(t) {
        await t.open('<p id="says">on the page</p><p id="far">further away</p>', { head: CLIP });
        await t.run(`(async()=>{const {mount}=await ${UI};for(const id of ['says','far']){const part=document.createElement('div');part.innerHTML='<p id="says">in the part</p><button type="button" data-ui="copy" data-copy="#'+id+'">Copy</button>';await mount(part.lastElementChild);part.lastElementChild.click()}})()`);
        await t.until('both', 'copied.length===2');
        if (await t.run('copied.join()') !== 'in the part,further away') t.fail(`copied: ${await t.run('copied')}`);
    },
    async 'a form that is reset takes along a control that only belongs to it'(t) {
        await t.open(`<form id="settings">${HEART.replace('<input', '<input name="elements"')}</form>${HEART.replace('<input', '<input form="settings"')}${HEART}`);
        const full = "[...document.querySelectorAll('[data-ui=heart] > .wing-own > svg')].map(s=>+s.matches('.is-on')).join()";
        for (const i of [0, 1, 2]) await t.run(`(document.querySelectorAll('input')[${i}].click(),1)`);
        await t.until('three hearts', `${full}==='1,1,1'`);
        await t.run("(document.querySelector('form').reset(),1)"); await t.sleep(300);
        if (await t.run(full) !== '0,0,1') t.fail(`the hearts after the reset: ${await t.run(full)}`);
    },
    async 'the announcement goes to the dialog that was opened last, wherever it stands in the page'(t) {
        await t.open(`<dialog id="late">${COPY}</dialog><dialog id="early">${COPY}</dialog>`, { head: CLIP });
        await t.run('(early.showModal(),late.showModal(),document.activeElement.blur(),1)');
        await t.run("(late.querySelector('button').click(),1)"); await t.until('the announcement', 'said.length===1');
        const home = "document.querySelector('[role=status]').parentNode.id";
        if (await t.run(home) !== 'late') t.fail(`it was said in ${await t.run(home)}, which nobody can hear`);
        await t.run('(late.close(),document.activeElement.blur(),1)');
        await t.run("(early.querySelector('button').click(),1)"); await t.until('the other announcement', 'said.length===2');
        if (await t.run(home) !== 'early') t.fail(`then in ${await t.run(home)}`);
    },
    async 'the page listens to touches, without holding them up, otherwise Safari on a phone shows no pressed look'(t) {
        await t.open(DIAL, { head: "<script>window.touches=[];{const add=document.addEventListener;document.addEventListener=function(type,work,how){if(type==='touchstart')touches.push(how?.passive);return add.call(this,type,work,how)}}</script>" });
        if (`${await t.run('touches')}` !== 'true') t.fail(`listeners: ${await t.run('touches.length')}, passive: ${await t.run('touches')}`);
    },
    async 'nothing inside a node of ours is taken for an element'(t) {
        await t.open(HEART);
        await t.run(`(()=>{const own=document.createElement('div');own.className='wing-own';own.innerHTML=${JSON.stringify(HEART)};document.body.append(own);own.append(document.querySelector('label').cloneNode(true));const inner=document.createElement('b');inner.dataset.ui='dail';own.append(inner)})()`);
        await t.sleep(300);
        if (await t.run("document.querySelectorAll('.is-ui').length") !== 2) t.fail(`${await t.run("document.querySelectorAll('.is-ui').length")} boxes with the class`); // one of them is the clone
        if (await t.run("document.querySelectorAll('.wing-icon').length") !== 2) t.fail('an element in a node of ours');
    },
    async 'what mount() gave still works after the element was made again'(t) {
        await t.open(HEART);
        await t.run(`${UI}.then(({mount})=>mount(document.querySelector('label'))).then(it=>{window.it=it})`);
        await t.run("(document.querySelector('.wing-own').remove(),1)"); await t.until('another picture', "document.querySelector('.wing-icon')");
        await t.run("(document.querySelector('input').checked=true,it.update(),1)"); await t.sleep(200);
        if (!await t.run(FULL)) t.fail('it.update() speaks to the element that has gone');
    },
    async 'data-ui is added to a button that leaves the page in the same moment: the player of its sound stays'(t) {
        await t.open('<audio id="song" controls></audio><button type="button" id="b" data-for="#song" aria-pressed="false" aria-label="Play"></button>'); await t.sleep(100);
        await t.run("import('/wingbeat/ui/play.js').then(()=>{b.dataset.ui='play';b.remove();return 1})"); await t.sleep(300);
        if (!await t.run('song.controls')) t.fail('a button that nobody sees has taken the controls away');
    },
    async 'a file that did not arrive once: the next box gets it'(t) {
        const DIAL = '<div data-ui="dial"><input type="range" value="40" aria-label="Fan"></div>';
        const add = () => t.run(`(document.body.insertAdjacentHTML('beforeend',${JSON.stringify(DIAL)}),1)`);
        const lines = () => t.logs().filter(line => line.startsWith('wingbeat ui:')).length;
        await t.open(DIAL, { away: ['ui/dial.js'], wait: false }); await t.sleep(400);
        if (lines() !== 1) t.fail('not one warning');
        t.back(); await t.sleep(5000); await add();
        await t.until('the second dial', "document.querySelectorAll('.is-ui').length===1");
        // And what the dial asks for itself: the file for the finger.
        await t.open(DIAL, { away: ['ui/dial-move.js'] }); await t.sleep(400); t.logs();
        t.back(); await t.sleep(5000); await add(); await t.sleep(600);
        const grip = '[data-ui]:nth-of-type(2)';
        await t.click(t.at(grip, .5, .11));
        const value = await t.run(`document.querySelector('${grip} input').value`);
        if (value !== '50') t.fail(`the second dial cannot be turned: a press at the top gives ${value}`);
    },
});
