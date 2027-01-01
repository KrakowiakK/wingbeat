/*
 * What the tests of the elements share: a browser, a page with an element, a hand, a film as a contact sheet, pixels read back, frames counted.
 *
 *   import { tests } from './kit.mjs';
 *   tests({
 *       async 'the arc goes to the value'(t) {
 *           await t.open('<div data-ui="dial"><input type="range" value="20"></div>');
 *           const frames = await t.film('arc', () => t.drag(t.at('input', .2), t.at('input', .8), 500), { of: 'svg', zoom: 2 });
 *           if (frames.length < 9) t.fail(`${frames.length} frames`);
 *       },
 *   });
 *
 *   node tests/ui/dial.test.mjs [chrome|chrome-gpu|firefox|webkit] [part of a name]      chrome when nothing is given
 *   SHOTS=directory node tests/ui/dial.test.mjs …                                        saves the films and the shots there
 *   DPR=2 node tests/ui/dial.test.mjs …                                                  the whole file on a screen of density 2, a real one
 *
 * Nobody has to build anything first: /wingbeat/ and /dist/ are built from src in memory when the test starts, and dist on the disk stays as it is.
 * After every test the console has to be empty of warnings of ours and of exceptions; a test that expects them takes them out with t.logs().
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { files } from '../../tools/build.mjs';
import { serve } from '../../tools/serve.mjs';
import { available, open, sleep } from '../browsers.mjs';
import { decode, encode, sheet } from '../png.mjs';

export { sleep };
const DIST = new URL('../../dist/', import.meta.url).href;
const built = new Map([...files].filter(([url]) => url.href.startsWith(DIST)).map(([url, text]) => [url.href.slice(DIST.length), text]));
const TYPES = { js: 'text/javascript', css: 'text/css', ts: 'text/plain' };
const BORN = 'the kit: a new page';
/** Notes down what the status region says, one announcement after another. */
const EARS = `console.log('${BORN}');` + "window.said=[];new MutationObserver(()=>{const now=document.querySelector('[role=status]')?.textContent??'';if(now&&now!==window.heard)said.push(now);window.heard=now}).observe(document,{childList:true,subtree:true,characterData:true})";
const CORE = "performance.getEntriesByType('resource').some(e=>/\\/motion\\.js/.test(e.name))"; // whether the engine has been asked for
/** The engine that the page itself uses: its own pages take it from /dist/, the pages of a test from /wingbeat/. The other address would be a second copy, with no scenes of the page and a frame of its own. */
const OWN = "import(performance.getEntriesByType('resource').map(e=>e.name).find(n=>/\\/motion\\.js/.test(n)).replace('motion.js','wingbeat.js'))";
const text = v => JSON.stringify(v);

