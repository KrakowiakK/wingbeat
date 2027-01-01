// The play button in a browser: node tests/ui/play.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

/** Sounds without a file: a quiet tone of some seconds, made in the page. */
const tones = (...seconds) => `<script>const tone=s=>{const n=8000*s,v=new DataView(new ArrayBuffer(44+n)),w=(at,text)=>{[...text].forEach((c,i)=>v.setUint8(at+i,c.charCodeAt(0)))};w(0,'RIFF');v.setUint32(4,36+n,true);w(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,8000,true);v.setUint16(32,1,true);v.setUint16(34,8,true);w(36,'data');v.setUint32(40,n,true);for(let i=0;i<n;i+=1)v.setUint8(44+i,128+4*Math.sin(i/6));return URL.createObjectURL(new Blob([v.buffer],{type:'audio/wav'}))};[${seconds}].forEach((s,i)=>{document.querySelector('#s'+(i+1)).src=tone(s)})</script>`;
/** Muted, because WebKit without a window stops for good when the sound card is switched on and off quickly. */
const player = (i, attrs = '') => `<audio id="s${i}" controls muted></audio><button type="button" data-ui="play" id="p${i}" data-for="#s${i}" aria-pressed="false" aria-label="Play" ${attrs}></button>`;
const pressed = i => `document.querySelector('#p${i}').getAttribute('aria-pressed')`;
/** update() of the set, for a button. */
const update = (i, before = '') => `import('/wingbeat/ui/ui.js').then(ui=>{const b=document.querySelector('#p${i}');${before};ui.update(b);return 1})`;
const INSIDE = [24 + 20, 24 + 20, 48, 48]; // of a button of 88 px: only the sign on its ground
const SWITCH = "onclick=\"this.setAttribute('aria-pressed',this.getAttribute('aria-pressed')!=='true')\"";
tests({
    async 'nothing pops in: the button that waited for the script, and one that is switched on'(t) {
        const soft = "new Promise(done=>{const seen=[];(function look(){seen.push(+getComputedStyle(document.querySelector('button')).opacity);if(seen.at(-1)<1&&seen.length<200)requestAnimationFrame(look);else done(seen)})()})";
        await t.open(`<audio id="a"></audio><button type="button" data-ui="play" data-for="#a" aria-pressed="false" aria-label="Play"></button>`, { head: `<script>window.born=new Promise(done=>{new MutationObserver((list,it)=>{if(document.querySelector('.is-ui')){it.disconnect();done(${soft})}}).observe(document,{subtree:true,attributeFilter:['class']})})</script>` });
        for (const [name, seen] of [['the first time', await t.run('born')], ['switched on', await t.run(`(document.querySelector('button').disabled=true,new Promise(done=>setTimeout(done,300)).then(()=>{document.querySelector('button').disabled=false;return ${soft}}))`)]]) if (seen.filter(v => v > .02 && v < .98).length < 3) t.fail(`${name}: ${seen}`);
    },
    async 'two halves part into two bars, evenly and in time; pressed again it goes back from where it is'(t) {
        await t.open(`<button type="button" data-ui="play" style="--ui-size:88px" aria-pressed="false" aria-label="Play" ${SWITCH}></button>`);
        const light = f => f.count((r, g, b) => Math.min(r, g, b) > 200);
        const triangle = await t.shot('', { of: INSIDE });
        const frames = await t.film('play', () => t.click('button'), { of: 'button', spare: 4, zoom: 2 });
        const bars = await t.shot('', { of: INSIDE });
        if (light(triangle) < 500 || light(bars) < 500 || triangle.differs(bars) < 200) t.fail(`the triangle has ${light(triangle)} light pixels, the bars ${light(bars)}`);
        // A line through the middle: one piece at first, two at the end, and never a line of the ground through the standing triangle.
        const pieces = (f) => { let [n, on] = [0, false]; for (let x = 0; x < f.w; x += 1) { const now = f.at(x, f.h >> 1)[0] > 200; n += now && !on; on = now; } return n; };
        if (pieces(triangle) !== 1 || pieces(bars) !== 2) t.fail(`${pieces(triangle)} and ${pieces(bars)} pieces`);
        if (t.kind === 'chrome' && frames.at(-1).ms > 420) t.fail(`it still moves after ${frames.at(-1).ms} ms`);
        await t.click('button'); await t.sleep(60); await t.click('button'); await t.sleep(400);
        if (pieces(await t.shot('', { of: INSIDE })) !== 2) t.fail('two fast presses do not end with bars');
        if (await t.loaded()) t.fail('it asked for the engine');
    },
    async 'pressed again on the way, the halves turn round with the speed they have, and never stop dead'(t) {
        await t.open(`<button type="button" data-ui="play" aria-pressed="false" aria-label="Play" ${SWITCH}></button>`);
        // Their clock is held and moved by hand, so no speed of a computer plays a part. Places every 5 ms: pressed at 0 and at each of these moments.
        for (const again of [40, 90, 140]) {
            const places = await t.run(`(async () => {
                const button = document.querySelector('button');
                const mine = [];
                const press = async (at) => { const old = button.getAnimations(); button.click(); await null; for (const one of button.getAnimations()) if (!old.includes(one)) { one.pause(); mine.push([one, at]); } };
                const look = (ms) => { for (const [one, at] of mine) one.currentTime = ms - at; return ['--wing-left', '--wing-right'].map(name => Number(getComputedStyle(button).getPropertyValue(name))); };
                const seen = [];
                await press(0);
                for (let ms = 0; ms <= 400; ms += 5) { if (ms === ${again}) { look(ms); await press(ms); } seen.push(look(ms)); }
                for (const [one] of mine) one.cancel();
                return seen;
            })()`);
            for (const half of [0, 1]) {
                const way = places.map(at => at[half]);
                const steps = way.slice(1).map((v, i) => v - way[i]);
                const turn = steps.slice(1).reduce((most, v, i) => Math.max(most, Math.abs(v - steps[i])), 0);
                if (Math.max(...way) < .1 || Math.abs(way.at(-1)) > .001) t.fail(`pressed at 0 and ${again} ms it goes to ${Math.max(...way)} and ends at ${way.at(-1)}`);
                if (turn > .05) t.fail(`pressed again after ${again} ms: from one 5 ms to the next its speed changes by ${turn.toFixed(3)} of the way: ${steps.map(v => Math.round(1000 * v)).join(' ')}`);
            }
        }
    },
    // Before the tests that play sounds, and the last one in a browser of its own: after many quick starts and stops WebKit without a window now and then
    // deadlocks in the system's own library for sounds (MediaToolbox), and the next page with a sound in its HTML never loads.
    async 'a file that cannot be played: the sign says so, and the console'(t) {
        await t.open(player(1).replace('controls', 'src="data:audio/wav;base64,AAAA"'));
        await t.click('#p1'); await t.sleep(700);
        if (await t.run(pressed(1)) !== 'false') t.fail('it seems to play');
        if (!t.logs().some(line => line.startsWith('wingbeat ui:'))) t.fail('nothing in the console');
        t.b.logs.length = 0;
    },
    async 'a sound: play, pause, the end, a script, and the browser\'s own controls go away'(t) {
        await t.open(`${player(1)}${player(2, 'data-keep')}${tones(2, 9)}`);
        if (`${await t.run("[s1.controls,s2.controls]")}` !== 'false,true') t.fail('controls: they go away without data-keep and stay with it');
        await t.click('#p1'); await t.until('playing', `${pressed(1)}==='true'&&!s1.paused`);
        await t.click('#p1'); await t.until('a pause', `${pressed(1)}==='false'&&s1.paused`);
        await t.run('(s1.play(),1)'); await t.until('a script to be heard', `${pressed(1)}==='true'`);
        await t.until('the end', `${pressed(1)}==='false'&&s1.ended`);
        await t.click('#p1'); await t.until('it to begin again', `${pressed(1)}==='true'&&s1.currentTime<1.5`);
        if (await t.run("document.querySelector('#p1').getAttribute('aria-label')") !== 'Play') t.fail('the name has changed');
    },
    async 'one that starts pauses the others of the set, and only them'(t) {
        await t.open(`${player(1)}${player(2)}<audio id="s3" loop></audio>${tones(9, 9, 9)}`);
        await t.click('#p1'); await t.until('the first', '!s1.paused');
        await t.run('(s3.play(),1)'); await t.sleep(100);
        await t.click('#p2'); await t.until('only the second', `!s2.paused&&s1.paused&&${pressed(1)}==='false'&&${pressed(2)}==='true'`);
        if (await t.run('s3.paused')) t.fail('a sound without a button was paused too');
        await t.run("(document.querySelector('#p2').remove(),1)"); await t.sleep(100);
        if (!await t.run('s2.controls')) t.fail('without the button the controls of the browser did not come back');
    },
    async 'several started at once: the last one asked for plays on, and one that was stopped at once stops nobody'(t) {
        await t.open(`${player(1)}${player(2)}${player(3)}${tones(9, 9, 9)}`);
        await t.click('#p1'); await t.until('the first', '!s1.paused'); await t.click('#p1'); await t.sleep(200);
        const PLAYING = "['s1','s2','s3'].filter((id,i)=>{const plays=!window[id].paused;if(plays!==(document.querySelector('#p'+(i+1)).getAttribute('aria-pressed')==='true'))throw new Error(id+' and its button disagree');return plays}).join()";
        for (const [work, last] of [['s1.play();s2.play()', 's2'], ['s3.play();s1.play();s2.play()', 's2'], ['s1.play();s3.play();s1.pause()', 's3'], ['s3.play();s3.pause();s2.play();s1.play();s1.pause()', 's2']]) {
            if (t.kind === 'webkit' && work.includes('pause')) break; // without a window it often stops for good after that, also without anything of ours
            await t.run('(s1.pause(),s2.pause(),s3.pause(),1)'); await t.sleep(100);
            await t.run(`(${work.replaceAll('play()', "play().catch(()=>{})").replaceAll(';', ',')},1)`); await t.sleep(400);
            const playing = await t.run(PLAYING);
            if (playing !== last) t.fail(`${work}: ${playing || 'nothing'} plays`);
        }
    },
    async 'two buttons of one sound: the controls of the browser come back with the last one that hides them'(t) {
        await t.open(`${player(1)}<button type="button" data-ui="play" id="p2" data-for="#s1" aria-pressed="false" aria-label="Play"></button><button type="button" data-ui="play" id="p3" data-for="#s1" data-keep aria-pressed="false" aria-label="Play"></button>${tones(9)}`);
        const gone = async (i) => { await t.run(`(document.querySelector('#p${i}').remove(),1)`); await t.sleep(80); return t.run('s1.controls'); };
        if (await t.run('s1.controls')) t.fail('one of the buttons hides them, and they are there');
        if (await gone(1)) t.fail('they came back while a button still hides them');
        if (!await gone(2)) t.fail('they did not come back with the last button that hides them');
        await t.run(update(3, "b.removeAttribute('data-keep')"));
        if (await t.run('s1.controls')) t.fail('without data-keep they are there after update()');
        if (!await gone(3)) t.fail('they did not come back at the end');
    },
    async 'update(): another data-for, another sound under the same name; the old one is let go'(t) {
        await t.open(`${player(1)}<audio id="s2" controls muted></audio>${tones(9, 9)}`);
        await t.click('#p1'); await t.until('the first', '!s1.paused');
        await t.run(update(1, "b.dataset.for='#s2'"));
        if (`${await t.run(`[${pressed(1)},s1.paused,s1.controls,s2.controls]`)}` !== 'false,false,true,false') t.fail(`led to the second: pressed, and the first is paused, controls of both: ${await t.run(`[${pressed(1)},s1.paused,s1.controls,s2.controls]`)}`);
        await t.run('(s1.pause(),s1.play(),1)'); await t.sleep(200);
        if (await t.run(pressed(1)) !== 'false') t.fail('it still listens to the first');
        await t.run('(s1.pause(),1)'); await t.click('#p1'); await t.until('the second', `!s2.paused&&s1.paused&&${pressed(1)}==='true'`);
        // A framework writes the <audio> anew, under the same id.
        await t.run(`(window.old=s2,old.replaceWith(Object.assign(old.cloneNode(),{controls:true})),1)`); await t.run(update(1));
        await t.until('the sign', `${pressed(1)}==='false'`);
        await t.click('#p1'); await t.until('the new one', `document.querySelector('#s2')!==old&&!document.querySelector('#s2').paused&&old.paused&&${pressed(1)}==='true'`);
        if (await t.run("document.querySelector('#s2').controls")) t.fail('the new one shows its controls');
        // Nothing under that name: one warning, a sign at rest, and the next update() finds it again.
        await t.run(update(1, "b.dataset.for='#none'")); await t.sleep(80);
        if (await t.run(pressed(1)) !== 'false' || !await t.run("document.querySelector('#s2').controls")) t.fail('without a sound it seems to play, or holds the old one');
        await t.click('#p1');
        const lines = t.logs().filter(line => line.startsWith('wingbeat ui:'));
        if (lines.length !== 1 || !lines[0].includes('#none')) t.fail(`the console: ${lines}`);
        t.b.logs.length = 0;
        await t.run("(document.querySelector('#s2').pause(),1)");
        await t.run(update(1, "b.dataset.for='#s1'")); await t.click('#p1'); await t.until('the first again', `!s1.paused&&${pressed(1)}==='true'`);
        // Without data-for the page itself has it.
        await t.run('(s1.pause(),1)'); await t.sleep(80); await t.run(update(1, "b.removeAttribute('data-for');b.setAttribute('aria-pressed','true')")); await t.click('#p1'); await t.sleep(80);
        if (`${await t.run(`[${pressed(1)},s1.paused]`)}` !== 'true,true') t.fail('without data-for it still plays, or changes what the page has set');
    },
    async 'reduced motion: at once'(t) {
        if (t.kind === 'firefox') return; // no media() there
        await t.media({ calm: true });
        await t.open(`<button type="button" data-ui="play" aria-pressed="false" aria-label="Play" ${SWITCH}></button>`);
        const [going, left] = await t.run("(()=>{const b=document.querySelector('button');b.click();return Promise.resolve().then(()=>[b.getAnimations().length,getComputedStyle(b).getPropertyValue('--wing-left')])})()");
        await t.media({});
        if (going || Number(left) !== 1) t.fail(`${going} motions, and the left half has parted to ${left}`);
    },
    // The last one: WebKit without a window often cannot leave a page whose sound was started with a key, also a page without anything of ours.
    async 'keys, a text for a name, before the script a place without a button'(t) {
        await t.dense(t.size.dpr, async () => {
            await t.open(`${player(1).replace('aria-label="Play" ></button>', '>Play</button>')}${tones(9)}`, { ui: false });
            const [w, h, seen] = await t.run("(()=>{const b=document.querySelector('button'),r=b.getBoundingClientRect();return [r.width,r.height,getComputedStyle(b).visibility]})()");
            if (w !== 44 || h !== 44 || seen !== 'hidden') t.fail(`before the script: ${w} x ${h}, ${seen}`);
            if (t.kind === 'firefox') return; // without a window its keys press no button
            await t.open(`${player(1)}${tones(9)}`);
            await t.key('Tab'); await t.key(' '); await t.until('the sound', '!s1.paused');
            await t.key('Enter'); await t.until('the pause', 's1.paused');
        });
    },
    async 'made in vain because its sound is missing, then again: a press is one motion of the sign'(t) {
        await t.open('<button type="button" data-ui="play" data-for="#none" aria-pressed="false" aria-label="Play"></button>', { wait: false }); await t.sleep(200);
        if (t.logs().length !== 1) t.fail('not one warning about the missing sound');
        await t.run(`(async()=>{const box=document.querySelector('[data-ui]');box.removeAttribute('data-for');await (await import('/wingbeat/ui/ui.js')).mount(box);box.setAttribute('aria-pressed','true');await new Promise(done=>setTimeout(done,20));window.count=box.getAnimations().filter(one=>!one.transitionProperty).length})().then(()=>1)`);
        const count = await t.run('count');
        if (count !== 2) t.fail(`${count} animations for the two halves`);
    },
    async 'one starts while another is stopped and started again: the last one asked for plays on'(t) {
        if (t.kind === 'webkit') return; // without a window it often stops for good after such a pause(), also without anything of ours
        await t.open(`${player(1)}${player(2)}${tones(9, 9)}`);
        await t.click([700, 500]); // before that no page may play anything
        for (const [last, other] of [['s1', 's2'], ['s2', 's1'], ['s1', 's2']]) {
            await t.run(`(async()=>{await ${last}.play();await new Promise(done=>setTimeout(done,150));${other}.play().catch(()=>{});${last}.pause();${last}.play().catch(()=>{})})().then(()=>1)`);
            await t.sleep(300);
            const [on, off] = await t.run(`[!${last}.paused,${other}.paused]`);
            if (!on || !off) t.fail(`${last} was asked for last: ${on ? 'it plays' : 'it is silent'}, and the other one ${off ? 'is silent' : 'plays'}`);
        }
        await t.run('(s1.pause(),s2.pause(),1)');
    },
    async 'before the script the player of the browser takes no room; when the script does not come it is there'(t) {
        const LINES = `${player(1)}<p id="below">text</p>${player(2, 'data-keep')}`;
        const room = () => t.run("[...document.querySelectorAll('audio')].map(s=>getComputedStyle(s).visibility==='visible').join()");
        await t.open(LINES, { ui: false });
        if (await room() !== 'false,true') t.fail(`at once: ${await room()}`);
        await t.sleep(2200);
        if (await room() !== 'true,true') t.fail(`nobody came: ${await room()}`);
        await t.open(LINES, { ui: false });
        const top = () => t.run("document.querySelector('#below').getBoundingClientRect().top");
        const before = await top();
        await t.run("import('/dist/ui/ui.js').then(()=>1)");
        await t.until('the button', () => t.run("!!document.querySelector('#p1.is-ui')"), 5000);
        if (await top() !== before) t.fail(`the text below went from ${before} to ${await top()}`);
    },
});
