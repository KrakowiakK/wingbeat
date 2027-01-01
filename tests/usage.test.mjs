// The way people use the library, in real browsers: every example, every snippet from the README and the docs, loading from different places.
// node tests/usage.test.mjs [chrome|chrome-gpu|firefox|webkit] [part of a test name]; SHOTS=directory saves a picture of every example
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { serve } from '../tools/serve.mjs';
import { available, open, sleep } from './browsers.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const DOCS = ['README.md', 'README.pl.md', 'docs/guide.md', 'docs/internals.md'];
/** Blocks of code from the documentation: { file, line, kind, code }. */
const snippetsOf = file => [...read(file).matchAll(/^```(\w*)\n([^]*?)^```$/gm)].map(m => ({ file, line: read(file).slice(0, m.index).split('\n').length, kind: m[1], code: m[2] }));
const snippets = DOCS.flatMap(snippetsOf);
const HEAD = '<link rel="stylesheet" href="/wingbeat/motion.css"><script type="module" src="/wingbeat/wingbeat.js"></script>';
const PICTURE = '<svg data-motion viewBox="0 0 400 300" style="width:400px;display:block"><rect width="400" height="300" fill="#0c1530"/><g data-move="float"><circle cx="200" cy="150" r="40" fill="#fc3"/></g><rect data-move="water" y="220" width="400" height="80" fill="#0a1a30"/></svg>';
const html = (body, head = HEAD) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title>${head}<body>${body}`;

const pages = new Map(); // path -> { body, headers }
const guarded = { 'content-security-policy': '' }; // the headers of the engine's files under /guarded/: a worker obeys the policy of its own file
let used = 0; // how many addresses fresh() has given
const asked = []; // the files asked for under the last of them
const held = new Map(); // path -> a promise that its answer waits for
const { server, root } = await serve(0, async (path) => {
    const [, where, file] = path.match(/^\/(deep\/site\/v1|deep\/libs\/v1|guarded|fresh\d+)\/wingbeat(\/.*)/) ?? [];
    if (where === `fresh${used}`) asked.push(file.slice(1));
    await held.get(path);
    return pages.get(path) ?? (file ? { path: `/dist${file}`, headers: where === 'guarded' ? guarded : {} } : null);
});
const { server: stranger, root: cdn } = await serve(0, () => null, { 'access-control-allow-origin': '*' }); // another port is another origin
const fail = (text) => { throw new Error(text); };
/** An address of the engine that no page has used yet: WebKit takes files announced with modulepreload from its memory, even with no-store. */
const fresh = () => { asked.length = 0; return `/fresh${used += 1}/wingbeat/`; };
const page = (path, body, headers = {}) => { pages.set(path, { body, headers }); return root + path.slice(1); };
const until = async (what, test, ms = 15000) => { for (const end = Date.now() + ms; ;) { const got = await test(); if (got) return got; if (Date.now() > end) fail(`waited ${ms / 1000} s for: ${what}`); await sleep(60); } };
const said = async (b, from) => [...b.logs.slice(from).filter(line => /EXCEPTION|wingbeat( ui)?:/.test(line)), ...await b.run('window.blocked')];
/** Every page also writes down what its Content-Security-Policy has blocked. */
const start = async (kind) => { const b = await open(kind); await b.before("window.blocked=[];addEventListener('securitypolicyviolation',e=>blocked.push(`blocked: ${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`))"); return b; };

/** Opens a page, brings every picture on screen and waits for the engine to take it over. Gives what stats() says. */
async function check(b, address, { api = '/wingbeat/wingbeat.js', quiet = true, each = null } = {}) {
    const from = b.logs.length;
    await b.go(address);
    const count = await b.run("document.querySelectorAll('svg[data-motion]').length");
    if (!count) fail('no picture on the page');
    for (let i = 0; i < count; i += 1) {
        const at = `document.querySelectorAll('svg[data-motion]')[${i}]`;
        await b.run(`(${at}.scrollIntoView({block:'center',behavior:'instant'}),1)`);
        await until(`picture ${i + 1} of ${count} (${await b.run(`${at}.getAttribute('aria-label')||${at}.querySelector('[data-move]').dataset.move`)})`, () => b.run(`${at}.classList.contains('is-motion')`));
        const layer = await b.run(`(()=>{const s=${at},r=s.getBoundingClientRect(),l=s.nextElementSibling;if(!l?.classList.contains('motion-layer'))return 'no layer after the picture';const c=getComputedStyle(l);return getComputedStyle(s).opacity==='0'&&c.position==='absolute'&&r.width>9&&r.height>9?'':'the styles are missing: '+[getComputedStyle(s).opacity,c.position,r.width,r.height]})()`);
        if (layer) fail(layer);
        await each?.(i);
    }
    const lines = await said(b, from);
    if (quiet && lines.length) fail(`the console says: ${lines.join(' | ')}`);
    return b.run(`import('${api}').then(m=>m.stats())`);
}
/** Does a picture really change on screen? */
const moves = async (b, api = '/wingbeat/wingbeat.js') => {
    const drawn = () => b.run(`import('${api}').then(m=>m.stats()).then(s=>s.drawn)`);
    const from = await drawn();
    await until('frames of motion', async () => await drawn() > from + 5);
};
const threaded = (b, stats) => { if (!stats.worker) fail('painted without a worker'); };

const TESTS = {};
for (const file of readdirSync(new URL('../examples/', import.meta.url)).filter(f => f.endsWith('.html') && f !== 'index.html')) TESTS[`example ${file}`] = async (b) => {
    const stats = await check(b, `${root}examples/${file}`, {
        api: '/dist/wingbeat.js',
        each: async (i) => { if (process.env.SHOTS) { await sleep(2600); writeFileSync(`${process.env.SHOTS}/${b.kind}-${file.replace('.html', '')}-${i}.png`, Buffer.from(await b.shot(), 'base64')); } },
    });
    if (file !== 'own-motion.html') threaded(b, stats); // a motion of the page's own is painted on the main thread
    if (!/entrances|numbers|scroll|shapes|signals/.test(file)) await moves(b, '/dist/wingbeat.js');
};
// The elements of the add-on have tests of their own, tests/ui; here only whether their pages and the snippets of docs/ui.md work and keep the console quiet.
const elements = async (b, address) => {
    const from = b.logs.length;
    await b.go(address);
    await until('the elements', () => b.run("document.querySelector('[data-ui]')&&[...document.querySelectorAll('[data-ui]')].every(e=>e.classList.contains('is-ui'))"));
    await sleep(500);
    const lines = await said(b, from);
    if (lines.length) fail(`the console says: ${lines.join(' | ')}`);
};
for (const file of readdirSync(new URL('../examples/ui/', import.meta.url)).filter(f => f.endsWith('.html') && f !== 'index.html')) TESTS[`example ui/${file}`] = async (b) => {
    await elements(b, `${root}examples/ui/${file}`);
    if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${b.kind}-ui-${file.replace('.html', '')}.png`, Buffer.from(await b.shot(), 'base64'));
};
TESTS['the lists of examples lead to all of them'] = async (b) => {
    for (const [dir, more] of [['', ['ui/']], ['ui/', ['../']]]) {
        await b.go(`${root}examples/${dir}`);
        const links = await b.run("[...document.querySelectorAll('a')].map(a=>a.getAttribute('href')).sort().join()");
        const files = [...readdirSync(new URL(`../examples/${dir}`, import.meta.url)).filter(f => f.endsWith('.html') && f !== 'index.html'), ...more].sort().join();
        if (links !== files) fail(`${links} instead of ${files}`);
    }
    await b.go(page('/left.html', html('', ''))); // the page of the set is still loading its pictures, and what breaks off would be said in the next test
};
TESTS['the example with signals: a click, a state, the button that stops everything'] = async (b) => {
    await check(b, `${root}examples/signals.html`, { api: '/dist/wingbeat.js' });
    await sleep(300);
    const shot = async () => { await sleep(500); return b.shot(); };
    const ids = await b.run("(document.querySelector('[data-motion-toggle]').click(),document.querySelector('[data-motion-toggle]').getAttribute('aria-pressed'))");
    if (ids !== 'true') fail('the pause button is not pressed');
    const awake = await shot();
    await b.run("(document.querySelector('#sleep').click(),1)");
    if (await shot() === awake) fail('the state changed nothing');
    if (await b.run("document.querySelector('#sleep').getAttribute('aria-pressed')") !== 'true') fail('the state button is not pressed');
};

