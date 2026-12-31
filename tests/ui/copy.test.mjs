// The Copy button in a browser: node tests/ui/copy.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const COPY = '<button type="button" data-ui="copy" data-text="npm run build"><span>Copy code</span></button>';
/** The clipboard of the computer stays as it is: the page writes to window.copied. */
const clip = "<script>window.copied=[];Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{copied.push(t)}}})</script>";
tests({
    async 'it copies and says so'(t) {
        await t.open(COPY, { head: clip });
        await t.click('[data-ui]');
        await t.until('the announcement', "said.join()==='Copied'");
        if (`${await t.run('copied')}` !== 'npm run build') t.fail(`copied: ${await t.run('copied')}`);
    },
    async 'at most four scenes are awake, and a mouse that only passes wakes none'(t) {
        await t.open(`<div style="columns:4">${`<p>${COPY}</p>`.repeat(20)}</div>`, { head: clip });
        if ((await t.scenes()).canvases) t.fail('a scene at rest');
        const spots = await t.run("[...document.querySelectorAll('button')].map(e=>{const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})");
        for (const p of spots) { await t.move(p); await t.sleep(20); }
        if (t.kind.startsWith('chrome') && (await t.scenes()).canvases) t.fail('the passing mouse woke somebody');
        for (const p of spots.slice(0, 7)) { await t.move(p); await t.sleep(180); }
        await t.until('scenes', async () => (await t.scenes()).scenes > 0);
        const { canvases } = await t.scenes();
        if (canvases > 4) t.fail(`${canvases} awake`);
        await t.move([1, 1]);
        await t.until('all of them asleep again', async () => (await t.scenes()).canvases === 0, 9000);
    },
});
