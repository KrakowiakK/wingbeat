// The lens in a browser: node tests/ui/lens.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const LINES = Array.from({ length: 20 }, (_, i) => `<path d="M${i * 20} 0V240M0 ${i * 20}H400" stroke="#fc3" stroke-width="3"/>`).join('');
const PLAIN = `<rect width="400" height="240" fill="#246"/>${LINES}`;
tests({
    async 'the picture of the author stays as it is'(t) {
        await t.open(`<figure data-ui="lens"><svg viewBox="0 0 400 240" role="img" aria-label="Lines">${PLAIN}</svg></figure>`);
        if (await t.run("document.querySelector('figure').children.length") !== 1) t.fail('something else is in the box');
    },
    async 'two numbers carry the glass, and it keeps up with a mark of HTML moved by the same event'(t) {
        const glass = '<g data-move="keys" data-lead="x" data-keys="0 x:-400; 100 x:400"><g data-move="keys" data-lead="y" data-keys="0 y:-120; 100 y:120"><circle data-move="lens" cx="200" cy="120" r="45" fill="none"/></g></g>';
        await t.open(`<figure data-ui="lens"><svg data-motion viewBox="0 0 400 240" style="width:400px">${PLAIN}${glass}</svg></figure><i id="mark"></i>`, { css: '#mark{position:fixed;left:0;top:300px;width:9px;height:12px;background:#00f}' });
        await t.ready(); // the numbers are 0, and there the glass lies beside the picture
        const seen = [24, 24, 400, 290]; // the picture and the mark under it
        const empty = await t.shot('', { of: seen });
        await t.run(`import('/wingbeat/wingbeat.js').then(({lead})=>{const svg=document.querySelector('svg'),r=svg.getBoundingClientRect();addEventListener('onpointerrawupdate' in window?'pointerrawupdate':'pointermove',e=>{lead(svg,{x:.25+(e.clientX-r.left)/r.width/2,y:(e.clientY-r.top)/r.height},{time:0});document.querySelector('#mark').style.transform='translateX('+(e.clientX-4.5)+'px)'})})`);
        const frames = await t.film('lens-drag', () => t.drag([100, 100], [360, 200], 700), { of: seen, tail: 200 });
        /** The middle, from left to right, of the columns in which enough pixels pass. */
        const middle = (f, from, to, test) => {
            const found = [];
            for (let x = 0; x < f.w; x += 1) { let n = 0; for (let y = from * f.scale; y < to * f.scale; y += 1) n += test(f.at(x, y), empty.at(x, y)); if (n > 3) found.push(x); }
            return found.length ? (found[0] + found.at(-1)) / 2 / f.scale : null;
        };
        const off = frames.map(f => [middle(f, 276, 288, ([r, g, b]) => b > 200 && r < 60 && g < 60), middle(f, 0, 240, (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i]))) > 40)])
            .filter(([mark, lens]) => mark !== null && lens !== null).map(([mark, lens]) => mark - lens).slice(1); // the pointer has come from afar
        const step = 260 / 700 * 1000 / 60; // px in a frame
        if (off.length < (t.kind === 'chrome' ? 20 : 2)) t.fail(`${off.length} frames to compare`);
        if (Math.abs(off.at(-1)) > 2) t.fail(`at the end the glass is ${off.at(-1)} px beside the mark`);
        const late = off.filter(v => Math.abs(v) > 1.5 * step + 2).length;
        if (late > off.length / 10) t.fail(`${late} of ${off.length} frames more than a frame apart: ${off.map(v => v.toFixed(1))}`);
        await t.rests(600);
    },
});
