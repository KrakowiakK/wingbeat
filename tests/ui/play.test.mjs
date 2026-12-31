// The play button in a browser: node tests/ui/play.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

/** Sounds without a file: a quiet tone of some seconds, made in the page. */
const tones = (...seconds) => `<script>const tone=s=>{const n=8000*s,v=new DataView(new ArrayBuffer(44+n)),w=(at,text)=>{[...text].forEach((c,i)=>v.setUint8(at+i,c.charCodeAt(0)))};w(0,'RIFF');v.setUint32(4,36+n,true);w(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,8000,true);v.setUint16(32,1,true);v.setUint16(34,8,true);w(36,'data');v.setUint32(40,n,true);for(let i=0;i<n;i+=1)v.setUint8(44+i,128+4*Math.sin(i/6));return URL.createObjectURL(new Blob([v.buffer],{type:'audio/wav'}))};[${seconds}].forEach((s,i)=>{document.querySelector('#s'+(i+1)).src=tone(s)})</script>`;
const player = (i, attrs = '') => `<audio id="s${i}" controls></audio><button type="button" data-ui="play" id="p${i}" data-for="#s${i}" aria-pressed="false" aria-label="Play" ${attrs}></button>`;
const pressed = i => `document.querySelector('#p${i}').getAttribute('aria-pressed')`;
const INSIDE = [24 + 20, 24 + 20, 48, 48]; // of a button of 88 px: only the sign on its ground
const SWITCH = "onclick=\"this.setAttribute('aria-pressed',this.getAttribute('aria-pressed')!=='true')\"";
tests({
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
    async 'a file that cannot be played: the sign says so, and the console'(t) {
        await t.open(player(1).replace('controls', 'src="data:audio/wav;base64,AAAA"'));
        await t.click('#p1'); await t.sleep(700);
        if (await t.run(pressed(1)) !== 'false') t.fail('it seems to play');
        if (!t.logs().some(line => line.startsWith('wingbeat ui:'))) t.fail('nothing in the console');
        t.b.logs.length = 0;
    },
    async 'reduced motion: at once'(t) {
        if (t.kind === 'firefox') return; // no media() there
        await t.media({ calm: true });
        await t.open(`<button type="button" data-ui="play" aria-pressed="false" aria-label="Play" ${SWITCH}></button>`);
        const times = await t.run("['::before','::after'].map(part=>getComputedStyle(document.querySelector('button'),part).transitionDuration)");
        await t.media({});
        if (`${times}` !== '0s,0s') t.fail(`the halves take ${times}`);
    },
    // The last one: WebKit without a window often cannot leave a page whose sound was started with a key, also a page without anything of ours.
    async 'keys, a text for a name, before the script a place without a button'(t) {
        await t.open(`${player(1).replace('aria-label="Play" ></button>', '>Play</button>')}${tones(9)}`, { ui: false });
        const [w, h, seen] = await t.run("(()=>{const b=document.querySelector('button'),r=b.getBoundingClientRect();return [r.width,r.height,getComputedStyle(b).visibility]})()");
        if (w !== 44 || h !== 44 || seen !== 'hidden') t.fail(`before the script: ${w} x ${h}, ${seen}`);
        if (t.kind === 'firefox') return; // without a window its keys press no button
        await t.open(`${player(1)}${tones(9)}`);
        await t.key('Tab'); await t.key(' '); await t.until('the sound', '!s1.paused');
        await t.key('Enter'); await t.until('the pause', 's1.paused');
    },
});
