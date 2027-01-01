// The waveform in a browser: node tests/ui/wave.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const PEAKS = '18 39 54 62 60 52 41 29 20 19 19 26 35 43 47 44 34 18 39 60 76 86 85 75 55 30 32 55 70 77 75 64 49 32 18 28 30 27 20 23 29 29 23 25 41 57 70 77';
const wave = (attrs = '', input = 'max="200" value="50"') => `<div data-ui="wave" data-peaks="${PEAKS}" ${attrs}><input type="range" ${input} aria-label="Position"></div>`;
/** A quiet tone made in the page: its id and its seconds. Muted, because WebKit without a window sometimes stops for good when it uses the sound card. */
const tone = (id, seconds) => `<audio id="${id}" muted></audio><script>{const n=8000*${seconds},v=new DataView(new ArrayBuffer(44+n)),w=(at,text)=>{[...text].forEach((c,i)=>v.setUint8(at+i,c.charCodeAt(0)))};w(0,'RIFF');v.setUint32(4,36+n,true);w(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,8000,true);v.setUint16(32,1,true);v.setUint16(34,8,true);w(36,'data');v.setUint32(40,n,true);for(let i=0;i<n;i+=1)v.setUint8(44+i,128+4*Math.sin(i/6));${id}.src=URL.createObjectURL(new Blob([v.buffer],{type:'audio/wav'}))}</script>`;
const SOUND = tone('song', 20);
const CSS = '[data-ui]{width:412px}';
/** The middle of the painted handle, and how wide the marks are, in px from the left edge of the box. */
const HANDLE = "(()=>{const own=document.querySelector('.wing-own'),box=own.parentNode.getBoundingClientRect(),i=own.lastElementChild.getBoundingClientRect(),rtl=getComputedStyle(own).direction==='rtl';return (rtl?i.right:i.left)-box.left})()";
const MARKS = "document.querySelector('path').getAttribute('d')";
const value = "+document.querySelector('input').value";
const said = "document.querySelector('input').getAttribute('aria-valuetext')";
const update = (before = '') => `import('/wingbeat/ui/ui.js').then(ui=>{const box=document.querySelector('[data-ui]'),input=box.querySelector('input');${before};ui.update(box);return 1})`;
const drawn = "+document.querySelector('.wing-own').style.getPropertyValue('--wing-at')";
/** A clock in the hand of the test: once stopped, time goes only with tick(ms), and every tick is one frame of a screen that never comes late. */
const CLOCK = '<script>{const frame=requestAnimationFrame.bind(window);let now=1000,all=[],late=[],free=true;performance.now=()=>now;window.requestAnimationFrame=work=>all.push(work);window.cancelAnimationFrame=()=>{};window.setTimeout=(work,ms=0)=>{late.push([now+ms,work]);return late.at(-1)};window.clearTimeout=one=>{late=late.filter(other=>other!==one)};const tick=ms=>{now+=ms;const due=late.filter(([at])=>at<=now);late=late.filter(([at])=>at>now);for(const [,work] of due)work();const list=all;all=[];for(const work of list)work(now)};(function run(){if(free){tick(16);frame(run)}})();window.stop=()=>{free=false;return 1};window.tick=ms=>{tick(ms);return 1}}</script>';
/** Ticks, and where the handle is after each of them, in px. */
const steps = (hz, count) => `(()=>{const seen=[];for(let i=0;i<${count};i+=1){tick(${1000 / hz});seen.push(400*${drawn})}return seen})()`;
const between = seen => seen.slice(1).map((at, i) => at - seen[i]);
tests({
    async 'a sound that stands still for a moment after its start: the handle waits for it and never goes back'(t) {
        await t.open(`${CLOCK}${SOUND}${wave('data-for="#song"', 'value="0"')}`, { css: CSS });
        await t.until('the length of the sound', "document.querySelector('input').max==='20'");
        // The sound is played by hand: it goes for 200 ms, stands for 600, and goes on.
        const way = await t.run(`(() => {
            stop();
            const from = performance.now();
            const gone = () => { const ms = performance.now() - from; return Math.min(ms, 200) + Math.max(0, ms - 800); };
            Object.defineProperties(song, { paused: { get: () => false }, currentTime: { configurable: true, get: () => gone() / 1000, set() {} } });
            song.dispatchEvent(new Event('play'));
            return Array.from({ length: 150 }, () => { tick(1000 / 60); return ${drawn}; });
        })()`);
        const back = way.slice(1).reduce((most, at, i) => Math.max(most, way[i] - at), 0);
        if (back > 1e-6) t.fail(`it goes ${(20000 * back).toFixed(1)} ms back in one frame`);
        if (Math.abs(20 * way.at(-1) - 1.9) > .1) t.fail(`in the end it is at ${20 * way.at(-1)} s instead of 1.9`);
    },
    async 'it goes evenly with a sound that says its time in steps or a little beside the truth, and stands when the sound waits'(t) {
        // Firefox says the time 25 times a second, Chrome up to 5 ms too early or too late.
        for (const [name, tell] of [['in steps of 40 ms', 'Math.floor(t/.04)*.04'], ['5 ms beside', 't+.005*Math.sin(t*9999)']]) for (const hz of [60, 120]) {
            await t.open(`<audio id="song"></audio><script>{const from=performance.now();window.held=0;const now=()=>held||(performance.now()-from)/1000;for(const [name,get] of Object.entries({duration:()=>8,paused:()=>false,ended:()=>false,currentTime:()=>{const t=now();return ${tell}}}))Object.defineProperty(song,name,{get,set(){}})}</script>${wave('data-for="#song"', 'value="0" step="any"')}`, { css: CSS, head: CLOCK });
            await t.sleep(200); await t.run('stop()');
            await t.run(steps(hz, hz)); // one second to find the clock
            const way = between(await t.run(steps(hz, hz)));
            const even = 50 / hz; // 400 px in 8 s
            if (Math.min(...way) < even * .7 || Math.max(...way) > even * 1.3) t.fail(`${name}, ${hz} Hz: steps of ${Math.min(...way).toFixed(2)} to ${Math.max(...way).toFixed(2)} px instead of ${even.toFixed(2)}`);
            const late = await t.run(`(performance.now()-performance.now(),400*${drawn}-50*song.currentTime)`);
            if (Math.abs(late) > 2.1) t.fail(`${name}, ${hz} Hz: ${late} px beside the sound`);
            await t.run('(held=song.currentTime,1)');
            await t.run(steps(hz, 2 * hz));
            const rest = await t.run(steps(hz, 10));
            // It went on for up to a tenth of a second before it knew. There it stands, and does not creep back.
            const ahead = rest[9] - 50 * await t.run('song.currentTime');
            if (Math.abs(rest[9] - rest[0]) > .01 || ahead < -1 || ahead > 6) t.fail(`${name}: the sound waits for its file, and the handle goes ${rest[9] - rest[0]} px on, ${rest[9]}`);
        }
    },
    async 'dragged, it goes with the pointer and not in the steps of the input'(t) {
        await t.open(wave('', 'max="14.5" step=".2" value="4"'), { css: CSS }); await t.sleep(100); // a step is 5.5 px
        const place = () => t.run(`new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(${HANDLE}))))`);
        let x = Math.round(await place()) + 3; // taken beside its middle
        await t.press([24 + x, 50]);
        const seen = [];
        for (let i = 0; i < 40; i += 1) { x += 2; await t.move([24 + x, 50]); seen.push(await place()); }
        const way = between(seen.slice(10)); // by then it has come under the pointer
        if (Math.min(...way) < 1.4 || Math.max(...way) > 2.6) t.fail(`the pointer goes 2 px a frame, the handle ${way.map(v => v.toFixed(1)).join(' ')}`);
        if (Math.abs(seen.at(-1) - x) > .6) t.fail(`the pointer is at ${x}, the handle at ${seen.at(-1)}`);
        await t.move([24 + 500, 50]);
        if (await place() !== 406) t.fail(`the pointer is beyond the end, the handle at ${await place()}`);
        await t.move([24 + 307, 50]); await t.lift([24 + 307, 50]); await t.sleep(400);
        const [rest, should] = [await place(), 6 + 400 * await t.run(value) / 14.5];
        if (Math.abs(rest - should) > .51) t.fail(`let go, it stands at ${rest} and its value at ${should}`);
    },
    async 'taken beside its middle, it goes with the pointer from the first moment and comes under it softly'(t) {
        for (const step of ['.2', 'any']) for (const beside of [5, -5]) {
            await t.open(wave('', `max="14.5" step="${step}" value="4"`), { css: CSS, head: CLOCK }); await t.sleep(200); await t.run('stop()');
            let x = Math.round(await t.run(HANDLE)) + beside;
            const seen = [await t.run(HANDLE)];
            await t.press([24 + x, 50]);
            for (let i = 0; i < 24; i += 1) { await t.move([24 + (x += 2), 50]); await t.run('tick(16.667)'); seen.push(await t.run(HANDLE)); }
            await t.lift([24 + x, 50]);
            const way = between(seen); // 2 px of the pointer, and never more than a quarter of the 5 px at once
            if (way.some(v => Math.abs(v - 2) > 1.4)) t.fail(`step ${step}, taken at ${beside} px: ${way.map(v => v.toFixed(1)).join(' ')}`);
            if (Math.abs(seen.at(-1) - x) > .6) t.fail(`step ${step}, taken at ${beside} px: the pointer is at ${x}, the handle at ${seen.at(-1)}`);
        }
    },
    async 'to a place further away, by a key and back again: soft at both ends, and it stands on whole pixels'(t) {
        for (const hz of [60, 120]) {
            await t.open(wave('', 'max="200" value="50"'), { css: CSS, head: CLOCK }); await t.sleep(200); await t.run('stop()');
            await t.click([24 + 306, 50]);
            const seen = await t.run(steps(hz, hz / 2));
            const way = between([100, ...seen]);
            const most = Math.max(...way);
            const top = way.indexOf(most);
            if (way[0] <= 0 || way[0] > most * .25) t.fail(`${hz} Hz: it leaps off with ${way[0].toFixed(1)} px of ${most.toFixed(1)}`);
            if (way.some((step, i) => i && (i <= top ? step < way[i - 1] - .1 : step > way[i - 1] + .1))) t.fail(`${hz} Hz: uneven steps ${way.map(v => v.toFixed(1))}`);
            if (seen[Math.round(hz * .22)] < 297) t.fail(`${hz} Hz: after .22 s it is at ${seen[Math.round(hz * .22)]} of 300`);
            if (seen.at(-1) !== 300) t.fail(`it stands at ${seen.at(-1)}`);
        }
        await t.run("(document.querySelector('input').focus(),1)"); await t.key('ArrowRight');
        const key = await t.run(steps(60, 30));
        if (!key.some(at => at > 300.1 && at < 301.9) || key.at(-1) !== 302) t.fail(`a key takes it to ${key.map(v => v.toFixed(1))}`);
    },
    async 'other peaks: the marks grow to their new heights'(t) {
        await t.open(wave(), { css: CSS, head: CLOCK }); await t.sleep(200); await t.run('stop()');
        const first = `+${MARKS}.split('v')[1].split('M')[0]`;
        const from = await t.run(first);
        await t.run(update("box.dataset.peaks='90'"));
        const seen = await t.run(`(()=>{const seen=[];for(let i=0;i<20;i+=1){tick(16.667);seen.push(${first})}return seen})()`);
        const way = between([from, ...seen]);
        if (way.some(v => v < 0) || Math.max(...way) > (seen.at(-1) - from) * .2 || seen.at(-1) < from + 15) t.fail(`the first mark: ${from}, ${seen}`);
        if (new Set(await t.run("[...document.querySelectorAll('path')].map(p=>p.getAttribute('d'))")).size !== 1) t.fail('the dark marks differ from the light ones');
    },
    async 'the painted handle stands on the thumb of the browser, in both directions'(t) {
        for (const dir of ['ltr', 'rtl']) for (const at of [0, 1, 50, 137, 200]) {
            await t.open(wave('', `max="200" value="${at}"`), { css: CSS, dir }); await t.sleep(40);
            const place = await t.run(HANDLE);
            const should = 6 + 400 * at / 200;
            if (Math.abs((dir === 'ltr' ? place : 412 - place) - should) > .51) t.fail(`${dir}, ${at}: the handle at ${place}, the thumb at ${should}`);
        }
        // and where a press takes the thumb, the handle goes too
        await t.open(wave(), { css: CSS });
        await t.drag([24 + 106, 50], [24 + 306, 50], 200); await t.sleep(400);
        const [v, place] = [await t.run(value), await t.run(HANDLE)];
        if (v !== 150 || Math.abs(place - 306) > 1) t.fail(`after a drag of 200 px the value is ${v} and the handle at ${place}`);
        if (await t.loaded()) t.fail('it asked for the engine');
    },
    async 'under the pointer without a delay; to a place further away it travels'(t) {
        await t.open(wave(), { css: CSS });
        await t.film('wave-click', () => t.click([24 + 356, 50]), { of: '[data-ui]', tail: 500 });
        const place = () => t.run(HANDLE);
        if (Math.abs(await place() - 356) > 2) t.fail(`after a click at 356 it stands at ${await place()}`);
        await t.press([24 + 56, 50]);
        const near = await place();
        await t.sleep(450);
        const there = await place();
        if (near < 80 || Math.abs(there - 56) > 2) t.fail(`pressed at 56: first ${near}, then ${there}`);
        for (let x = 60; x < 300; x += 40) {
            await t.move([24 + x, 50]);
            const now = await t.run(`new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(${HANDLE}))))`);
            if (Math.abs(now - x) > 2.5) t.fail(`the pointer at ${x}, the handle at ${now}`);
        }
        await t.lift([24 + 260, 50]);
    },
    async 'keys, right to left, and a narrow one has fewer marks of the same width'(t) {
        await t.open(`<div style="width:200px">${wave('style="width:auto"')}</div>${wave()}`, { css: CSS });
        await t.until('the marks', MARKS);
        const marks = await t.run("[...document.querySelectorAll('svg:first-child>path')].map(p=>p.getAttribute('d').split('M').length-1)");
        if (marks[1] !== 80 || marks[0] !== 38) t.fail(`marks: ${marks}`);
        await t.run("(document.querySelector('input').focus(),1)");
        for (const key of ['ArrowRight', 'ArrowRight', 'End']) await t.key(key);
        if (await t.run(value) !== 200) t.fail(`the keys lead to ${await t.run(value)}`);
        await t.key('ArrowLeft'); await t.sleep(400);
        if (Math.abs(await t.run(drawn) - .995) > .001) t.fail(`the picture shows ${await t.run(drawn)}`);
    },
    async 'with a sound: it goes along, few paints, a value once a second, a press sets the sound'(t) {
        await t.open(`${SOUND}${wave('data-for="#song" data-format="time"', 'value="0"')}`, { css: CSS });
        await t.until('the length of the sound', "document.querySelector('input').max==='20'");
        await t.click([700, 500]); // a page may play only after somebody has touched it
        await t.run("(window.writes=0,new MutationObserver(list=>{writes+=list.length}).observe(document.querySelector('.wing-own'),{attributes:true}),song.play(),1)");
        await t.sleep(2600);
        const [time, shown, v, writes] = await t.run(`[song.currentTime,20*${drawn},${value},writes]`);
        if (Math.abs(time - shown) > .15 || Math.abs(v - time) > 1.4 || v < 1) t.fail(`the sound is at ${time}, the picture at ${shown}, the value at ${v}`);
        if (writes > 2 * 62 * 2.6 + 20) t.fail(`${writes} changes in 2.6 s`);
        await t.press([24 + 206, 50]);
        await t.sleep(900);
        const held = await t.run(`20*${drawn}`);
        if (Math.abs(held - 10) > .3) t.fail(`held in the middle, it went to ${held} with the sound`);
        await t.lift([24 + 206, 50]); await t.sleep(300);
        const after = await t.run('song.currentTime');
        if (after < 9.8 || after > 11.5) t.fail(`let go in the middle, the sound is at ${after}`);
        await t.run('(song.pause(),1)'); await t.sleep(400);
        await t.run('(writes=0,1)'); await t.sleep(700);
        if (await t.run('writes')) t.fail('it paints at rest');
        await t.run('(song.currentTime=5,1)'); await t.sleep(600);
        if (Math.abs(await t.run(drawn) - .25) > .01) t.fail(`a script sets the sound to 5 of 20, the picture shows ${await t.run(drawn)}`);
        if (await t.run("document.querySelector('input').getAttribute('aria-valuetext')") !== '5 seconds') t.fail('the text says something else');
    },
    async 'held, it is under the pointer whatever the sound says, and another pointer lets nothing go'(t) {
        await t.open(`${SOUND}${wave('data-for="#song" data-format="time"', 'value="0"')}`, { css: CSS });
        await t.until('the length of the sound', "document.querySelector('input').max==='20'");
        await t.click([700, 500]);
        await t.run('(song.currentTime=5,song.play(),1)'); await t.sleep(200);
        await t.press([24 + 106, 50]); await t.move([24 + 306, 50]); await t.sleep(100);
        const HELD = `[${value},Math.round(20*${drawn}),${said},document.querySelector('input').max]`;
        const should = '15,15,15 seconds,20';
        if (`${await t.run(HELD)}` !== should) t.fail(`dragged to three quarters: ${await t.run(HELD)}`);
        // More of the file has come, and it is longer than it seemed.
        await t.run("(Object.defineProperty(song,'duration',{value:40,configurable:true}),song.dispatchEvent(new Event('durationchange')),1)");
        if (`${await t.run(HELD)}` !== should) t.fail(`another length while it is held: ${await t.run(HELD)}`);
        await t.run("(dispatchEvent(new PointerEvent('pointerup',{pointerId:77})),dispatchEvent(new PointerEvent('pointercancel',{pointerId:78})),1)"); await t.sleep(700);
        if (`${await t.run(HELD)}` !== should) t.fail(`another pointer went up: ${await t.run(HELD)}`);
        await t.run(update()); await t.sleep(80);
        if (`${await t.run(HELD)}` !== should) t.fail(`update() while it is held: ${await t.run(HELD)}`);
        await t.lift([24 + 306, 50]); await t.sleep(400);
        const [time, max, shown] = await t.run(`[song.currentTime,document.querySelector('input').max,40*${drawn}]`);
        if (Math.abs(time - 15.4) > .4 || max !== '40' || Math.abs(shown - time) > .3) t.fail(`let go: the sound at ${time}, the picture at ${shown} of ${max}`);
        await t.run('(song.pause(),1)');
    },
    async 'held, and data-for is changed to a name that leads nowhere: one warning, and the slider works on'(t) {
        for (const name of ['#none', '#']) { // the second one is no selector at all
            await t.open(`${SOUND}${wave('data-for="#song"', 'value="0"')}`, { css: CSS });
            await t.until('the length of the sound', "document.querySelector('input').max==='20'");
            await t.press([24 + 106, 50]); await t.move([24 + 206, 50]);
            await t.run(update(`box.dataset.for='${name}'`));
            await t.lift([24 + 206, 50]); await t.sleep(150);
            await t.run("(song.dispatchEvent(new Event('pause')),document.querySelector('input').blur(),document.querySelector('input').focus(),1)");
            const lines = t.logs();
            if (lines.length !== 1 || !lines[0].startsWith('wingbeat ui:')) t.fail(`${name}: the console: ${lines}`);
            await t.press([24 + 306, 50]); await t.lift([24 + 306, 50]); await t.sleep(400);
            if (Math.abs(await t.run(value) - 15) > .5 || Math.abs(20 * await t.run(drawn) - 15) > .5) t.fail(`${name}: a press at three quarters gives ${await t.run(value)}, drawn at ${20 * await t.run(drawn)}`);
            t.logs();
        }
    },
    async 'made again while somebody holds it: the sound does not take the handle away'(t) {
        await t.open(`${SOUND}${wave('data-for="#song"', 'value="0"')}`, { css: CSS });
        await t.until('the length of the sound', "document.querySelector('input').max==='20'");
        await t.click([700, 500]); await t.run('(song.play(),1)');
        await t.press([24 + 106, 50]); await t.move([24 + 206, 50]);
        await t.run("(document.querySelector('.wing-own').remove(),1)"); await t.sleep(50);
        await t.move([24 + 306, 50]); await t.sleep(1300);
        if (Math.abs(await t.run(value) - 15) > .5 || Math.abs(20 * await t.run(drawn) - 15) > .5) t.fail(`held at three quarters: ${await t.run(value)}, drawn at ${20 * await t.run(drawn)}`);
        await t.lift([24 + 306, 50]); await t.sleep(300);
        if (Math.abs(await t.run('song.currentTime') - 15.2) > .6) t.fail(`the sound goes on at ${await t.run('song.currentTime')}`);
        await t.run('(song.pause(),1)');
    },
    async 'update(): another data-for, another sound under the same name; the old one is let go'(t) {
        await t.open(`${tone('song', 20)}${tone('other', 8)}${wave('data-for="#song" data-format="time"', 'value="0"')}`, { css: CSS });
        await t.until('the length of the sound', "document.querySelector('input').max==='20'&&other.duration===8");
        await t.click([700, 500]);
        await t.run('(song.currentTime=10,song.play(),other.currentTime=2,1)'); await t.sleep(300);
        const ALL = `[document.querySelector('input').max,Math.round(${value}),${said},Math.round(100*${drawn})]`;
        await t.run(update("box.dataset.for='#other'")); await t.sleep(700);
        if (`${await t.run(ALL)}` !== '8,2,2 seconds,25') t.fail(`led to the other, which stands at 2 of 8: ${await t.run(ALL)}`);
        await t.press([24 + 306, 50]); await t.lift([24 + 306, 50]); await t.sleep(200);
        if (`${await t.run('[Math.round(other.currentTime),song.currentTime<12]')}` !== '6,true') t.fail(`a press at three quarters set them to ${await t.run('[other.currentTime,song.currentTime]')}`);
        await t.run('(song.pause(),other.currentTime=1,1)'); await t.run(update("box.dataset.for='#song';song.currentTime=12")); await t.sleep(400);
        if (`${await t.run(ALL)}` !== '20,12,12 seconds,60') t.fail(`and back to the first, at 12 of 20: ${await t.run(ALL)}`);
        await t.run(update("box.dataset.for='#other'"));
        await t.run('(window.old=other,old.replaceWith(Object.assign(old.cloneNode(),{muted:true})),1)');
        await t.until('the new one', "document.querySelector('#other').duration===8"); await t.run(update()); await t.sleep(400);
        if (`${await t.run(ALL)}` !== '8,0,0 seconds,0') t.fail(`another <audio> under the same name, at the beginning: ${await t.run(ALL)}`);
        await t.run("(old.dispatchEvent(new Event('seeked')),document.querySelector('#other').play(),1)"); await t.sleep(1000);
        if (!(await t.run(`8*${drawn}`) > .5)) t.fail('it does not go with the new one');
        await t.run("(document.querySelector('#other').pause(),1)");
        await t.run(update("box.dataset.for='#none'")); await t.sleep(80);
        const lines = t.logs().filter(line => line.startsWith('wingbeat ui:'));
        if (lines.length !== 1 || !lines[0].includes('#none')) t.fail(`the console: ${lines}`);
        t.b.logs.length = 0;
        await t.run(update("box.removeAttribute('data-for');input.value=4")); await t.sleep(400);
        if (await t.run(drawn) !== .5) t.fail(`without data-for it shows its own value: ${await t.run(ALL)}`);
    },
    async 'what screen readers hear is never an old value'(t) {
        await t.open(`${SOUND}${wave('data-for="#song" data-format="time"', 'value="0"')}<p tabindex="0">x</p>`, { css: CSS });
        await t.until('the length of the sound', "document.querySelector('input').max==='20'");
        await t.click([700, 500]);
        // The text goes with the value, once a second; while somebody listens to the slider it does not talk into the song.
        const SAME = `(()=>{const i=document.querySelector('input'),n=Math.floor(i.value);return i.getAttribute('aria-valuetext')===n+(n===1?' second':' seconds')?'':i.value+' '+i.getAttribute('aria-valuetext')})()`;
        await t.run('(song.currentTime=3,song.play(),1)'); await t.sleep(2600);
        if (await t.run(SAME) || await t.run(value) < 4) t.fail(`after 2.6 s: ${await t.run(SAME)}, ${await t.run(value)}`);
        await t.run("(document.querySelector('input').focus(),window.spoken=0,new MutationObserver(list=>{spoken+=list.length}).observe(document.querySelector('input'),{attributeFilter:['aria-valuetext']}),1)"); await t.sleep(2300);
        if (t.kind !== 'firefox' && await t.run('spoken')) t.fail(`${await t.run('spoken')} announcements while the slider has the focus`); // Firefox without a window has no focus
        await t.run('(song.pause(),1)'); await t.sleep(200);
        if (await t.run(SAME)) t.fail(`paused: ${await t.run(SAME)}`);
        // Without a sound: a script sets the value; without data-format, and without the element, the text of ours is gone.
        await t.open(wave('data-format="time"', 'max="200" value="5"'), { css: CSS });
        await t.run(update('input.value=10'));
        if (await t.run(said) !== '10 seconds') t.fail(`a script has set it to 10: ${await t.run(said)}`);
        await t.run(update("box.removeAttribute('data-format')"));
        if (await t.run(said) !== null) t.fail(`without data-format it still says ${await t.run(said)}`);
        await t.run(update("box.dataset.format='time'"));
        if (await t.run(said) !== '10 seconds') t.fail(`with data-format again it says ${await t.run(said)}`);
        await t.run("(window.input=document.querySelector('input'),document.querySelector('[data-ui]').remove(),1)"); await t.sleep(80);
        if (await t.run("input.getAttribute('aria-valuetext')") !== null) t.fail('its text stays behind without the element');
    },
    async 'an input guarded by a framework: the time of the sound is no change of a person, and every change of a person is heard'(t) {
        // What React does: a setter on the element itself notes down what scripts write, and an event that brings nothing new is not passed on.
        const GUARD = "<script>{const i=document.querySelector('input'),p=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');let known=i.value;Object.defineProperty(i,'value',{configurable:true,get(){return p.get.call(this)},set(v){known=''+v;p.set.call(this,v)}});window.noted=[];document.addEventListener('input',()=>{const now=p.get.call(i);if(now!==known){known=now;noted.push(+now)}})}</script>";
        await t.open(`${SOUND}${wave('data-for="#song"', 'value="0" step="1"')}${GUARD}`, { css: CSS });
        await t.until('the length of the sound', "document.querySelector('input').max==='20'");
        await t.run('(song.currentTime=10,1)'); await t.sleep(300);
        if (await t.run('noted.length')) t.fail(`it heard ${await t.run('noted')}, and nobody touched it`);
        await t.press([24 + 6, 50]); await t.lift([24 + 6, 50]); await t.sleep(200);
        if (`${await t.run('noted')}` !== '0') t.fail(`a press at the beginning, which is the value it knew first: heard ${await t.run('noted')}`);
    },
    async 'times in the language of the page'(t) {
        for (const [lang, text] of [['en', '1 minute, 23 seconds'], ['de', '1 Minute, 23 Sekunden'], ['fr', '1 minute 23 secondes']]) {
            await t.open(wave('data-format="time"', 'max="200" value="83"'), { lang });
            const said = (await t.run("document.querySelector('input').getAttribute('aria-valuetext')")).replace(/\s/g, ' ');
            if (said.replace(/,| und| et/g, '') !== text.replace(/,/g, '')) t.fail(`${lang}: ${said}`);
        }
        await t.open(wave('data-format="time"', 'max="200" value="83"'), { lang: 'en_US' }); // written wrong
        if (!/^1 \D+23 \D+$/.test(await t.run("document.querySelector('input').getAttribute('aria-valuetext')"))) t.fail(`en_US: ${await t.run("document.querySelector('input').getAttribute('aria-valuetext')")}`);
    },
    async 'reduced motion: a click takes it there at once'(t) {
        if (t.kind === 'firefox') return; // no media() there
        await t.media({ calm: true });
        await t.open(wave(), { css: CSS });
        await t.press([24 + 356, 50]);
        const now = await t.run(HANDLE);
        await t.lift([24 + 356, 50]); await t.media({});
        if (Math.abs(now - 356) > 2) t.fail(`it is at ${now}`);
    },
    async 'it makes no page scroll sideways, in both directions, also one that runs against its page'(t) {
        for (const [page, own] of [['ltr', 'ltr'], ['rtl', 'rtl'], ['ltr', 'rtl'], ['rtl', 'ltr']]) {
            await t.open(wave(`dir="${own}"`, 'max="200" value="200"'), { css: 'body{margin:0}[data-ui]{width:100%}', dir: page });
            const more = await t.run('document.documentElement.scrollWidth-innerWidth');
            if (more) t.fail(`${page}, the wave ${own}: ${more} px to scroll`);
        }
    },
    async 'its width changes again and again, as when a window is pulled: the handle stays at its value'(t) {
        await t.open(wave('', 'value="50"'), { css: CSS });
        await t.run("(async()=>{const box=document.querySelector('[data-ui]');for(let width=113;width<400;width+=1){box.style.width=`${width}px`;await new Promise(requestAnimationFrame)}box.style.width='412px'})().then(()=>1)");
        await t.sleep(100);
        if (await t.run(drawn) !== .5) t.fail(`at ${100 * await t.run(drawn)}% instead of 50`);
    },
    async 'a sound that waits for its file for long: it is looked at now and then, and when it goes on so does the handle'(t) {
        await t.open(`<audio id="song"></audio><script>{let [at,from]=[2,0];window.runs=on=>{at=song.currentTime;from=on?performance.now():0;if(on)song.dispatchEvent(new Event('playing'));return 1};for(const [name,get] of Object.entries({duration:()=>8,paused:()=>false,ended:()=>false,currentTime:()=>from?at+(performance.now()-from)/1000:at}))Object.defineProperty(song,name,{get,set(){}})}</script>${wave('data-for="#song"', 'value="0" step="any"')}`, { css: CSS, head: '<script>{const frame=requestAnimationFrame.bind(window);window.asked=0;window.requestAnimationFrame=work=>{asked+=1;return frame(work)}}</script>' });
        await t.sleep(2500);
        const from = await t.run('asked'); await t.sleep(1000);
        const more = await t.run('asked') - from;
        if (more > 6) t.fail(`${more} frames in a second in which nothing moves`);
        await t.run('runs(1)'); await t.sleep(500);
        const late = await t.run(`400*${drawn}-50*song.currentTime`);
        if (Math.abs(late) > 3) t.fail(`the sound goes on, and the handle is ${late} px beside it`);
    },
    async 'held by a finger, and a mouse presses too: the first one keeps it until it goes'(t) {
        await t.open(`${SOUND}${wave('data-for="#song"', 'value="0"')}`, { css: CSS });
        await t.until('the length of the sound', "document.querySelector('input').max==='20'");
        const hand = (type, id, x) => `document.querySelector('input').dispatchEvent(new PointerEvent('pointer${type}',{pointerId:${id},isPrimary:true,bubbles:true,buttons:1,clientX:${24 + 6 + x},clientY:50}))`;
        await t.run(`(${hand('down', 7, 100)},${hand('move', 7, 300)},${hand('down', 8, 50)},${hand('cancel', 8, 50)},1)`);
        await t.run("(document.querySelector('input').value=15,document.querySelector('input').dispatchEvent(new Event('input')),1)");
        await t.sleep(400);
        const seen = await t.run(`[${value},Math.round(20*${drawn})]`);
        if (`${seen}` !== '15,15') t.fail(`the finger holds it at 15: ${seen}`);
        await t.run(`(${hand('up', 7, 300)},1)`);
        await t.sleep(400);
        if (await t.run(drawn) !== 0) t.fail('the finger has gone, and it does not go back to the sound');
    },
    async 'held, and data-for leads to another sound: the end of the drag sets the new one and not the old one'(t) {
        await t.open(`${SOUND}${tone('other', 20)}${wave('data-for="#song"', 'value="0"')}`, { css: CSS });
        await t.until('the lengths of the sounds', "document.querySelector('input').max==='20'&&other.duration===20");
        await t.press([24 + 106, 50]); await t.move([24 + 306, 50]);
        await t.run(update("box.dataset.for='#other'"));
        await t.lift([24 + 306, 50]); await t.sleep(400);
        const seen = await t.run(`[song.currentTime,other.currentTime,20*${drawn}].map(Math.round)`);
        if (`${seen}` !== '0,15,15') t.fail(`the old sound, the new one and the handle: ${seen}`);
    },
    async 'made again while somebody holds it and does not move: what was chosen stays, and the sound goes there'(t) {
        await t.open(`${SOUND}${wave('data-for="#song"', 'value="0"')}`, { css: CSS });
        await t.until('the length of the sound', "document.querySelector('input').max==='20'");
        await t.click([700, 500]); await t.run('(song.play(),1)');
        await t.press([24 + 106, 50]); await t.move([24 + 306, 50]);
        await t.run("(document.querySelector('.wing-own').remove(),1)"); await t.sleep(1300);
        const seen = await t.run(`[${value},20*${drawn}].map(Math.round)`);
        if (`${seen}` !== '15,15') t.fail(`held at three quarters: ${seen}`);
        await t.lift([24 + 306, 50]); await t.sleep(1000);
        const [time, shown] = await t.run(`[song.currentTime,20*${drawn}]`);
        if (Math.abs(time - 16) > .9 || Math.abs(shown - time) > .3) t.fail(`let go: the sound is at ${time}, the handle at ${shown}`);
        await t.run('(song.pause(),1)');
    },
});
