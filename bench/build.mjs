#!/usr/bin/env node
/*
 * Makes public/ with all the pages of the race from scenes.mjs, node_modules and the engine in ../dist. About a second.
 *   node build.mjs                    WINGBEAT=/path/to/dist takes another copy of the engine, BENCH_PAGES=/path another place for the pages
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTESTANTS, fits } from './contestants.mjs';
import { html } from './draw/html.mjs';
import { lottie } from './draw/lottie.mjs';
import { parts, split } from './draw/parts.mjs';
import { riv } from './draw/riv.mjs';
import { svg } from './draw/svg.mjs';
import { H, SCENES, W } from './scenes.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url)), PUBLIC = resolve(process.env.BENCH_PAGES || `${HERE}public`), ENGINE = resolve(process.env.WINGBEAT || `${HERE}../dist`), ESBUILD = `${HERE}node_modules/.bin/esbuild`;
if (!existsSync(ESBUILD)) { console.error('The libraries are missing: run "npm install" in this folder first.'); process.exit(1); }
if (!existsSync(`${ENGINE}/motion.js`)) { console.error(`There is no engine in ${ENGINE}: it should be the dist folder of Wingbeat.`); process.exit(1); }
// The whole directory is made again, so it has to be empty or come from an earlier build. engine.txt says so: empty at the beginning of a build, filled at its end.
if (existsSync(PUBLIC) && readdirSync(PUBLIC).length && !existsSync(`${PUBLIC}/engine.txt`)) { console.error(`${PUBLIC} has something else in it than the pages of the race. Nothing was changed: choose another place.`); process.exit(1); }
rmSync(PUBLIC, { recursive: true, force: true });
mkdirSync(PUBLIC, { recursive: true });
writeFileSync(`${PUBLIC}/engine.txt`, '');
for (const dir of ['pages', 'lib', 'data']) mkdirSync(`${PUBLIC}/${dir}`);
cpSync(ENGINE, `${PUBLIC}/wingbeat`, { recursive: true, dereference: true });

const LIBRARIES = ['dotlottie', 'lottie-svg', 'lottie-canvas', 'skottie', 'pixi', 'rive'], META = `${PUBLIC}/meta.json`;
execFileSync(ESBUILD, [...LIBRARIES.map(name => `${HERE}entries/${name}.js`), '--bundle', '--minify', '--format=esm', '--splitting', '--target=es2022', `--outdir=${PUBLIC}/lib`, '--external:fs', '--external:path', '--legal-comments=none', '--log-level=warning', `--metafile=${META}`, '--define:process.env.NODE_ENV="production"'], { stdio: 'inherit', cwd: HERE });
for (const file of ['@lottiefiles/dotlottie-web/dist/dotlottie-player.simd.wasm', 'canvaskit-wasm/bin/full/canvaskit.wasm', '@rive-app/canvas-advanced/rive.wasm']) copyFileSync(`${HERE}node_modules/${file}`, `${PUBLIC}/lib/${file.split('/').pop()}`);

// The script of a library is divided into pieces, and every page announces all the pieces it will use. Otherwise the browser finds them only after the first
// script has arrived, and on a slow link the library loses a whole round trip that Wingbeat (motion.js and painter.js announced) does not lose.
const outputs = Object.fromEntries(Object.entries(JSON.parse(readFileSync(META, 'utf8')).outputs).map(([k, v]) => [k.split('/').pop(), v]));
rmSync(META);
const pieces = (library) => {
    const known = new Set();
    const walk = (name) => {
        if (known.has(name) || !outputs[name]) return;
        known.add(name);
        for (const i of outputs[name].imports) if (i.kind === 'import-statement' || (library === 'pixi' && /CanvasRenderer|browserAll/.test(i.path))) walk(i.path.split('/').pop());
    };
    walk(`${library}.js`);
    known.delete(`${library}.js`);
    return [...known].map(name => [`/lib/${name}`, 'script']);
};

/** The same probe on every page: when the first frame of the animation showed up. Two requestAnimationFrames: after the second one that frame is already on the screen. */
const probe = extra => `<script>window.bench={fps:60,${extra}begun(){requestAnimationFrame(()=>requestAnimationFrame(()=>{bench.first??=performance.now()}))}}</script>`;
const CSS_PROBE = `${probe('goTo:async t=>{for(const a of document.getAnimations()){a.pause();a.currentTime=t*1000}},')}<script>addEventListener("animationstart",()=>bench.begun(),{once:true})</script>`;
const hints = (...files) => files.map(([path, as]) => `<link rel="${as === 'script' ? 'modulepreload' : 'preload'}" href="${path}"${as === 'script' ? '' : ` as="${as}" crossorigin`}>`).join('');
const library = name => `${hints(...pieces(name))}<script type="module" src="/lib/${name}.js"></script>`;
const canvas = (w, h, style = '') => `<canvas width="${w}" height="${h}" style="width:${w}px;height:${h}px${style}"></canvas><script>{const c=document.querySelector('canvas');c.width=${w}*devicePixelRatio;c.height=${h}*devicePixelRatio}</script>`;
const page = (id, scene, { css = '', head = '', body }) => writeFileSync(`${PUBLIC}/pages/${id}-${scene}.html`, `<!doctype html><html lang="en"><meta charset="utf-8"><title>${id} ${scene}</title><link rel="icon" href="data:,"><style>html,body{margin:0;background:#fff;overflow:hidden}canvas,svg{display:block}.stage{width:${W}px;height:${H}px;overflow:hidden}${css}</style>${head}<body>${body}</body></html>`);
const save = (path, data) => writeFileSync(`${PUBLIC}${path}`, Buffer.isBuffer(data) ? data : JSON.stringify(data));

