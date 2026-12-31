// The lens in a browser: node tests/ui/lens.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const LINES = Array.from({ length: 20 }, (_, i) => `<path d="M${i * 20} 0V240M0 ${i * 20}H400" stroke="#fc3" stroke-width="3"/>`).join('');
const PLAIN = `<rect width="400" height="240" fill="#246"/>${LINES}`;
const figure = (attrs = '', inside = '') => `<figure data-ui="lens" ${attrs}><svg viewBox="0 0 400 240" role="img" aria-label="Lines">${PLAIN}</svg>${inside}</figure>`;
/** Where the grip lies in the picture: the middle and the width, in px. */
const PLACE = "(()=>{const a=document.querySelector('.wing-own>i').getBoundingClientRect(),b=document.querySelector('figure').getBoundingClientRect(),m=new DOMMatrix();return [a.left+a.width/2-b.left,a.top+a.height/2-b.top,a.width]})()";
/** A picture of 400 x 240 with its glass, and what it looks like without. */
async function begin(t, attrs = '', after = '', inside = '', more = {}) {
    await t.open(`<figure>${figure().match(/<svg.*<\/svg>/)[0]}</figure>`, { ui: false, css: 'figure{margin:0;width:400px}', ...more });
    const empty = await t.shot('', { of: 'figure', spare: 0 });
    await t.open(`${figure(attrs, inside)}${after}`, { css: 'figure{width:400px}', ...more });
    await t.ready(); await t.sleep(900);
    return empty;
}
/** The middle, the width and the left edge of what differs from the picture without the glass, in px. The shadow is too faint to count. */
async function where(t, empty, left = 24) {
    const now = await t.shot('', { of: [left, 24, 400, 240] });
    let [x0, y0, x1, y1] = [1e9, 1e9, -1, -1];
    for (let y = 0; y < now.h; y += 1) for (let x = 0; x < now.w; x += 1) if (Math.max(...now.at(x, y).map((v, i) => Math.abs(v - empty.at(x, y)[i]))) > 60) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return [(x0 + x1 + 1) / 2, (y0 + y1 + 1) / 2, x1 - x0, x0].map(v => v / now.scale);
}
const PHOTO = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240">${PLAIN}</svg>`)}`;
const photo = (more = '', inside = '') => `<figure data-ui="lens"><img src="${PHOTO}" width="400" height="240" alt="Lines" ${more}>${inside}</figure>`;
tests({
    async 'the picture stays as the author wrote it: one group at its end, and it goes with the element'(t) {
        await t.open(`${figure()}<p>x</p>`); await t.ready(); await t.sleep(900);
        const [box, last, group] = // the picture, the canvas of the engine, ours
             await t.run("[[...document.querySelector('figure').children].map(e=>e.className.baseVal??e.className),document.querySelector('figure>svg').lastElementChild.matches('g.wing-own[aria-hidden=true]'),document.querySelectorAll('figure>svg>.wing-own').length]");
        if (box.length !== 3 || box[2] !== 'wing-own' || !last || group !== 1) t.fail(`in the box: ${box}, groups: ${group}`);
        await t.run("(window.box=document.querySelector('figure'),box.remove(),1)");
        await t.until('the picture as the author wrote it', "!box.querySelector('.wing-own')");
    },
    async 'several on one page'(t) {
        await t.open(`<div style="width:300px">${figure().repeat(3)}</div>`); await t.ready();
        if (await t.run("document.querySelectorAll('figure>svg>.wing-own').length") !== 3) t.fail('not all of them have a glass');
    },
    async 'the engine comes only when the box comes near the screen, and the picture is there before it'(t) {
        const photo = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240">${PLAIN}</svg>`)}`;
        for (const box of [figure(), figure().replace('<svg ', '<svg data-motion '), `<figure data-ui="lens"><img src="${photo}" width="400" height="240" alt="Lines"></figure>`]) {
            await t.open(`<div style="height:2000px"></div>${box}`, { css: 'figure{width:400px}' });
            await t.sleep(1200);
            if (await t.loaded()) t.fail(`the engine was asked for, and the box lies ${await t.run("document.querySelector('figure').getBoundingClientRect().top-innerHeight")} px under the window`);
            await t.run("(scrollTo(0,1e6),1)");
            const yellow = (await t.shot('', { of: 'figure' })).count((r, g, b) => r > 200 && g > 160 && b < 90);
            if (yellow < 1000) t.fail('the picture is missing while the engine is on its way');
            await t.ready();
            if (!await t.loaded()) t.fail('a scene without the engine');
            await t.sleep(900);
            if (await t.run("document.querySelectorAll('figure .wing-own circle, figure canvas').length") !== 2) t.fail('no glass, or more than one');
        }
    },
    async 'without the engine: the plain picture and one warning'(t) {
        await t.open(`<svg viewBox="0 0 400 240" style="width:400px;display:block">${PLAIN}</svg>`, { ui: false });
        const plain = await t.shot('', { of: [24, 24, 400, 240] });
        await t.open(figure(), { engine: false, wait: false, css: 'figure{width:400px}' }); await t.sleep(800);
        const lines = t.logs().filter(line => line.startsWith('wingbeat ui:'));
        if (lines.length !== 1) t.fail(`the console: ${lines}`);
        const off = (await t.shot('', { of: [24, 24, 400, 240] })).differs(plain);
        if (off) t.fail(`${off} pixels differ from the plain picture`);
    },
    async 'a drag: under the pointer, softly held back at the frame, at rest without a single frame'(t) {
        const empty = await begin(t);
        const [x, y] = await where(t, empty);
        if (Math.hypot(x - 200, y - 120) > 2) t.fail(`it lies at ${x} ${y}`);
        const small = (await where(t, empty))[2];
        await t.drag([224 + 20, 144 + 10], [324 + 20, 104 + 10], 300, { hold: true }); await t.sleep(300); // held beside its middle
        const held = await where(t, empty);
        if (Math.hypot(held[0] - 300, held[1] - 80) > 2) t.fail(`with the pointer it lies at ${held}`);
        if (held[2] < small * 1.02) t.fail(`it does not rise in the hand: ${small} and ${held[2]} px wide`);
        for (let i = 0; i < 20; i += 1) { await t.move([344 + i * 10, 114]); await t.sleep(16); }
        await t.sleep(250);
        const beyond = await where(t, empty);
        await t.lift([534, 114]); await t.sleep(600);
        const back = await where(t, empty);
        const [grip] = await t.run(PLACE);
        if (beyond[3] < back[3] + 8 || beyond[3] > back[3] + 60) t.fail(`beyond the frame it begins at ${beyond[3]}, at rest at ${back[3]}`);
        if (Math.abs(grip - back[0]) > 1.5 || back[0] > 400 - 48) t.fail(`at rest it lies at ${back[0]}, the grip at ${grip}`);
        await t.rests(500);
    },
    async 'data-follow: it follows a mouse, and goes back when the mouse leaves'(t) {
        const empty = await begin(t, 'data-follow');
        await t.move([124, 84]); await t.sleep(100); await t.move([126, 86]); await t.sleep(600);
        const [x, y] = await where(t, empty);
        if (Math.hypot(x - 102, y - 62) > 2) t.fail(`with the mouse at 102 62 it lies at ${x} ${y}`);
        await t.move([600, 500]); await t.sleep(1000);
        const [hx, hy] = await where(t, empty);
        if (Math.hypot(hx - 200, hy - 120) > 2) t.fail(`it did not go home: ${hx} ${hy}`);
        await t.rests(500);
    },
    async 'a finger on the glass moves the glass, beside it the page'(t) {
        if (t.kind === 'webkit') return; // no finger there
        await begin(t, '', '<div style="height:3000px"></div>');
        if (t.kind !== 'firefox') { // whose finger from the outside never scrolls
            await t.drag([100, 200], [100, 90], 250, { finger: true }); await t.sleep(400);
            const scrolled = await t.run('scrollY');
            if (scrolled < 60) t.fail(`beside the glass the page scrolled by ${scrolled}`);
            await t.run('(scrollTo(0,0),1)'); await t.sleep(200);
        }
        await t.drag([224, 144], [224, 84], 250, { finger: true }); await t.sleep(500);
        const [, y] = await t.run(PLACE);
        if (await t.run('scrollY') || y > 70) t.fail(`with the glass: the page by ${await t.run('scrollY')}, the glass at ${y}`);
    },
    async 'two ranges say the same: keys, drag, one change, right to left'(t) {
        for (const dir of ['ltr', 'rtl']) {
            const ranges = '<input type="range" id="x" value="20" aria-label="Across"><input type="range" id="y" value="50" aria-label="Down">';
            const empty = await begin(t, '', '', ranges, { dir });
            await t.run("(window.events=[],addEventListener('input',e=>events.push('i'+e.target.id)),addEventListener('change',e=>events.push('c'+e.target.id)),document.querySelector('#x').focus(),1)");
            const left = dir === 'ltr' ? 24 : 800 - 24 - 400;
            const before = (await where(t, empty, left))[0];
            for (let i = 0; i < 5; i += 1) await t.key('ArrowRight');
            await t.sleep(500);
            const after = (await where(t, empty, left))[0];
            const way = t.kind === 'webkit' && dir === 'rtl' ? -1 : 1; // there the right arrow makes every range larger
            if (Math.abs(after - before - way * 5 * 3.1) > 3) t.fail(`${dir}: five steps to the right moved it from ${before} to ${after}`);
            await t.run('(events.length=0,1)');
            const grip = await t.at('.wing-own>i');
            await t.drag(grip, [grip[0] + 60, grip[1] + 30], 200); await t.sleep(400);
            const [x, y, heard, active] = await t.run("[+document.querySelector('#x').value,+document.querySelector('#y').value,events.join(' '),document.activeElement.id]");
            const [px, py] = await t.run(PLACE);
            const parts = [(px - 52.8) / 294.4, (py - 52.8) / 134.4].map(v => 100 * v); // the field for the middle of a glass of 96 px
            if (Math.abs((dir === 'ltr' ? x : 100 - x) - parts[0]) > 1 || Math.abs(y - parts[1]) > 1) t.fail(`${dir}: the ranges say ${x} ${y}, the glass lies at ${parts}`);
            if ((heard.match(/cx/g) ?? []).length !== 1 || !/ix/.test(heard) || active !== 'x') t.fail(`${dir}: events ${heard}, focus on ${active}`);
        }
    },
    async 'in CSS columns the glass lies on its photo, and the photo is not cut in two'(t) {
        const text = '<p>One line of text to fill the first column.</p>'.repeat(3);
        for (const box of [photo(), photo('', '<figcaption>A caption</figcaption>'), figure()]) for (const dir of ['ltr', 'rtl']) {
            await t.open(`<div style="columns:2;column-gap:20px;width:700px">${text}<p>x</p>${box}${text}</div>`, { dir, css: 'figure{inline-size:300px}p{margin:0 0 12px}' });
            await t.ready(); await t.sleep(700);
            const [photo_, own, canvas, parts] = await t.run("(()=>{const box=el=>{const r=el.getBoundingClientRect();return [r.left,r.top,r.width,r.height]},p=document.querySelector('figure>img,figure>svg');return [box(p),box(document.querySelector('figure>.wing-own')),box(document.querySelector('figure canvas')),p.getClientRects().length+document.querySelector('figure').getClientRects().length]})()");
            for (const [what, r] of Object.entries({ ours: own, 'the canvas': canvas })) if (r.some((v, i) => Math.abs(v - photo_[i]) > 1)) t.fail(`${dir}: the photo lies at ${photo_}, ${what} at ${r}`);
            if (parts > 2) t.fail(`${dir}: the photo or its box is cut into ${parts} pieces`);
        }
    },
    async 'a photo: ours lies exactly over the <img>, cut and rounded like it'(t) {
        const photo = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500" viewBox="0 0 400 240">${PLAIN}</svg>`)}`;
        const img = `<img src="${photo}" alt="Lines" style="width:400px;height:240px;object-fit:cover;border-radius:30px">`;
        await t.open(`<figure>${img}</figure>`, { ui: false, css: 'figure{margin:0;width:400px}' });
        const plain = await t.shot('', { of: [24, 24, 400, 240] });
        for (const inside of [img, `<picture><source media="(min-width: 9000px)" srcset="/none.png">${img}</picture><figcaption>In a &lt;picture&gt;</figcaption>`]) {
            await t.open(`<figure data-ui="lens">${inside}</figure>`, { css: 'figure{width:400px}' });
            await t.ready(); await t.sleep(1000);
            const now = await t.shot('lens-photo', { of: [24, 24, 400, 240] });
            let off = 0;
            for (let y = 0; y < 240; y += 1) for (let x = 0; x < 400; x += 1) if (Math.hypot(x - 200, y - 130) > 80) off += Math.max(...now.at(x, y).map((v, i) => Math.abs(v - plain.at(x, y)[i]))) > 60;
            if (off > 120) t.fail(`${off} pixels beside the glass differ from the <img> (${inside.slice(1, 8)})`);
        }
        if (await t.run("document.querySelector('figure').firstElementChild.localName") !== 'picture') t.fail('the picture of the author has moved');
    },
    async 'a photo that gets another file: ours changes with it, and a file that is missing leaves the plain page'(t) {
        const plain = colour => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240"><rect width="400" height="240" fill="${colour}"/></svg>`)}`;
        const img = src => `<figure data-ui="lens"><img src="${src}" alt="A colour" style="display:block;width:400px;height:240px"></figure>`;
        const SCENES = "[document.querySelectorAll('canvas').length,document.querySelectorAll('.wing-own svg').length]";
        await t.open(img(plain('teal'))); await t.ready(); await t.sleep(900);
        await t.run(`(document.querySelector('img').src=${JSON.stringify(plain('orange'))},1)`);
        await t.sleep(300); await t.ready(); await t.sleep(900);
        const seen = await t.shot('', { of: 'img', spare: 0 });
        if (`${seen.at(10, 10)}` !== '255,165,0' || `${seen.at(200, 120)}` !== '255,165,0') t.fail(`still the old file: ${seen.at(10, 10)}`);
        if (!seen.count((r, g, b) => Math.hypot(r - 255, g - 165, b) > 20)) t.fail('there is no glass on the new one');
        if (`${await t.run(SCENES)}` !== '1,1') t.fail(`canvases and pictures of ours: ${await t.run(SCENES)}`);
        await t.open(img('/none.png')); await t.sleep(900);
        if (`${await t.run(SCENES)}` !== '0,0') t.fail('a scene without a picture');
        if (t.logs().filter(line => line.startsWith('wingbeat ui:')).length !== 1) t.fail('not one warning in the console');
        t.b.logs.length = 0;
    },
    async 'reduced motion: at once in its place'(t) {
        if (t.kind === 'firefox') return; // no media() there
        await t.media({ calm: true });
        const empty = await begin(t, 'data-follow');
        await t.move([124, 84]); await t.sleep(60); await t.move([126, 86]); await t.sleep(120);
        const [x, y] = await where(t, empty);
        await t.media({});
        if (Math.hypot(x - 102, y - 62) > 2) t.fail(`it is still on its way: ${x} ${y}`);
    },
    async 'a hidden picture gets its glass when it is shown, and one that changes its size keeps it inside'(t) {
        await t.open(`<div id="tab" style="display:none">${figure('data-at="1 1"')}</div>`); await t.sleep(300);
        await t.run("(document.querySelector('#tab').style.display='',1)"); await t.ready(); await t.sleep(900);
        await t.run("(document.querySelector('figure').style.width='300px',1)"); await t.sleep(500);
        const [x, y, w] = await t.run(PLACE);
        if (Math.abs(x + w * .55 - 300) > 1.5 || Math.abs(y + w * .55 - 180) > 1.5) t.fail(`the glass lies at ${x} ${y}, ${w} px wide, in a picture of 300 x 180`);
        const [seen] = [await t.shot('lens-shown', { of: 'figure' })];
        if (seen.count((r, g, b) => r > 200 && g > 160 && b < 90) < 1000) t.fail('the picture is not there');
    },
    async 'data-move="lens" without the element: two numbers carry the glass, and it keeps up with a mark of HTML moved by the same event'(t) {
        const glass = '<g data-move="keys" data-lead="x" data-keys="0 x:-400; 100 x:400"><g data-move="keys" data-lead="y" data-keys="0 y:-120; 100 y:120"><circle data-move="lens" cx="200" cy="120" r="45" fill="none"/></g></g>';
        await t.open(`<svg data-motion viewBox="0 0 400 240" style="display:block;width:400px">${PLAIN}${glass}</svg><i id="mark"></i><script type="module" src="/wingbeat/ui/lens.js"></script>`, { css: '#mark{position:fixed;left:0;top:300px;width:9px;height:12px;background:#00f}' });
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
        if (off.length < (t.kind === 'chrome' ? 10 : 2)) t.fail(`${off.length} frames to compare`);
        if (Math.abs(off.at(-1)) > 2) t.fail(`at the end the glass is ${off.at(-1)} px beside the mark`);
        const late = off.filter(v => Math.abs(v) > 1.5 * step + 2).length;
        if (late > off.length / 10) t.fail(`${late} of ${off.length} frames more than a frame apart: ${off.map(v => v.toFixed(1))}`);
        await t.rests(600);
    },
});