/** One browser with one page. size: { width, height, dpr, real }, see open() in browsers.mjs. */
async function hand(kind, root, pages, traffic, size) {
    const begin = async (more) => { const made = await open(kind, { ...size, ...more }); await made.before(EARS); return made; };
    let b = await begin();
    let count = 0;
    const t = {
        kind, size, sleep,
        get b() { return b; },
        fail: (why) => { throw new Error(why); },
        /** Runs code in the page and gives what comes of it, also out of a promise. */
        run: code => b.run(code),
        /** Waits until something is true in the page, or until a function gives something. */
        async until(what, test, ms = 8000) {
            for (const end = Date.now() + ms; ;) {
                const got = await (typeof test === 'function' ? test() : b.run(test));
                if (got) return got;
                if (Date.now() > end) t.fail(`waited ${ms / 1000} s for: ${what}`);
                await sleep(30);
            }
        },
        /** Our warnings and the exceptions so far; reading takes them out. */
        logs: () => { const out = b.logs.filter(line => /EXCEPTION|wingbeat/.test(line)); b.logs.length = 0; return out; },

        /**
         * A page with ui.css, ui.js and the given HTML, with every element made (unless wait is false).
         *   css, head: more styles, more for <head>; dir, lang; dark: the page is dark; ground: its colour
         *   engine: false = the file of the engine is missing, a number = it comes that many ms later
         *   away: these files of dist are missing, for example ['ui/dial.js'], until t.back()
         *   ui: false = without ui.js, as without JavaScript
         *   from: the folder on the server where the copy of dist lies, any path that ends with /wingbeat/ or /dist/
         *   sheet: false = without ui.css; the page brings the styles it wants in css
         */
        async open(body, { css = '', head = '', dir = 'ltr', lang = 'en', dark = false, ground = dark ? '#0f1518' : '#fff', engine = true, away = [], ui = true, from = '/wingbeat/', sheet = true, wait = true } = {}) {
            count += 1;
            Object.assign(traffic, { engine, away });
            pages.set(`/test${count}.html`, `<!doctype html><html lang="${lang}" dir="${dir}"><meta charset="utf-8"><title>test</title>
${sheet ? `<link rel="stylesheet" href="${from}ui/ui.css">` : ''}<style>:root{color-scheme:${dark ? 'dark' : 'light'}}body{margin:24px;background:${ground};color:var(--ui-ink);font:16px/1.5 system-ui,sans-serif}${css}</style>${head}
<body>${body}${ui ? `<script type="module" src="${from}ui/ui.js"></script>` : ''}`);
            await t.go(`/test${count}.html`, { wait: ui && wait });
        },
        /** The files that were away are there from now on. */
        back() { Object.assign(traffic, { engine: true, away: [] }); },
        /** A page of the repository, for example /examples/ui/dial.html. */
        async go(path, { wait = true } = {}) {
            const was = b.logs.length;
            await b.go(root + path.slice(1));
            // What the old page still had on the way breaks off, and it may complain about that: those lines are not a fault of anybody.
            const born = b.logs.indexOf(BORN, was);
            if (born >= 0) b.logs.splice(was, born + 1 - was);
            if (wait) await t.until('the elements', "[...document.querySelectorAll('[data-ui]')].every(e=>e.classList.contains('is-ui'))");
        },
        /** Waits until every scene of the engine on the page (or of the selector) shows its first frame. */
        ready: (of = 'body') => t.until(`a scene in ${of}`, `(()=>{const all=[...document.querySelectorAll(${text(`svg[data-motion]:is(${of}, :is(${of}) *)`)})];return all.length>0&&all.every(s=>s.classList.contains('is-motion'))})()`),

        // ---------- the hand: real input of the browser; a finger only in Chrome and Firefox ----------
        /** A point of an element, in parts of its width and height: t.at('input', .2) lies at a fifth from the left. Give it to the others as it is. */
        at: (of, x = .5, y = .5) => b.run(`(()=>{const r=document.querySelector(${text(of)}).getBoundingClientRect();return [r.left+r.width*${x},r.top+r.height*${y}]})()`),
        async move(to, finger) { await b.pointer('move', ...await to, finger); },
        async press(to, finger) { const p = await to; if (!finger) await b.pointer('move', ...p); await b.pointer('down', ...p, finger); },
        async lift(to, finger) { await b.pointer('up', ...await to, finger); },
        /** A click with the mouse, or a tap with { finger: true }, which no hover comes before. */
        async click(to, { finger = false } = {}) { const p = await (typeof to === 'string' ? t.at(to) : to); await t.press(p, finger); await t.lift(p, finger); },
        /** Press, an even way in ms, about 60 moves a second, and lift (unless hold). */
        async drag(from, to, ms = 500, { finger = false, hold = false } = {}) {
            const [a, z] = [await from, await to];
            await t.press(a, finger);
            for (const began = performance.now(); ;) {
                const part = Math.min(1, (performance.now() - began) / ms);
                await b.pointer('move', a[0] + (z[0] - a[0]) * part, a[1] + (z[1] - a[1]) * part, finger);
                if (part === 1) break;
                await sleep(12);
            }
            if (!hold) await t.lift(z, finger);
        },
        /**
         * A key by its name: 'Tab', 'Enter', ' ', 'ArrowRight', 'Home'… Firefox without a window has no focus of the system: arrows and letters work
         * there, but Space and Enter press no button and no focus ring shows. Test those two in Chrome and WebKit.
         */
        key: name => b.key(name),
        /** What the system says: { dark, forced, calm }; every call sets all three. Not in Firefox. */
        media: what => (b.media ?? t.fail('no media() in Firefox'))(what),

        /**
         * Work in a browser started on a screen of this density, where boxes lie on whole pixels of the screen, as for a visitor. With t.b.view(), or
         * in WebKit, a density is only imitated and they lie on whole CSS px. Its page is gone afterwards.
         */
        async dense(dpr, work) {
            await b.close();
            b = await begin({ dpr, real: true });
            await work();
            await b.close();
            b = await begin();
        },

        // ---------- pictures ----------
        /** The part of the page to be cut out: an element with spare px around it, or [x, y, width, height] in CSS px, or nothing = the window. */
        async frame(of, spare = 6) {
            const wide = await b.run('innerWidth');
            const box = Array.isArray(of) ? of : of ? await b.run(`(()=>{const r=document.querySelector(${text(of)}).getBoundingClientRect();return [r.left-${spare},r.top-${spare},r.width+${2 * spare},r.height+${2 * spare}]})()`) : null;
            return data => cut(decode(data), box, wide);
        },
        /** One picture. name: saves it too. */
        async shot(name = '', { of, spare, zoom = 1 } = {}) {
            const picture = (await t.frame(of, spare))(await b.shot());
            keep(kind, name, [picture], zoom);
            return picture;
        },
        /**
         * Everything the screen showed while work was running and for tail ms after it, cut to one element: pictures with their time in ms from the
         * beginning (ms). In Chrome every frame, elsewhere a screenshot now and then. The sheet holds at most `most` of them, evenly chosen.
         */
        async film(name, work, { of, spare, zoom = 1, tail = 400, most = 60 } = {}) {
            const frame = await t.frame(of, spare);
            let began = 0;
            const data = await b.film(async () => { began = Date.now(); await work(); await sleep(tail); });
            const all = data.map((d, i) => Object.assign(frame(d), { ms: data.times[i] - began }));
            keep(kind, name, all.length > most ? Array.from({ length: most }, (_, i) => all[Math.round(i * (all.length - 1) / (most - 1))]) : all, zoom);
            return all;
        },

        // ---------- the engine and the costs ----------
        /** Whether the page has asked for the engine at all. */
        loaded: () => b.run(CORE),
        /** What the engine has painted so far, in frames. Does not download it by asking. */
        painted: () => b.run(`(async()=>${CORE}?(await (await ${OWN}).stats()).drawn:0)()`),
        /** Runs code with the functions of that engine: t.engine('pause(true)'). It has to be there already, see loaded(). */
        engine: code => b.run(`${OWN}.then(engine=>engine.${code})`),
        /** Fails when anything is painted within ms, after a moment to calm down. */
        async rests(ms = 1000, before = 500) {
            await sleep(before);
            const from = await t.painted();
            await sleep(ms);
            const more = await t.painted() - from;
            if (more) t.fail(`${more} frames painted at rest within ${ms} ms`);
        },
        scenes: () => b.run("({canvases:document.querySelectorAll('canvas').length,scenes:document.querySelectorAll('svg.is-motion').length})"),
        /** Memory of the largest process with a page, in MB, as the system counts it (on a Mac the footprint, elsewhere the resident set). Chrome only. */
        memory() {
            const all = execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,command=']).toString().split('\n').map(line => line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/)).filter(m => m && Number(m[2]) === b.pid && m[4].includes('--type=renderer'));
            const size = ([, pid, , rss]) => {
                if (process.platform !== 'darwin') return rss / 1024;
                const [, n, unit] = execFileSync('footprint', [pid]).toString().match(/Footprint: ([\d.]+) (\w+)/);
                return n * { bytes: 1 / 1048576, KB: 1 / 1024, MB: 1, GB: 1024 }[unit];
            };
            return Math.round(Math.max(...all.map(size)) * 10) / 10;
        },
        /** Everything the status region has said so far. */
        said: () => b.run('said'),
        close: () => b.close(),
    };
    return t;
}

