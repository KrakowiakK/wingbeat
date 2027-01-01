// The record player, a page of the examples, in a browser: node tests/ui/record.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const PAGE = '/examples/ui/record.html';
const SONG = "document.querySelector('#song')";
const start = async (t) => {
    await t.go(PAGE); await t.ready('#deck');
    await t.until('the song', "!document.querySelector('[data-ui=\"play\"]').disabled");
    await t.sleep(300);
    // The label is turned by the disc, the head of the arm lies on the grooves or beside them: its red stripe is easy to see there.
    const [x, y] = await t.at('#deck', 0, 0);
    const unit = await t.run("document.querySelector('#deck').getBoundingClientRect().width/720");
    return { label: [x + 215 * unit, y + 190 * unit, 154 * unit, 154 * unit], groove: [x + 424 * unit, y + 384 * unit, 20 * unit, 16 * unit] };
};
const press = t => t.click('[data-ui="play"]');
tests({
    async 'play: the disc turns, the arm comes over, then the music; pause: everything comes to rest'(t) {
        const { label, groove } = await start(t);
        if (await t.run(`!${SONG}.paused`)) t.fail('it plays without a click');
        const from = await t.painted(); await t.sleep(500);
        if (await t.painted() !== from) t.fail('it paints before anybody has pressed the button');
        const [still, free] = [await t.shot('', { of: label }), await t.shot('', { of: groove })];
        await press(t); await t.sleep(350);
        if (!await t.run(`${SONG}.muted`)) t.fail('one can hear it before the needle is down');
        await t.until('the needle to be down', `!${SONG}.muted`, 3000);
        await t.sleep(300);
        if ((await t.shot('', { of: groove })).differs(free) < 60) t.fail('the arm is not over the record');
        let turned = 0;
        for (const ms of [0, 310, 470]) { await t.sleep(ms); turned = Math.max(turned, (await t.shot('', { of: label })).differs(still)); }
        if (turned < 1500) t.fail(`the label does not turn: ${turned} pixels`);
        const time = () => t.run(`[${SONG}.currentTime,performance.now()/1000]`);
        const [song, clock] = await time(); await t.sleep(1000);
        const [then, now] = await time();
        if (Math.abs((then - song) / (now - clock) - 1) > .2) t.fail(`the song went on ${(then - song).toFixed(2)} s in ${(now - clock).toFixed(2)} s`);
        await press(t); await t.sleep(3600);
        if ((await t.shot('', { of: groove })).differs(free) > 20) t.fail('the arm did not go home');
        const at = await t.painted(); await t.sleep(600);
        if (await t.painted() !== at) t.fail('it paints at rest');
    },
    async 'five fast presses, a jump to the end, and again from the beginning'(t) {
        const { groove } = await start(t);
        const free = await t.shot('', { of: groove });
        for (let i = 0; i < 5; i += 1) { await press(t); await t.sleep(140); }
        await t.until('the music', `!${SONG}.muted&&!${SONG}.paused`, 4000);
        await t.run(`(${SONG}.currentTime=${SONG}.duration-1.2,1)`);
        await t.until('the end', `${SONG}.ended`, 8000);
        await t.sleep(2600);
        if ((await t.shot('', { of: groove })).differs(free) > 20) t.fail('after the end the arm did not go home');
        await press(t);
        await t.until('it to begin again', `!${SONG}.muted&&${SONG}.currentTime<3&&!${SONG}.paused`, 4000);
    },
    async 'the page is held up: the disc turns on, here and on the page of the whole set'(t) {
        for (const [page, of] of [[PAGE, '#deck'], ['/examples/ui/index.html', '#disc']]) {
            await t.go(page); await t.ready(of);
            await t.until('the song', "!document.querySelector('[data-ui=\"play\"]').disabled");
            await t.run(`(document.querySelector('${of}').scrollIntoView({block:'center'}),${SONG}.volume=0,1)`);
            await t.run("(()=>{window.soft=[];const tell=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...more){if('disc' in Object(m.to))soft.push(m.time>0);return tell.call(this,m,...more)}})()");
            await t.sleep(300);
            await press(t); await t.until('the music', `!${SONG}.paused`); await t.sleep(2500);
            if (!await t.run('soft.length>9&&soft.every(Boolean)')) t.fail(`${page}: the painter has no way left to go`); // the frames below may be those of the arm
            // Work of the page that takes half a second. What is led frame by frame stands still as long, and then it jumps.
            const more = await t.engine("stats().then(a=>{for(const end=performance.now()+500;performance.now()<end;);return engine.stats().then(b=>b.drawn-a.drawn)})");
            if (more < 10) t.fail(`${page}: ${more} frames in half a second`);
            await press(t);
        }
    },
    async 'reduced motion: the music plays, the disc stands'(t) {
        if (t.kind === 'firefox') return; // no media() there
        await t.media({ calm: true });
        const { label } = await start(t);
        await press(t); await t.until('the music', `!${SONG}.muted`, 3000);
        const one = await t.shot('', { of: label }); await t.sleep(400);
        const off = (await t.shot('', { of: label })).differs(one);
        await t.media({});
        if (off) t.fail(`the label turns: ${off} pixels`);
    },
}, { width: 820, height: 1000 });