const WINGBEAT = '<script>addEventListener("motion:ready",()=>bench.begun());document.addEventListener("motion:slow",e=>bench.levels.push([Math.round(performance.now()),e.detail]))</script>'
    + `<link rel="stylesheet" href="/wingbeat/motion.css">${hints(['/wingbeat/motion.js', 'script'], ['/wingbeat/painter.js', 'script'])}`
    + '<script type="module">import*as m from"/wingbeat/motion.js";bench.player=m;bench.goTo=async t=>{m.pause(true);m.seek(document.querySelector("svg"),t)}</script>';
/** What a library needs from a page: its files announced in advance, the names of its data in window.bench and its script. */
const HEADS = {
    dotlottie: (data, more) => probe(`json:"${data}.json",${more}`) + hints(['/lib/dotlottie-player.simd.wasm', 'fetch'], [`${data}.json`, 'fetch']) + library('dotlottie'),
    'lottie-svg': (data, more) => probe(`json:"${data}.json",${more}`) + hints([`${data}.json`, 'fetch']) + library('lottie-svg'),
    'lottie-canvas': (data, more) => probe(`json:"${data}.json",${more}`) + hints([`${data}.json`, 'fetch']) + library('lottie-canvas'),
    skottie: (data, more) => probe(`json:"${data}.json",${more}`) + hints(['/lib/canvaskit.wasm', 'fetch'], [`${data}.json`, 'fetch']) + library('skottie'),
    pixi: (data, more) => probe(`data:"${data}.parts.json",${more}`) + hints([`${data}.parts.json`, 'fetch']) + library('pixi'),
    rive: (data, more) => probe(`riv:"${data}.riv",${more}`) + hints(['/lib/rive.wasm', 'fetch'], [`${data}.riv`, 'fetch']) + library('rive'),
};
for (const [name, scene] of Object.entries(SCENES)) {
    const data = `/data/${name}`;
    save(`${data}.json`, lottie(scene));
    save(`${data}.parts.json`, parts(scene, d => d.motion.keys.some(([, k]) => 'draw' in k || k.outline)));
    save(`${data}.riv`, riv(scene));
    const pages = {
        none: () => ({ head: probe(''), body: svg(scene) }),
        wingbeat: () => ({ head: probe('levels:[],') + WINGBEAT, body: svg(scene, { as: 'wingbeat' }) }),
        css: () => { const h = html(scene); return { css: h.css, head: CSS_PROBE, body: h.body }; },
        'css-svg': () => ({ head: CSS_PROBE, body: svg(scene, { as: 'css' }) }),
    };
    for (const [id, head] of Object.entries(HEADS)) pages[id] = () => ({ head: head(data, ''), body: id.startsWith('lottie') ? '<div class="stage"></div>' : canvas(W, H) });
    if (fits('pixi-split', name)) {
        const { at: [left, top], background, moving } = split(scene), { w, h } = moving, over = `;position:absolute;left:${left}px;top:${top}px`;
        save(`${data}.split.json`, lottie(moving));
        save(`${data}.split.parts.json`, parts(moving));
        save(`${data}.split.riv`, riv(moving));
        for (const [id, head] of Object.entries(HEADS)) pages[`${id}-split`] = () => ({ head: head(`${data}.split`, `split:true,size:[${w},${h}],`), body: svg(background) + (id.startsWith('lottie') ? `<div class="stage" style="width:${w}px;height:${h}px${over}"></div>` : canvas(w, h, over)) });
    }
    for (const id of Object.keys(CONTESTANTS)) if (fits(id, name)) page(id, name, pages[id]());
}

// Which engine this is: the version from its first line, and the commit when it comes from a repository
const git = (...args) => { try { return execFileSync('git', ['-C', ENGINE, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
const version = existsSync(`${ENGINE}/wingbeat.js`) && readFileSync(`${ENGINE}/wingbeat.js`, 'utf8').match(/Wingbeat ([\w.-]+)/)?.[1], commit = git('log', '-1', '--format=%h %s', '--', '.');
const engine = [`Wingbeat ${version || '(unknown version)'}`, commit, git('status', '--short', '--', '.') && 'with changes that are not committed'].filter(Boolean).join(', ');
writeFileSync(`${PUBLIC}/engine.txt`, `${engine}\n`);
console.log(`ready: ${PUBLIC} | ${engine}`);