/** A picture: w, h in device pixels, scale of them to a CSS px; at(x, y) = [r, g, b]; count(test) = how many pixels pass; differs(other, by) = how many lie further apart. */
function cut({ w, h, px }, box, wide) {
    const scale = w / wide;
    const [x0, y0, x1, y1] = box ? [box[0], box[1], box[0] + box[2], box[1] + box[3]].map((v, i) => Math.max(0, Math.min(i % 2 ? h : w, Math.round(v * scale)))) : [0, 0, w, h];
    const [cw, ch] = [x1 - x0, y1 - y0];
    const out = new Uint8Array(cw * ch * 3);
    for (let y = 0; y < ch; y += 1) out.set(px.subarray(((y0 + y) * w + x0) * 3, ((y0 + y) * w + x1) * 3), y * cw * 3);
    return {
        w: cw, h: ch, px: out, scale,
        at: (x, y) => [...out.subarray((y * cw + x) * 3, (y * cw + x) * 3 + 3)],
        count(test) { let n = 0; for (let i = 0; i < out.length; i += 3) n += test(out[i], out[i + 1], out[i + 2]) ? 1 : 0; return n; },
        differs(other, by = 24) { let n = 0; for (let i = 0; i < out.length; i += 3) n += Math.max(Math.abs(out[i] - other.px[i]), Math.abs(out[i + 1] - other.px[i + 1]), Math.abs(out[i + 2] - other.px[i + 2])) > by; return n; },
    };
}
function keep(kind, name, pictures, zoom) {
    if (!process.env.SHOTS || !name || !pictures.length) return;
    mkdirSync(process.env.SHOTS, { recursive: true });
    const path = `${process.env.SHOTS}/${kind}-${name}.png`;
    writeFileSync(path, encode(sheet(pictures, { zoom })));
    console.log(`  ${path}: ${pictures.length}`);
}