// What the snippets of docs/ui.md name and the reader has: a photo and a song, here a picture of ours and a second of silence.
const silence = Buffer.alloc(44 + 8000, 128);
silence.write('RIFF\0\0\0\0WAVEfmt ', 'latin1'); silence.write('data', 36); silence.writeUInt32LE(36 + 8000, 4); silence.writeUInt32LE(8000, 40);
[16, 0x10001, 8000, 8000, 0x80001].forEach((n, i) => silence.writeUInt32LE(n, 16 + 4 * i)); // one channel, 8000 numbers a second, a byte each
pages.set('/song.mp3', { body: silence, headers: { 'content-type': 'audio/wav' } });
pages.set('/photos/hills.webp', { path: '/docs/preview.png' });
for (const s of snippetsOf('docs/ui.md').filter(({ kind, code }) => kind === 'html' && code.includes('data-ui'))) TESTS[`snippet ${s.file}:${s.line}`] = async (b) => {
    await elements(b, page('/element.html', html(s.code, '<link rel="stylesheet" href="/wingbeat/ui/ui.css"><script type="module" src="/wingbeat/ui/ui.js"></script>')));
};

const WITH = s => /<svg data-motion/.test(s.code);
for (const s of snippets.filter(({ kind }) => kind === 'html')) TESTS[`snippet ${s.file}:${s.line}`] = async (b) => {
    const own = s.code.includes('<script'); // a snippet with its own way of loading the engine
    const to = page('/snippet.html', html(`<style>svg{display:block;width:min(100%,900px)}</style>${WITH(s) ? s.code : `${s.code}${PICTURE}`}`, own ? '' : HEAD));
    threaded(b, await check(b, to));
    if (s.code.includes('<input')) await b.run("(setInterval(()=>{const i=document.querySelector('input');i.value=Math.random();i.dispatchEvent(new Event('input'))},50),1)"); // it stands still until somebody moves the slider
    if (!/data-cue="view"|data-move="scroll"/.test(s.code)) await moves(b);
};
for (const s of snippets.filter(({ kind }) => kind === 'js')) TESTS[`snippet ${s.file}:${s.line}`] = async (b) => {
    const setup = `<div id="here" style="position:relative">${PICTURE.replace('data-move="float"', 'data-move="hop" data-every="3"')}</div><div id="card" style="width:200px;height:90px;background:#fff">a card</div><button id="stop">stop</button>
        <script>window.svg=document.querySelector('svg');window.card=document.querySelector('#card')</script>`;
    const hop = s.code.includes("addMove('hop'") ? '' : "<script type=\"module\">import {addMove} from '/wingbeat/wingbeat.js';addMove('hop',()=>t=>({y:9*Math.sin(t)}));</script>";
    await check(b, `${page('/script.html', html(`${setup}${hop}<script type="module">${s.code}\n;window.finished=1</script>`))}?fx=slow`); // light mode: ground() works only there
    await until('the end of the snippet', () => b.run('window.finished'));
};
TESTS['keyframes quoted in the guide'] = async (b) => {
    const keys = [...read('docs/guide.md').replace(/^```[^]*?^```$/gm, '').matchAll(/"(0[ ;][^"`]*;[^"`]*)"/g)].map(m => m[1]);
    if (keys.length < 4) fail(`only ${keys.length} found`);
    const body = keys.map(k => `<svg data-motion viewBox="0 0 400 300" style="width:300px;display:block"><rect width="400" height="300" fill="#123"/><path id="way${keys.indexOf(k)}" d="M50 200H350" fill="none"/><path data-move="${/\bat:/.test(k) ? `path" data-along="#way${keys.indexOf(k)}` : 'keys'}" ${/draw:|wipe:/.test(k) ? 'data-draw' : ''} data-keys="${k}" d="M50 200H150" stroke="#fc3" stroke-width="20" fill="none"/></svg>`).join('');
    await check(b, page('/keys.html', html(body)));
    await moves(b);
};

// ---------- where the files lie ----------
for (const [name, path, address] of [
    ['a page deep in directories, the engine by a relative address', '/deep/site/blog/2026/page.html', '../../v1/wingbeat/'],
    ['the engine in another directory, by a full path', '/deep/other/page.html', '/deep/libs/v1/wingbeat/'],
    ['an address without a file name', '/deep/site/about/', '../v1/wingbeat/'],
]) TESTS[`loading: ${name}`] = async (b) => {
    const to = page(path, html(PICTURE, `<script type="module" src="${address}wingbeat.js"></script>`)); // the script alone, without the stylesheet
    const api = new URL(`${address}wingbeat.js`, to).pathname;
    threaded(b, await check(b, to, { api }));
    await moves(b, api);
};
TESTS['loading: a page with <base>'] = async (b) => {
    const to = page('/deep/based.html', html(PICTURE, '<base href="/deep/libs/"><script type="module" src="v1/wingbeat/wingbeat.js"></script>'));
    threaded(b, await check(b, to, { api: '/deep/libs/v1/wingbeat/wingbeat.js' }));
};
TESTS['loading: from another domain it moves without a worker'] = async (b) => {
    const stats = await check(b, page('/cdn.html', html(PICTURE, `<script type="module" src="${cdn}wingbeat/wingbeat.js"></script>`)), { api: `${cdn}wingbeat/wingbeat.js`, quiet: false });
    if (stats.worker) fail('a worker from another domain?');
    await moves(b, `${cdn}wingbeat/wingbeat.js`);
};
TESTS['loading: the stylesheet and the script together give the same picture as the script alone'] = async (b) => {
    const shots = [];
    for (const head of [HEAD, '<script type="module" src="/wingbeat/wingbeat.js"></script>']) {
        await check(b, page('/both.html', html(PICTURE, head)));
        await b.run("import('/wingbeat/wingbeat.js').then(m=>{m.pause(true);m.seek(document.querySelector('svg'),1.5)})"); await sleep(700);
        shots.push(await b.run("[...document.querySelectorAll('svg,.motion-layer')].map(e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return [e.localName,r.x,r.y,r.width,r.height,c.opacity,c.position]}).join('/')"));
    }
    if (shots[0] !== shots[1]) fail(shots.join('\n'));
};
TESTS['loading: painter.js is asked for together with motion.js, not after it'] = async (b) => {
    const at = fresh();
    let late = false;
    held.set(`${at}motion.js`, (async () => { for (const end = Date.now() + 5000; !asked.includes('painter.js');) { if (Date.now() > end) { late = true; return; } await sleep(20); } })());
    try { await check(b, page('/together.html', html(PICTURE, HEAD.replaceAll('/wingbeat/', at))), { api: `${at}wingbeat.js` }); } finally { held.clear(); }
    if (late) fail('painter.js was asked for only after motion.js had come');
};
TESTS['loading: a page without a picture downloads neither the pixel painter nor the effects'] = async (b) => {
    const at = fresh();
    await b.go(page('/empty.html', html('<p>Text</p>', HEAD.replaceAll('/wingbeat/', at)))); await b.run(`import('${at}wingbeat.js').then(m=>m.stats())`); await sleep(500);
    const got = [...new Set(asked)].sort().join(' ');
    if (got !== 'motion.css motion.js painter.js style.js wingbeat.js') fail(`downloaded ${got}`);
};
TESTS['loading: what counts the cost for stats(svg) is downloaded only after that call'] = async (b) => {
    for (const [name, head] of [['a worker', ''], ['the main thread', '<script>window.Worker=class{constructor(){throw new Error()}}</script>']]) {
        const at = fresh();
        const { worker } = await check(b, page('/count.html', html(PICTURE, head + HEAD.replaceAll('/wingbeat/', at))), { api: `${at}wingbeat.js`, quiet: !head });
        if (worker === !!head) fail(`${name}: painted elsewhere`);
        if (asked.includes('meter.js')) fail(`${name}: downloaded although nobody measures`);
        const rows = await b.run(`import('${at}wingbeat.js').then(m=>m.stats(document.querySelector('svg'))).then(rows=>rows.map(r=>r.move))`);
        if (rows[0] !== 'whole scene' || rows.length < 2 || !asked.includes('meter.js')) fail(`${name}: ${rows}; asked for ${asked}`);
    }
};
// ---------- add-ons: an effect in files of its own (addEffect) ----------
const GLASS = '<svg data-motion viewBox="0 0 400 300" style="width:400px;display:block"><rect width="400" height="300" fill="#246"/><path d="M0 0L400 300M0 300L400 0M200 0V300" stroke="#fc3" stroke-width="9"/><circle data-move="lens" cx="200" cy="150" r="60" fill="none"/></svg>';
const HELD = GLASS.replace(/<circle.*?\/>/, '<g data-move="keys" data-lead="x" data-keys="0 x:-200; 100 x:200"><g data-move="keys" data-lead="y" data-keys="0 y:-150; 100 y:150">$&</g></g>'); // two numbers carry it
/** Two screenshots a moment apart are the same, so nothing is moving any more. */
const still = async (b) => { let last; await sleep(400); await until('a picture that stands still', async () => { const now = await b.shot(); const same = now === last; last = now; return same || sleep(150); }); return last; };
/** How many bytes of two screenshots lie further than 12 apart: equal pictures may differ by a rounding. */
const apart = async (b, ...shots) => {
    await b.go(page('/plain.html', html('')));
    return b.run(`(async()=>{const [a,z]=await Promise.all(${JSON.stringify(shots)}.map(async d=>{const i=new Image();i.src='data:image/png;base64,'+d;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);return g.getImageData(0,0,i.width,i.height).data}));let far=0;for(let k=0;k<a.length;k++)far+=Math.abs(a[k]-z[k])>12;return far})()`);
};
TESTS['add-on: the painter of a lens is downloaded only when a picture has one, also when it registers late'] = async (b) => {
    const at = fresh();
    const head = HEAD.replaceAll('/wingbeat/', at);
    await b.go(page('/late.html', html(GLASS, head))); // for now nobody knows this motion, so the picture has nothing to move
    const plain = await still(b);
    if (asked.some(file => file.startsWith('ui/'))) fail(`downloaded ${asked}`);
    await b.run(`import('${at}ui/lens.js').then(()=>1)`);
    await until('the picture taken over', () => b.run("document.querySelector('svg').classList.contains('is-motion')"));
    await until('the painter of the lens', () => asked.includes('ui/lens-paint.js'));
    await until('glass in the picture', async () => await b.shot() !== plain);
    threaded(b, await b.run(`import('${at}wingbeat.js').then(m=>m.stats())`));
    asked.length = 0;
    await check(b, page('/none.html', html(PICTURE, `${head}<script type="module" src="${at}ui/lens.js"></script>`)), { api: `${at}wingbeat.js` });
    if (asked.includes('ui/lens-paint.js')) fail('downloaded although no picture has a lens');
};
TESTS['add-on: the lens looks the same painted in a worker, on the main thread and under names from an import map'] = async (b) => {
    const seen = [];
    const names = { painter: 'painter.0a1b2c', 'ui/lens-paint': 'ui/lens-paint.3d4e5f' };
    for (const [from, to] of Object.entries(names)) page(`/wingbeat/${to}.js`, read(`dist/${from}.js`), { 'content-type': 'text/javascript' });
    const map = `<script type="importmap">${JSON.stringify({ imports: Object.fromEntries(Object.entries(names).map(([from, to]) => [`/wingbeat/${from}.js`, `/wingbeat/${to}.js`])) })}</script>`;
    for (const [name, worker, head] of [
        ['a worker', true, ''],
        ['the main thread', false, '<script>window.Worker=class{constructor(){throw new Error()}}</script>'], // as on a page that takes the engine from another domain
        ['an import map', true, map],
    ]) {
        const stats = await check(b, page('/ways.html', html(GLASS, `${head}<script type="module" src="/wingbeat/ui/lens.js"></script>`)));
        if (stats.worker !== worker) fail(`${name}: painted ${stats.worker ? 'in' : 'without'} a worker`);
        seen.push([name, await still(b)]);
    }
    for (const [name, shot] of seen) if (shot !== seen[0][1]) fail(`it looks different: ${name}`);
};
TESTS['add-on: a lens in groups led by two numbers lies where a script puts it, at once and softly'] = async (b) => {
    const shoot = async (picture, to) => { await check(b, page('/lead.html', html(picture, '<script type="module" src="/wingbeat/ui/lens.js"></script>'))); if (to) await b.run(`import('/wingbeat/wingbeat.js').then(m=>{m.lead(document.querySelector('svg'),${to})})`); return still(b); };
    const [held, plain, moved] = [await shoot(HELD, '{x:.5,y:.5},{time:0}'), await shoot(GLASS), await shoot(GLASS.replace('cx="200" cy="150"', 'cx="100" cy="90"'))];
    if (await apart(b, held, plain)) fail('in the middle it differs from a lens that stands there');
    // Softly it stops within a tenth of a pixel, because the painter skips smaller steps, and that shows only on the steepest edges.
    for (const [way, how, spare] of [['at once', '{x:.25,y:.3},{time:0}', 0], ['softly', '{x:.25,y:.3}', 300]]) { const off = await apart(b, await shoot(HELD, how), moved); if (off > spare) fail(`${way}: it is not where the numbers say, ${off} bytes differ`); }
};
TESTS['the sizes in the README: a page downloads exactly the files counted there'] = async (b) => {
    const paper = '<rect width="400" height="300" fill="#123"/>';
    const move = (kind, more = '') => `<rect data-move="${kind}" ${more} width="400" height="300"/>`;
    const line = '<path data-move="keys" data-draw data-keys="0; 100" d="M20 20L300 200" stroke="#fc3" stroke-width="9"/>';
    const shape = '<circle id="dot" cx="200" cy="150" r="9"/><path data-move="keys" data-keys="0; 100 shape:#dot" d="M20 20L300 200 60 250z" fill="#fc3"/>';
    const PICTURES = { // a row of the table -> pictures that use just that
        Motions: [paper + move('float'), move('float')], // the second one has no background
        '… and `data-draw`': [paper + line],
        '… and `shape:`': [paper + shape],
        '… and `water`': [paper + move('water')],
        '… and `mesh`': [move('mesh')],
        '… and the `lens`': [paper + move('lens')],
        Everything: [`<symbol id="map" viewBox="0 0 2 1"><rect width="2" height="1"/></symbol>${paper}${line}${shape}${['aurora', 'fog', 'water', 'swarm', 'fluid', 'snowflake'].map(kind => move(kind)).join('')}${move('globe', 'data-map="#map"')}${move('relief', 'data-map="#map"')}`],
        'Motions, when every picture has `data-motion="canvas"`': [paper + move('float'), move('float')],
    };
    for (const { name, files } of JSON.parse(read('docs/sizes.json')).pages) for (const inside of PICTURES[name] ?? fail(`no picture for "${name}"`)) {
        const at = fresh();
        const to = page('/size.html', html(`<svg data-motion${name.includes('canvas') ? '="canvas"' : ''} viewBox="0 0 400 300" style="width:400px;display:block">${inside}</svg>`, `<script type="module" src="${at}${name.includes('lens') ? 'ui/lens' : 'wingbeat'}.js"></script>`));
        await check(b, to, { api: `${at}wingbeat.js` }); await sleep(500);
        const [got, want] = [asked, files].map(list => [...new Set(list)].sort().join(' '));
        if (got !== want) fail(`${name}: downloaded ${got} instead of ${want}`);
    }
};
TESTS['the Content-Security-Policy from the guide, with no inline styles allowed'] = async (b) => {
    const FULL = PICTURE.replace(/ style="[^"]*"/, '').replace('</svg>', '<image href="/photo.svg" x="300" y="20" width="60" height="60"/><text x="60" y="120" font-size="40" fill="#fc3" data-move="float" data-each=".1">Word</text></svg>');
    for (const [path, type, body] of [
        ['/csp.css', 'text/css', '@font-face{font-family:Face;src:url(/tests/font.woff2)}svg{display:block}text{font-family:Face}'],
        ['/csp.js', 'text/javascript', "window.svg=document.querySelector('svg');svg.style.width='400px';window.word=svg.querySelector('text');word.style.letterSpacing='1px';window.before=word.getAttribute('style')"],
        ['/photo.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="9" height="9" fill="#0c0"/></svg>'],
    ]) page(path, body, { 'content-type': type });
    const policy = snippets.find(s => s.code.startsWith('script-src'))?.code.trim() ?? fail('not found in the guide');
    guarded['content-security-policy'] = `default-src 'none'; ${policy}; style-src-attr 'none'`;
    const seen = {};
    for (const [name, headers, at] of [['with', guarded, '/guarded/wingbeat/'], ['without', {}, '/wingbeat/']]) {
        // A text in the page's typeface and a photo need more entries, and a style set by a script has to come back after the engine has changed it to cut the text into letters.
        const stats = await check(b, page('/csp.html', html(FULL, `<link rel="stylesheet" href="/csp.css"><script src="/csp.js" defer></script>${HEAD.replaceAll('/wingbeat/', at)}`), headers), { api: `${at}wingbeat.js` });
        threaded(b, stats);
        await b.run(`import('${at}wingbeat.js').then(m=>{m.pause(true);m.seek(document.querySelector('svg'),1.5)})`); await sleep(700);
        const [blocked, effects, style, was] = await b.run(`(async()=>[blocked.join(),(await import('${at}wingbeat.js')).seek(svg,1.5),word.getAttribute('style'),before])()`);
        if (blocked || !effects || style !== was) fail(blocked || `the pixel painter ${effects}, the style ${style} instead of ${was}`);
        seen[name] = await b.shot();
    }
    if (seen.with !== seen.without && await apart(b, seen.with, seen.without) >= 200) fail('the picture looks different under the policy');
};

const kinds = process.argv[2] ? [process.argv[2]] : available();
let failed = 0;
for (const kind of kinds) {
    if (!available().includes(kind)) { console.log(`✗ ${kind}: not found on this computer, see CONTRIBUTING.md`); failed += 1; continue; }
    let b = await start(kind);
    for (const [name, run] of Object.entries(TESTS).filter(([n]) => n.includes(process.argv[3] ?? ''))) {
        const began = Date.now();
        try { await run(b); console.log(`✓ ${kind}: ${name} (${((Date.now() - began) / 1000).toFixed(1)} s)`); } catch (e) {
            failed += 1; console.log(`✗ ${kind}: ${name}\n    ${e.message.slice(0, 600)}`);
            await b.close(); b = await start(kind);
        }
    }
    await b.close();
}
server.close(); stranger.close();
process.exit(failed ? 1 : 0);