/** Runs the tests of a file, all in one browser one after another. size: the window, { width, height, dpr, real }; a test on a dense screen: t.dense(). */
export async function tests(list, { width = 800, height = 600, dpr = Number(process.env.DPR ?? 1), real = dpr !== 1 } = {}) {
    const [, , kind = 'chrome', part = ''] = process.argv;
    if (!available().includes(kind)) { console.log(`✗ ${kind}: not found on this computer, see CONTRIBUTING.md`); process.exit(1); }
    const pages = new Map();
    const traffic = { engine: true, away: [] };
    const { server, root } = await serve(0, async (path) => {
        if (pages.has(path)) return { body: pages.get(path) };
        const name = path.match(/\/(?:wingbeat|dist)\/(.*)$/)?.[1];
        if (traffic.away.includes(name)) return { path: '/none' };
        if (name === 'wingbeat.js' && traffic.engine !== true) { if (traffic.engine === false) return { path: '/none' }; await sleep(traffic.engine); }
        return built.has(name) ? { body: built.get(name), headers: { 'content-type': TYPES[name.split('.').pop()] } } : null;
    });
    const begin = () => hand(kind, root, pages, traffic, { width, height, dpr, real });
    let t = await begin();
    let failed = 0;
    for (const [name, run] of Object.entries(list).filter(([n]) => n.includes(part))) {
        const began = Date.now();
        try {
            await run(t);
            const lines = t.logs();
            if (lines.length) t.fail(`the console says: ${lines.join(' | ')}`);
            console.log(`✓ ${kind}: ${name} (${((Date.now() - began) / 1000).toFixed(1)} s)`);
        } catch (e) {
            failed += 1;
            console.log(`✗ ${kind}: ${name}\n    ${e.message.slice(0, 600)}`);
            await t.close(); t = await begin();
        }
    }
    await t.close();
    server.close();
    process.exit(failed ? 1 : 0);
}
