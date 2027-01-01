// The engine in real browsers without a graphics card: node tests/browser.test.mjs [chrome|chrome-gpu|firefox|webkit] [part of a test name]
// MOTION=directory checks another copy of the engine, SHOTS=directory saves the screenshots that differ, LANES=2 opens at most this many browsers for
// the tests that share them.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { available, open, sleep } from './browsers.mjs';

const TYPES = { js: 'text/javascript', css: 'text/css', html: 'text/html', woff2: 'font/woff2' };
const PHOTO = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="150" height="150" fill="#d33"/><rect x="150" width="150" height="150" fill="#3a3"/><rect y="150" width="150" height="150" fill="#33d"/><circle cx="225" cy="225" r="70" fill="#dc3"/></svg>';
const broken = new Set(); // addresses that answer 503 for now
const slow = new Set(); // addresses that answer after a while
/** The tests run side by side, so each takes back only its own addresses. */
const mend = (name) => { for (const all of [broken, slow]) for (const path of all) if (path.startsWith(`/${name}/`)) all.delete(path); };
const pages = new Map(); // ready pages: address -> HTML
const policies = new Map(); // the first part of the address -> the Content-Security-Policy of the page and its files
const hits = []; // what the browsers asked for; the tests run side by side, so each reads only its own section and deletes nothing
/** The test typeface (a subset of Rubik, OFL): variable weight, kerning, the fi ligature and a second file with Polish letters. */
const FACES = (name, base = '') => [['font', 'U+0-FF'], ['font-ext', 'U+100-2FF']].map(([file, range]) => `@font-face{font-family:${name};font-weight:300 900;src:url(${base}/${file}.woff2) format("woff2");unicode-range:${range}}`).join('');
const engine = file => (process.env.MOTION ? pathToFileURL(`${process.env.MOTION}/${file}`) : new URL(`../src/${file}`, import.meta.url));
const answer = async (q, r) => {
    if (!URL.canParse(q.url, 'http://x')) { r.writeHead(400).end(); return; }
    let { pathname: path, searchParams } = new URL(q.url, 'http://x');
    hits.push(path);
    const policy = policies.get(path.split('/')[1]);
    if (policy) r.setHeader('content-security-policy', policy);
    if (searchParams.has('cors')) r.setHeader('access-control-allow-origin', '*');
    if (pages.has(path)) { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(pages.get(path)); return; }
    if (path === '/faces.css') { r.writeHead(200, { 'content-type': 'text/css' }).end(FACES(searchParams.get('name')).replaceAll('.woff2', '.woff2?cors')); return; }
    if (path.endsWith('photo.svg')) {
        if (path.startsWith('/slow/')) await sleep(1500);
        if (path.startsWith('/never/')) { await sleep(20000); r.destroy(); return; }
        r.writeHead(broken.has(path) ? 503 : 200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' }).end(PHOTO); return;
    }
    if (path.startsWith('/never/')) { await sleep(20000); r.destroy(); return; }
    if (slow.has(path)) await sleep(1200);
    if (broken.has(path)) { r.writeHead(503).end(); return; }
    if (path.endsWith('.bin')) path = path.replace('.bin', '.woff2'); // a font under another extension
    const [, stamped] = path.match(/^\/[\w-]+\/motion\/(\w+)-stamp\.js$/) || [];
    const file = stamped ? engine(`${stamped}.js`) : path.startsWith('/motion/') ? engine(path.slice(8)) : new URL(path.endsWith('.woff2') ? `./${path.split('/').pop()}` : './page.html', import.meta.url);
    try { const body = await readFile(file); r.writeHead(200, { 'content-type': TYPES[file.pathname.split('.').pop()] || 'text/plain' }).end(body); } catch { r.writeHead(404).end(); }
};
const [server, stranger] = [createServer(answer), createServer(answer)]; // the second one is another domain to the browser
for (const one of [server, stranger]) await new Promise((r) => { one.listen(0, '127.0.0.1', r); });
const [root, foreign] = [server, stranger].map(one => `http://127.0.0.1:${one.address().port}/`);

// ---------- pictures ----------
const DEFS = `<defs>
    <linearGradient id="g"><stop stop-color="#f43"/><stop offset="1" stop-color="#36f"/></linearGradient><radialGradient id="r"><stop stop-color="#ff8"/><stop offset="1" stop-color="#f80" stop-opacity="0"/></radialGradient>
    <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter><clipPath id="cut"><circle cx="300" cy="80" r="40"/></clipPath>
    <mask id="fade"><rect width="400" height="300" fill="url(#white)"/></mask><linearGradient id="white" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
    <symbol id="star" viewBox="0 0 20 20"><path d="M10 0l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z"/></symbol></defs>`;
const BODY = `<style>.tint{fill:#0a7;stroke:#052;stroke-width:3}</style>
    <circle cx="80" cy="70" r="40" fill="url(#g)" data-move="float" data-by="20"/>
    <g transform="translate(150 40) rotate(12) scale(1.4)" opacity=".8"><rect class="tint" width="50" height="40" rx="6" data-move="sway" data-by="25"/><path d="M0 60h50" stroke="#808" stroke-width="5" stroke-linecap="round"/></g>
    <rect x="250" y="40" width="100" height="80" fill="#c3c" clip-path="url(#cut)" data-move="pulse" data-by=".5"/>
    <circle cx="90" cy="200" r="34" fill="url(#r)" filter="url(#blur)" data-move="glow"/>
    <g data-move="spin"><g data-move="float"><use href="#star" x="170" y="170" width="60" height="60" fill="#e90"/></g></g>
    <rect x="260" y="160" width="110" height="110" fill="#06c" mask="url(#fade)" data-move="float"/>
    <path d="M10 285H390" stroke="#222" stroke-width="4" stroke-dasharray="9 5"/>`;
const sprites = (back, attrs = '', style = 'width:600px;height:450px') => `<div class="box"><svg data-motion ${attrs || 'viewBox="0 0 400 300"'} style="${style}">${DEFS}${back ? '<rect x="-400" y="-400" width="1200" height="1200" fill="#eef3da"/><circle cx="200" cy="150" r="120" fill="#fff"/>' : ''}${BODY}</svg></div>`;
// An entrance on a signal: until play() the square in the middle cannot be seen.
const GATE = '<g data-move="cue" data-cue="enter" data-every=".2" data-keys="0 alpha:0; 100"><rect x="150" y="50" width="100" height="100" fill="#fd0"/></g>';
// An entrance that starts by itself when the scene is visible.
const ENTRY = GATE.replace('enter', 'view');
const EFFECTS = {
    aurora: '<rect data-move="aurora" width="400" height="200" fill="none"/>',
    fog: '<rect data-move="fog" width="400" height="200" fill="none"/>',
    mesh: '<rect data-move="mesh" data-every="3" width="400" height="300" fill="#456"/>',
    water: '<circle cx="200" cy="60" r="30" fill="#fe9"/><rect data-move="water" y="150" width="400" height="150" fill="none"/>',
    globe: '<symbol id="map" viewBox="0 0 200 100"><rect width="200" height="100" fill="#28c"/><circle cx="60" cy="40" r="25" fill="#4a3"/><circle cx="150" cy="60" r="18" fill="#a83"/></symbol><circle data-move="globe" data-map="#map" data-every="8" cx="200" cy="150" r="90" fill="#28c"/>',
    swarm: '<symbol id="s" viewBox="0 0 100 100"><rect width="100" height="100" fill="#fa4"/></symbol><circle data-move="swarm" data-shapes="sphere #s galaxy ring wave" data-every="1.5" data-count="3000" cx="200" cy="150" r="140" fill="none"/>',
    fluid: '<rect data-move="fluid" width="400" height="300" fill="none"/>',
    relief: '<symbol id="art" viewBox="0 0 200 100"><rect width="200" height="100" fill="#654"/><circle cx="100" cy="50" r="30" fill="#db7"/></symbol><rect data-move="relief" data-map="#art" x="50" y="50" width="300" height="150" fill="#654"/>',
    snowflake: '<circle data-move="snowflake" data-every="6" cx="200" cy="150" r="145" fill="none"/>',
    wave: '<g data-move="wave" data-pin="left"><rect x="80" y="80" width="200" height="90" fill="#e44"/></g><g data-move="wave" data-pin="bottom" data-by="30"><path d="M320 290l-8-150h16z" fill="#4e6"/></g>',
};
const dark = (inner) => `<div class="box"><svg data-motion viewBox="0 0 400 300" style="width:600px;height:450px"><rect x="-9" y="-9" width="420" height="320" fill="#0a1020"/>${inner}</svg></div>`;

// Windows, light and shade in a pose that does not change: k(centre x, y, pose) gives the engine a motion, and the plain SVG we compare it with the
// same transform.
const POSES = {
    motion: (x, y, { dx = 0, dy = 0, turn = 0, s = 1 }) => `data-move="keys" data-keys="0 x:${dx} y:${dy} turn:${turn} s:${s}"`,
    svg: (x, y, { dx = 0, dy = 0, turn = 0, s = 1 }) => `transform="translate(${x + dx} ${y + dy}) rotate(${turn}) scale(${s}) translate(${-x} ${-y})"`,
};
const parts = k => `<rect x="60" y="60" width="150" height="110" fill="url(#g)" ${k(135, 115, { dx: 25, turn: 20 })}/><circle cx="250" cy="180" r="60" fill="#0a7" ${k(250, 180, { dy: -15 })}/><rect x="180" y="90" width="80" height="80" fill="#fd0" ${k(220, 130, { s: 1.2 })}/>`;
// Opacity .99 under the mask: without it WebKit masks every element of the group separately in a plain SVG.
const WINDOWS = [
    k => `<g transform="translate(40 -30) rotate(12)" clip-path="url(#starcut)"><rect width="400" height="300" fill="#357"/>${parts(k)}</g><circle cx="330" cy="60" r="20" fill="#808" ${k(330, 60, { dy: 10 })}/>`,
    k => `<g mask="url(#blob)"><g opacity=".99"><rect width="400" height="300" fill="#123"/>${parts(k)}</g></g>`,
    k => `<circle cx="80" cy="80" r="40" fill="#fff" ${k(80, 80, { dx: 20 })}/><g opacity=".5">${parts(k)}</g>`,
    k => `<g clip-path="url(#starcut)"><rect width="400" height="300" fill="#345"/><g mask="url(#fade)"><g opacity=".6">${parts(k)}</g></g><circle cx="150" cy="200" r="20" fill="#e00" ${k(150, 200, { dx: 5 })}/></g><g opacity=".7">${parts(k)}</g>`,
    k => `<svg x="60" y="40" width="60%" height="200" viewBox="0 0 100 100"><rect width="100" height="100" fill="#246"/><circle cx="10" cy="50" r="30" fill="#fd0" ${k(10, 50, { dx: 8 })}/><rect x="60" y="60" width="60" height="60" fill="url(#g)" ${k(90, 90, { turn: 30 })}/></svg>`,
    k => `<g clip-path="url(#holder)">${parts(k)}<rect x="20" y="20" width="340" height="250" fill="none" stroke="#a0a" stroke-width="9"/></g>`,
    k => `<g style="mix-blend-mode:plus-lighter"><circle cx="200" cy="150" r="110" fill="url(#r)" ${k(200, 150, { dx: 20 })}/></g><circle cx="140" cy="150" r="90" fill="url(#r)" style="mix-blend-mode:plus-lighter" ${k(140, 150, { dx: 20 })}/><g ${k(330, 230, { dy: -10 })}><rect x="290" y="190" width="80" height="80" fill="#246"/><circle cx="330" cy="230" r="40" fill="#653" style="mix-blend-mode:plus-lighter"/></g>`,
    k => `<rect x="20" y="180" width="120" height="100" fill="#fd0" style="mix-blend-mode:difference"/><circle cx="200" cy="150" r="90" fill="#777" style="mix-blend-mode:screen" ${k(200, 150, { dx: 20 })}/><rect x="60" y="20" width="280" height="60" fill="#444" style="mix-blend-mode:screen" ${k(200, 50, { turn: 10 })}/>`,
    k => `<circle cx="200" cy="150" r="90" fill="#777" style="mix-blend-mode:multiply" ${k(200, 150, { dx: 20 })}/><rect x="60" y="180" width="250" height="60" fill="#dcdcdc" style="mix-blend-mode:multiply" ${k(185, 210, { turn: 10 })}/>`,
].map(draw => how => draw(POSES[how]));
const MORE = `<clipPath id="starcut"><path d="M200 20l40 90 95 10-70 65 20 95-85-48-85 48 20-95-70-65 95-10z"/></clipPath><clipPath id="holder" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".4"/></clipPath>
    <radialGradient id="glare"><stop stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><mask id="blob" maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="300"><circle cx="200" cy="150" r="140" fill="url(#glare)"/></mask>`;
const board = (inner, mode = '') => `<div class="box"><svg data-motion="${mode}" viewBox="0 0 400 300" style="width:320px;height:230px">${DEFS}<defs>${MORE}</defs><rect x="-9" y="-19" width="430" height="340" fill="#9ab"/><path d="M0 150H400M200 0V300" stroke="#234" stroke-width="9"/>${inner}</svg></div>`;
const GRID = '<style>body{display:flex;flex-wrap:wrap}</style>';
/** The texts that are easiest to get wrong; how: the attributes of the motion. */
const lettered = (how, mode = '') => `<style>${FACES('Face')}.box text{font-family:Face}</style><div class="box"><svg data-motion="${mode}" viewBox="0 0 600 420" style="width:900px;height:630px">${DEFS}<rect x="-9" y="-9" width="620" height="440" fill="#f6f2ea"/>
    <text ${how} x="300" y="50" text-anchor="middle" font-weight="650" font-size="44">Zażółć AVATAR WAT</text>
    <text ${how} x="20" y="100" font-size="30" letter-spacing="4">Wóz <tspan fill="#c30" font-weight="850">na</tspan>
        <tspan x="20" dy="36">kółka</tspan></text>
    <text ${how} x="20" y="180" font-size="30" font-weight="300" textLength="420">rozpięty Ł</text>
    <text ${how} x="20" y="230" font-size="44" font-weight="900" fill="url(#g)">Ranny ptak</text>
    <g transform="translate(20 270) rotate(4) scale(1.2)"><text ${how} font-size="30" dominant-baseline="middle" stroke="#123" fill="#fc3">Wisła. Pan Ż</text></g>
    <text ${how} x="20" y="350" font-size="36" filter="url(#blur)">Rozmyte ❤️ n\u0301</text>
    <text ${how} x="580" y="390" text-anchor="end" style="font:700 32px Face;text-transform:uppercase;letter-spacing:.1em">panna żaża</text></svg></div>`;

/** A page like one from a build tool: the engine is available only under names with a hash, which the import map knows. */
const stamped = (name, html) => {
    const files = ['motion', 'painter', 'pixels', 'fields', 'effects', 'swarm', 'fluid', 'water', 'globe', 'relief', 'snowflake', 'draw', 'shape', 'morph'];
    const map = Object.fromEntries([['motion.css', 'data:application/javascript,'], ...files.map(file => [`${file}.js`, `/${name}/motion/${file}-stamp.js`])].map(([file, to]) => [`/${name}/motion/${file}`, to]));
    pages.set(`/${name}`, `<!doctype html><meta charset="utf-8"><script nonce="once" type="importmap">${JSON.stringify({ imports: map })}</script><link rel="stylesheet" href="/motion/motion.css"><style>body{margin:0}svg{display:block;width:200px!important;height:150px!important}</style>${html}<script nonce="once" type="module">import * as api from '/${name}/motion/motion-stamp.js'; window.api = api;</script>`);
    return `${root}${name}`;
};

/** All the kinds of motion that are divided into pieces differently from an ordinary sprite. */
const EVERY = `<div class="box"><svg data-motion data-gust="3" viewBox="0 0 400 300" style="width:600px;height:450px"><rect id="grid" data-move="mesh" data-every="4" width="400" height="300" fill="#dfe8ff"/>
    <clipPath id="pane"><circle cx="70" cy="70" r="55"/></clipPath><g clip-path="url(#pane)"><g id="sea" data-move="wave" data-pin="none" data-axis="y" data-by="9" data-every="3"><path d="M0 80h140v60H0z" fill="#06a"/><path id="raft" data-move="float" data-by="2" d="M50 60h40v24H50z" fill="#742"/></g></g>
    <path id="line" data-move="keys" data-every="7" data-draw d="M150 40C220 0 300 90 380 30" fill="none" stroke="#e05" stroke-width="9"/><path id="grass" data-move="sway" data-by="15" data-every="3" data-origin="350 290" d="M344 290l6-120 6 120z" fill="#0a5"/>
    <g id="sparks" data-move="particles" data-count="8" data-turn="300" data-fall="1" data-sway="12" data-by="-90" data-every="2" style="mix-blend-mode:multiply"><path d="M220 120l14 5-14 5-8-5z" fill="#888"/></g>
    <text id="label" data-move="cue" data-cue="view" data-each=".05 random" data-draw="left" x="30" y="190" font-size="44" font-weight="800" fill="#213">Everything</text>
    <g id="film" data-move="frames" data-every="2.4"><path d="M30 220h40v40H30z" fill="#e00"/><path d="M30 220h40v40H30z" fill="#00e"/></g></svg></div>`;

const SWAY = 'data-move="float" data-by="10"';
const DOT = `<circle cx="60" cy="60" r="30" fill="#d33" ${SWAY}/>`;
const art = (inner, attrs = '', paper = '<rect width="400" height="300" fill="#eef3da"/>') => `<svg data-motion viewBox="0 0 400 300" ${attrs}>${paper}${inner}</svg>`;
const SLICE = 'preserveAspectRatio="xMidYMid slice"';
/** What changes the look of a picture on real pages: the way the file is written, CSS rules and the layout around it. */
const ODD = {
    'percentages with slice': art(`<rect width="100%" height="100%" fill="#2a6"/>${DOT}`, `${SLICE} style="height:90px"`, ''),
    'percentages with meet': art(`<rect width="100%" height="100%" fill="#2a6"/>${DOT}`, 'style="height:90px;background:#ddd"', ''),
    'percentages in motion': art(`<circle cx="50%" cy="50%" r="10%" fill="#d33" ${SWAY}/><text x="50%" y="90%" text-anchor="middle" font-size="40" ${SWAY}>Middle</text><rect x="70%" y="20%" width="20%" height="20%" fill="#26c"/>`),
    'userSpaceOnUse frames without sizes': art(`<linearGradient id="u1" gradientUnits="userSpaceOnUse"><stop stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient><mask id="u2" maskUnits="userSpaceOnUse"><rect width="400" height="300" fill="#fff"/></mask>
        <rect x="200" y="20" width="150" height="100" fill="url(#u1)" ${SWAY}/><rect x="250" y="150" width="120" height="120" fill="#26c" mask="url(#u2)" ${SWAY}/>`),
    'a layer from Inkscape and Alpine': art(`<g inkscape:label="Layer 1" serif:id="disc" @click="click()">${DOT}</g>`),
    'a link to a section from Alpine': `${art(`<a href="#contact"><rect x="100" y="100" width="100" height="60" fill="#26c" ${SWAY}/></a>`)}<section id="contact" @click="open = !open"></section>`,
    'sizes from CSS': `<style>.disc{cx:200px;cy:150px;r:40px;fill:#d33}.crate{x:20px;y:20px;width:80px;height:60px;rx:12px;fill:#26c}</style>${art(`<circle class="disc" r="9" ${SWAY}/><rect class="crate" ${SWAY}/>`)}`,
    'the centre of rotation': `<style>.middle{transform-origin:center;transform-box:fill-box}</style>${art(`<rect x="50" y="100" width="100" height="50" fill="#d33" transform="rotate(45)" transform-origin="100 125" ${SWAY}/><rect class="middle" x="250" y="100" width="100" height="50" fill="#26c" transform="rotate(45)" ${SWAY}/>`)}`,
    'transform from CSS': `<style>.beside{transform:translate(60px,40px) rotate(9deg)}</style>${art(`<g class="beside"><rect x="50" y="50" width="100" height="50" fill="#d33" ${SWAY}/></g><rect class="beside" x="200" y="150" width="60" height="50" fill="#26c"/>`)}`,
    'typeface from CSS': art(`<g font-size="40" font-family="sans-serif"><text x="20" y="60" style="text-decoration:underline" ${SWAY}>Stroke</text><text x="20" y="130" style="font-variant:small-caps" ${SWAY}>Small caps</text><text x="20" y="200" style="white-space:pre" ${SWAY}>a    b</text><text x="20" y="270" style="text-shadow:4px 4px 3px #06c" ${SWAY}>Shadow</text></g>`),
    'pixels of a photo': art(`<image style="image-rendering:pixelated" x="50" y="50" width="200" height="200" ${SWAY} href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAAMIM/xkYGP4DAR8ADwgB/qXeXPkAAAAASUVORK5CYII="/>`),
    'a sticker and a ragged edge': art(`<filter id="n1" x="-30%" y="-30%" width="160%" height="160%"><feMorphology in="SourceAlpha" operator="dilate" radius="12"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter><filter id="n2" x="-40%" y="-40%" width="180%" height="180%"><feTurbulence baseFrequency=".03"/><feDisplacementMap in="SourceGraphic" scale="60" xChannelSelector="R" yChannelSelector="G"/></filter>
        <circle cx="100" cy="150" r="50" fill="#d33" filter="url(#n1)" ${SWAY}/><rect x="230" y="90" width="110" height="110" fill="#26c" filter="url(#n2)" ${SWAY}/>`),
    'a rounded SVG': art(DOT, 'style="border-radius:40px"', '<rect width="400" height="300" fill="#26c"/>'),
    'padding in the SVG': art(DOT, 'style="width:180px;height:135px;padding:20px 30px;box-sizing:content-box"', '<rect width="400" height="300" fill="#26c"/>'),
    'margins of siblings': `<style>.stack>*+*{margin-top:30px}.stack img{margin:30px 0;border:5px solid #0a0}</style><div class="stack"><p>Paragraph</p>${art(DOT, 'style="height:90px"', '<rect width="400" height="300" fill="#26c"/>')}</div>`,
    'a parent without position, an absolute picture': `<section style="position:relative;height:180px"><div>${art(DOT, `${SLICE} style="position:absolute;inset:0;width:100%;height:100%"`, '<rect width="400" height="300" fill="#26c"/>')}</div></section>`,
    'an absolute sibling': `<section style="position:relative;height:170px"><div style="margin:20px;height:90px">${art(DOT, 'style="width:120px;height:90px"')}<button style="position:absolute;right:0;bottom:0">OK</button></div></section>`,
    'fill-box for everything': `<div class="around">${art(`<symbol id="gear" viewBox="0 0 100 100"><g fill="#26c">${[0, 45, 90, 135].map(a => `<rect x="42" y="5" width="16" height="90" transform="rotate(${a} 50 50)"/>`).join('')}<circle cx="50" cy="50" r="30"/></g></symbol><use href="#gear" x="20" y="20" width="150" height="150" ${SWAY}/>
        <g transform="rotate(20)" ${SWAY}><g transform="scale(.7)"><rect x="180" y="110" width="200" height="120" fill="#063"/><circle cx="240" cy="150" r="20" fill="#fff"/></g></g>`)}</div><style>.around *{transform-box:fill-box;transform-origin:center}</style>`,
    'fill-box in the symbol alone': `<style>.slant{transform-origin:50px 50px}</style>${art(`<symbol id="slant" viewBox="0 0 100 100"><g><rect class="slant" x="20" y="30" width="60" height="40" fill="#26c" transform="rotate(45)"/></g></symbol><use href="#slant" width="200" height="200" ${SWAY}/>`)}`,
    'fill-box deeper in a group and in a link': `<style>.self{transform-box:fill-box;transform-origin:center}</style>${art(`<g ${SWAY}><g><rect class="self" x="90" y="20" width="16" height="130" fill="#26c" transform="rotate(80)"/></g></g><a href="#x" ${SWAY}><rect class="self" x="260" y="140" width="16" height="130" fill="#d33" transform="rotate(80)"/></a>`)}`,
    'fill-box on a <use> with x and y': `<style>.self{transform-box:fill-box;transform-origin:center}</style>${art(`<defs><rect id="brick" width="90" height="50"/></defs><use class="self" href="#brick" x="40" y="60" fill="#26c" transform="rotate(30)" ${SWAY}/><use class="self" href="#brick" x="240" y="160" fill="#d33" transform="rotate(30)"/>`)}`,
    'underline from a group and a link': `<style>.links a{color:#06c;text-decoration:underline}.links text{fill:currentColor}</style><div class="links">${art(`<g font-size="60"><a href="#x"><text x="20" y="90" ${SWAY}>Stroke</text></a><g style="text-decoration:underline" fill="#c00"><text x="20" y="190" ${SWAY}>Page</text></g></g>`)}</div>`,
    'a nested SVG without a viewBox': art(`<svg x="150" y="90" width="200" height="150"><circle cx="50" cy="50" r="40" fill="#d33" ${SWAY}/><rect x="150" y="100" width="100" height="100" fill="#26c"/></svg>`),
    'filters from CSS': art(`<circle cx="80" cy="80" r="40" fill="#d33" style="filter:blur(14px)" ${SWAY}/><rect x="200" y="30" width="60" height="60" fill="#063" style="filter:drop-shadow(60px 40px 6px #06c)" ${SWAY}/><g style="filter:drop-shadow(-60px 30px 4px #a0a)"><rect x="200" y="190" width="60" height="60" fill="#e80" ${SWAY}/></g>`),
    'a text by letters with a space at the end, and an empty one': art(`<g font-size="44"><text x="20" y="70" fill="#d33" data-each="0" ${SWAY}>Space </text><text x="20" y="150" fill="#26c" data-each="0" ${SWAY}>
        New line
    </text><text x="20" y="200" data-each="0" ${SWAY}></text><text x="20" y="200" data-each="0" ${SWAY}> </text></g>`),
    'xlink:href': art(`<defs><rect id="brick2" width="90" height="50"/></defs><use xlink:href="#brick2" x="40" y="60" fill="#26c" ${SWAY}/><image xlink:href="/photo.svg" x="200" y="100" width="150" height="150" ${SWAY}/>`),
    'data-each inside data-each': art(`<g data-each="0" ${SWAY}><g data-each="0" transform="translate(60 20) rotate(15)" ${SWAY}><rect x="20" y="20" width="60" height="60" fill="#d33"/><circle cx="150" cy="50" r="30" fill="#26c"/></g></g>
        <g data-each="0" ${SWAY}><g transform="translate(90 200) rotate(-20)" ${SWAY}><rect width="60" height="60" fill="#063"/><circle cx="110" cy="30" r="30" fill="#e80"/></g></g><g data-each="0" transform="translate(200 260)" ${SWAY}><text data-each="0" transform="rotate(-9)" font-size="50" ${SWAY}>Label</text></g>`),
    'opacity of a group whose parts do not meet': art(`<g opacity=".5"><circle cx="60" cy="60" r="40" fill="#d33" ${SWAY}/><g opacity=".6"><rect x="250" y="30" width="80" height="80" fill="#26c" ${SWAY}/></g></g>`),
    'a picture in a link': `<div style="padding:20px;font-size:30px"><a href="#x">${art(DOT, 'style="width:160px;height:120px"')}</a></div>`,
};

// Shapes that turn into one another (shape: in data-keys).
/** The attributes a share u of the way from one to the other, as CSS counts two paths with the same commands. */
const midway = (from, to, u) => { const list = to.match(/-?[\d.]+/g); return from.replace(/-?[\d.]+/g, v => +(Number(v) + (list.shift() - v) * u).toFixed(4)); };
const cell = (i, inner) => `<g transform="translate(${i % 4 * 100} ${Math.floor(i / 4) * 100})">${inner}</g>`;
const STAR = 'M50 10L61 38 92 39 67 58 76 88 50 71 24 88 33 58 8 39 39 38z';
const STARS = [STAR, 'M50 22L70 30 88 50 70 70 50 78 40 90 20 80 30 50 12 30 40 40z'];
/** The element, its two ends, its look and the frame of its own shape, by which gradients and patterns go. */
const KIN = [
    ['path', `d="${STAR}"`, `d="${STARS[1]}"`, 'fill="url(#line)"', [8, 10, 84, 78]],
    ['path', 'd="M50 12C75 12 88 30 88 50S70 88 50 88 12 70 12 50 25 12 50 12z"', 'd="M50 25C60 5 95 20 80 45S75 95 45 75 5 80 20 45 40 45 50 25z"', 'fill="url(#ball)"', [12, 12, 76, 76]],
    ['path', 'd="M20 20L80 25 70 80 15 70z"', 'd="M30 10L90 50 50 90 10 40z"', 'fill="url(#tiles)" stroke="#fff" stroke-width="5"', [15, 20, 65, 60]],
    ['path', 'd="M20 20L80 25 70 80 15 70z"', 'd="M50 15L85 50 50 60 10 80z"', 'fill="url(#lines)" stroke="#a0f" stroke-width="9" stroke-linejoin="bevel"', [15, 20, 65, 60]],
    ['path', 'd="M15 75L50 20 85 75z"', 'd="M30 85L20 15 80 45z"', 'fill="rgb(255 220 0 / .5)" stroke="#4bf" stroke-opacity=".6" stroke-width="14" stroke-linejoin="round"', [15, 20, 70, 55]],
    ['path', 'd="M10 80L30 20 50 80 70 20 90 80"', 'd="M10 30L30 80 50 30 70 60 90 20"', 'fill="none" stroke="url(#line)" stroke-width="6"', [10, 20, 80, 60]],
    ['path', 'd="M12 60Q30 10 50 50T88 40"', 'd="M12 30Q40 90 50 50T88 80"', 'fill="none" stroke="#7d5" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"', []],
    ['path', 'd="M20 80V30H60L85 55"', 'd="M30 70V15H80L60 85"', 'fill="none" stroke="#f60" stroke-width="10" stroke-linecap="square" stroke-miterlimit="1.5"', []],
    ['path', 'd="M50 8L76 90 6 38 94 38 24 90z"', 'd="M50 20L90 80 10 50 90 30 30 95z"', 'fill="#e4c" fill-rule="evenodd" stroke="#fff" stroke-width="8" paint-order="stroke"', []],
    ['path', 'd="M10 10H90V90H10zM30 30V70H70V30z"', 'd="M20 15H95V80H5zM40 35V60H60V45z"', 'fill="#fd0" stroke="#e00" stroke-width="8" opacity=".5"', []],
    ['circle', 'cx="50" cy="50" r="20"', 'cx="60" cy="40" r="35"', 'fill="#c3c" stroke="url(#line)" stroke-width="7"', [30, 30, 40, 40]],
    ['rect', 'x="20" y="25" width="40" height="30" rx="6"', 'x="10" y="30" width="80" height="60" rx="25"', 'fill="#0a5" stroke="#aaf" stroke-width="3"', []],
];
/** All of KIN as a motion, or as a plain SVG a share u of the way. */
const kin = (u) => `<defs><linearGradient id="line"><stop stop-color="#f43"/><stop offset="1" stop-color="#36f"/></linearGradient><radialGradient id="ball"><stop stop-color="#fff"/><stop offset="1" stop-color="#06c" stop-opacity=".3"/></radialGradient>
    <pattern id="tiles" width=".25" height=".25"><path d="M0 0h9v9h-9z" fill="#fd0"/><circle cx="9" cy="9" r="5" fill="#06c"/></pattern><pattern id="lines" patternUnits="userSpaceOnUse" width="9" height="9" patternTransform="rotate(30)"><path d="M0 0h9v4h-9z" fill="#0c8"/></pattern>
    ${KIN.map(([tag, , to, , [x, y, w, h]], i) => `<${tag} id="to${i}" ${to}/><linearGradient id="line${i}" href="#line" gradientUnits="userSpaceOnUse" x1="${x}" x2="${x + w}" y1="0" y2="0"/><radialGradient id="ball${i}" href="#ball" gradientUnits="userSpaceOnUse" cx="${x + w / 2}" cy="${y + h / 2}" r="${w / 2}"/><pattern id="tiles${i}" href="#tiles" patternUnits="userSpaceOnUse" x="${x}" y="${y}" width="${w / 4}" height="${h / 4}"/>`).join('')}</defs>
    ${KIN.map(([tag, from, to, look], i) => cell(i, u === undefined ? `<${tag} ${from} ${look} data-move="keys" data-every="10" data-keys="0 linear; 100 shape:#to${i}"/>` : `<${tag} ${midway(from, to, u)} ${look.replace(/#(line|ball|tiles)\)/g, `#$1${i})`)}/>`)).join('')}`;

// ---------- tests ----------
const fail = (text) => { throw new Error(text); };
const near = async (b, x, y, mean, far, what, limit) => {
    const d = await compare(b, x, y, limit);
    if (process.env.SHOTS && (d.mean > mean || d.far > far)) { const n = `${process.env.SHOTS}/${b.kind}-${what.replace(/\W+/g, '_').slice(0, 50)}`; writeFileSync(`${n}-a.png`, Buffer.from(x, 'base64')); writeFileSync(`${n}-b.png`, Buffer.from(y, 'base64')); }
    if (d.mean > mean || d.far > far) fail(`${what}: average difference ${d.mean.toFixed(3)}, far ${(d.far * 100).toFixed(3)} %`); };
const load = (b) => b.run("import('/motion/motion.js').then(m => (window.api = m, 1))");
const start = async (b, html, query = '') => {
    await b.go(root + query);
    b.logs.length = 0; // only now: Firefox reports an import interrupted by leaving the previous page
    for (let i = 0; i < 40 && !await b.run('window.ready || 0'); i += 1) await sleep(50);
    await b.run(`(show(${JSON.stringify(html)}), 1)`);
};
const staged = async (b, count = 1) => { for (let i = 0; i < 160; i += 1) { if (await b.run("document.querySelectorAll('.is-motion').length") >= count) return; await sleep(50); } fail(`the scene did not start: ${b.logs.join(' | ')}`); };
const quiet = (b) => { const bad = b.logs.filter(l => /EXCEPTION|wingbeat:/.test(l)); if (bad.length) fail(bad.join(' | ')); };
/** A square that is absent for the first 5 seconds, and a card that dies in the ninth: the motion should go on, not start from the beginning. */
const LATE = '<rect x="150" y="50" width="100" height="100" fill="#fd0" data-move="keys" data-every="100" data-keys="0 alpha:0; 5 alpha:0; 6; 100"/></svg>';
const burn = async (b, lose) => {
    await seek(b, 9); await seek(b, false);
    await b.run(`(document.querySelector('canvas').old=1,${lose},1)`);
    for (let i = 0; i < 60 && await b.run("document.querySelector('canvas')?.old ?? 1"); i += 1) await sleep(50);
    await staged(b); const dots = await b.run('devicePixelRatio'); await expect(b, 'motion after losing the card', [300 * dots, 150 * dots, YELLOW]);
};
/** Stops the picture at second t. The painter's answer comes after it has painted: on a busy computer that takes longer than any fixed pause. */
const seek = async (b, t, i = 0) => {
    const mode = await b.run(`(async()=>{const mode=api.seek(document.querySelectorAll('svg[data-motion]')[${i}],${t});await Promise.race([api.stats(),new Promise(r=>setTimeout(r,3000))]);return mode})()`);
    await sleep(120);
    return mode;
};
const compare = (b, x, y, limit = 24) => b.run(`diff(${JSON.stringify(x)}, ${JSON.stringify(y)}, ${limit})`);

/** The colours of the screen at the given places. */
const colors = async (b, points, shot) => b.run(`(async()=>{const i=new Image();i.src='data:image/png;base64,${shot || await b.shot()}';await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);return ${JSON.stringify(points)}.map(([x,y])=>[...g.getImageData(x,y,1,1).data].slice(0,3))})()`);
const alike = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 30);
/** At every point [x, y, colour] there should be that colour. */
const expect = async (b, what, ...points) => (await colors(b, points)).forEach((c, i) => { const [x, y, want] = points[i]; if (!alike(c, want)) fail(`${what}: at (${x}, ${y}) there is ${c} instead of ${want}`); });
const [YELLOW, RED, BLUE, GREEN, NIGHT, WHITE] = [[255, 221, 0], [238, 0, 0], [0, 0, 238], [0, 170, 85], [10, 16, 32], [255, 255, 255]];
/** How many frames the painters draw in half a second. */
const pace = (b) => b.run('(async()=>{const a=(await api.stats()).drawn;await new Promise(r=>setTimeout(r,500));return (await api.stats()).drawn-a})()');
/** How many sharp edges there are: the sum of the squared differences of neighbouring pixels. */
const edges = (b, shot) => b.run(`(async()=>{const i=new Image();i.src='data:image/png;base64,${shot}';await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);const d=g.getImageData(0,0,i.width,i.height).data,row=4*i.width;let sum=0;for(let k=0;k<d.length-row;k+=4)sum+=(d[k]-d[k+4])**2+(d[k]-d[k+row])**2;return sum})()`);
/** How many MB the only moving element of the picture takes. */
const weight = async (b, html) => { await start(b, html); await load(b); await staged(b); return b.run("api.stats(document.querySelector('svg')).then(rows=>rows.find(r=>r.move!=='whole scene').megabytes)"); };
const FLOAT = '<circle cx="60" cy="60" r="30" fill="#fd0" data-move="float"/>';
const MANY = `<g>${Array.from({ length: 12 }, (_, i) => `<circle cx="${20 + i * 30}" cy="280" r="9" fill="#4bf" data-move="float" data-by="4"/>`).join('')}</g>`;
/** For the page: the engine takes a break wherever it can, and in each the page gets its turn: inBreak(which break). After steady = 1 only where it has to. */
const BREAKS = `const pass=ms=>new Promise(r=>setTimeout(r,ms));{const now=performance.now.bind(performance);let on=0,n=0;performance.now=()=>now()+(window.steady?on:on+=9);
    Object.defineProperty(globalThis,'scheduler',{configurable:true,value:{yield:async()=>{await pass(0);await window.inBreak?.(n+=1)}}})}`;
/** For the page: does this in a frame callback right after the first one that the engine asks for, or (now) at once when the engine asks. */
const AFTER = (what, now) => `{const next=window.requestAnimationFrame;window.requestAnimationFrame=(f)=>{const id=next(f);window.requestAnimationFrame=next;${now ? 'queueMicrotask' : 'next'}(()=>{${what}});return id};}`;
const FLOAT_CLEAR = dark(FLOAT).replace('fill="#0a1020"', 'fill="none"');

/** Waits until the motion ends and the image is like the reference: on a loaded machine that takes longer. */
const until = async (b, want, what) => {
    for (let i = 0; i < 25; i += 1) { await sleep(200); const d = await compare(b, want, await b.shot()); if (d.mean < .02 && d.far < .0001) return; }
    await near(b, want, await b.shot(), .02, .0001, what);
};

const TESTS = {
    async 'comparing images: another size and a crop outside the image are errors, not a match'(b) {
        await start(b, '');
        const image = "((w,h,c)=>{const e=document.createElement('canvas');e.width=w;e.height=h;const g=e.getContext('2d');g.fillStyle=c;g.fillRect(0,0,w,h);return e.toDataURL().split(',')[1]})";
        const ask = (one, two, crops = 'undefined') => b.run(`diff(${image}(...${JSON.stringify(one)}),${image}(...${JSON.stringify(two)}),9,${crops}).then(d=>JSON.stringify(d),e=>'error: '+e.message)`);
        for (const [what, ...how] of [['lower', [20, 20, '#000'], [20, 10, '#000']], ['taller', [20, 10, '#000'], [20, 20, '#fff']], ['narrower', [20, 20, '#000'], [10, 20, '#000']], ['a crop past the edge', [20, 20, '#000'], [20, 20, '#000'], '[[0,15,20,10]]'], ['a crop with a fraction', [20, 20, '#000'], [20, 20, '#fff'], '[[0,.5,20,10]]'], ['an empty crop', [20, 20, '#000'], [20, 20, '#fff'], '[[5,5,0,0]]']]) {
            const got = await ask(...how);
            if (!got.startsWith('error')) fail(`${what}: ${got}`);
        }
        const [same, all, part] = [await ask([20, 20, '#000'], [20, 20, '#000']), await ask([20, 20, '#000'], [20, 20, '#fff']), await ask([20, 20, '#000'], [20, 20, '#fff'], '[[10,10,10,10]]')].map(v => JSON.parse(v));
        if (same.far || same.mean || all.far !== 1 || all.mean !== 255 || part[0].far !== 1) fail(`counts wrong: ${JSON.stringify([same, all, part])}`);
    },
    async 'at rest it looks like a plain SVG'(b) {
        const ways = [[true, ''], [false, ''], [true, 'viewBox="20 10 300 200" preserveAspectRatio="xMidYMid slice"'], [false, 'viewBox="-30 0 500 300" preserveAspectRatio="xMinYMax meet"'], [true, 'viewBox="0 0 400 300" preserveAspectRatio="none"', 'width:533.5px;height:301.3px;margin:7.3px']];
        for (const dpr of [1, 2]) {
            await b.view(1000, 700, dpr);
            for (const [back, attrs, style] of ways) { // a fractional position: the engine moves the picture to a whole pixel, hence the looser threshold
                await start(b, sprites(back, attrs, style));
                const plain = await b.shot();
                await load(b); await staged(b);
                const pixels = await seek(b, 0);
                if (pixels !== back) fail(`wrong painter (pixels=${pixels}) for ${attrs}`);
                await near(b, plain, await b.shot(), ...(style ? [.8, .009] : [.35, .006]), `dpr ${dpr} ${attrs || 'default'} background=${back}`);
                quiet(b);
            }
        }
        await b.view(1000, 700, 1);
    },
    async 'output of editors, CSS and the page layout: the engine paints the same as a plain SVG'(b) {
        const names = Object.keys(ODD);
        const bad = [];
        for (const part of [names.slice(0, 12), names.slice(12, 24), names.slice(24)].filter(part => part.length)) {
            await start(b, `<style>.cell{float:left;width:240px;height:180px;margin:0 6px 6px 0;overflow:hidden}svg[data-motion]{width:240px;height:180px}</style>${part.map(name => `<div class="cell">${ODD[name]}</div>`).join('')}`);
            if (part.some(name => ODD[name].includes('/photo.svg'))) await sleep(300);
            const plain = await b.shot();
            await load(b); await staged(b, part.length).catch(() => {});
            const still = await b.run("[...document.querySelectorAll('.cell')].map(e=>e.querySelector('.is-motion')?0:1)");
            await b.run("(document.querySelectorAll('svg[data-motion]').forEach(svg=>api.seek(svg,0)),1)"); await sleep(200);
            const now = await b.shot();
            const crops = "[...document.querySelectorAll('.cell')].map(e=>e.getBoundingClientRect()).map(r=>[r.x,r.y,r.width,r.height])";
            const wrong = (await b.run(`diff('${plain}','${now}',40,${crops})`)).map(({ mean, far }, i) => (still[i] ? `${part[i]} (still)` : mean > .8 || far > .006 ? `${part[i]} (${mean.toFixed(2)}, ${(far * 100).toFixed(2)} %)` : '')).filter(Boolean);
            if (process.env.SHOTS) for (const [way, shot] of [['svg', plain], ['engine', now]]) writeFileSync(`${process.env.SHOTS}/${b.kind}-cells${names.indexOf(part[0])}-${way}.png`, Buffer.from(shot, 'base64'));
            bad.push(...wrong);
        }
        if (bad.length) fail(bad.join('; '));
        quiet(b);
    },
    async 'enlargement (CSS zoom): the same sizes and widths, although Safari gives them scaled down'(b) {
        await start(b, `<div style="zoom:1.5"><svg data-motion viewBox="0 0 400 300" style="width:400px;height:300px"><rect width="400" height="300" fill="#0a1020"/><circle cx="100" cy="75" r="50" fill="#fd0" stroke="#e00" stroke-width="30" ${SWAY}/></svg></div>`);
        await load(b); await staged(b);
        if (!await seek(b, 0)) fail('a scene without the pixel painter');
        await expect(b, 'circle', [150, 112, YELLOW], [198, 112, YELLOW], [207, 112, RED], [243, 112, RED], [252, 112, NIGHT]);
    },
    async 'motion.css arrives after the first scene: the layers lie on the picture and have its size'(b) {
        await start(b, `<style>canvas{margin:9px}</style><div style="zoom:1.5"><svg data-motion viewBox="0 0 400 300" style="width:400px;height:300px"><rect width="400" height="300" fill="#0a1020"/><circle cx="100" cy="75" r="50" fill="#fd0" stroke="#e00" stroke-width="30" ${SWAY}/></svg></div>`);
        await b.run("(window.sheet=document.querySelector('link'),sheet.remove(),1)");
        await load(b); await staged(b);
        await b.run("new Promise(r=>{sheet.onload=()=>r(1);document.head.append(sheet)})");
        await seek(b, 0);
        await expect(b, 'circle', [150, 112, YELLOW], [198, 112, YELLOW], [207, 112, RED], [243, 112, RED], [252, 112, NIGHT]);
    },
    async 'the Content-Security-Policy from docs/guide.md breaks nothing, and without wasm-unsafe-eval or a worker the page still moves'(b) {
        const scene = mode => `<style>${FACES('Face')}</style><script nonce="once">window.blocked=[];addEventListener('securitypolicyviolation',e=>blocked.push(e.violatedDirective+' '+e.blockedURI))</script>${dark(`<image href="/photo.svg" x="20" y="20" width="120" height="120" data-move="float" data-by="30"/><text x="160" y="90" font-family="Face" font-weight="800" font-size="60" fill="#fd0" data-move="sway" data-by="20">Żuk</text>
            <path d="M20 200H380" stroke="#0a5" stroke-width="30" data-move="keys" data-every="8" data-keys="0 linear; 100" data-draw/>${mode ? '' : EFFECTS.mesh.replace('height="300"', 'y="230" height="70"')}`).replace('data-motion', `data-motion="${mode}"`)}`;
        // The import map and the page's start script are written into the HTML, so they have a nonce, and through it goes the stylesheet too, which
        // the import map gives as data:.
        const docs = "default-src 'self'; script-src 'self' 'nonce-once' 'wasm-unsafe-eval'; worker-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'";
        const shots = {};
        for (const [what, mode, policy] of [['without a header', ''], ['canvas without a header', 'canvas'], ['docs/guide.md', '', docs], ['without WASM', '', docs.replace(" 'wasm-unsafe-eval'", '')], ['without a worker', '', docs.replace("worker-src 'self'", "worker-src 'none'")]]) {
            const name = `${b.kind}-csp-${Object.keys(shots).length}`;
            if (policy) policies.set(name, policy);
            const wasm = what !== 'without WASM';
            b.logs.length = 0;
            await b.go(stamped(name, scene(wasm ? mode : 'canvas').replace('data-motion="canvas"', `data-motion="${mode}"`))); await staged(b); await sleep(300);
            if (await seek(b, 5) !== (wasm && !mode)) fail(`${what}: wrong painter`);
            shots[what] = await b.shot();
            await seek(b, false);
            if (!await pace(b)) fail(`${what}: nothing moves`);
            const blocked = await b.run('blocked');
            if (what === 'without a worker' ? (await b.run('api.stats()')).worker : blocked.length) fail(`${what}: blocked ${blocked}`);
            const told = b.logs.filter(l => l.includes('wingbeat:'));
            if (wasm ? told.length : told.length !== 1) fail(`${what}: ${told.join(' | ') || 'without a warning'}`);
        }
        await b.go(root);
        for (const [what, like] of [['docs/guide.md', 'without a header'], ['without a worker', 'without a header'], ['without WASM', 'canvas without a header']]) await near(b, shots[like], shots[what], .02, .0005, what);
    },
    async 'running out of memory in one scene does not take the effects from the next ones'(b) {
        await start(b, dark(EFFECTS.aurora + FLOAT));
        await b.run("(()=>{window.Worker=class{constructor(){throw 1}};const M=WebAssembly.Memory.prototype,grow=M.grow;let first=true;M.grow=function(n){if(first){first=false;throw new RangeError('out of memory')}return grow.call(this,n)}})()");
        await load(b); await staged(b);
        await b.run(`(document.body.insertAdjacentHTML('beforeend',${JSON.stringify(dark(EFFECTS.fog + FLOAT))}),api.scan(),1)`); await staged(b, 2);
        const pixels = [await seek(b, 1, 0), await seek(b, 1, 1)];
        if (`${pixels}` !== 'false,true') fail(`pixel painter: ${pixels}`);
        if (b.logs.filter(l => l.includes('out of memory')).length !== 1) fail(b.logs.join(' | '));
    },
    async 'a kernel miscompiled by the browser: the scene comes back on the same canvas, and when it fails again the SVG remains'(b) {
        for (const ill of [1, 2]) { // how many times the browser compiles badly
            await b.go(root);
            await start(b, dark(EFFECTS.aurora + FLOAT));
            await b.run(`(()=>{window.Worker=class{constructor(){throw 1}};window.due=false;const {compile,instantiate}=WebAssembly,born=new Map();let n=0;
                WebAssembly.compile=async(code)=>{const m=await compile(code);if(WebAssembly.Module.exports(m).some(e=>e.name==='spread'))born.set(m,n+=1);return m};
                WebAssembly.instantiate=async(m,env)=>{const K=await instantiate(m,env);return born.get(m)<=${ill}?{exports:{...K.exports,spread(...how){if(window.due)throw new WebAssembly.RuntimeError('bad code');return K.exports.spread(...how)}}}:K}})()`);
            await load(b); await staged(b);
            await b.run("(window.first=document.querySelector('canvas.motion-layer'),window.gone=0,new MutationObserver(()=>{window.gone+=!document.querySelector('svg.is-motion')}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['class']}),window.due=true,1)");
            await sleep(1500);
            const [same, gone, plays] = await b.run("[document.querySelector('canvas.motion-layer')===window.first,window.gone,document.querySelectorAll('svg.is-motion').length]");
            const told = b.logs.filter(l => l.includes('wingbeat:')).length;
            if (told !== ill || (ill > 1 ? plays : !same || gone || !plays || await seek(b, 1) !== true)) fail(`${ill} bad: the same canvas ${same}, disappearances ${gone}, playing ${plays}, warnings ${told}`);
        }
    },
    async 'what the engine cannot render it says so about, and the picture stays'(b) {
        const cases = [
            ['cannot reach into another file', dark(`<use href="/signs.svg#heart"/>${FLOAT}`)],
            ['<foreignObject>', dark(`<foreignObject width="90" height="40"><p>HTML</p></foreignObject>${FLOAT}`)],
            ['needs viewBox', `<svg data-motion width="600" height="450"><rect width="600" height="450" fill="#0a1020"/><circle cx="90" cy="90" r="45" fill="#fd0" data-move="float"/></svg>`],
            ['non-scaling-stroke', dark(`<path d="M0 200h400" stroke="#0a5" vector-effect="non-scaling-stroke"/>${FLOAT}`), true],
            ['the background does not cover the whole picture', dark(FLOAT).replace('height="320"', 'height="250"'), true],
            ['give the SVG an aspect-ratio', dark(FLOAT).replace('width:600px', 'width:800px').replace('data-motion', 'data-motion preserveAspectRatio="xMinYMin"').replace(/ y="-9" width="420"/, ' y="-9" width="409"'), true],
            ['data-density needs data-move', dark(`<g data-move="spin"><rect data-density=".2" x="180" y="130" width="40" height="40" fill="#0a5"/></g>${FLOAT}`), true],
            ['display: none on a group', dark(`<g style="display:none"><rect data-move="spin" x="180" y="130" width="40" height="40" fill="#0a5"/></g>${FLOAT}`), true],
            ['put them on the parent', dark(FLOAT).replace('style="', 'style="border:5px solid #0a5;box-sizing:border-box;'), true],
        ];
        for (const [want, html, runs] of cases) {
            await start(b, html); await load(b); await (runs ? staged(b) : sleep(600));
            const told = b.logs.filter(l => l.includes('wingbeat:'));
            if (told.length !== 1 || !told[0].includes(want)) fail(`${want}: ${told.join(' | ') || 'silence'}`);
            await expect(b, want, [90, 90, YELLOW], [300, 340, NIGHT]);
        }
    },
    async 'a scrolling frame and a carousel: the entrance goes by the part that is visible, and scroll by their scrolling'(b) {
        const shown = () => b.run("document.querySelector('svg').matches('.is-shown')");
        const slip = async (side, to) => { await b.run(`(document.querySelector('main').${side}=${to},1)`); await sleep(250); };
        const gap = '<div style="flex:0 0 700px;height:700px"></div>';
        for (const [side, style, before, after] of [['scrollTop', 'height:400px;overflow:auto', 420, 470], ['scrollLeft', 'width:600px;display:flex;overflow-x:auto', 250, 320]]) {
            await start(b, `<main style="${style}">${gap}${dark(ENTRY)}${gap}</main>`); await load(b); await staged(b);
            await slip(side, before);
            if (await shown()) fail(`${side}: entered when less than a third is visible`);
            await slip(side, after);
            if (!await shown()) fail(`${side}: did not enter although a third is visible`);
        }
        await start(b, `<style>html,body{height:100%;overflow:hidden}</style><main style="height:450px;overflow:auto">${gap}${dark('<rect x="20" y="20" width="40" height="40" fill="#fd0" data-move="scroll" data-keys="0 linear; 100 x:300"/>')}${gap}</main>`); await load(b); await staged(b);
        await slip('scrollTop', 700); await sleep(500);
        await expect(b, 'halfway there', [285, 60, YELLOW], [60, 60, NIGHT], [510, 60, NIGHT]);
    },
    async 'overflow on body and a wrapper: entrances and motion led by scrolling follow the page'(b) {
        const gap = '<div style="height:1500px"></div>';
        const glow = down => `<i style="position:absolute;left:0;bottom:-${down}px;width:9px;height:${down + 9}px"></i>`;
        const both = dark(`${ENTRY}<rect y="200" width="40" height="40" fill="#e00" data-move="scroll" data-keys="0 linear; 100 x:350"/>`);
        for (const [name, html] of Object.entries({
            'body as tall as the window': `<style>html,body{height:100%}body{overflow-x:hidden}</style>${gap}${both}${gap}`,
            'a glow under the wrapper': `<div style="position:relative;overflow-x:hidden">${gap}${both}${gap}${glow(30)}</div>`,
            'a shadow in a carousel': `${gap}<div style="overflow-x:auto"><div style="position:relative;width:1200px">${both}${glow(2)}</div></div>${gap}`,
            'a frame the picture sticks out of': `${gap}<section style="position:relative;height:450px"><div style="overflow:hidden">${both.replace(/^<div[^>]*>|<\/div>$/g, '').replace('style="', 'style="position:absolute;top:0;')}</div></section>${gap}`,
        })) {
            await start(b, html); await load(b); await b.run('(scrollTo(0,1400),1)'); await staged(b); await sleep(500);
            await expect(b, name, [300, 250, YELLOW], [15, 430, NIGHT], [300, 430, RED]);
        }
        await start(b, `<style>html,body{height:100%;overflow:hidden}</style><main style="height:400px;overflow:auto">${both}<div style="height:90px"></div></main>`); await load(b); await staged(b);
        await b.run("(document.querySelector('main').scrollTop=140,1)"); await sleep(400);
        await expect(b, 'a short panel on a page that stands still', [15, 190, NIGHT], [190, 190, RED]);
    },
    async 'something with position: absolute beside the picture: it stays in place, and the layers stay with the picture'(b) {
        const label = '<span id="beside" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)">Description</span>';
        const badge = '<i id="beside" style="position:absolute;right:5px;bottom:5px;width:20px;height:20px"></i>';
        const scene = dark('').replace(/^<div[^>]*>|<\/div>$/g, '').replace('<rect ', '<rect data-move="mesh" '); // mesh: a canvas over the whole picture
        const space = '<div style="height:900px"></div>';
        const hidden = '<i id="beside" style="display:none;position:absolute;right:5px;top:5px"></i>';
        const card = css => `<section style="position:relative;padding:50px"><div id="x" style="padding:20px;${css}">${scene}${hidden}</div></section>`;
        const lift = "x.style.transform='translateY(30px)'";
        const spots = () => b.run("['svg','canvas','#beside'].map(q=>document.querySelector(q).getBoundingClientRect()).map(r=>[r.left,r.top])");
        for (const [name, html, act] of [
            ['panel', `<div id="x" style="height:400px;overflow:auto">${scene}${label}${space}</div>`, 'x.scrollTop=90'],
            ['a column sliding in', `<section style="position:relative;padding:50px"><div id="x" style="transform:translateY(40px)">${scene}${badge}</div></section>`, "x.style.transform='none'"],
            ['a message on a short page', `<style>body{min-height:100vh}</style><p id="x" style="height:60px;margin:0"></p><main>${scene}${label}</main>`, 'x.remove()'],
            ['a message in a section of fixed height', `<section style="position:relative;height:650px"><p id="x" style="height:60px;margin:0"></p><div>${scene}${badge}</div></section>`, 'x.remove()'],
            ['a new message in the section', `<section style="position:relative;height:650px"><p id="x" style="margin:0"></p><div>${scene}${badge}</div></section>`, `x.insertAdjacentHTML('beforebegin','<p style="height:60px;margin:0"></p>')`],
            ['a margin above the parent in a section of fixed height', `<section style="position:relative;height:650px"><p id="x" style="height:20px;margin:0"></p><div>${scene}${badge}</div></section>`, "x.style.marginBottom='45px'"],
            ['a card under the cursor', card(''), lift],
            ['a card under the cursor, right-to-left writing', card('direction:rtl'), lift],
            ['a card under the cursor, the picture in the middle', card('display:flex;justify-content:center;align-items:center;height:560px'), lift],
            ['a card under the cursor in a tilted section', card('').replace('style="', 'style="rotate:3deg;'), lift],
            ['only body scrolls', `<style>html,body{height:100%;overflow-x:hidden}</style><main id="x">${scene}${hidden}${space}</main>`, 'document.body.scrollTop=90'],
            ['only body scrolls, the picture straight in it', `<style>html,body{height:100%;overflow-x:hidden}</style><i id="x"></i>${scene}${hidden}${space}`, 'document.body.scrollTop=90'],
            ['overflow-x on html and on a body without a height', `<style>html,body{overflow-x:hidden}</style><main id="x">${scene}${badge}${space}</main>`, 'scrollTo(0,90)'],
            ['the picture straight in body', `<p id="x" style="height:60px;margin:0"></p>${scene}${badge}${space}`, 'x.remove()'],
        ]) {
            await start(b, html); const plain = await b.run("(()=>{const r=document.querySelector('#beside').getBoundingClientRect();return [r.left,r.top]})()");
            await load(b); await staged(b); await sleep(400); // the engine checks once more a moment after the build
            const [svg, canvas, beside] = await spots();
            if (`${plain}` !== `${beside}`) fail(`${name}: the sibling stood at ${plain} and stands at ${beside}`);
            if (Math.hypot(canvas[0] - svg[0], canvas[1] - svg[1]) > (name.includes('tilted') ? 1.6 : .8)) fail(`${name}: the picture is at ${svg} and the layer at ${canvas}`);
            await b.run(`(${act},1)`); await sleep(900);
            const [to, now] = await spots();
            if (Math.hypot(to[0] - svg[0], to[1] - svg[1]) < 20) fail(`${name}: the picture has not moved`);
            const off = Math.hypot(now[0] - canvas[0] - to[0] + svg[0], now[1] - canvas[1] - to[1] + svg[1]);
            if (off > .1) fail(`${name}: the layer is ${off} px off the picture`);
        }
        const menu = `<section style="position:relative;height:600px"><div style="padding:30px">${scene}<i id="beside" style="display:none;position:absolute;right:5px;bottom:5px;width:20px;height:20px"></i></div></section>`;
        const shown = "(()=>{const e=document.querySelector('#beside');e.style.display='block';const r=e.getBoundingClientRect();return [r.left,r.top]})()";
        await start(b, menu); const plain = await b.run(shown);
        await start(b, menu); await load(b); await staged(b);
        if (`${plain}` !== `${await b.run(shown)}`) fail('a hidden menu opens in a different place');
        quiet(b);
        await start(b, `<div style="position:relative;padding-top:20px"><div style="overflow:hidden">${scene}<p style="position:relative">${hidden}</p></div></div>`); await load(b); await staged(b);
        quiet(b); // the menu has its own position: relative, so the picture does not disturb it and there is nothing to warn about
        await start(b, `<div style="position:relative;padding-top:20px"><div style="height:300px;overflow:hidden">${scene.replace(' data-move="mesh"', '').replace('</svg>', `${FLOAT}</svg>`)}${badge.replace('bottom', 'top')}</div></div>`); await load(b); await staged(b); await seek(b, 0);
        await expect(b, 'picture clipped by a frame', [300, 310, NIGHT], [300, 330, WHITE]);
        if (!b.logs.some(l => l.includes('a position: absolute element beside the picture'))) fail('a shifted badge without a warning');
    },
    async 'the page moves the layer itself while the scene is being built: afterwards it lies on the picture'(b) {
        const scene = dark('').replace('<rect ', '<rect data-move="mesh" '); // mesh: a canvas over the whole picture
        await start(b, `<style id="slidein">canvas{transform:translate(20px,40px)}</style><div style="padding:30px">${scene}</div>`); await load(b); await staged(b);
        await b.run("(document.querySelector('#slidein').remove(),1)"); await sleep(200);
        const off = await b.run("(()=>{const [a,b]=['svg','canvas'].map(q=>document.querySelector(q).getBoundingClientRect());return Math.hypot(a.left-b.left,a.top-b.top)})()");
        if (off > .8) fail(`the layer is ${off} px off the picture`);
        quiet(b);
    },
    async 'focus inside the picture shows on the scene'(b) {
        await start(b, `<div style="padding:20px">${dark(`<a href="#aim"><rect x="100" y="100" width="150" height="60" fill="#26c"/></a>${FLOAT}`)}</div>`); await load(b); await staged(b); await seek(b, 0);
        const plain = await b.shot();
        await b.run("(document.querySelector('svg a').focus({focusVisible:true}),1)"); await sleep(150);
        if (!await b.run("document.querySelector('svg a').matches(':focus-visible')")) return 'focus from JS does not show here';
        if ((await compare(b, plain, await b.shot())).far < .0015) fail('there is no outline');
    },
    async 'CSS transition and hiding states with opacity: the engine reads the final look'(b) {
        const rules = ['opacity:0}[data-state=a] [data-when=a],[data-state=b] [data-when=b]{opacity:1', 'visibility:hidden;transition:visibility .5s}[data-state=a] [data-when=a],[data-state=b] [data-when=b]{visibility:visible'];
        for (const rule of rules) {
            await start(b, `<style>[data-when]{${rule}}</style>${dark(`<circle data-when="a" cx="60" cy="60" r="30" fill="#e00" data-move="float"/><circle data-when="b" cx="200" cy="60" r="30" fill="#fd0" data-move="float"/>`).replace('data-motion', 'data-motion data-state="a"')}`);
            await load(b); await staged(b); await seek(b, 0); await expect(b, 'state a', [90, 90, RED], [300, 90, NIGHT]);
            await b.run("(document.querySelector('svg').dataset.state='b',1)"); await sleep(400);
            await expect(b, `state b at ${rule.slice(0, 20)}`, [90, 90, NIGHT], [300, 90, YELLOW]);
        }
        await start(b, `<style>svg *{transition:fill .5s}.z{fill:#e00}.night .z{fill:#fd0}</style>${dark('<circle class="z" cx="60" cy="60" r="30" data-move="float"/>')}`); await load(b); await staged(b); await seek(b, 0);
        await b.run("(document.body.className='night',api.refresh(document.querySelector('svg')),1)"); await sleep(700);
        await b.run("(document.body.className='',1)");
        await expect(b, 'after a change of theme and refresh()', [90, 90, YELLOW]);
    },
    async 'building does not download a photo again just by copying the picture'(b) {
        const address = `/${b.kind}-copy/photo.svg`;
        await start(b, dark(`<image href="${address}" width="90" height="90"/>${FLOAT}`)); await load(b); await staged(b); await sleep(200);
        const asked = hits.filter(h => h === address).length; // the page and the engine
        if (asked > 2) fail(`${asked} downloads`);
    },
    async 'a large symbol under a fill-box rule is copied for testing once, not for every element'(b) {
        const teeth = Array.from({ length: 60 }, (_, i) => `<rect x="${i}" y="40" width="9" height="20" fill="#fd0" transform="rotate(${i * 6})"/>`).join('');
        await start(b, `<style>.around *{transform-box:fill-box;transform-origin:center}</style><div class="around">${dark(`<symbol id="disc" viewBox="0 0 100 100">${teeth}</symbol><use href="#disc" width="200" height="200" ${SWAY}/>`)}</div>`);
        await b.run('(window.copies=0,new MutationObserver(l=>{for(const m of l)copies+=m.addedNodes.length}).observe(document.documentElement,{childList:true}),1)');
        await load(b); await staged(b);
        if (await b.run('copies') > 1) fail(`${await b.run('copies')} copies of the symbol`);
        quiet(b);
    },
    async 'a photo disappears from memory together with its scene'(b) {
        const address = '/returned/photo.svg';
        const asked = () => hits.filter(h => h === address).length;
        await start(b, dark(`<image href="${address}" width="90" height="90"/>${FLOAT}`)); await load(b); await staged(b);
        const first = asked();
        await b.run(`(window.kept=document.body.innerHTML,document.body.innerHTML='',api.scan(),1)`); await sleep(100);
        await b.run(`(show(${JSON.stringify(dark(`<image href="${address}" width="90" height="90"/>${FLOAT}`))}),api.scan(),1)`); await staged(b);
        if (asked() === first) fail('after returning nobody asked for the photo: it stayed in memory');
    },
    async 'the layers follow the picture: a new sibling and a display: contents parent on a scrolled page'(b) {
        const apart = () => b.run("(()=>{const [a,c]=['svg','canvas'].map(q=>document.querySelector(q).getBoundingClientRect().top);return Math.abs(a-c)})()");
        const scene = dark(FLOAT.replace('data-move', 'opacity="1" data-move')).replace('<rect ', '<rect data-move="mesh" '); // mesh: a canvas over the whole picture
        await start(b, `<div id="steady" style="height:460px">${scene.replace(/^<div[^>]*>|<\/div>$/g, '')}</div>`); await load(b); await staged(b);
        const was = await apart();
        await b.run("(document.getElementById('steady').insertAdjacentHTML('afterbegin','<p style=\"height:80px;margin:0\">Message</p>'),1)"); await sleep(700);
        if (await apart() > was + 1) fail(`after a new sibling the layer is ${await apart()} px off`);
        await start(b, `<div style="height:700px"></div><div style="display:contents">${scene.replace(/^<div[^>]*>|<\/div>$/g, '')}</div><div style="height:900px"></div>`);
        await b.run('(scrollTo(0,500),1)'); await load(b); await staged(b);
        if (await apart() > was + 1) fail(`in display: contents the layer is ${await apart()} px off`);
        quiet(b);
    },
    async 'a pause and reduced motion halfway through an entrance, and then a change of the system setting'(b) {
        const slow = dark('<rect x="20" y="20" width="40" height="40" fill="#fd0" data-move="cue" data-cue="view" data-every="20" data-keys="0 linear; 100 x:300"/>');
        const line = '<path d="M20 200H380" stroke="#e00" stroke-width="20" data-move="keys" data-every="600" data-draw/></svg>';
        const end = [[510, 60, YELLOW], [60, 60, NIGHT]];
        await start(b, `<button data-motion-toggle hidden></button>${slow}`); await load(b); await staged(b); await sleep(300);
        await b.run('(api.pause(true),1)'); await sleep(300); await expect(b, 'after the pause', ...end);
        if (!b.calm) return;
        try {
            await b.calm(true); await sleep(150); await b.calm(false); await sleep(150);
            if (await b.run("document.querySelector('button').getAttribute('aria-pressed')") !== 'true') fail('a change of the system setting cancelled the visitor\'s pause');
            await start(b, slow.replace('</svg>', line)); await load(b); await staged(b); await sleep(300);
            await expect(b, 'a line that takes 10 minutes to draw', [300, 300, NIGHT]);
            await b.calm(true); await sleep(300); await expect(b, 'after switching reduced motion on', ...end, [40, 300, RED], [300, 300, RED], [560, 300, RED]);
        } finally { await b.calm(false); }
    },
    async 'WebKit does not lose letters with spacing, and subscripts and slanted letters are not cut off'(b) {
        const line = (text, how) => `<div class="box"><svg data-motion viewBox="0 0 400 100" style="width:600px;height:150px"><rect width="400" height="100" fill="#f6f2ea"/><g font-size="40">${text.replaceAll('MOTION', how)}</g><circle cx="380" cy="80" r="9" data-move="float" data-by="0"/></svg></div>`;
        const lines = ['<text MOTION x="20" y="60">Ala wat</text>', '<text MOTION x="20" y="60" letter-spacing="2">Ścisk słowa</text>', '<text MOTION x="20" y="60">Wa<tspan baseline-shift="sub" font-size="24">na</tspan> kot<tspan baseline-shift="super" font-size="24">pan</tspan></text>', '<text MOTION x="20" y="60" font-style="italic" font-weight="900">fajna Wanna kf</text>'];
        const page = how => `<style>${FACES('Face')}text{font-family:Face}</style>${lines.map(text => line(text, how)).join('')}`;
        await start(b, page('')); await b.run('document.fonts.ready.then(()=>1)'); await sleep(200);
        const plain = await b.shot();
        for (const each of ['.1', '.1 words']) {
            await start(b, page(`data-move="float" data-by="0" data-each="${each}"`)); await load(b); await staged(b, 4);
            for (let i = 0; i < 4; i += 1) await seek(b, 0, i);
            const now = await b.shot();
            if (process.env.SHOTS) for (const [way, shot] of [['svg', plain], ['engine', now]]) writeFileSync(`${process.env.SHOTS}/${b.kind}-letters-${way}.png`, Buffer.from(shot, 'base64'));
            (await b.run(`diff('${plain}','${now}',48,[0,1,2,3].map(i=>[0,i*150,600,150]))`)).forEach(({ mean, far }, i) => { if (mean > .7 || far > .005) fail(`${each}, row ${i}: ${mean.toFixed(2)}, ${(far * 100).toFixed(2)} %`); });
        }
    },
    async 'height from proportions: the pixel painter at every width'(b) {
        for (const dpr of [1, 2]) {
            await b.view(1000, 700, dpr);
            const wide = [343, 358, 393, 412, 414, 428].flatMap(width => [340, 260].map(tall => `<div style="width:${width}px"><svg data-motion viewBox="0 0 800 ${tall}" style="width:100%;height:auto"><rect width="800" height="${tall}" fill="#123"/>${DOT}</svg></div>`));
            await start(b, `<style>body{display:flex;flex-wrap:wrap}</style>${wide.join('')}`); await load(b); await sleep(800);
            const pixels = await b.run("[...document.querySelectorAll('svg.is-motion')].map(svg=>+api.seek(svg,0)).join('')");
            if (!/^1{5,}$/.test(pixels)) fail(`dpr ${dpr}: ${pixels}`);
        }
        await b.view(1000, 700, 1);
    },
    async 'both painters give the same image in motion'(b) {
        const shots = [];
        for (const mode of ['', 'canvas']) {
            await start(b, sprites(true, '', 'width:640px;height:480px').replace('data-motion', `data-motion="${mode}"`).replace('</svg>', `${EFFECTS.wave.slice(EFFECTS.wave.indexOf('</g>') + 4)}</svg>`));
            await load(b); await staged(b);
            for (const t of [.7, 1.9, 3.3]) { if (await seek(b, t) !== !mode) fail('wrong painter'); shots.push(await b.shot()); }
        }
        for (let i = 0; i < 3; i += 1) await near(b, shots[i], shots[i + 3], 1.2, .012, `frame ${i}`, 40);
        const still = await compare(b, shots[0], shots[1]);
        if (still.mean < .5) fail('nothing moves');
    },
    async 'windows, light and shade as in a plain SVG, with both painters'(b) {
        for (const dpr of [1, 2]) {
            await b.view(1000, 700, dpr);
            await start(b, GRID + WINDOWS.map(w => board(w('svg'))).join(''));
            const plain = await b.shot();
            for (const mode of ['', 'canvas']) {
                await start(b, GRID + WINDOWS.map(w => board(w('motion'), mode)).join(''));
                await load(b); await staged(b, WINDOWS.length);
                for (let i = 0; i < WINDOWS.length; i += 1) if (await seek(b, 1, i) !== !mode) fail(`wrong painter in scene ${i}`);
                await near(b, plain, await b.shot(), .6, .0065, `dpr ${dpr} ${mode}`);
                quiet(b);
            }
        }
        await b.view(1000, 700, 1);
    },
    async 'a window: a state, the cursor and an effect inside, and nothing changes beside it'(b) {
        const ring = '<clipPath id="hole"><circle cx="200" cy="150" r="60"/></clipPath>';
        await start(b, dark(`${ring}<g clip-path="url(#hole)"><rect width="400" height="300" fill="#e00"/><g data-when="b"><rect width="400" height="300" fill="#fd0"/></g><g data-move="follow" data-by="30"><rect x="190" y="0" width="20" height="300" fill="#00e"/></g></g>`)
            + dark(`<clipPath id="pond"><ellipse cx="200" cy="220" rx="150" ry="50"/></clipPath><rect data-move="water" x="0" y="170" width="400" height="130" fill="#fff" opacity=".1" clip-path="url(#pond)"/>`));
        await load(b); await staged(b, 2); await sleep(300);
        await expect(b, 'at the start', [300, 225, BLUE], [240, 225, RED], [360, 225, RED], [200, 225, NIGHT], [300, 120, NIGHT]);
        await b.run("(document.querySelector('svg').dataset.state='b',dispatchEvent(new PointerEvent('pointermove',{clientX:995,clientY:225,pointerType:'mouse',bubbles:true})),1)");
        await sleep(1500);
        await expect(b, 'after a change of state and cursor', [300, 225, YELLOW], [240, 225, YELLOW], [340, 225, BLUE], [200, 225, NIGHT], [420, 225, NIGHT]);
        await b.run('(scrollTo(0,200),1)'); await sleep(500);
        const [side, water] = [await colors(b, [[20, 580], [590, 540], [300, 480]]), await colors(b, [[300, 580]])]; // the page has moved by 200, so the middle of the pond is at (300, 580)
        if (`${side}` !== `${[NIGHT, NIGHT, NIGHT]}` || `${water}` === `${NIGHT}`) fail(`water outside the pond ${side}, in the pond ${water}`);
        quiet(b);
        // The effect and the square do not touch, but the opacity of the group covers both.
        await start(b, dark('<g opacity=".5"><rect data-move="mesh" data-colors="#fd0 #fd0" width="400" height="120"/><rect data-move="float" data-by="0" x="150" y="180" width="100" height="100" fill="#fd0"/></g>')); await load(b); await staged(b);
        const half = YELLOW.map((v, i) => (v + NIGHT[i]) / 2);
        await expect(b, 'an effect in a translucent group', [300, 90, half], [300, 340, half], [100, 340, NIGHT]);
        quiet(b);
    },
    async 'a wave under a rotation, its passengers, data-shade and data-axis: both painters the same'(b) {
        const flag = (x, attrs) => `<g data-move="wave" data-every="3" ${attrs}><rect x="${x}" y="22" width="90" height="60" fill="#d33"/><rect x="${x}" y="42" width="90" height="20" fill="#fff"/></g>`;
        const scene = `<rect x="-9" y="-9" width="420" height="320" fill="#bde"/><g data-move="sway" data-by="40" data-every="8"><rect x="22" y="20" width="4" height="110" fill="#444"/>${flag(26, '')}</g><g data-move="pulse" data-by=".3" data-every="5">${flag(160, 'data-shade=".6"')}</g>${flag(290, 'data-shade="0"')}
            <g data-move="wave" data-pin="none" data-axis="y" data-by="10" data-waves="1.5" data-every="4"><path d="M20 230h200v40H20z" fill="#06a"/><g data-move="float" data-by="3"><path d="M80 230l10 20h50l10-20z" fill="#742"/><path d="M115 230v-50l25 40z" fill="#fff"/></g></g>
            <g data-move="wave" data-pin="bottom" data-by="20" data-every="4"><path d="M260 290l-6-130h12z" fill="#4a4"/><circle cx="260" cy="162" r="16" fill="#f80" data-move="pulse"/></g><g data-move="wave" data-pin="none" data-axis="x" data-every="4"><rect x="330" y="140" width="40" height="140" fill="#a4a"/></g>`;
        const shots = [];
        for (const mode of ['', 'canvas']) {
            await start(b, dark(scene).replace('data-motion', `data-motion="${mode}"`));
            await load(b); await staged(b);
            for (const t of [.6, 1.7, 3.1]) { if (await seek(b, t) !== !mode) fail('wrong painter'); shots.push(await b.shot()); }
            quiet(b);
        }
        for (let i = 0; i < 3; i += 1) await near(b, shots[i], shots[i + 3], .3, .0004, `frame ${i}`);
        if ((await compare(b, shots[0], shots[1])).mean < 1) fail('nothing moves');
    },
    async 'a motion that changes only the opacity waves along with the wave it lies in'(b) {
        const grass = '<path d="M20 290l8-120 9 120zM180 290l8-120 9 120zM340 290l8-120 9 120z" fill="#0a5"/>';
        for (const mode of ['', 'canvas']) {
            const shots = [];
            for (const inner of [grass, `<g data-move="keys" data-keys="0 alpha:1; 100 alpha:1">${grass}</g>`]) {
                await start(b, dark(`<g data-move="wave" data-pin="bottom" data-by="30">${inner}</g>`).replace('data-motion', `data-motion="${mode}"`));
                await load(b); await staged(b); await seek(b, 1.3); shots.push(await b.shot());
            }
            await near(b, ...shots, .02, .0002, `painter ${mode || 'of pixels'}`);
        }
    },
    async 'what windows and light cannot do they say so about'(b) {
        const inner = '<rect x="150" y="100" width="60" height="60" fill="#fd0" data-move="float"/>';
        await start(b, dark(`<clipPath id="c"><circle cx="200" cy="150" r="60"/></clipPath><g data-move="spin" clip-path="url(#c)">${inner}</g>`) + dark(`${FLOAT}<g style="mix-blend-mode:difference">${inner}</g>`));
        await load(b); await staged(b, 2);
        const said = b.logs.filter(l => l.includes('wingbeat:')).join(' | ');
        if (!said.includes('clip-path and mask') || !said.includes('difference')) fail(`warnings: ${said || 'none'}`);
    },
    async 'every effect draws and moves'(b) {
        await start(b, `<style>body{display:flex;flex-wrap:wrap}.box svg{width:240px!important;height:180px!important}</style>${Object.values(EFFECTS).map(dark).join('')}`);
        const plain = await b.shot();
        await load(b); await staged(b, Object.keys(EFFECTS).length);
        await sleep(400);
        const one = await b.shot();
        await sleep(1300);
        const two = await b.shot();
        quiet(b);
        const names = Object.keys(EFFECTS);
        const areas = await b.run(`(async()=>{const read=async d=>{const i=new Image();i.src='data:image/png;base64,'+d;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);return g};const A=await read(${JSON.stringify(plain)}),B=await read(${JSON.stringify(one)}),C=await read(${JSON.stringify(two)});return [...document.querySelectorAll('svg')].map(s=>{const r=s.getBoundingClientRect();const p=[A,B,C].map(g=>g.getImageData(r.x,r.y,r.width,r.height).data);let u=0,v=0;for(let i=0;i<p[0].length;i++){u+=Math.abs(p[0][i]-p[1][i]);v+=Math.abs(p[1][i]-p[2][i])}return [u/p[0].length*4,v/p[0].length*4]})})()`);
        areas.forEach(([drawn, moved], i) => { if (drawn < .4 || moved < .15) fail(`${names[i]}: draws ${drawn.toFixed(2)}, moves ${moved.toFixed(2)}`); });
    },
    async 'the attributes from docs/guide.md written in HTML: each changes the image of its effect or motion'(b) {
        const cases = [
            [a => `<circle cx="200" cy="60" r="40" fill="#fe9"/><rect data-move="water" y="150" width="400" height="150" fill="none" ${a}/>`, 'data-by="20"', 'data-squash="3"', 'data-shine="9"', 'data-colors="#a00"'],
            [a => `<circle data-move="globe" data-map="#chart" cx="200" cy="150" r="120" fill="#28c" ${a}/>`, 'data-angle="90"', 'data-sun="1 0 .1"'],
            [a => `<rect data-move="relief" data-map="#carving" x="50" y="50" width="300" height="200" fill="#654" ${a}/>`, 'data-steep="6"', 'data-shine="0"', 'data-by="2"', 'data-bump="#bump"', 'data-colors="#04f"'],
            [a => `<circle id="ball" cx="200" cy="150" r="70" fill="#123"/><circle data-move="swarm" data-count="4000" cx="200" cy="150" r="140" fill="none" ${a}/>`, 'data-by="4"', 'data-around="#ball"', 'data-colors="#f00 #f80"', 'data-shapes="ring"'],
            [a => `<rect data-move="fluid" width="400" height="300" fill="none" ${a}/>`, 'data-by="5"', 'data-colors="#0f0"'],
            [a => `<rect data-move="aurora" width="400" height="300" fill="none" ${a}/>`, 'data-by="3"', 'data-count="1"', 'data-colors="#f00 #f80"'],
            [a => `<rect data-move="fog" width="400" height="300" fill="none" ${a}/>`, 'data-by="1.5"', 'data-colors="#f00"', 'data-pin="bottom"'],
            [a => `<rect data-move="mesh" width="400" height="300" fill="#456" ${a}/>`, 'data-by="3"', 'data-steep="3"', 'data-shine="2"', 'data-colors="#e00 #0a5 #00e"'],
            [a => `<rect data-move="snowflake" data-every="4" width="400" height="300" fill="none" ${a}/>`, 'data-by="0"', 'data-kind="star"', 'data-colors="#f00 #f80"'],
            [a => `<circle cx="200" cy="150" r="30" fill="#fd0" data-move="orbit" data-delay="4.75" ${a}/>`, 'data-fade="1"'],
            [a => `<circle cx="200" cy="150" r="10" fill="#fd0" data-move="particles" data-count="30" ${a}/>`, 'data-angle="90"'],
            [a => `<rect x="100" y="50" width="200" height="200" fill="#fd0" data-move="wave" data-by="30" ${a}/>`, 'data-pin="right"', 'data-pin="top"'],
        ].flatMap(([make, ...attrs]) => attrs.map(a => [a, make]));
        const page = how => `<style>.cell{float:left;width:140px;height:105px}</style><svg width="0" height="0" style="position:absolute"><symbol id="chart" viewBox="0 0 200 100"><rect width="200" height="100" fill="#28c"/><rect y="42" width="200" height="16" fill="#e00"/></symbol>
            <symbol id="carving" viewBox="0 0 300 200"><circle cx="150" cy="100" r="60" fill="#db7"/></symbol><symbol id="bump" viewBox="0 0 300 200"><rect width="300" height="200" fill="#000"/><rect x="60" y="30" width="40" height="140" fill="#fff"/></symbol></svg>
            ${cases.map(([a, make]) => `<div class="cell">${dark(make(how(a))).replace('width:600px;height:450px', 'width:140px;height:105px')}</div>`).join('')}`;
        const shots = [];
        for (const how of [() => '', a => a]) {
            await start(b, page(how)); await load(b); await staged(b, cases.length);
            await b.run("(document.querySelectorAll('svg[data-motion]').forEach(svg=>api.seek(svg,2)),1)"); await sleep(400);
            shots.push(await b.shot()); quiet(b);
        }
        const same = (await b.run(`diff('${shots[0]}','${shots[1]}',24,[...document.querySelectorAll('.cell')].map(e=>e.getBoundingClientRect()).map(r=>[r.x,r.y,140,105]))`)).flatMap(({ mean }, i) => (mean < .5 ? [`${cases[i][1]('').match(/data-move="(\w+)/)[1]} ${cases[i][0]}: ${mean.toFixed(2)}`] : []));
        if (same.length) fail(`changed nothing: ${same.join('; ')}`);
    },
    async 'a symbol wider than tall in a swarm, and a relief in a group that travels or fades'(b) {
        const symbols = '<symbol id="wide" viewBox="0 0 200 100"><rect width="200" height="100" fill="#fff"/></symbol><symbol id="tall" viewBox="0 0 100 200"><rect width="100" height="200" fill="#fff"/></symbol>';
        for (const [shape, want] of [['wide', 2], ['tall', .5]]) {
            await start(b, dark(`${symbols}<circle data-move="swarm" data-shapes="#${shape}" data-count="9000" cx="200" cy="150" r="140" fill="none"/>`)); await load(b); await staged(b); await seek(b, 3);
            const points = Array.from({ length: 60 * 45 }, (_, i) => [i % 60 * 10 + 5, Math.floor(i / 60) * 10 + 5]);
            const lit = (await colors(b, points)).flatMap((c, i) => (Math.min(...c) > 60 ? [points[i]] : []));
            const [wide, high] = [0, 1].map((k) => { const v = lit.map(q => q[k]).sort((x, y) => x - y); return v[Math.floor(.97 * v.length)] - v[Math.floor(.03 * v.length)]; });
            if (Math.abs(wide / high / want - 1) > .25) fail(`${shape}: the points take up ${wide} × ${high} px`);
            quiet(b);
        }
        // A relief much taller than the frame: standing still it paints only the visible rows, and travelling it should have all of them.
        const tall = (y, how = '') => `<rect data-move="relief" data-map="#pillar" x="50" y="${y}" width="300" height="1200" fill="#654" ${how}/>`;
        const slab = `<symbol id="pillar" viewBox="0 0 300 1200">${[0, 1, 2, 3, 4, 5].map(i => `<circle cx="${80 + i * 25}" cy="${100 + i * 200}" r="70" fill="hsl(${i * 60} 60% 60%)"/>`).join('')}</symbol>`;
        const shots = {};
        for (const [what, inner] of Object.entries({ resting: tall(-800), travelling: `<g data-move="keys" data-keys="0 y:-850">${tall(50)}</g>`, fading: `<g data-move="glow" data-by="0">${tall(-800)}</g>`, earlier: tall(50) })) {
            await start(b, dark(slab + inner)); await load(b); await staged(b); if (!await seek(b, 1)) fail('wrong painter'); shots[what] = await b.shot(); quiet(b);
        }
        for (const what of ['travelling', 'fading']) await near(b, shots.resting, shots[what], .5, .004, what);
        if ((await compare(b, shots.resting, shots.earlier)).far < .05) fail('the same picture in both places, so the test sees nothing');
    },
    async 'a motion without attributes: the same as with the values from docs/guide.md, and the canvas is no smaller'(b) {
        const box = (how, w = 40, h = 100) => `<rect x="${200 - w / 2}" y="${150 - h / 2}" width="${w}" height="${h}" fill="#fd0" ${how}/>`;
        const cases = {
            orbit: ['data-move="orbit"', 'data-rx="80" data-ry="24" data-fade="0" data-every="9"'], blink: ['data-move="blink"', 'data-by=".9" data-every="5.4"'], sway: ['data-move="sway"', 'data-by="4" data-every="6"'],
            burst: ['data-move="burst" data-cue="hop"', 'data-by="160" data-from="0" data-count="16" data-every="1"'], wave: ['data-move="wave"', 'data-by="8" data-waves="1" data-pin="left" data-every="5"'],
        };
        for (const [name, [bare, full]] of Object.entries(cases)) {
            const seen = [];
            for (const how of [bare, `${bare} ${full}`]) {
                // A passenger floats in the wave: how much it tilts is also computed from the default waves.
                const inner = name === 'wave' ? `<g ${how}><rect x="150" y="140" width="100" height="60" fill="#06a"/><g data-move="float" data-by="0"><rect x="240" y="20" width="8" height="120" fill="#fd0"/></g></g>` : name === 'burst' ? box(how, 4, 4) : box(how);
                await start(b, dark(inner).replace('fill="#0a1020"', 'fill="none"').replace('data-motion', `data-motion ${name === 'sway' ? 'data-gust="3"' : ''}`)); await load(b); await staged(b);
                const area = await b.run("(r=>[r.left,r.top,r.width,r.height].map(Math.round))(document.querySelector('canvas').getBoundingClientRect())");
                const shots = [];
                if (name !== 'burst') for (const t of [.6, 2.2]) { await seek(b, t); shots.push(await b.shot()); }
                seen.push([area, shots]); quiet(b);
            }
            const [[area, shots], [want, same]] = seen;
            if (`${area}` !== `${want}`) fail(`${name}: canvas ${area} instead of ${want}`);
            for (const i of shots.keys()) await near(b, shots[i], same[i], 0, 0, `${name}, image ${i}`);
        }
    },
    async 'distant scenes are ready before anyone reaches them'(b) {
        // A raw SVG entering the screen can hold up scrolling, so it should be hidden until it is built.
        await start(b, `${dark(EFFECTS.wave)}${`<div style="height:2500px"></div>${dark(EFFECTS.water)}`.repeat(3)}`);
        const first = await b.run("(async()=>{window.api=await import('/motion/motion.js');return [...document.querySelectorAll('svg[data-motion]')].map(s=>s.classList.contains('is-waiting')||s.classList.contains('is-motion'))})()");
        if (first[0] === undefined || first.slice(1).includes(false)) fail(`distant pictures show as raw SVG: ${first}`);
        await staged(b, 4);
        if (await b.run("document.querySelectorAll('.is-waiting').length")) fail('someone is still waiting');
        quiet(b);
    },
    async 'building a scene does not hold up the page'(b) {
        await b.view(1000, 700, 2);
        await start(b, sprites(true, 'viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice"', 'width:1000px;height:700px') + dark(EFFECTS.relief));
        await b.run("(window.pulse=(()=>{let l=performance.now(),m=0;const c=new MessageChannel();c.port1.onmessage=()=>{const n=performance.now();m=Math.max(m,n-l);l=n;c.port2.postMessage(0)};c.port2.postMessage(0);return{reset(){m=0;l=performance.now()},get:()=>m}})(),1)");
        await load(b); await staged(b, 2);
        const gap = await b.run('pulse.get()');
        await b.view(1000, 700, 1);
        if (gap > 150) fail(`the page stood still for ${gap.toFixed(0)} ms`);
    },
    async 'memory: far from the screen it holds only as much as it may'(b) {
        await b.view(1000, 700, 2);
        await start(b, dark(EFFECTS.wave).replace('viewBox', 'preserveAspectRatio="xMidYMid slice" viewBox').replace('width:600px;height:450px', 'width:1000px;height:1600px').replace('</svg>', `${GATE}</svg>`).repeat(16)); // 16 × 6.4 million pixels
        await load(b); await staged(b, 3); await b.run("(api.play(document.querySelector('svg'),'enter'),1)"); await sleep(600);
        const ready = () => b.run("[...document.querySelectorAll('svg[data-motion]')].map(s=>+s.classList.contains('is-motion'))");
        const above = await ready();
        if (above.reduce((x, y) => x + y) > 6 || above[15]) fail(`at the top ready ${above}`);
        await b.run('(scrollTo(0,1e6),1)');
        for (let i = 0; i < 40 && !(await ready())[15]; i += 1) await sleep(50);
        await sleep(500);
        const below = await ready();
        if (!below[15] || below.reduce((x, y) => x + y) > 7) fail(`at the bottom ready ${below}`);
        await b.run('(scrollTo(0,0),1)');
        for (let i = 0; i < 40 && !(await ready())[0]; i += 1) await sleep(50);
        if (!(await ready())[0]) fail('the first scene did not return');
        await sleep(300);
        await expect(b, 'an entrance after giving the memory back', [1000, 1066, YELLOW]);
        quiet(b);
        await b.view(1000, 700, 1);
    },
    async 'whatever never enters the frame can be cut off without a trace'(b) {
        // The reference is the same picture whole (overflow: visible), clipped only by its parent.
        const art = `<rect x="-9" y="-9" width="420" height="320" fill="#0a1020"/>
            <g data-move="spin" data-every="8"><rect x="-200" y="130" width="800" height="24" fill="#e90"/></g>
            <g transform="translate(60 40) rotate(20) scale(1.3)"><g data-move="sway" data-by="50" data-every="5"><path d="M0 0H60L30 700z" fill="#4bf"/></g></g>
            <g data-move="keys" data-every="6" data-keys="0; 50 x:120 y:-170 turn:200 s:1.6; 100"><g data-move="float" data-by="60" data-every="3"><circle cx="120" cy="290" r="80" fill="#a3c" fill-opacity=".8"/></g></g>
            <path id="flight" d="M20 -60Q200 500 380 -60" fill="none"/><g data-move="path" data-along="#flight" data-every="7"><rect x="-20" y="-90" width="40" height="180" fill="#0a5"/></g>
            <g data-move="orbit" data-rx="90" data-ry="130" data-every="9"><path d="M330 20v900" stroke="#fd0" stroke-width="30"/></g>
            <path d="M-100 250L200 200 500 250V900H-100z" fill="#c43" data-move="float" data-by="40" data-every="5"/>`;
        const scene = (box, style, ratio) => `<div class="box" style="width:600px;height:260px;overflow:hidden;${box}"><svg data-motion viewBox="0 0 400 300" preserveAspectRatio="xMidYMid ${ratio}" style="width:600px;${style}">${art}</svg></div>`;
        const AT = [0, .52, 1.3, 2.4, 3.48, 5, 6.1, 7.4]; // at .52 and 3.48 the long beam reaches the corners of the frame
        const shots = [];
        for (const html of [scene('', 'height:260px', 'slice'), scene('', 'height:450px;margin-top:-95px;overflow:visible', 'meet')]) {
            await start(b, html); await load(b); await staged(b);
            for (const t of AT) { if (!await seek(b, t)) fail('wrong painter'); shots.push(await b.shot()); }
            quiet(b);
        }
        for (const [i, t] of AT.entries()) await near(b, shots[i], shots[i + AT.length], .05, .0002, `after ${t} s`);
    },
    async 'scrolling does not stop the motion, also on weak hardware'(b) {
        await start(b, `${dark(EFFECTS.wave)}<div style="height:3000px"></div>`, '?fx=slow');
        await load(b); await staged(b); await sleep(200);
        const n = await b.run(`(async()=>{const a=(await api.stats()).drawn,s=performance.now();while(performance.now()-s<1200){scrollTo(0,Math.random()*60);await new Promise(requestAnimationFrame)}return (await api.stats()).drawn-a})()`);
        if (n < 24) fail(`only ${n} frames in 1.2 s`);
    },
    async 'a stuck page does not stop the painting'(b) {
        await start(b, dark(EFFECTS.wave)); await load(b); await staged(b); await sleep(200);
        const n = await b.run(`(async()=>{const a=(await api.stats()).drawn,s=performance.now();while(performance.now()-s<1000);return (await api.stats()).drawn-a})()`);
        if (n < 20) fail(`only ${n} frames`);
    },
    async 'neighbouring scenes are painted by different workers, and building one does not hold up the other'(b) {
        if (await b.run('navigator.hardwareConcurrency') < 4) return 'too few cores';
        await start(b, `<style>svg{width:440px!important;height:330px!important}</style>${dark(EFFECTS.wave)}<div id="beside"></div>`); await load(b); await staged(b); await sleep(300);
        // We add a large relief that takes long to build and watch whether the first scene goes on painting.
        const gap = await b.run(`(async()=>{document.querySelector('#beside').innerHTML=${JSON.stringify(dark(EFFECTS.relief))};api.scan();let last=-1,at=performance.now(),worst=0;const end=at+900;while(performance.now()<end){const n=(await api.stats()).crew[0].drawn,t=performance.now();if(n!==last){worst=Math.max(worst,t-at);last=n;at=t}await new Promise(r=>setTimeout(r,4))}return worst})()`);
        const { crew } = await b.run('api.stats()');
        if (crew.length < 2 || crew.some(c => !c.drawn)) fail(`painters: ${JSON.stringify(crew)}`);
        if (gap > 120) fail(`the first scene stood still for ${gap.toFixed(0)} ms`);
    },
    async 'off screen and when paused it stands still'(b) {
        await start(b, `${dark(EFFECTS.wave)}<div style="height:4000px"></div>`); await load(b); await staged(b);
        await b.run('(scrollTo(0,3500),1)'); await sleep(200);
        if (await pace(b) > 1) fail('paints off screen');
        await b.run('(scrollTo(0,0),1)'); await sleep(200);
        if (await pace(b) < 10) fail('did not return after coming back on screen');
        // A page put away into the back/forward cache is alive, but nobody watches it.
        await b.run("(dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})),1)"); await sleep(80);
        if (await pace(b) > 0) fail('paints after the page was left');
        await b.run("(dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})),1)"); await sleep(80);
        if (await pace(b) < 10) fail('did not return after coming back to the page');
        await b.run('(api.pause(true),1)'); await sleep(80);
        if (await pace(b) > 0) fail('paints while paused');
        // Built in advance: a screen and a half before the window it should wait, also when the height of the parent changes.
        await start(b, `<div style="height:3000px"></div>${dark(EFFECTS.wave)}<div style="height:3000px"></div>`); await load(b);
        await b.run('(scrollTo(0,1600),1)'); await staged(b); await sleep(700);
        if (await pace(b) > 1) fail('paints before it enters the screen');
        await b.run("(document.querySelector('.box').style.height='700px',1)"); await sleep(300);
        if (await pace(b) > 1) fail('paints off screen after a change of the parent\'s height');
    },
    async 'a hidden tab: the painters stand still, and the return neither jumps nor ends a pause'(b) {
        // Test browsers cannot really be hidden, so the page only hears about it.
        const hide = on => b.run(`(Object.defineProperty(document,'hidden',{configurable:true,get:()=>${on}}),document.dispatchEvent(new Event('visibilitychange',{bubbles:true})),1)`);
        const slide = dark('<rect x="0" y="100" width="40" height="40" fill="#fd0" data-move="keys" data-every="20" data-keys="0 linear; 100 x:360"/>'); // 27 px per second
        const at = async () => { const row = Array.from({ length: 600 }, (_, x) => [x, 180]); return (await colors(b, row)).findIndex(c => alike(c, YELLOW)); };
        // Shows the tab for ms, then stops the scene and returns how many px it could have moved at most. The page measures the time and stops the
        // scene by itself: on a busy computer a message or a screenshot alone can take seconds, and the scene would move on.
        const look = ms => b.run(`(async()=>{const from=performance.now();Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange',{bubbles:true}));
            await new Promise(r=>setTimeout(r,${ms}));api.seek(document.querySelector('svg'));await api.stats();return (performance.now()-from)*.027+3})()`);
        const go = () => b.run("(api.seek(document.querySelector('svg'),false),1)");
        for (const mode of ['', 'canvas']) {
            await start(b, slide.replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await sleep(300);
            await hide(true); await sleep(80);
            if (await pace(b) > 0) fail(`${mode}: paints in a hidden tab`);
            const before = await at(); // only now is the last frame sure to be on the screen
            await sleep(1500);
            const [far, now] = [await look(200), await at()];
            if (before < 0 || now < before || now > before + far) fail(`${mode}: before hiding at ${before} px, after the return at ${now}, and there was time for ${far.toFixed()}`);
            await go();
            if (await pace(b) < 10) fail(`${mode}: did not return`);
            await b.run('(api.pause(true),1)'); await hide(true); await hide(false); await sleep(80);
            if (await pace(b) > 0) fail(`${mode}: the return ended the pause`);
            await hide(true); await b.run('(api.pause(false),1)'); await sleep(80);
            if (await pace(b) > 0) fail(`${mode}: the end of the pause started a hidden tab`);
            await hide(false); await sleep(80);
            if (await pace(b) < 10) fail(`${mode}: stands still after the end of the pause`);
            // Built in a hidden tab it has its first frame, and it starts from the beginning when someone looks.
            await start(b, slide.replace('data-motion', `data-motion="${mode}" data-still="15"`)); await hide(true); await load(b); await staged(b); await sleep(300);
            await expect(b, `${mode} built while hidden`, [30, 180, YELLOW], [300, 180, NIGHT]);
            if (await pace(b) > 0) fail(`${mode}: built while hidden, it paints`);
            const [most, first] = [await look(400), await at()];
            if (first < 2 || first > most) fail(`${mode}: after being shown at ${first} px, and there was time for ${most.toFixed()}`);
            quiet(b);
        }
    },
    async 'lazy painting leaves no traces'(b) {
        // The engine paints only what has visibly changed and is in the window. After motion and scrolling the image should be as if it painted
        // everything.
        const names = Object.keys(EFFECTS);
        await start(b, `<style>.box svg{width:480px!important;height:900px!important}</style>${names.map(n => dark(`${EFFECTS[n]}${EFFECTS.wave}<circle cx="60" cy="150" r="22" fill="#fc6" data-move="float" data-by="60" data-every="1.7"/>`).replace('viewBox', 'preserveAspectRatio="xMidYMid slice" viewBox')).join('')}<div style="height:900px"></div>`);
        await load(b); await staged(b);
        for (const [i, name] of names.entries()) {
            await b.run(`(async()=>{const top=${i * 900};for(let k=0;k<70;k+=1){scrollTo(0,top+Math.max(0,450*Math.sin(k/11)));await new Promise(requestAnimationFrame)}scrollTo(0,top);await new Promise(r=>setTimeout(r,250));api.pause(true);await new Promise(r=>setTimeout(r,120))})().then(()=>1)`);
            const lazy = await b.shot();
            await seek(b, 'undefined', i);
            // With exact painting the fluid and the swarm catch up by one frame, hence the looser threshold.
            await near(b, lazy, await b.shot(), ...(['fluid', 'swarm', 'globe'].includes(name) ? [1.6, .02] : [.5, .001]), name, 20);
            await b.run('(api.pause(false),1)');
        }
        quiet(b);
    },
    async 'a photo from a file rotates in a flattened group just as in a plain SVG'(b) {
        const disk = (inner) => `<g transform="translate(200 150) rotate(-20) scale(1 .3)">${inner('<image href="/photo.svg" x="-150" y="-150" width="300" height="300"/>')}</g>`;
        for (const back of [true, false]) for (const density of ['', ' data-density=".6"']) {
            const page = (inner) => `<div class="box"><svg data-motion viewBox="0 0 400 300" style="width:600px;height:450px">${back ? '<rect x="-9" y="-9" width="420" height="320" fill="#eef"/>' : ''}${disk(inner)}</svg></div>`;
            await start(b, page(i => `<g transform="rotate(75)">${i}</g>`)); await sleep(200);
            const plain = await b.shot();
            await start(b, page(i => `<g data-move="spin" data-every="24"${density} data-origin="0 0">${i}</g>`));
            await load(b); await staged(b);
            if (await seek(b, 5) !== back) fail('wrong painter');
            await near(b, plain, await b.shot(), density ? 1.6 : 1, density ? .025 : .012, `background=${back}${density}`, 60);
            quiet(b);
        }
    },
    async 'on an ordinary screen what is rotated is as sharp as an SVG, at rest it is the same, and a large one takes no more memory'(b) {
        await b.view(600, 450, 1);
        const lines = Array.from({ length: 12 }, (_, i) => `<path d="M120.500 ${90.5 + i * 10}H280" stroke="#e8f4ff"/>`).join('');
        const sway = (how = '', inner = lines) => dark(`<g data-move="sway" data-by="9" data-every="4" data-origin="200 145" ${how}>${inner}</g>`);
        await start(b, dark(`<g>${lines}</g>`)); const rest = await b.shot();
        await start(b, dark(`<g transform="rotate(9 200 145)">${lines}</g>`)); const plain = await b.shot();
        for (const mode of ['', 'canvas']) {
            const scene = async (how) => { await start(b, sway(how).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await seek(b, 0); return b.shot(); };
            const once = await scene('data-density="1"');
            if (once !== await scene()) fail(`${mode}: the denser bitmap changed the rest position`);
            await near(b, rest, once, .1, .001, `${mode} at rest`);
            await seek(b, 1); const share = await edges(b, await b.shot()) / await edges(b, plain);
            if (share < .9) fail(`${mode}: rotated it has ${(100 * share).toFixed(0)} % of the sharpness of a plain SVG`);
        }
        const photo = '<image href="/photo.svg" x="140" y="85" width="120" height="120"/>'; // the second bitmap has the photo inside too
        await start(b, dark(`<g transform="rotate(9 200 145)">${photo}</g>`)); await sleep(300); const picture = await b.shot();
        await start(b, sway('', photo)); await load(b); await staged(b); await seek(b, 1); await near(b, picture, await b.shot(), .5, .004, 'photo');
        // A full turn in keyframes is a rotation too, and after a signal only how the element is left standing counts.
        const full = 'data-keys="0 linear; 100 turn:360"';
        for (const [how, dense] of [['data-move="sway"', true], [`data-move="keys" ${full}`, true], [`data-move="scroll" ${full}`, true], ['data-move="path" data-along="#track" data-keys="0 at:0; 100 at:100 turn:360"', true], [`data-move="cue" data-cue="hop" ${full}`, false], ['data-move="cue" data-cue="hop" data-keys="0; 100 turn:350"', true]]) {
            const scene = (density) => dark(`<path id="track" d="M50 50h1"/><g ${how} ${density}>${lines}</g>`);
            const [once, twice] = [await weight(b, scene('data-density="1"')), await weight(b, scene(''))];
            if (dense ? twice < 3 * once : twice !== once) fail(`${how}: density 1 is ${once} MB, and without it ${twice} MB`);
        }
        const large = '<rect width="400" height="300" fill="#fd0"/>'; // 270 thousand pixels
        for (const [what, a, z] of [['a large element', sway('data-density="1"', large), sway('', large)], ['float', dark(FLOAT.replace('data-move', 'data-density="1" data-move')), dark(FLOAT)]]) {
            const [one, two] = [await weight(b, a), await weight(b, z)];
            if (one !== two) fail(`${what}: ${one} i ${two} MB`);
        }
        await b.view(1000, 700, 1);
        quiet(b);
    },
    async 'the sharpness does not jump during motion, also when the picture shrinks a lot'(b) {
        await b.view(600, 450, 1);
        const words = '<text x="200" y="150" text-anchor="middle" font-size="22" font-family="sans-serif" fill="#e8f4ff"><tspan x="200">Sharpness of text</tspan><tspan x="200" dy="26">in every frame</tspan></text>';
        const moves = { orbiting: 'data-move="orbit" data-rx="40" data-ry="30" data-every="10"', keyframes: 'data-move="keys" data-every="20" data-keys="0 linear s:1.2; 100 s:.4" data-origin="200 150"' };
        for (const mode of ['', 'canvas']) for (const [what, how] of Object.entries(moves)) {
            await start(b, dark(`<g ${how}>${words}</g>`).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
            const list = [];
            for (let time = .1; time < (what === 'orbiting' ? 10 : 20); time += .4) { await seek(b, time); list.push(await edges(b, await b.shot())); }
            const jumps = list.slice(1).map((now, i) => Math.abs(now / list[i] - 1));
            if (Math.max(...jumps) > .16) fail(`${mode} ${what}: between frames the sharpness jumps by ${(100 * Math.max(...jumps)).toFixed(0)} %: ${jumps.map(v => (100 * v).toFixed(0))}`);
        }
        await b.view(1000, 700, 1);
        quiet(b);
    },
    async 'many rotated elements: the sheet of bitmaps fits into a canvas, and the denser bitmaps have a common limit'(b) {
        await b.view(600, 450, 1);
        // Tall and narrow: one under another, twice as dense, they would be over 90 thousand pixels high.
        const grass = Array.from({ length: 160 }, (_, i) => `<path d="M${20 + i * 2.25} 290l3-187h1l3 187z" fill="hsl(${90 + i % 5 * 12} 60% 45%)"/>`).join('');
        const sway = (inner, how = '') => `<g data-move="sway" data-by="6" data-each=".07" data-every="4" ${how}>${inner}</g>`;
        const total = () => b.run("api.stats(document.querySelector('svg')).then(rows=>rows.reduce((sum,r)=>sum+(r.move==='sway'&&r.megabytes),0))");
        for (const mode of ['', 'canvas']) {
            const shots = [];
            for (const how of ['data-density="1"', '']) { await start(b, dark(sway(grass, how)).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await seek(b, 1.3); shots.push(await b.shot()); }
            const { mean } = await compare(b, ...shots);
            if (mean > 9) fail(`${mode}: the denser grass differs by ${mean} on average`);
            quiet(b);
            // 30 squares of 40 thousand pixels would exceed the limit of 16 MB, so none of them has a denser bitmap, but the small text beside them
            // does.
            const large = sway('<rect x="100" y="80" width="133.300" height="133.300" fill="#fd0"/>'.repeat(30), 'HOW');
            const sizes = [];
            for (const how of ['data-density="1"', '']) for (const more of ['', sway('<text x="20" y="50" font-size="36" fill="#fff">Small</text>', 'HOW')]) {
                await start(b, dark(large + more).replaceAll('HOW', how).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); sizes.push(await total());
            }
            const [plain, both, same, more] = sizes;
            if (plain < 3 || same !== plain || more - both < .01 || more - both > .5) fail(`${mode}: memory in MB ${sizes}`);
        }
        await b.view(1000, 700, 1);
        quiet(b);
    },
    async 'data-density passes through data-when, and specks, a burst and a wave always have the normal one'(b) {
        const box = '<rect x="150" y="100" width="100" height="100" fill="#fd0"/>';
        const sizes = [];
        for (const how of ['', 'data-density=".5"']) sizes.push(await weight(b, dark(`<g data-move="float" ${how}><g data-when="a">${box}</g></g>`).replace('data-motion', 'data-motion data-state="a"')));
        if (sizes[1] > sizes[0] / 3) fail(`under data-when a density of .5 changes nothing: ${sizes} MB`);
        for (const mode of ['', 'canvas']) {
            const scene = async (move, how, part = box) => { await start(b, dark(`<g data-move="float" data-by="0" ${how}><g ${move} ${how}>${part}</g></g>`).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); };
            for (const move of ['data-move="particles" data-count="8" data-by="90"', 'data-move="wave" data-by="30"']) {
                const shots = [];
                for (const how of ['', 'data-density=".5"']) { await scene(move, how); await seek(b, 3); shots.push(await b.shot()); }
                await near(b, ...shots, 0, 0, `${mode} ${move}`);
            }
            // A burst counts time from its signal, so it cannot be set to a given second: we stop it in flight and compare how far it has spread.
            const far = [];
            for (const how of ['', 'data-density=".5"']) {
                await scene('data-move="burst" data-cue="hop" data-every="6" data-count="12" data-by="110"', how, '<rect x="190" y="140" width="20" height="20" fill="#fd0"/>');
                await b.run("(async()=>{const svg=document.querySelector('svg');api.play(svg,'hop');await new Promise(r=>setTimeout(r,1200));api.seek(svg);return 1})()"); await sleep(100);
                const lit = (await colors(b, Array.from({ length: 150 * 45 }, (_, n) => [n % 150 * 4, 10 * Math.floor(n / 150)]))).flatMap(([red], n) => (red > 60 ? [n % 150 * 4] : []));
                far.push(Math.max(...lit) - Math.min(...lit));
            }
            if (!(far[0] > 100) || Math.abs(far[1] / far[0] - 1) > .15) fail(`${mode}: the sparks are ${far} px wide`);
        }
        const wrong = b.logs.filter(l => !l.includes('data-density')); // the hint that these motions do not know data-density is right
        if (wrong.length) fail(wrong.join(' | '));
    },
    async 'states: data-when switches parts without a rebuild'(b) {
        for (const mode of ['', 'canvas']) {
            const face = (when, color) => `<g data-when="${when}" class="${when}"><circle cx="200" cy="150" r="60" fill="${color}" data-move="float" data-by="0"/></g>`;
            await start(b, `<style>.bad{display:none}[data-state=bad] .bad{display:inline}[data-state=bad] .good{display:none}</style>${dark(`${face('good', '#0c0')}${face('bad', '#e00')}`).replace('data-motion', `data-motion="${mode}" data-state="good"`)}`);
            const good = await b.shot();
            await b.run("(document.querySelector('svg').dataset.state='bad',1)"); const bad = await b.shot();
            await b.run("(document.querySelector('svg').dataset.state='good',1)");
            await load(b); await staged(b); await sleep(100);
            await near(b, good, await b.shot(), .35, .006, 'first state');
            await b.run("(document.querySelector('canvas').same=1,document.querySelector('svg').dataset.state='bad',1)"); await sleep(120);
            await near(b, bad, await b.shot(), .35, .006, 'second state');
            if (!await b.run("document.querySelector('canvas').same")) fail('the scene was rebuilt');
            await b.run('(api.pause(true),1)'); await sleep(60);
            await b.run("(document.querySelector('svg').dataset.state='good',1)"); await sleep(120);
            await near(b, good, await b.shot(), .35, .006, 'a change of state when paused');
            quiet(b);
        }
    },
    async 'a weak processor: the picture is cut with breaks, and in each the page sees it as it was and may change it'(b) {
        // A clock that moves on by 9 ms with every question: the engine takes a break wherever it can.
        const tired = "const now=performance.now.bind(performance);let on=0;performance.now=()=>now()+(on+=9)";
        const scene = `<style>.bad{display:none}</style>${sprites(true).replace('</svg>', `<g data-when="bad" class="bad" style="color:red"><circle cx="200" cy="150" r="60" fill="currentColor"/></g>
            <rect data-move="cue" data-cue="b" data-keys="0 alpha:0; 100" style="display:none" width="90" height="90"/></svg>`)}`;
        await start(b, scene); const plain = await b.shot();
        await b.run(`(()=>{${tired};const svg=document.querySelector('svg'),parts=[...svg.querySelectorAll('[data-when],[data-cue]')];window.breaks=window.shown=0;
            new MutationObserver(()=>{breaks+=1;if(parts.some(el=>getComputedStyle(el).display!=='none'))shown+=1}).observe(svg,{subtree:true,attributeFilter:['style']})})()`);
        await load(b); await staged(b); await seek(b, 0);
        const [breaks, shown] = await b.run('[breaks,shown]');
        if (breaks < 9 || shown) fail(`${breaks} breaks, ${shown} of them with hidden parts visible`);
        await near(b, plain, await b.shot(), .35, .006, 'the image after cutting with breaks');
        await start(b, scene);
        await b.run(`(()=>{${tired};const svg=document.querySelector('svg');new MutationObserver((all,o)=>{o.disconnect();svg.innerHTML=${JSON.stringify(`<rect width="400" height="300" fill="#0a1020"/>${FLOAT}`)};api.refresh(svg)}).observe(svg,{subtree:true,attributeFilter:['style']})})()`);
        await load(b); await staged(b); await sleep(300); await seek(b, 0);
        await expect(b, 'a new picture written in during a break', [90, 90, YELLOW], [300, 225, NIGHT]);
        for (const n of [2, 9, 14]) { // the parent disappears in the n-th break and comes back: tabs, <details>, a dialog
            await start(b, scene);
            await b.run(`(()=>{${tired};let n=${n};const {style}=document.querySelector('.box');new MutationObserver(()=>{n-=1;if(n)return;style.display='none';setTimeout(()=>{style.display=''},200)}).observe(document.querySelector('svg'),{subtree:true,attributeFilter:['style']})})()`);
            await load(b); await sleep(400); await staged(b); await seek(b, 0);
            await near(b, plain, await b.shot(), .35, .006, `a picture hidden in break ${n} and shown again`);
        }
        await start(b, scene); // in a hidden tab nobody waits for the breaks, and setTimeout takes a second there
        await b.run(`(()=>{${tired};Object.defineProperty(document,'hidden',{get:()=>true});window.breaks=0;new MutationObserver(()=>{breaks+=1}).observe(document.querySelector('svg'),{subtree:true,attributeFilter:['style']})})()`);
        await load(b); await staged(b);
        const hidden = await b.run('breaks');
        if (hidden > 2) fail(`in a hidden tab the cutting has ${hidden} breaks`);
        quiet(b);
    },
    async 'a photo added in a break of the build comes from a slow server: other scenes do not wait for it'(b) {
        await b.view(700, 950, 1);
        // What a pattern holds is copied later than the picture itself. A build broken off twice goes on without breaks, except for a few.
        const wall = `<defs><pattern id="wall" width="1" height="1"><rect width="100" height="100" fill="#4bf"/></pattern></defs><rect x="200" y="100" width="100" height="100" fill="url(#wall)" data-move="float" data-by="0"/>`;
        const PHOTO = [221, 51, 51];
        const until = async (spot, want, tries) => { for (let i = 0; i < tries; i += 1) { if (alike((await colors(b, [spot]))[0], want)) return true; await sleep(50); } return false; };
        for (const [which, into, again] of [[6, 'svg', []], [12, 'svg', []], [26, 'pattern', [6, 12, 24]], [27, 'pattern', [6, 12, 24]]]) {
            await start(b, dark(wall + MANY) + dark(FLOAT.replace('float"', 'float" data-by="0"')));
            await b.run(`(()=>{${BREAKS}window.inBreak=(n)=>{const [svg,other]=document.querySelectorAll('svg[data-motion]');if(${JSON.stringify(again)}.includes(n))api.refresh(svg);if(n!==${which})return;window.inBreak=null;window.steady=1;
                window.early=!svg.classList.contains('is-motion');document.querySelector('${into}').insertAdjacentHTML('beforeend','<image href="/slow/photo.svg?${b.kind}${which}${into}${again}" ${into === 'svg' ? 'x="200" y="100" ' : ''}width="100" height="100"/>');api.refresh(svg);
                other.lastElementChild.setAttribute('fill','#0a5');api.refresh(other)}})()`);
            await load(b);
            const waits = !await until([90, 540], GREEN, 14);
            if (!await b.run('+!!window.early')) fail(`there is no break ${which} before the first scene: the test checks nothing`);
            if (waits) fail(`break ${which}: the other scene waits`);
            await until([310, 160], PHOTO, 60); await expect(b, `the new photo, break ${which}`, [310, 160, PHOTO]);
            quiet(b);
        }
    },
    async 'a slow photo in another SVG that the picture refers to: other scenes do not wait for it'(b) {
        const other = `<svg width="0" height="0" style="position:absolute"><pattern id="wall" width="1" height="1"><image href="/slow/photo.svg?wall-${b.kind}" width="100" height="100"/></pattern></svg>`;
        await start(b, other + dark('<rect x="200" y="100" width="100" height="100" fill="url(#wall)" data-move="float" data-by="0"/>') + dark(FLOAT)); await load(b);
        const ready = () => b.run("[...document.querySelectorAll('svg[data-motion]')].map(s=>+s.classList.contains('is-motion')).join('')");
        for (let i = 0; i < 18 && await ready() === '00'; i += 1) await sleep(50);
        if (await ready() !== '01') fail(`the scenes ready before the photo: ${await ready()}, and it should be only the other one`);
        await staged(b, 2); await expect(b, 'the photo in a pattern', [310, 160, [221, 51, 51]]);
        quiet(b);
    },
    async 'the window is narrow only for a moment while the picture is being cut: every part is from the same frame'(b) {
        const part = 'class="turns" fill="#1040c0"';
        const art = dark(`<mask id="half"><svg x="50%" width="50%" height="300"><rect width="400" height="300" fill="#fff"/></svg><rect class="flat" width="100" height="300" fill="#fff"/></mask><g data-move="float" data-by="0"><rect y="220" width="400" height="40" fill="#fd0" mask="url(#half)"/></g>
            ${MANY}<svg x="50%" y="20" width="80" height="80"><rect ${part} width="80" height="80"/></svg><rect ${part} x="40" y="150" width="60" height="60" data-move="float" data-by="0"/>${MANY}`)
            .replace('<svg data-motion viewBox="0 0 400 300" style="width:600px;height:450px"', '<svg data-motion data-narrow="0 0 200 150" viewBox="0 0 400 300" preserveAspectRatio="none" style="width:100%;height:450px"');
        const page = `<style>#w{container-type:inline-size;width:900px}@container (max-width:700px){.turns{fill:#f00}.flat{fill:#000}}</style><div id="w">${art}</div>`;
        await start(b, page); const plain = await b.shot();
        // back: in which break the window is wide again; 0: a moment later, when no break comes any more and the engine is waiting for its bitmaps.
        for (const [first, back, narrow = 400] of [[8, 18], [14, 24], [36, 0], [38, 0], [36, 0, 60], [38, 0, 60]]) {
            await start(b, page);
            await b.run(`(()=>{${BREAKS}const {style}=document.getElementById('w'),wide=()=>{window.inBreak=null;window.returned=1;style.width=''};
                const slowly=()=>{const make=createImageBitmap;window.createImageBitmap=async(...a)=>{await pass(500);return make.apply(window,a)};window.steady=1;window.inBreak=null;setTimeout(wide,5)};
                window.inBreak=async(n)=>{if(n===${first}){window.early=!document.querySelector('.is-motion');style.width='500px';await pass(${narrow});if(!${back})slowly()}if(n===${back}){wide();await pass(250)}}})()`);
            await load(b); await staged(b); await sleep(back ? 700 : 2500); await seek(b, 0);
            if (!await b.run('+!!(window.returned&&window.early)')) fail(`there is no break ${first} before the scene: the test checks nothing`);
            await near(b, plain, await b.shot(), .35, .006, `narrow from break ${first} to ${back}, for ${narrow} ms`);
            quiet(b);
        }
    },
    async 'a picture hidden, changed, reported and shown again in one go, also in a tab that nobody sees'(b) {
        for (const unseen of [false, true]) for (const what of ['<rect x="200" y="100" width="100" height="100" fill="#dd3333"/>', `<image href="/${b.kind}-again-${unseen}/photo.svg" x="200" y="100" width="100" height="100"/>`]) {
            await start(b, dark(FLOAT)); await load(b); await staged(b); await sleep(200);
            await b.run(`(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>${unseen}});const svg=document.querySelector('svg');svg.style.display='none';svg.insertAdjacentHTML('beforeend',${JSON.stringify(what)});api.refresh(svg);svg.style.display='';return 1})()`);
            await sleep(500); await b.run("(Object.defineProperty(document,'hidden',{configurable:true,get:()=>false}),1)");
            await expect(b, `${what}${unseen ? ', unseen' : ''}`, [310, 160, [221, 51, 51]]);
            quiet(b);
        }
    },
    async 'a hidden picture shown by the page in its own frame callback, and one without a width does not keep the engine busy'(b) {
        await start(b, dark(FLOAT)); await load(b); await staged(b); await sleep(200);
        await b.run(`(()=>{const svg=document.querySelector('svg');svg.style.display='none';svg.insertAdjacentHTML('beforeend','<rect x="200" y="100" width="100" height="100" fill="#dd3333"/>');${AFTER("svg.style.display='';window.shown=1")}api.refresh(svg);return 1})()`);
        await sleep(900); if (!await b.run('+!!window.shown')) fail('the engine did not ask for a frame: the test checks nothing');
        await expect(b, 'shown in a frame callback', [310, 160, [221, 51, 51]]);
        for (const flat of ['width:0', 'box-sizing:border-box;width:20px;padding:0 10px', 'transform:scaleX(0)']) {
            await start(b, `<div id="w">${dark(FLOAT)}</div>`); await load(b); await staged(b); await sleep(200);
            const asked = await b.run(`(async()=>{const svg=document.querySelector('svg');${flat[0] === 't' ? "document.getElementById('w')" : 'svg'}.style.cssText+=';${flat}';await new Promise(r=>setTimeout(r,300));let n=0;const rect=svg.getBoundingClientRect;svg.getBoundingClientRect=function(){n+=1;return rect.call(this)};
                api.refresh(svg);await new Promise(r=>setTimeout(r,700));return n})()`);
            if (asked > 12) fail(`${flat}: in 0.7 s the engine asked ${asked} times where the picture lies`);
        }
        // A card turned over: squeezed for a while, changed in the middle of the turn and opened again.
        await b.run(`(()=>{const svg=document.querySelector('svg');svg.insertAdjacentHTML('beforeend','<rect x="200" y="100" width="100" height="100" fill="#dd3333"/>');api.refresh(svg);return 1})()`);
        await sleep(500); await b.run("(document.getElementById('w').style.transform='',1)"); await sleep(900);
        await expect(b, 'opened again', [310, 160, [221, 51, 51]]);
        quiet(b);
    },
    async 'hidden, reported, and the page changes to another one and back: one scene, not two'(b) {
        await start(b, dark(FLOAT)); await load(b); await staged(b); await sleep(200);
        await b.run("(()=>{const svg=document.querySelector('svg'),tell=n=>document.dispatchEvent(new Event(n));svg.style.display='none';" + AFTER("tell('turbo:before-cache');svg.style.display='';tell('turbo:load');window.shown=1", true) + "api.refresh(svg);return 1})()");
        await sleep(1200); if (!await b.run('+!!window.shown')) fail('the engine did not ask for a frame: the test checks nothing');
        const layers = await b.run("document.querySelectorAll('canvas.motion-layer').length");
        if (layers !== 1) fail(`${layers} canvases lie on the picture`);
        quiet(b);
    },
    async 'a ground painted for a build that was broken off does not stay in memory'(b) {
        // The ground takes long, and meanwhile the page asks for a plain canvas, which needs none.
        await start(b, dark(MANY).replace('fill="#0a1020"', 'fill="none"'));
        await b.run("(()=>{window.kept=[];const make=window.createImageBitmap;window.createImageBitmap=async(...a)=>{const map=await make.apply(window,a);kept.push(map);return map};return 1})()");
        await load(b); await staged(b); await sleep(200);
        await b.run("(async()=>{const svg=document.querySelector('svg'),wait=ms=>new Promise(r=>setTimeout(r,ms));api.ground(svg,async(c)=>{await wait(700);c.fillStyle='#0a1020';c.fillRect(0,0,600,450)});await wait(400);svg.dataset.motion='canvas';api.refresh(svg);await wait(1000);return 1})()");
        if (await b.run('kept.filter(map=>map.width>=600&&map.height>=450).length')) fail('a late ground is still open');
        // The page puts a ground under the scene and in a break changes the picture so that it needs none.
        for (const which of [0, 1, 2, 3, 4]) {
            await start(b, dark(MANY).replace('fill="#0a1020"', 'fill="none"'));
            await b.run(`(()=>{${BREAKS}window.kept=[];const make=window.createImageBitmap;window.createImageBitmap=async(...a)=>{const map=await make.apply(window,a);kept.push(map);return map};window.inBreak=(n)=>{window.breaks=n}})()`);
            await load(b); await staged(b); await sleep(200);
            const done = await b.run(`(async()=>{const svg=document.querySelector('svg'),wait=ms=>new Promise(r=>setTimeout(r,ms)),from=window.breaks;let to=0;api.refresh(svg);await wait(600);to=window.breaks;window.inBreak=(n)=>{if(n===to+(to-from)-${which}){window.inBreak=null;window.turned=1;svg.dataset.motion='canvas';api.refresh(svg)}};
                api.ground(svg,(c)=>{c.fillStyle='#0a1020';c.fillRect(0,0,600,450)});await wait(1200);return +!!window.turned})()`);
            const kept = await b.run('kept.filter(map=>map.width>=600&&map.height>=450).length');
            if (done && kept) fail(`changed in break ${which} from the end: ${kept} large bitmaps are still open`);
            quiet(b);
        }
    },
    async 'a change reported while the scene is moving to another painter: it goes on, in its new look'(b) {
        await b.before("window.Worker=class extends Worker{postMessage(m,t){super.postMessage(m,t);if(m&&m.do==='drop'&&window.dropped){const f=window.dropped;window.dropped=null;f()}}}");
        for (const mode of ['canvas', '']) {
            await start(b, dark(FLOAT).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await sleep(200);
            await b.run(`(()=>{const svg=document.querySelector('svg'),dot=svg.querySelector('circle');api.addMove('mine',()=>(t)=>({x:100+60*Math.sin(t*9)}));
                window.dropped=()=>{window.asked=1;dot.setAttribute('fill','#0a5');api.refresh(svg)};dot.dataset.move='mine';api.refresh(svg);return 1})()`);
            await sleep(900);
            if (!await b.run('+!!window.asked')) fail('the scene did not change its painter: the test checks nothing');
            const row = async () => (await colors(b, Array.from({ length: 100 }, (_, i) => [i * 6 + 3, 90]))).map(c => +alike(c, GREEN)).join('');
            const seen = new Set(); for (let i = 0; i < 6; i += 1) { seen.add(await row()); await sleep(70); }
            if ([...seen].some(v => !v.includes('1'))) fail(`${mode || 'pixels'}: the old look`);
            if (seen.size < 3) fail(`${mode || 'pixels'}: the scene is frozen`);
            quiet(b);
        }
    },
    async 'a build waits only for the photos it needs: not for an old one, and the queue for none of them'(b) {
        await b.view(700, 950, 1);
        const other = (what) => `<svg width="0" height="0" style="position:absolute"><g id="far">${what}</g></svg>`;
        const wall = (id, href) => `<pattern id="${id}" width="1" height="1"><image href="${href}" width="100" height="100"/></pattern>`;
        const until = async (spot, want, tries) => { for (let i = 0; i < tries; i += 1) { if (alike((await colors(b, [spot]))[0], want)) return true; await sleep(50); } return false; };
        const PHOTO = [221, 51, 51];
        // The page takes back a photo that never comes and puts in one from a pattern.
        await start(b, other(wall('near', `/photo.svg?near-${b.kind}`)) + dark(`${FLOAT}<image href="/never/photo.svg?${b.kind}" x="200" y="100" width="100" height="100"/>`)); await load(b); await sleep(300);
        await b.run(`(()=>{const svg=document.querySelector('svg[data-motion]');svg.querySelector('image').remove();svg.insertAdjacentHTML('beforeend','<rect x="200" y="100" width="100" height="100" fill="url(#near)" data-move="float" data-by="0"/>');api.refresh(svg);return 1})()`);
        for (let i = 0; i < 30 && !await b.run("+!!document.querySelector('.is-motion')"); i += 1) await sleep(50);
        if (!await b.run("+!!document.querySelector('.is-motion')")) fail('the scene waits for a photo that is no longer in the picture');
        await expect(b, 'the photo from a pattern', [310, 160, PHOTO]);
        // A quick photo in the background and a slow one in what moves; and a slow one while the page keeps reporting changes.
        for (const busy of [false, true]) {
            const two = `<rect x="20" y="180" width="100" height="100" fill="url(#quick)"/><rect x="200" y="100" width="100" height="100" fill="url(#slow)" data-move="float" data-by="0"/>`;
            await start(b, other(wall('quick', `/photo.svg?quick-${b.kind}${busy}`) + wall('slow', `/slow/photo.svg?${b.kind}${busy}`)) + dark(two) + dark(FLOAT.replace('float"', 'float" data-by="0"')));
            await b.run(`(()=>{const go=()=>{const [svg,dot]=document.querySelectorAll('svg[data-motion]');if(!window.api){setTimeout(go,5);return}let n=0;
                const again=()=>{n+=1;if(${busy}){svg.dataset.n=n;api.refresh(svg)}if(n<9)setTimeout(again,30);else{dot.lastElementChild.setAttribute('fill','#0a5');api.refresh(dot)}};again()};go();return 1})()`);
            await load(b);
            if (!await until([90, 540], GREEN, 16)) fail(`${busy ? 'changes reported all the time' : 'two photos'}: the other scene waits`);
            await until([310, 160], PHOTO, 60); await expect(b, 'both photos', [310, 160, PHOTO], [40, 280, PHOTO]);
            quiet(b);
        }
    },
    async 'files that a picture no longer needs, that never come or that are broken: the scene is ready, or gives up once'(b) {
        const PHOTO = [221, 51, 51];
        const image = (href) => `<image href="${href}" x="200" y="100" width="100" height="100"/>`;
        const put = (html) => b.run(`(()=>{const svg=document.querySelector('svg[data-motion]');svg.querySelectorAll('image,text').forEach(el=>el.remove());svg.insertAdjacentHTML('beforeend',${JSON.stringify(html)});api.refresh(svg);return 1})()`);
        const ready = async (tries) => { for (let i = 0; i < tries && !await b.run("+!!document.querySelector('.is-motion')"); i += 1) await sleep(50); return b.run("+!!document.querySelector('.is-motion')"); };
        const text = (family) => `<text x="40" y="250" font-family="${family}" font-size="60" font-weight="800" fill="#fd0">Wing</text>`;
        // First a slow photo, then a text in a typeface that never comes, and at last a quick photo alone.
        const faces = `<style>@font-face{font-family:Never;src:url(/never/${b.kind}.woff2)}@font-face{font-family:Late;src:url(/font.woff2?late) format("woff2")}@font-face{font-family:Other;src:url(/font.woff2?other) format("woff2")}${FACES('Face')}</style>`;
        await start(b, faces + dark(FLOAT + image(`/slow/photo.svg?old-${b.kind}`))); await load(b); await sleep(100);
        await put(text('Never')); await sleep(200); await put(image(`/photo.svg?last-${b.kind}`));
        if (!await ready(16)) fail('the scene waits for a typeface that is no longer in the picture');
        await expect(b, 'the last photo', [90, 90, YELLOW], [310, 160, PHOTO]);
        // Another typeface in the meantime: the text comes out in the one it has now.
        await start(b, faces + dark(FLOAT.replace('float"', 'float" data-by="0"') + text('Face'))); await b.run('document.fonts.ready.then(()=>1)'); await sleep(200); const plain = await b.shot();
        await start(b, faces + dark(FLOAT.replace('float"', 'float" data-by="0"') + text('Never'))); await load(b); await sleep(200);
        await put(text('Face')); if (!await ready(40)) fail('the text waits for the typeface it had before');
        await near(b, plain, await b.shot(), .7, .005, 'the text in its new typeface');
        // A typeface that comes at last, long after its text has left the picture, and another text put in while the picture was hidden.
        await start(b, faces + dark(FLOAT.replace('float"', 'float" data-by="0"') + text('Late') + image(`/slow/photo.svg?late-${b.kind}`))); await load(b); await sleep(200);
        await put(''); await sleep(300); await b.run("(document.querySelector('svg[data-motion]').style.display='none',1)"); await put(text('Face')); await sleep(1500);
        await b.run("(document.querySelector('svg[data-motion]').style.display='',1)"); await sleep(700);
        await near(b, plain, await b.shot(), .7, .005, 'a text put in while the picture was hidden');
        // A distant text, reported in every frame.
        await start(b, `<div style="height:900px"></div>${dark(FLOAT + text('Face'))}`); await load(b);
        await b.run("(window.busy=setInterval(()=>api.refresh(document.querySelector('svg[data-motion]')),16),1)");
        if (!await ready(60)) fail('changes reported all the time: a scene with a text is never built');
        await b.run('(clearInterval(window.busy),1)');
        // One typeface is ready, the photo is not; then another text, and the window changes its size before the new typeface comes.
        const late = image(`/slow/photo.svg?size-${b.kind}`);
        await start(b, faces + dark(FLOAT.replace('float"', 'float" data-by="0"') + text('Face') + late)); await load(b); await ready(80); await sleep(200); const both = await b.shot();
        await start(b, faces + dark(FLOAT.replace('float"', 'float" data-by="0"') + text('Other') + late.replace('size', 'size2'))); await load(b); await sleep(400);
        await put(text('Face') + late.replace('size', 'size2')); await b.run("(document.querySelector('.box').style.paddingLeft='1px',1)"); await sleep(60); await b.run("(document.querySelector('.box').style.paddingLeft='',1)"); await ready(80); await sleep(200);
        await near(b, both, await b.shot(), .7, .005, 'the text that replaced another one, after a change of size');
        // A photo whose download hangs, and one of its two scenes leaves the page: the other one gets it from the next download.
        await start(b, dark(FLOAT + image(`/photo.svg?hung-${b.kind}`)).repeat(2));
        await b.run("(()=>{const real=window.fetch;let held=false;window.fetch=(url,...rest)=>{if(!held&&/hung/.test(url)){held=true;return new Promise(()=>{})}return real(url,...rest)};return 1})()");
        await load(b); await sleep(300); if (await b.run("+!!document.querySelector('.is-motion')")) fail('the photo does not hang: the test checks nothing');
        await b.run("(document.querySelector('.box').remove(),api.scan(),1)"); await sleep(300);
        await b.run("(api.refresh(document.querySelector('svg[data-motion]')),1)");
        if (!await ready(40)) fail('the scene holds on to a download that hangs, though the photo can be had');
        // A page that keeps reporting changes while one photo does not come.
        await start(b, dark(FLOAT + image(`/never/photo.svg?all-${b.kind}`))); await b.run("(()=>{window.waits=0;const all=Promise.allSettled;Promise.allSettled=function(...a){window.waits+=1;return all.apply(Promise,a)};return 1})()"); await load(b); await sleep(200);
        const waits = await b.run("(async()=>{for(let i=0;i<40;i++){api.refresh(document.querySelector('svg'));await new Promise(r=>setTimeout(r,10))}return window.waits})()");
        if (waits > 4) fail(`40 reported changes, and the scene waits for the same photo ${waits} times`);
        quiet(b);
        // Two broken photos in another SVG, one of them known to be broken already, because another scene holds it without using it.
        const [one, two] = ['one', 'two'].map((name) => { const path = `/broken-${b.kind}-${name}/photo.svg`; broken.add(path); return path; });
        const symbol = (id, href) => `<symbol id="${id}" viewBox="0 0 100 100"><image href="${href}" width="100" height="100"/></symbol>`;
        const swarm = (shapes) => dark(`<circle data-move="swarm" data-shapes="${shapes}" data-every="1.5" data-count="900" cx="200" cy="150" r="140" fill="none"/>`);
        await start(b, `<svg width="0" height="0" style="position:absolute">${symbol('one', one)}${symbol('two', two)}</svg>${dark(`<defs>${image(one)}</defs>${FLOAT}`)}`); await load(b); await staged(b); await sleep(200);
        await b.run(`(document.body.insertAdjacentHTML('beforeend',${JSON.stringify(swarm('#one #two'))}),api.scan(),1)`); await sleep(700);
        const count = () => hits.filter(path => path === one || path === two).length;
        const before = count(); await sleep(900);
        if (count() > before) fail(`the page stands still, and the engine keeps asking for broken photos: ${count() - before} times in 0.9 s`);
        if (await b.run("document.querySelectorAll('.is-motion').length") !== 1 || !b.logs.some(l => /503/.test(l))) fail('no warning about a broken photo');
    },
    async 'refresh() in every break of the build: the scene is ready all the same'(b) {
        await start(b, dark(MANY + FLOAT));
        await b.run(`(()=>{${BREAKS}window.inBreak=()=>window.api?.refresh(document.querySelector('svg'))})()`);
        await load(b); await staged(b); await b.run('(window.inBreak=null,1)');
        quiet(b);
    },
    async 'memory is full, and a distant picture comes on screen in a break just before its turn'(b) {
        if (!b.kind.startsWith('chrome')) return 'only Chrome says how much memory there is';
        await b.before("Object.defineProperty(Navigator.prototype,'deviceMemory',{configurable:true,get:()=>4})");
        await b.view(1000, 700, 2);
        const large = dark(EFFECTS.wave).replace('viewBox', 'preserveAspectRatio="xMidYMid slice" viewBox').replace('width:600px;height:450px', 'width:1000px;height:1600px');
        await start(b, large.repeat(6)); await load(b); await staged(b); await sleep(1500);
        const last = () => b.run("+[...document.querySelectorAll('svg[data-motion]')].at(-1).classList.contains('is-motion')");
        if (await last()) fail('the last scene fits in memory: the test checks nothing');
        await b.run(`(()=>{${BREAKS}window.inBreak=async()=>{window.inBreak=null;window.jumped=1;scrollTo(0,1e6);await pass(300)};api.refresh([...document.querySelectorAll('svg[data-motion]')].at(-1))})()`);
        await sleep(1800);
        if (!await b.run('+!!window.jumped')) fail('no break: the test checks nothing');
        if (!await last()) fail('it stays a plain SVG');
        quiet(b);
    },
    async 'a photo copied from an editor with its own xmlns'(b) {
        await start(b, dark(`${FLOAT}<image xmlns="http://www.w3.org/2000/svg" href="/photo.svg" x="200" y="100" width="100" height="100"/>`)); await load(b); await staged(b);
        await expect(b, 'photo', [90, 90, YELLOW], [310, 160, [221, 51, 51]]);
        await start(b, dark(FLOAT)); // and one put together by a script
        await b.run("(()=>{const ns='http://www.w3.org/2000/svg',el=document.createElementNS(ns,'image');for(const [k,v] of Object.entries({xmlns:ns,href:'/photo.svg',x:200,y:100,width:100,height:100}))el.setAttribute(k,v);document.querySelector('svg').append(el);return 1})()");
        await load(b); await staged(b); await expect(b, 'photo from a script', [90, 90, YELLOW], [310, 160, [221, 51, 51]]);
        quiet(b);
    },
    async 'a jump to a distant narrow picture that nobody has built yet: the plain SVG shows in the narrow frame at once'(b) {
        await start(b, ''); await load(b);
        if (!await b.run("CSS.supports('content-visibility','auto')")) return 'the browser does not know it';
        const seen = await b.run(`(async()=>{show(${JSON.stringify(`<div style="height:500vh"></div><section style="content-visibility:auto;contain-intrinsic-size:auto 450px">${dark(FLOAT).replace('<svg', '<svg data-narrow="0 0 200 150"')}</section>`)});
            const svg=document.querySelector('svg'),all=[];new MutationObserver(()=>{if(!svg.classList.contains('is-waiting'))all.push(svg.getAttribute('viewBox'))}).observe(svg,{attributeFilter:['class']});
            api.scan();scrollTo(0,1e5);for(let i=0;i<40&&!all.length;i++)await new Promise(r=>setTimeout(r,25));return all[0]||''})()`);
        if (seen !== '0 0 200 150') fail(`the first look: ${seen || 'nothing'}`);
        quiet(b);
    },
    async 'a motion of the page\'s own asks about an old element, but the picture has been replaced and reported: the scene is built from the new one'(b) {
        const art = color => `<rect width="400" height="300" fill="#0a1020"/><rect data-move="nearby" x="150" y="50" width="100" height="100" fill="${color}"/>`;
        await start(b, `<svg data-motion viewBox="0 0 400 300" style="width:600px;height:450px">${art('#e00')}</svg>`);
        await b.run(`import('/motion/motion.js').then(m=>{window.api=m;let first=true;const svg=document.querySelector('svg');m.addMove('nearby',({el})=>{
            if(first)setTimeout(()=>{svg.innerHTML=${JSON.stringify(art('#fd0'))};m.refresh(svg)});first=false;const {width}=el.closest('svg').viewBox.baseVal;return ()=>({x:width/1e9})});return 1})`);
        await staged(b); await sleep(300);
        await expect(b, 'the new picture', [300, 150, YELLOW], [50, 50, NIGHT]);
        quiet(b);
    },
    async 'a distant section with content-visibility: auto is laid out only when the turn of its picture comes'(b) {
        for (const narrow of ['', 'data-narrow="0 0 200 150"']) {
            await start(b, ''); await load(b);
            if (!await b.run("CSS.supports('content-visibility','auto')")) return 'the browser does not know it';
            const asked = await b.run(`(()=>{const rect=Element.prototype.getBoundingClientRect,style=getComputedStyle,seen=[];
                show(${JSON.stringify(`<div style="height:300vh"></div><section style="content-visibility:auto;contain-intrinsic-size:auto 450px">${dark(FLOAT).replace('<svg', `<svg ${narrow}`)}</section>`)});
                Element.prototype.getBoundingClientRect=function(){seen.push(this.localName);return rect.call(this)};window.getComputedStyle=(el,...more)=>{if(el.localName==='svg')seen.push('svg');return style(el,...more)};
                api.scan();Element.prototype.getBoundingClientRect=rect;window.getComputedStyle=style;return seen.join(' ')})()`);
            if (!asked.includes('section') || asked.includes('svg')) fail(`${narrow}: scan() asks for the place or the size of: ${asked}`);
            await b.run('(scrollTo(0,1e5),1)'); await staged(b); await seek(b, 0);
            const { y } = await b.run("(({y})=>({y}))(document.querySelector('svg').getBoundingClientRect())");
            await expect(b, `${narrow} after scrolling`, narrow ? [180, y + 180, YELLOW] : [90, y + 90, YELLOW], [300, y + 225, NIGHT]);
            quiet(b);
        }
    },
    async 'a motion on a signal: starts, holds its pose, returns, and a burst disappears'(b) {
        for (const mode of ['', 'canvas']) {
            await start(b, dark(`<g data-move="cue" data-cue="jump" data-every=".5" data-keys="0; 50 y:-60 s:1.3 ease-out; 100"><rect x="60" y="180" width="60" height="60" fill="#4bf"/></g>
                <g data-move="cue" data-cue="lamp" data-every=".3" data-keys="0 alpha:.2; 100 x:40"><circle cx="250" cy="80" r="30" fill="#fd5"/></g>
                <rect data-move="burst" style="display:none" data-cue="jump" data-count="20" data-by="120" data-from="20" data-every=".6" x="196" y="149" width="8" height="2" fill="#fff"/>`).replace('data-motion', `data-motion="${mode}"`));
            await load(b); await staged(b); await sleep(150);
            const rest = await b.shot();
            await b.run("(api.play(document.querySelector('svg'),'jump'),1)"); await sleep(260);
            const mid = await b.shot();
            if ((await compare(b, rest, mid)).far < .01) fail('the jump changed nothing');
            await until(b, rest, 'after the jump');
            await b.run("(api.play(document.querySelector('svg'),'lamp'),1)"); await sleep(500);
            const lit = await b.shot();
            await sleep(200);
            await near(b, lit, await b.shot(), .02, .0001, 'the lamp should stay on');
            if ((await compare(b, rest, lit)).far < .008) fail('the lamp did not go on');
            await b.run("(api.play(document.querySelector('svg'),'lamp',{back:true}),1)");
            await until(b, rest, 'the lamp returns');
            quiet(b);
        }
    },
    async 'keyframes in a loop and an orbit starting where it is drawn'(b) {
        // The pose as drawn = the one seen at the given moment; an orbit with data-angle starts where the drawing stands.
        const orbit = (move) => `<circle id="s" cx="200" cy="150" r="30" fill="#c96"/><g ${move}><circle cx="280" cy="150" r="14" fill="#4bf"/></g>`;
        const cases = [
            ['<g data-move="keys" data-every="4" data-keys="0; 25 x:80 linear; 75 x:-40; 100"><rect x="180" y="130" width="40" height="40" fill="#fc3"/></g>', '<rect x="200" y="130" width="40" height="40" fill="#fc3"/>', 6],
            [orbit('data-move="orbit" data-rx="80" data-ry="30" data-angle="0" data-every="8" data-behind="#s"'), orbit(''), 0],
            [orbit('data-move="orbit" data-rx="80" data-ry="30" data-angle="0" data-every="8" data-behind="#s"'), orbit('transform="translate(-160 0)"'), 4],
        ];
        for (const [move, still, at] of cases) {
            await start(b, dark(still)); const plain = await b.shot();
            await start(b, dark(move)); await load(b); await staged(b); await seek(b, at);
            await near(b, plain, await b.shot(), .35, .006, `t=${at}`);
            quiet(b);
        }
    },
    async 'data-behind: the further moon is behind the planet and the nearer one in front of it, with both painters and without a background, also with data-each'(b) {
        const orbit = 'data-move="orbit" data-behind="#planet" data-rx="100" data-ry="24" data-every="8"';
        const ball = (color, how = '') => `<circle cx="200" cy="150" r="14" fill="${color}" ${how}/>`;
        const moons = { together: `<g ${orbit} data-each="-4">${ball('#e00')}${ball('#00e')}</g>`, separate: ball('#e00', orbit) + ball('#00e', `${orbit} data-delay="4"`) };
        for (const [mode, how] of [['', 'together'], ['canvas', 'together'], ['canvas', 'separate'], ['without a background', 'separate']]) {
            const html = dark(`<circle id="planet" cx="200" cy="150" r="60" fill="#fd0"/>${moons[how]}`);
            await start(b, mode === 'without a background' ? html.replace('fill="#0a1020"', 'fill="none"') : html.replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
            // Red is in front in the 2nd second and blue in the 6th; in the 0th and the 4th both are beside the planet.
            for (const [t, high, low] of [[2, YELLOW, RED], [6, YELLOW, BLUE]]) { if (await seek(b, t) !== !mode) fail('wrong painter'); await expect(b, `${mode || 'pixels'} at ${t} s`, [300, 189, high], [300, 261, low]); }
            for (const [t, left, right] of [[0, BLUE, RED], [4, RED, BLUE]]) { await seek(b, t); await expect(b, `${mode || 'pixels'} at ${t} s`, [150, 225, left], [450, 225, right], [300, 225, YELLOW]); }
            quiet(b);
        }
    },
    async 'data-behind into the middle of a translucent group: the group looks as in the plain SVG, wherever the moon is, with both painters'(b) {
        const moon = (attrs, x = 200, y = 150, r = 14) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#e00" ${attrs}/>`;
        const world = (amid = '') => `<rect x="60" y="100" width="280" height="100" fill="#0af" data-move="keys" data-keys="0; 100"/>${amid}<circle id="planet" cx="200" cy="150" r="70" fill="#fd0"/>`;
        const flight = moon('data-move="orbit" data-behind="#planet" data-rx="110" data-ry="24" data-every="8"');
        // Where the moon is at second t; behind the planet it goes under the whole group and also into the middle of it.
        const at = (t) => { const [x, y] = [Math.cos(t / 4 * Math.PI), Math.sin(t / 4 * Math.PI)]; return moon('', 200 + 110 * x, 150 + 24 * y, 14 * (1 + .16 * y)); };
        for (const how of ['opacity=".5"', 'clip-path="url(#round)" opacity=".7"']) {
            const page = (before, amid, after) => dark(`<clipPath id="round"><circle cx="200" cy="150" r="120"/></clipPath>${before}<g ${how}>${world(amid)}</g>${after}`);
            for (const t of [2, 4.5, 6]) {
                await start(b, t < 4 ? page('', '', at(t)) : page(at(t), at(t), '')); const plain = await b.shot();
                for (const mode of ['', 'canvas']) {
                    await start(b, page('', '', flight).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
                    if (await seek(b, t) !== !mode) fail('wrong painter');
                    await near(b, plain, await b.shot(), .2, .0005, `${mode || 'pixels'}, ${how} at ${t} s`);
                    quiet(b);
                }
            }
        }
    },
    async 'an element pointed to by #id in a shifted group: the way of a flight, the guide of a line and the sphere of a swarm'(b) {
        // The same place written twice: with transforms on the group and the element, or with ready numbers.
        const spot = { grouped: (tag, at) => `<g transform="translate(60 40)"><g><${tag} transform="scale(1.5)" ${at(1, 0, 0)}/></g></g>`, numbers: (tag, at) => `<${tag} ${at(1.5, 60, 40)}/>` };
        const road = (...points) => (k, x, y) => `d="M${points.map(([a, c]) => `${a * k + x} ${c * k + y}`).join('L')}" fill="none"`;
        const cases = {
            along: at => `${at('path id="way"', road([10, 20], [60, 120], [190, 90]))}<rect x="-20" y="-8" width="40" height="16" fill="#fd0" data-move="path" data-along="#way" data-every="8" data-turn/>`,
            draw: at => `<defs>${at('path id="way"', road([0, 40], [90, 120], [200, 40]))}</defs><rect x="40" y="80" width="340" height="180" fill="#0a5" data-move="keys" data-every="8" data-keys="0 linear; 100" data-draw="#way"/>`,
            around: at => `${at('circle id="ball"', (k, x, y) => `cx="${90 * k + x}" cy="${70 * k + y}" r="${40 * k}" fill="#123"`)}<circle data-move="swarm" data-around="#ball" data-count="6000" cx="195" cy="145" r="130" fill="none"/>`,
        };
        for (const [name, html] of Object.entries(cases)) {
            const shots = [];
            for (const at of Object.values(spot)) { await start(b, dark(html(at))); await load(b); await staged(b); await seek(b, 3); shots.push(await b.shot()); quiet(b); }
            await near(b, ...shots, .02, .0005, `data-${name}`);
            await start(b, dark(name === 'around' ? cases.around(spot.numbers).replace('data-around="#ball"', '') : '')); await load(b); if (name === 'around') { await staged(b); await seek(b, 3); }
            const bare = await b.shot();
            if ((await compare(b, shots[0], bare)).mean < .3) fail(`data-${name}: nothing can be seen`);
            if (name === 'around') { // on the sphere (centre at 292, 217) there are fewer points, and beside it there are not
                const [on, beside] = await b.run(`diff('${bare}','${shots[0]}',24,[[262,187,60,60],[140,60,60,60]])`);
                if (on.mean < 5 || beside.mean > .2 * on.mean) fail(`the sphere changes the image by ${on.mean.toFixed(1)} on itself and by ${beside.mean.toFixed(1)} beside it`);
            }
        }
    },
    async 'a flight along a path, turning with the direction and a pause between flights'(b) {
        const track = '<defs><path id="t" d="M60 60 H340"/><path id="u" d="M200 20 V280"/></defs>';
        const ship = (along) => `${track}<g data-move="path" data-along="${along}" data-turn data-every="10" data-rest=".5"><rect x="100" y="140" width="40" height="20" fill="#fc3"/></g>`;
        const cases = [
            [ship('#t'), '<rect x="180" y="50" width="40" height="20" fill="#fc3"/>', 2.5],
            [ship('#u'), '<rect x="190" y="130" width="20" height="40" fill="#fc3"/>', 2.5],
            [ship('#t'), '', 7],
        ];
        for (const [move, still, at] of cases) {
            await start(b, dark(still)); const plain = await b.shot();
            await start(b, dark(move)); await load(b); await staged(b); await seek(b, at);
            await near(b, plain, await b.shot(), .35, .006, `t=${at}`);
            quiet(b);
        }
    },
    async 'data-draw: a line draws itself just like a dash in a plain SVG, also backwards'(b) {
        const step = (rest = '') => `data-move="keys" data-every="10" data-keys="0 linear draw:0 ${rest}; 100 draw:100 ${rest && 'wipe:80'}" data-draw`;
        const drawing = `<g fill="none" stroke-width="5">
            <path ${step()} stroke="#fd0" stroke-linecap="round" d="M20 40C60 -10 90 90 130 30S180 10 160 60S90 80 120 20"/><path ${step()} stroke="#f60" stroke-width="22" d="M210 60L250 20L290 60L320 25"/>
            <path ${step()} stroke="#4bf" stroke-linecap="round" d="M20 110h60M20 130h90l0 .01M20 150h30M130 110a25 18 20 1 1 .1 0z"/><circle ${step()} stroke="#7d5" stroke-width="10" cx="215" cy="125" r="28"/>
            <rect ${step()} stroke="#e4c" x="265" y="95" width="70" height="50" rx="14"/><g ${step()} transform="rotate(8 60 220)" stroke="#fff"><path d="M20 260v-60l25 30 25-30v60"/><ellipse cx="110" cy="230" rx="25" ry="30"/><polyline points="150,200 190,200 170,200 170,260"/></g>
            <path ${step('wipe:0')} stroke="#0fa" stroke-width="7" d="M210 200Q260 260 300 210T385 240"/><polygon ${step()} points="230,275 270,245 300,285" stroke="#aaf" stroke-width="16"/><line ${step()} stroke="#fa9" x1="320" y1="180" x2="390" y2="120"/></g>`;
        // The reference: the browser shows only the stretch [a, b] of the length of every shape, and a group and a path with breaks go in order.
        const plain = (t) => b.run(`(()=>{for(const el of document.querySelectorAll('[data-draw]')){const list=(el.localName==='g'?[...el.children]:[el]).flatMap(s=>{const d=s.localName==='path'&&s.getAttribute('d').split(/(?=M)/);if(!d||d.length<2)return[s];const one=d.map(q=>{const c=s.cloneNode();c.setAttribute('d',q);return c});s.replaceWith(...one);return one});
            const long=list.map(s=>s.getTotalLength()),all=long.reduce((x,y)=>x+y),a=(el.dataset.keys.includes('wipe')?.8:0)*${t}/10*all,z=${t}/10*all;let at=0;list.forEach((s,i)=>{const from=Math.max(0,a-at),to=Math.min(long[i],z-at);at+=long[i];if(to<=from)s.style.display='none';else{s.setAttribute('stroke-dasharray',(to-from)+' '+2*long[i]);s.setAttribute('stroke-dashoffset',-from)}})}return 1})()`);
        const want = [];
        for (const t of [2.5, 7, 9.999]) { await start(b, dark(drawing)); await plain(t); want.push(await b.shot()); }
        for (const mode of ['', 'canvas']) {
            await start(b, dark(drawing).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
            for (const i of [0, 1, 2, 1, 0]) { if (await seek(b, [2.5, 7, 9.999][i]) !== !mode) fail('wrong painter'); await near(b, want[i], await b.shot(), .35, .0025, `${mode} t=${[2.5, 7, 9.999][i]}`, 60); await expect(b, `${mode} the corner where a polygon closes`, [331, 416, i < 2 ? NIGHT : [170, 170, 255]]); }
            quiet(b);
        }
    },
    async 'data-keys: sx and sy stretch without cutting, and time in cue pushes the motion inside a group'(b) {
        // Without a background the canvas covers only the reach of the motion, so a badly computed one would cut the stretched shape off.
        const box = how => dark(`<rect x="180" y="130" width="40" height="40" fill="#fd0" ${how}/>`).replace('fill="#0a1020"', 'fill="none"');
        for (const [keys, now] of [['0 linear; 50 sx:6 sy:.5 linear; 100', '6 .5'], ['0 linear; 50 sx:.5 sy:6 linear; 100', '.5 6'], ['0 linear; 50 s:2 sx:2 linear; 100', '4 2']]) {
            await start(b, box(`transform="translate(200 150) scale(${now}) translate(-200 -150)"`).replace('data-motion', '')); const plain = await b.shot();
            await start(b, box(`data-move="keys" data-every="8" data-keys="${keys}"`)); await load(b); await staged(b);
            if (await seek(b, 4)) fail('wrong painter');
            await near(b, plain, await b.shot(), .1, .002, keys);
            quiet(b);
        }
        // 20 units per second, and the signal adds five seconds of the way.
        await start(b, dark('<g data-move="cue" data-cue="hop" data-every=".5" data-keys="0 linear; 100 time:5"><rect y="100" width="40" height="100" fill="#fd0" data-move="keys" data-every="15" data-keys="0 linear; 100 x:300"/></g>'));
        await load(b); await staged(b);
        const left = async () => { const row = await colors(b, Array.from({ length: 120 }, (_, i) => [i * 5 + 2, 225])); return [row.findIndex(c => alike(c, YELLOW)) / .3, await b.run('performance.now()')]; };
        const [from, before] = await left();
        await b.run("(api.play(document.querySelector('svg'),'hop'),1)"); await sleep(1000);
        let gain;
        for (let i = 0; i < 5; i += 1) { const [to, after] = await left(); gain = (to - from) - (after - before) / 1000 * 20; if (Math.abs(gain - 100) <= 20) break; await sleep(200); } // a screenshot of a busy browser may be late
        if (Math.abs(gain - 100) > 20) fail(`the signal shifted it by ${gain.toFixed(0)} instead of 100`);
        quiet(b);
    },
    async 'data-draw: keyframes that end before 100 finish the line, and a scroll without keyframes leads it'(b) {
        const line = '<path d="M20 50H380" stroke="#fd0" stroke-width="20" data-move="keys" data-every="10" data-keys="0 linear; 60 linear" data-draw/>';
        await start(b, dark(line)); await load(b); await staged(b);
        for (const [t, to] of [[3, .3], [6, .6], [8, .8], [9.999, 1]]) {
            await seek(b, t); const x = share => (20 + 360 * share) * 1.5;
            await expect(b, `at ${t} s`, [x(to - .03), 75, YELLOW], ...(to < 1 ? [[x(to + .03), 75, NIGHT]] : []));
        }
        await start(b, `<div style="height:900px"></div>${dark('<path d="M20 50H380" stroke="#fd0" stroke-width="20" data-move="scroll" data-draw/>')}<div style="height:900px"></div>`); await load(b);
        await b.run('(scrollTo(0,600),1)'); await staged(b);
        const end = async (y) => { await b.run(`(scrollTo(0,${y}),1)`); await sleep(250); return (await colors(b, Array.from({ length: 100 }, (_, i) => [(20 + 3.6 * (i + .5)) * 1.5, 975 - y]))).filter(c => alike(c, YELLOW)).length; };
        const seen = [await end(400), await end(600), await end(900)];
        if (!(seen[0] < seen[1] && seen[1] < seen[2] && seen[0] > 2 && seen[2] < 99)) fail(`while scrolling ${seen} % of the line can be seen`);
        quiet(b);
    },
    async 'a flattened and less dense bitmap: line, light and shade as in a plain SVG'(b) {
        // The background in the corner of the picture has a different colour than right under the piece: light and shade should go by the latter. The
        // reference has the whole transform on the shape, because in a group with a transform Firefox does not blend with what lies under it.
        const page = draw => dark(`<rect width="400" height="300" fill="#8af"/><rect width="120" height="120" fill="#a40"/>${draw('230 190', 'path d="M-110 0H110" stroke="#c00" stroke-width="40"', true)}
            ${draw('290 80', 'rect x="-60" y="-60" width="120" height="120" fill="#f90" style="mix-blend-mode:multiply"')}${draw('90 230', 'rect x="-60" y="-60" width="120" height="120" fill="#064" style="mix-blend-mode:screen"')}`);
        for (const [flat, density] of [['scale(1 .4)', ''], ['', 'data-density=".5"']]) {
            await start(b, page((at, shape, line) => `<${shape} transform="translate(${at}) ${flat} rotate(75)" ${line ? 'stroke-dasharray="110 999"' : ''}/>`)); const plain = await b.shot();
            for (const mode of ['', 'canvas']) {
                await start(b, page((at, shape, line) => `<g transform="translate(${at}) ${flat}"><g data-move="spin" data-every="24" data-origin="0 0" ${density}><${shape} ${line ? 'data-move="keys" data-every="10" data-keys="0 linear; 100" data-draw' : ''}/></g></g>`).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
                if (await seek(b, 5) !== !mode) fail('wrong painter');
                await near(b, plain, await b.shot(), .7, .008, `${mode} ${flat}${density}`, 40);
                quiet(b);
            }
        }
    },
    async 'data-draw on a wave: the same half of the line with both painters'(b) {
        const wave = how => `<g data-move="keys" data-every="10" data-keys="0 linear; 100" data-each="0" ${how}><g data-move="wave" data-pin="none" data-axis="y" data-by="20" data-every="4" data-each="0"><path d="M20 150H380" stroke="#fd0" stroke-width="30"/></g></g>`;
        const shots = [];
        for (const mode of ['', 'canvas']) for (const how of ['data-draw', 'data-draw="right"', '']) {
            await start(b, dark(wave(how)).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
            if (await seek(b, 5) !== !mode) fail('wrong painter');
            shots.push(await b.shot());
            const lit = side => colors(b, Array.from({ length: 200 }, (_, i) => [side + 4 * (i % 10), 150 + 7 * Math.floor(i / 10)])).then(list => list.filter(c => c[0] > 150).length > 20);
            const seen = [await lit(120), await lit(440)].map(Number).join('');
            if (seen !== { 'data-draw': '10', 'data-draw="right"': '01', '': '11' }[how]) fail(`${mode} ${how}: ${seen} can be seen`);
            quiet(b);
        }
        for (const i of [0, 1, 2]) await near(b, shots[i], shots[i + 3], .4, .004, `image ${i}`, 60);
    },
    async 'data-draw: a guide, directions, patches and a dashed line under a parent\'s motion'(b) {
        const step = 'data-move="keys" data-every="10" data-keys="0 linear; 100" data-draw';
        const box = (x, by) => `<g ${step}="${by}"><rect x="${x}" y="20" width="60" height="60" fill="#fd0"/></g>`;
        const inner = `<defs><path id="p" d="M20 120C120 90 260 160 380 120"/></defs>${box(10, 'left')}${box(80, 'right')}${box(150, 'top')}${box(220, 'bottom')}${box(290, 'center')}
            <g ${step}="#p"><rect x="20" y="95" width="360" height="50" fill="#0a5"/></g><g ${step}="noise"><rect x="20" y="160" width="360" height="60" fill="#e00"/></g>
            <g data-move="keys" data-every="10" data-keys="0 linear; 100 y:20"><path ${step} d="M20 260H380" stroke="#00e" stroke-width="16" stroke-dasharray="30 10"/></g>`;
        for (const mode of ['', 'canvas']) {
            await start(b, dark(inner).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await seek(b, 5);
            const at = (x, y, color) => [x * 1.5, y * 1.5, color];
            const pairs = [[[16, 50], [64, 50]], [[134, 50], [86, 50]], [[180, 26], [180, 74]], [[250, 74], [250, 26]], [[320, 50], [293, 23]], [[60, 120], [340, 120]], [[60, 100], [340, 140]]];
            await expect(b, `half ${mode}`, ...pairs.flatMap(([on, off], i) => [at(...on, i > 4 ? GREEN : YELLOW), at(...off, NIGHT)]), at(30, 270, BLUE), at(55, 270, NIGHT), at(190, 270, BLUE), at(230, 270, NIGHT));
            const red = async () => (await colors(b, Array.from({ length: 1000 }, (_, i) => [(22 + i % 50 * 7) * 1.5, (162 + Math.floor(i / 50) * 2.8) * 1.5]))).filter(c => c[0] > 130).length / 1000;
            const half = await red();
            if (Math.abs(half - .5) > .1) fail(`the patches cover ${half} instead of half`);
            await seek(b, 9.999);
            if (await red() < .995) fail('the patches did not reach the end');
            quiet(b);
        }
    },
    async 'data-draw="#id" and data-along: a guide in another <svg> counts in its own coordinates, however large that one is shown'(b) {
        const step = 'data-every="10" data-keys="0 linear; 100"';
        const inner = `<g data-move="keys" ${step} data-draw="#way"><rect x="20" y="95" width="360" height="50" fill="#0a5"/></g><g data-move="path" ${step} data-along="#way"><circle r="12" fill="#fd0"/></g>`;
        const way = '<g transform="translate(0 20)"><path id="way" d="M20 100C120 70 260 140 380 100" fill="none"/></g>';
        await start(b, dark(`<defs>${way}</defs>${inner}`)); await load(b); await staged(b); await seek(b, 3); const own = await b.shot();
        for (const size of ['width="0" height="0"', 'viewBox="0 0 400 300" width="0" height="0"', 'viewBox="0 0 400 300" width="100" height="90"', 'viewBox="-50 0 800 300" width="1600" height="600"']) {
            await start(b, `${dark(inner)}<svg ${size} style="position:absolute;left:0;top:700px">${way}</svg>`); await load(b); await staged(b); await seek(b, 3);
            await near(b, own, await b.shot(), .1, .001, size);
            quiet(b);
        }
    },
    async 'a worker left without a picture goes after a few seconds, and the next picture gets another'(b) {
        const [one, two] = ['#fd0', '#0a5'].map(fill => dark(`<circle data-move="spin" data-every="4" cx="200" cy="60" r="30" fill="${fill}"/>`));
        await start(b, one + two);
        await b.run('(()=>{window.crew=[];const W=Worker;window.Worker=class extends W{constructor(...a){super(...a);crew.push(1)}terminate(){crew[crew.indexOf(1)]=0;super.terminate()}}})()');
        await load(b); await staged(b, 2);
        const alive = () => b.run('crew.filter(Boolean).length');
        const moves = async () => { const [a, c] = [await b.run('api.stats()'), (await sleep(300), await b.run('api.stats()'))]; if (!(c.drawn > a.drawn)) fail('the picture stands still'); return c.crew.length; };
        const all = await alive();
        await b.run("(document.querySelectorAll('.box')[1].remove(),1)");
        await sleep(3000);
        if (await alive() !== all) fail('it went at once');
        await sleep(3500);
        if (all > 1 && await alive() !== 1) fail(`${await alive()} of ${all} workers for one picture`);
        if (await moves() !== 1) fail('stats() counts those that went');
        await b.run("(document.querySelector('.box').remove(),1)");
        await sleep(6500);
        if (await alive()) fail('one is left on an empty page');
        await b.run(`(show(${JSON.stringify(two)}),api.scan(),1)`); await staged(b);
        await moves();
        await expect(b, 'the new picture', [300, 90, GREEN]);
        quiet(b);
    },
    async 'the bitmap of the moving parts is only as wide as they are'(b) {
        await start(b, dark('<path data-move="float" d="M20 60H380V70H20Z" fill="#fd0"/><circle data-move="float" cx="200" cy="200" r="20" fill="#0a5"/>'));
        await b.run('(()=>{window.sheets=[];const make=createImageBitmap;window.createImageBitmap=async(...a)=>{const map=await make(...a);sheets.push([map.width,map.height]);return map}})()');
        await load(b); await staged(b);
        const sheets = (await b.run('sheets')).filter(([, h]) => h < 200); // the higher one is the background
        if (sheets.length !== 1 || sheets[0][0] > 640) fail(`a line of 540 and a disc of 60 lie on ${JSON.stringify(sheets)}`);
        await expect(b, 'the picture', [300, 98, YELLOW], [300, 300, GREEN]);
    },
    async 'data-draw: draws on a signal and goes back, and without motion the whole shows'(b) {
        const inner = '<path data-move="cue" data-cue="draw" data-every=".3" data-draw d="M40 60H360" stroke="#fd0" stroke-width="20"/><path data-move="scroll" data-draw="left" d="M40 120H360" stroke="#0a5" stroke-width="20"/><path data-move="keys" data-every="3" data-keys="0 draw:0; 50 draw:100; 100 wipe:100" data-draw d="M40 180H360" stroke="#00e" stroke-width="20"/>';
        const ends = (row, color) => [[80, row * 1.5, color], [520, row * 1.5, color]];
        await start(b, dark(inner)); await load(b); await staged(b); await sleep(150);
        await expect(b, 'before the signal', ...ends(60, NIGHT));
        await b.run('(api.play(document.querySelector("svg[data-motion]"),"draw"),1)'); await sleep(900);
        await expect(b, 'after the signal', ...ends(60, YELLOW));
        await b.run('(api.play(document.querySelector("svg[data-motion]"),"draw",{back:true}),1)'); await sleep(900);
        await expect(b, 'reversed', ...ends(60, NIGHT));
        quiet(b);
        if (!b.calm) return;
        await b.calm(true);
        await start(b, dark(inner)); await load(b); await staged(b); await sleep(300);
        await expect(b, 'without motion', ...ends(120, GREEN), ...ends(180, BLUE));
        await b.run('(api.play(document.querySelector("svg[data-motion]"),"draw"),1)'); await sleep(300);
        await expect(b, 'without motion, after the signal', ...ends(60, YELLOW), ...ends(120, GREEN), ...ends(180, BLUE));
        await b.calm(false);
    },
    async 'data-draw: a mistake gives one warning, and the picture stays'(b) {
        const line = (rest) => `<path ${rest} d="M40 60H360" stroke="#fd0" stroke-width="20"/>`;
        for (const [inner, text] of [[line('data-move="keys" data-draw="#missing"'), 'has nothing to follow'], [line('data-draw'), 'needs data-move'], [`<g data-move="keys" data-draw><g data-move="float">${line('')}</g></g>`, 'inside data-draw'], [`<g data-move="particles" data-count="1"><g data-move="spin">${line('')}</g></g>${line('')}`, 'inside data-move="particles"']]) {
            await start(b, dark(inner + FLOAT)); await load(b); await staged(b); await seek(b, 5.99);
            const said = b.logs.filter(l => l.includes('wingbeat:'));
            if (said.length !== 1 || !said[0].includes(text)) fail(`instead of "${text}": ${said.join(' | ')}`);
            await expect(b, text, [300, 90, YELLOW]);
        }
    },
    async 'data-draw with data-each: lines in order, and letters one after another, also on data-cue="view"'(b) {
        // Draws for 5 s of 15, then stands whole, and in the last third it is gone. The next one starts step seconds later.
        const step = (each, by = '') => `data-move="keys" data-every="15" data-keys="0 linear draw:0; 33.3333 step draw:100; 66.6667 draw:0; 100 draw:0" data-each="${each}" data-draw="${by}"`;
        const line = (i, how = '') => `<path d="M30 ${40 + i * 40}H370" stroke="#0a5" stroke-width="14" ${how}/>`;
        // The typeface of the tests, and in the middle a letter that starts right at the edge of its box: in a system typeface the ink may start so
        // far from it that nothing shows yet after a tenth of the time.
        const word = how => `<style>${FACES('Face')}</style><text ${how} x="200" y="230" text-anchor="middle" font-family="Face" font-size="60" font-weight="800" fill="#fd0">patió</text>`;
        await start(b, dark(line(0) + line(1, 'stroke-dasharray="170 999"'))); const lines = await b.shot();
        await start(b, dark(word(''))); await b.run('document.fonts.ready.then(()=>1)'); await sleep(200); const whole = await b.shot();
        const boxes = await b.run("(t=>Array.from({length:5},(_,i)=>{const {x,width}=t.getExtentOfChar(i);return [x,width]}))(document.querySelector('text'))");
        const ink = async (shot) => { const all = await colors(b, boxes.flatMap(([x, w]) => Array.from({ length: 1200 }, (_, i) => [(x + (i % 30 + .5) / 30 * w) * 1.5, (184 + Math.floor(i / 30) * 1.2) * 1.5])), shot); return boxes.map((_, i) => all.slice(i * 1200, (i + 1) * 1200).reduce((n, c) => n + Math.max(0, c[0] - 10), 0)); };
        const full = await ink(whole);
        for (const mode of ['', 'canvas']) {
            const open = async (inner) => { await start(b, dark(inner).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); };
            await open(`<g ${step(5)}>${[0, 1, 2].map(i => line(i)).join('')}</g>`); await seek(b, 7.5);
            await near(b, lines, await b.shot(), .1, .001, `${mode} lines`);
            for (const by of ['left', '#quill']) {
                await open(`<defs><path id="quill" d="M90 208H310" stroke-width="50"/></defs>${word(step(1, by))}`);
                if (by === 'left') { await seek(b, 2.5); const [a, z, c, ...none] = (await ink()).map((v, i) => v / full[i]); if (!(a < .85 && a > z && z > c && c > 0) || none.some(v => v > .001)) fail(`${mode} letters: ${[a, z, c, ...none].map(v => v.toFixed(2))}`); }
                await seek(b, 9.5); await near(b, whole, await b.shot(), .35, .003, `${mode} whole text, ${by}`);
            }
            quiet(b);
        }
        const inner = [0, 1, 2].map(i => line(i)).join('');
        await start(b, dark(inner)); const plain = await b.shot();
        await start(b, dark(`<g data-move="cue" data-cue="view" data-every=".4" data-each=".3" data-draw>${inner}</g>`));
        const work = async () => { await load(b); await staged(b); await sleep(1400); };
        const states = [];
        for (const frame of b.film ? await b.film(work) : [await work()].slice(1)) states.push((await colors(b, [0, 1, 2].map(i => [550, (40 + i * 40) * 1.5]), frame)).map(c => +alike(c, GREEN)).join('')); // the ends of the lines
        const order = states.filter((v, i) => v !== states[i - 1]);
        if (order.some((v, i) => !['000', '100', '110', '111'].includes(v) || v < order[i - 1])) fail(`on entering the ends of the lines: ${order} in ${states.length} frames, and they should come in order and stay`);
        await until(b, plain, 'after the entrance');
        quiet(b);
    },
    async 'shape: two shapes with the same commands go point by point, like a path in CSS, with every kind of paint and line'(b) {
        for (const mode of ['', 'canvas', 'transparent']) {
            const page = inner => (mode === 'transparent' ? dark(inner).replace('fill="#0a1020"', 'fill="none"') : dark(inner));
            await start(b, page(kin()).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
            const shots = [];
            for (const t of [0, 2.5, 5, 8, 5]) { if (await seek(b, t) !== !mode) fail('wrong painter'); shots.push(await b.shot()); }
            quiet(b);
            for (const [i, t] of [0, 2.5, 5, 8, 5].entries()) { await start(b, page(kin(t / 10))); await near(b, await b.shot(), shots[i], .35, .006, `${mode || 'pixels'} at ${t} s`); }
        }
    },
    async 'shape: from and to every kind of element, with its own transform, sizes from CSS and in per cent'(b) {
        const kinds = ['path d="M20 20h60v30a30 30 0 0 1-60 0z"', 'rect x="15" y="25" width="70" height="50" rx="12"', 'circle cx="12.5%" cy="50" r="9%"', 'ellipse cx="50" cy="50" rx="42" ry="20"', 'line x1="15" y1="80" x2="80" y2="25"',
            'polyline points="15,70 40,20 60,75 85,30"', 'polygon points="50,12 88,80 12,80"', 'rect x="20" y="20" width="60" height="60" ry="99"', 'circle class="sized"', 'rect x="10" y="30" width="80" height="40"'];
        const turned = ['', ' transform="rotate(20 50 50)"', '', ' transform="translate(4 -6)"', ' transform="rotate(-30 50 50)"'];
        const css = '<style>.sized{cx:55px;cy:45px;r:25px}</style>';
        const look = 'fill="#fd0" fill-opacity=".6" stroke="#e00" stroke-width="5"';
        const target = (i, more = '') => `<${kinds[(i + 1) % kinds.length]}${turned[i % turned.length]} ${more}/>`;
        const page = (draw, extra = '') => css + dark(`<defs>${extra}</defs>${kinds.map((kind, i) => cell(i, draw(kind, i))).join('')}`);
        await start(b, page(kind => `<${kind} ${look}/>`)); const own = await b.shot();
        await start(b, page((_, i) => target(i, look))); const other = await b.shot();
        for (const mode of ['', 'canvas']) {
            await start(b, page((kind, i) => `<${kind} ${look} data-move="keys" data-every="10" data-keys="0; 30 shape:#to${i}; 60 shape:#to${i}; 80; 100"/>`, kinds.map((_, i) => target(i, `id="to${i}"`)).join('')).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
            for (const [t, want] of [[0, own], [4, other], [9, own]]) { if (await seek(b, t) !== !mode) fail('wrong painter'); await near(b, want, await b.shot(), .35, .006, `${mode || 'pixels'} at ${t} s`); }
            quiet(b);
        }
        // The transform of the target changes its geometry and not the width of the line; the groups around the target do not count.
        const ring = (r, more) => `<circle cx="100" cy="100" r="${r}" fill="none" stroke="#fd0" stroke-width="10" ${more}/>`;
        await start(b, dark(ring(60, ''))); const plain = await b.shot();
        await start(b, dark(`<g transform="rotate(30) scale(9)"><defs><circle id="unit" r="20" transform="translate(100 100) scale(3)"/></defs></g>${ring(9, 'data-move="keys" data-keys="0 shape:#unit"')}`)); await load(b); await staged(b); await seek(b, 1);
        await near(b, plain, await b.shot(), .1, .002, 'a scaled target');
    },
    async 'shape: per cent from CSS, a radius of zero or an enormous one, any transform of the target, an outline closed by hand'(b) {
        const css = '<style>.round{cx:12.5%;cy:16.6667%;r:10%}.box{x:5%;y:10%;width:15%;rx:5%}.turned{transform:rotate(45deg);transform-origin:50px 50px}.sum{x:calc(10% - 20px);y:calc(5px + 5%);width:calc(5% + 40px);height:calc(20% - 10px)}</style>';
        const look = 'fill="#fd0" stroke="#e00" stroke-width="2%"';
        const BOX = 'd="M20 20H80V80H20z"';
        const list = [ // the element, its target, and what is seen at the start and at the end
            ['circle class="round"', `path ${BOX}`, 'circle cx="50" cy="50" r="35.3553"', `path ${BOX}`],
            [`path ${BOX}`, 'circle class="round"', `path ${BOX}`, 'circle cx="50" cy="50" r="35.3553"'],
            [`path ${BOX}`, 'rect class="box" height="50"', `path ${BOX}`, 'rect x="20" y="30" width="60" height="50" rx="20"'],
            ['rect x="20" y="20" width="60" height="60" rx="0" ry="12"', 'rect x="20" y="30" width="60" height="40" rx="9" ry="0"', `path ${BOX}`, 'path d="M20 30H80V70H20z"'],
            [`path ${BOX}`, 'rect x="30" y="40" width="40" height="20" transform="rotate(90)" transform-origin="50 50"', `path ${BOX}`, 'rect x="40" y="30" width="20" height="40"'],
            [`path ${BOX}`, 'rect class="turned" x="30" y="30" width="40" height="40"', `path ${BOX}`, 'rect x="30" y="30" width="40" height="40" transform="rotate(45 50 50)"'],
            [`path ${BOX}`, 'path d="M20 80A1e8 1e8 0 0 1 80 80L50 20z"', `path ${BOX}`, 'path d="M20 80L80 80L50 20z"'], // an arc that is all but straight
            [`path ${BOX}`, 'line x1="5%" y1="10%" x2="20%" y2="25%"', `path ${BOX}`, 'line x1="20" y1="30" x2="80" y2="75"'],
            [`path ${BOX}`, 'rect class="sum"', `path ${BOX}`, 'rect x="20" y="20" width="60" height="50"'],
        ];
        const page = (draw, defs = '') => css + dark(`${defs}${list.map((names, i) => cell(i, draw(names, i))).join('')}`);
        const ends = [];
        for (const k of [2, 3]) { await start(b, page(names => `<${names[k]} ${look}/>`)); ends.push(await b.shot()); }
        // In a <symbol> nothing is ever laid out, and Safari then does not know what a per cent is.
        for (const tag of ['defs', 'symbol']) {
            await start(b, page(([own], i) => `<${own} ${look} data-move="keys" data-every="10" data-keys="0 linear; 100 shape:#to${i}"/>`, `<${tag}>${list.map(([, to], i) => `<${to} id="to${i}"/>`).join('')}</${tag}>`)); await load(b); await staged(b);
            for (const [t, want] of [[0, 0], [9.999, 1]]) { await seek(b, t); await near(b, ends[want], await b.shot(), .35, .006, `${tag} at ${t} s`); }
            quiet(b);
        }
        // Both have the commands M L L C z, only the second comes back to its start before the z. Point by point it must go anyway, as in CSS.
        const [from, to] = ['M20 20L80 20 80 80C60 90 40 90 20 80z', 'M50 10L90 50 50 90C20 80 20 20 50 10z'];
        await start(b, dark(`<path d="${midway(from, to, .5)}" ${look}/>`)); const want = await b.shot();
        await start(b, dark(`<defs><path id="to" d="${to}"/></defs><path d="${from}" ${look} data-move="keys" data-every="10" data-keys="0 linear; 100 shape:#to"/>`)); await load(b); await staged(b); await seek(b, 5);
        await near(b, want, await b.shot(), .1, .002, 'an outline closed by hand');
    },
    async 'shape: the fill and its line stay together, however the group is stretched'(b) {
        // A round shape becomes a star. The way between them is the same as without a group, and stretched afterwards.
        const lines = points => points.flatMap(([x, y], i) => { const [u, v] = points[(i + 1) % points.length]; return [x, y, x + (u - x) / 3, y + (v - y) / 3, u + (x - u) / 3, v + (y - v) / 3, u, v]; });
        const star = lines(STAR.match(/-?[\d.]+/g).reduce((all, v, i) => (i % 2 ? (all.at(-1).push(+v), all) : [...all, [+v]]), []));
        const k = 22.0914;
        const ball = [[50, 10, 50 + k, 10, 90, 50 - k, 90, 50], [90, 50, 90, 50 + k, 50 + k, 90, 50, 90], [50, 90, 50 - k, 90, 10, 50 + k, 10, 50], [10, 50, 10, 50 - k, 50 - k, 10, 50, 10]].flat();
        const path = c => `M${c.slice(0, 2)}${c.flatMap((_, i) => (i % 8 ? [] : [`C${c.slice(i + 2, i + 8)}`])).join('')}z`;
        const { match } = await import(engine('morph.js'));
        const way = match(...[ball, star].map((curves, i) => ({ kin: `${i}`, parts: [{ closed: true, curves }] })), 'nonzero');
        const look = 'fill="#06c" stroke="#fd0" stroke-width="4"';
        const page = inner => dark(`<g transform="scale(3 1.2) translate(10 50)">${inner}</g>`);
        for (const mode of ['', 'canvas']) for (const u of [.3, .5, .7]) {
            await start(b, page(`<path d="${path([...way.from].map((v, i) => v + (way.to[i] - v) * u))}" ${look}/>`)); const want = await b.shot();
            await start(b, page(`<defs><path id="to" d="${path(star)}"/></defs><path d="${path(ball)}" ${look} data-move="keys" data-every="10" data-keys="0 linear; 100 shape:#to"/>`).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await seek(b, u * 10);
            await near(b, want, await b.shot(), .2, .003, `${mode || 'pixels'} at ${u}`);
        }
    },
    async 'shape: a matched pair leaves the first shape and reaches the second without a jump, whatever is left over'(b) {
        const line = 'fill="none" stroke="#fd0" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"';
        const both = 'fill="#06c" stroke="#fd0" stroke-width="5"';
        const pairs = [
            [STAR, 'M50 20A30 30 0 1 1 49.9 20z', both], // corners and a circle
            ['M50 15L85 80H15zM50 35L35 70H65z', 'M20 20H80V80H20z', `${both} fill-rule="evenodd"`], // a hole that closes
            ['M20 50H40V70H20z', 'M20 50H40V70H20zM60 20H80V40H60zM60 60H80V80H60z', both], // one becomes three
            ['M50 40V80M50 20zM20 20h0', 'M20 80C20 40 80 40 80 80', line], // dots that are lines of no length
            ['M20 30H80M20 50H80M20 70H80', 'M30 30L70 70M70 30L30 70', line], // three lines and two
            ['M20 60H80', 'M50 20A30 30 0 1 1 49.9 20z', line], // open and closed
            ['M20 20H80V80H20', 'M50 10L90 50 50 90 10 50z', both], // open, with a fill
            ['M20 20H80V80', 'M50 20A30 30 0 1 1 49.9 20z', 'fill="#fd0"'],
        ];
        const seed = ['<circle cx="50" cy="50" r="0" LOOK/>', '<circle cx="50" cy="50" r="30" LOOK/>']; // with r="0" there is nothing, not even the round end of a line
        const page = (draw, defs = '') => dark(`<defs>${defs}</defs>${pairs.map((pair, i) => cell(i, draw(...pair, i))).join('')}<g transform="translate(300 200)">${draw(null, null, line, 8)}</g>`);
        const one = (d, look, k) => (d ? `<path d="${d}" ${look}/>` : seed[k].replace('LOOK', look));
        const ends = [];
        for (const k of [0, 1]) { await start(b, page((from, to, look) => one([from, to][k], look, k))); ends.push(await b.shot()); }
        const motion = () => page((from, to, look, i) => one(from, `${look} data-move="keys" data-every="10" data-keys="0 linear; 100 shape:#to${i}"`, 0), pairs.map(([, to], i) => `<path id="to${i}" d="${to}"/>`).join('') + seed[1].replace('LOOK', 'id="to8"'));
        for (const mode of ['', 'canvas']) {
            await start(b, motion().replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
            for (const [t, want] of [[0, 0], [.003, 0], [9.997, 1]]) { if (await seek(b, t) !== !mode) fail('wrong painter'); await near(b, ends[want], await b.shot(), .35, .006, `${mode || 'pixels'} at ${t} s`); if (!t) await expect(b, 'points', [525, 375, NIGHT], [525, 30, YELLOW], [480, 30, YELLOW]); }
            quiet(b);
        }
        // What the author leaves out of a fill changes nothing on the way either: its last line, and which way round a line without a fill runs.
        const halfway = async (from, look) => { await start(b, dark(`<defs><path id="to" d="M200 40A110 110 0 1 1 199.9 40zM200 100A50 50 0 1 1 199.9 100z"/></defs><path d="${from}" ${look} data-move="keys" data-every="10" data-keys="0 linear; 100 shape:#to"/>`)); await load(b); await staged(b); await seek(b, 5); return b.shot(); };
        await near(b, await halfway('M100 60H300V240H100V60z', 'fill="#fd0"'), await halfway('M100 60H300V240H100', 'fill="#fd0"'), .02, .0001, 'a fill without its last line');
        const rings = 'M100 60H300V240H100zM140 100V200H260V100z';
        await near(b, await halfway(rings, `${line} fill-rule="evenodd"`), await halfway(rings, line), .02, .0001, 'a line without a fill');
    },
    async 'shape: together with the other values, a transform of its own, groups in motion and a flight along a path'(b) {
        const [from, to] = ['d="M-30 -20L30 -28 26 24 -26 20z"', 'd="M-10 -30L40 -10 10 34 -34 6z"'];
        const look = 'fill="url(#g)" stroke="#fd0" stroke-width="6" stroke-linejoin="round"';
        const paint = look.replace('#g', '#own');
        const keys = 'data-move="keys" data-every="10"';
        // Halfway: every value has half of its way. The pivot is the middle of the element's own frame: x -30..30, y -28..24.
        const pose = (x, y, turn, s) => `translate(${x} ${y - 2}) rotate(${turn}) scale(${s}) translate(0 2)`;
        const scenes = [
            [`<g transform="translate(70 70) rotate(15)"><path ${from} ${look} ${keys} data-keys="0 linear; 100 x:40 y:20 turn:60 s:1.4 shape:#to"/></g>`, `<g transform="translate(70 70) rotate(15)"><path ${midway(from, to, .5)} ${paint} transform="${pose(20, 10, 30, 1.2)}"/></g>`],
            [`<path ${from} ${look} transform="translate(200 70) scale(.8 1.3)" ${keys} data-keys="0 linear; 100 shape:#to"/>`, `<path ${midway(from, to, .5)} ${paint} transform="translate(200 70) scale(.8 1.3)"/>`],
            [`<g ${keys} data-origin="330 70" data-keys="0 linear; 100 turn:80 x:-20"><path ${from} fill="url(#g)" transform="translate(330 70)" ${keys} data-keys="0 linear shape:#to/step; 100 alpha:0"/></g>`, `<path ${to} fill="url(#own)" opacity=".5" transform="translate(320 70) rotate(40)"/>`],
            [`<path id="way" d="M60 220H340" fill="none"/><path ${from} ${look} ${keys.replace('keys', 'path')} data-along="#way" data-turn data-keys="0 at:0 linear; 100 at:50 shape:#to"/>`, `<path ${midway(from, to, .5)} ${paint} transform="translate(130 222)"/>`],
            [`<g transform="translate(300 220) scale(1.6 .6)"><path ${from} ${look} ${keys} data-keys="0 linear; 50 linear y:-10 shape:#to; 100"/></g>`, `<g transform="translate(300 220) scale(1.6 .6)"><path ${to} ${paint} transform="translate(0 -10)"/></g>`],
        ];
        const page = i => dark(`<linearGradient id="own" href="#g" gradientUnits="userSpaceOnUse" x1="-30" x2="30" y1="0" y2="0"/>${DEFS}<defs><path id="to" ${to}/></defs>${scenes.map(s => s[i]).join('')}`);
        await start(b, page(1)); const plain = await b.shot();
        for (const mode of ['', 'canvas']) {
            await start(b, page(0).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
            if (await seek(b, 5) !== !mode) fail('wrong painter');
            await near(b, plain, await b.shot(), .4, .006, mode || 'pixels', 40);
            quiet(b);
        }
    },
    async 'shape: grown far beyond its own size, with sharp corners, square ends and back it is not cut off'(b) {
        const [from, to] = ['d="M200 150L203 149 200 153 197 149z"', 'd="M200 60L370 200 200 240 40 180z"'];
        const [open, wide] = ['d="M200 150L202 152"', 'd="M60 40L340 60"'];
        const over = 1 + 2.7 * (.58 - 1) ** 3 + 1.7 * (.58 - 1) ** 2; // back at 58 % of the time: a tenth too far
        const [solid, line] = ['fill="#0a5" stroke="#fd0" stroke-width="12" stroke-miterlimit="20"', 'fill="none" stroke="#e00" stroke-width="30" stroke-linecap="square"'];
        await start(b, dark(`<path ${midway(from, to, over)} ${solid}/><path ${midway(open, wide, over)} ${line}/>`).replace('fill="#0a1020"', 'fill="none"')); const plain = await b.shot();
        const keys = to => `data-move="keys" data-every="10" data-keys="0 back; 100 shape:#${to}"`;
        const inner = `<defs><path id="big" ${to}/><path id="wide" ${wide}/></defs><path ${from} ${solid} ${keys('big')}/><path ${open} ${line} ${keys('wide')}/>`;
        for (const [what, html] of [['transparent', dark(inner).replace('fill="#0a1020"', 'fill="none"')], ['on white', dark(inner).replace('#0a1020', '#fff')]]) {
            await start(b, html); await load(b); await staged(b); await seek(b, 5.8);
            await near(b, plain, await b.shot(), .1, .002, what);
            quiet(b);
        }
        // From a point and from a flat line, which have no frame of their own.
        const grown = [['circle', 'cx="90" cy="90" r="0"', 'cx="110" cy="80" r="60"', 'fill="#fd0"'], ['rect', 'x="300" y="80"', 'x="220" y="40" width="160" height="90"', 'fill="url(#still)" stroke="#e00" stroke-width="6"'],
            ['path', 'd="M180 230H220"', 'd="M20 180L380 270"', 'fill="none" stroke="#4bf" stroke-width="12"'], ['line', 'x1="200" y1="150" x2="200" y2="170"', 'x1="20" y1="260" x2="60" y2="180"', 'stroke="url(#still)" stroke-width="9" stroke-linecap="round"']];
        const still = '<linearGradient id="still" gradientUnits="userSpaceOnUse" x1="0" x2="400"><stop stop-color="#f43"/><stop offset="1" stop-color="#36f"/></linearGradient>';
        const half = (from, to) => to.replace(/([\w-]+)="([\d.]+)"/g, (_, name, v) => `${name}="${(Number(from.match(new RegExp(`(?:^| )${name}="([\\d.]+)"`))?.[1] ?? 0) + Number(v)) / 2}"`);
        await start(b, dark(still + grown.map(([tag, from, to, look]) => `<${tag} ${tag === 'path' ? 'd="M100 205L300 250"' : half(from, to)} ${look}/>`).join(''))); const risen = await b.shot();
        for (const mode of ['', 'canvas']) {
            await start(b, dark(`${still}<defs>${grown.map(([tag, , to], i) => `<${tag} id="grown${i}" ${to}/>`).join('')}</defs>${grown.map(([tag, from, , look], i) => `<${tag} ${from} ${look} data-move="keys" data-every="10" data-keys="0 linear; 100 shape:#grown${i}"/>`).join('')}`).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await seek(b, 5);
            await near(b, risen, await b.shot(), .1, .002, `${mode || 'pixels'}, from nothing`);
            quiet(b);
        }
        // Only what enters the frame takes memory.
        const huge = await weight(b, dark(`<defs><path id="big" d="M-9000 -9000H9000V9000H-9000z"/></defs><path d="M190 140H210V160H190z" fill="#0a5" ${keys('big')}/>`));
        if (huge > 9) fail(`a shape that covers the frame takes ${huge} MB`);
    },
    async 'shape: windows, light, a wave, a neighbour with data-each and an element behind, with both painters'(b) {
        const [from, to, mid] = [STAR, STARS[1], midway(STAR, STARS[1], .5)].map(d => `d="${d}"`);
        const own = '<linearGradient id="own" href="#g" gradientUnits="userSpaceOnUse" x1="8" x2="92" y1="0" y2="0"/>';
        const how = { motion: `${from} data-move="keys" data-every="10" data-keys="0 linear; 100 shape:#to"`, svg: mid };
        const star = (x, y, s, k, look, more = '') => `<path transform="translate(${x} ${y}) scale(${s})" ${how[k]} ${k === 'svg' ? look.replace('#g', '#own') : look} ${more}/>`; // in Firefox light does not leave a group with a transform
        const back = '<rect width="400" height="300" fill="#357"/>';
        const scenes = [
            k => `<g clip-path="url(#starcut)">${back}${star(100, 60, 2, k, 'fill="url(#g)" stroke="#fd0" stroke-width="4"')}</g>`,
            k => `<g mask="url(#blob)"><g opacity=".99">${back}${star(60, 20, 2.6, k, 'fill="#fd0" stroke="#e00" stroke-width="6"')}</g></g>`,
            k => `<g opacity=".5">${star(60, 60, 1.5, k, 'fill="#e00"')}${star(120, 90, 1.5, k, 'fill="#fd0" stroke="#00e" stroke-width="9"')}</g>`,
            k => star(20, 20, 2, k, 'fill="url(#g)"', 'style="mix-blend-mode:plus-lighter"') + star(150, 60, 2, k, 'fill="#8c8"', 'style="mix-blend-mode:multiply"') + star(100, 120, 1.5, k, 'fill="none" stroke="#777" stroke-width="12"', 'style="mix-blend-mode:screen"'),
            k => star(20, 20, 2, k, 'fill="url(#g)" stroke="#fff" stroke-width="5"', 'clip-path="url(#ring)"') + star(200, 20, 2, k, 'fill="#e00"', 'mask="url(#half)"') + star(90, 150, 1.5, k, 'fill="#0a5" stroke="#fd0" stroke-width="12"', 'opacity=".6"'),
            // A translucent element may have a window of its own.
            k => star(180, 60, 2, k, 'fill="#0a5" stroke="#fd0" stroke-width="12"', 'opacity=".6" clip-path="url(#ring)"'),
        ];
        const page = (k, mode) => GRID + scenes.map(s => board(`<defs>${own}<path id="to" ${to}/><clipPath id="ring"><circle cx="50" cy="50" r="36"/></clipPath><linearGradient id="fall"><stop stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient><mask id="half" maskUnits="userSpaceOnUse" width="100" height="100"><rect width="100" height="100" fill="url(#fall)"/></mask></defs>${s(k)}`, mode)).join('');
        await start(b, page('svg', '')); const plain = await b.shot();
        for (const mode of ['', 'canvas']) {
            await start(b, page('motion', mode)); await load(b); await staged(b, scenes.length);
            for (let i = 0; i < scenes.length; i += 1) if (await seek(b, 5, i) !== !mode) fail(`wrong painter in scene ${i}`);
            await near(b, plain, await b.shot(), .6, .0065, mode || 'pixels');
            quiet(b);
        }
        // The window of a stroke may lie beside the shape itself.
        await start(b, dark('<defs><clipPath id="side"><rect width="60" height="300"/></clipPath><path id="to" d="M80 60H200V240H80z"/></defs><path d="M90 60H300V240H90z" fill="none" stroke="#fd0" stroke-width="80" clip-path="url(#side)" data-move="keys" data-every="10" data-keys="0 linear; 100 shape:#to"/>'));
        await load(b); await staged(b); await seek(b, 5); quiet(b);
        await expect(b, 'a window beside the shape', [60, 225, NIGHT], [78, 225, YELLOW], [96, 225, NIGHT]);
        // Whatever else happens to an element happens to its shapes too: the same scene, in which the element had this shape from the start (x:0, because
        // keyframes that change nothing would bend with the wave, and a shape rides it).
        const crew = path => `<g data-move="wave" data-pin="none" data-axis="y" data-by="12" data-every="4"><rect y="200" width="400" height="60" fill="#06a"/><g transform="translate(150 110)">${path('data-move="keys" data-keys="0')}</g></g>
            <g data-each=".5" data-move="float" data-by="30"><rect x="20" y="20" width="30" height="30" fill="#e00"/><g transform="translate(60 0) scale(.6)">${path('data-move="keys" data-keys="0')}</g></g>
            <g data-move="orbit" data-behind="#sun" data-rx="60" data-ry="9"><circle cx="330" cy="70" r="12" fill="#fff"/></g><g transform="translate(290 30) scale(.8)">${path('id="sun" data-move="keys" data-keys="0')}</g>`;
        for (const mode of ['', 'canvas']) {
            const shots = [];
            for (const path of [keys => `<path ${to} fill="#fd0" ${keys} x:0"/>`, keys => `<path ${from} fill="#fd0" data-origin="50 55" ${keys} shape:#to"/>`]) {
                await start(b, dark(`<defs><path id="to" ${to}/></defs>${crew(path).replaceAll('data-move="keys"', 'data-origin="50 55" data-move="keys"')}`).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
                for (const t of [1.3, 6.5]) { await seek(b, t); shots.push(await b.shot()); }
                quiet(b);
            }
            for (const i of [0, 1]) await near(b, shots[i], shots[i + 2], .1, .002, `${mode || 'pixels'}, a wave, data-each and data-behind`);
        }
    },
    async 'shape: changes on a signal, there and back, also when it is repeated, then rests'(b) {
        const [from, to] = ['d="M100 100H160V160H100z"', 'd="M100 60H340V200H100z"'];
        const path = (d, more = '') => `<path ${d} fill="#fd0" stroke="#e00" stroke-width="8" ${more}/>`;
        await start(b, dark(path(from))); const own = await b.shot();
        await start(b, dark(path(to))); const other = await b.shot();
        const tell = (how = '') => b.run(`(api.play(document.querySelector('svg[data-motion]'),'go'${how}),1)`);
        for (const mode of ['', 'canvas']) {
            await start(b, dark(`<defs><path id="to" ${to}/></defs>${path(from, 'data-move="cue" data-cue="go" data-every=".5" data-keys="0 back; 100 shape:#to"')}`).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await sleep(150);
            await near(b, own, await b.shot(), .02, .0001, 'before the signal');
            await tell(); await until(b, other, 'after the signal'); await sleep(200);
            if (await pace(b) > 1) fail('a shape that stands still is painted');
            await tell(', {back:true}'); await until(b, own, 'and back');
            await tell(); await sleep(250); await tell(); await until(b, other, 'repeated halfway');
            await tell(); await until(b, other, 'repeated at the end');
            quiet(b);
        }
        // data-draw does not work with a shape, and then it does not keep it awake either.
        await start(b, dark(`<defs><path id="to" ${to}/></defs>${path(from, 'data-draw data-move="keys" data-every="40" data-keys="0 shape:#to; 60 shape:#to; 100"')}`)); await load(b); await staged(b); await sleep(300);
        if (await pace(b) > 1) fail('data-draw keeps a shape awake');
        // Two keyframes with the same shape are a rest, and a loop starts again after it.
        await start(b, dark(`<defs><path id="to" ${to}/></defs>${path(from, 'data-move="keys" data-every="40" data-keys="0 shape:#to; 60 shape:#to; 100"')}`)); await load(b); await staged(b); await sleep(300);
        if (await pace(b) > 1) fail('a loop that rests is painted');
        await near(b, other, await b.shot(), .02, .0001, 'the first keyframe');
        if (!b.calm) return;
        await b.calm(true);
        await start(b, dark(`<defs><path id="to" ${to}/></defs>${path(from, 'data-move="cue" data-cue="go" data-keys="0; 100 shape:#to"')}`)); await load(b); await staged(b); await sleep(200);
        await near(b, own, await b.shot(), .02, .0001, 'reduced motion');
        await tell(); await sleep(300); await near(b, other, await b.shot(), .02, .0001, 'reduced motion, after the signal');
        await start(b, dark(`<defs><path id="to" ${to}/></defs>${path(from, 'data-move="keys" data-every="4" data-keys="0; 50 shape:#to; 100"')}`).replace('data-motion', 'data-motion data-still="2"')); await load(b); await staged(b); await sleep(200);
        await near(b, other, await b.shot(), .02, .0001, 'reduced motion with data-still');
        await b.calm(false);
    },
    async 'shape: led by scrolling, after a change of the picture, its size and the density of the screen, and with data-narrow'(b) {
        const [from, to] = ['d="M40 100H100V160H40z"', 'd="M40 60H360V200H40z"'];
        await start(b, `<div style="height:300px"></div>${dark(`<defs><path id="to" ${to}/></defs><path ${from} fill="#fd0" data-move="scroll" data-keys="0 linear; 100 shape:#to"/>`)}<div style="height:2000px"></div>`); await load(b); await staged(b); await sleep(200);
        await expect(b, 'at the start', [80, 480, YELLOW], [170, 480, NIGHT], [500, 480, NIGHT]);
        await b.run('(scrollTo(0,375),1)'); await sleep(900); // halfway: the right edge at 230
        await expect(b, 'halfway', [330, 105, YELLOW], [360, 105, NIGHT], [80, 58, YELLOW], [80, 35, NIGHT]);
        quiet(b);
        const page = (d, more) => dark(`<defs><path id="to" ${to}/></defs><path ${d} fill="url(#g)" stroke="#fd0" stroke-width="9" ${more}/>${DEFS}`);
        const keys = 'data-move="keys" data-every="10" data-keys="0 linear; 50 shape:#to; 100"';
        const set = (code) => b.run(`((svg)=>{${code};return 1})(document.querySelector('svg[data-motion]'))`);
        const other = 'M40 60L300 90 360 200 90 260z';
        const steps = [`svg.style.width='500px';svg.style.height='375px'`, `svg.querySelector('#to').setAttribute('d','${other}')`, `svg.querySelector('#to').setAttribute('transform','translate(20 10)')`];
        await start(b, page(from, keys)); await load(b); await staged(b);
        for (const [i, step] of steps.entries()) {
            await set(`${step};${i ? 'api.refresh(svg)' : ''}`); await sleep(500); await seek(b, 5); const now = await b.shot();
            await start(b, page(from, keys)); await set(steps.slice(0, i + 1).join(';')); await load(b); await staged(b); await seek(b, 5);
            await near(b, await b.shot(), now, .02, .0001, `change ${i}`);
        }
        quiet(b);
        await b.view(1000, 700, 2);
        await start(b, dark(kin(.5))); const plain = await b.shot();
        await start(b, dark(kin())); await load(b); await staged(b); await seek(b, 5);
        await near(b, plain, await b.shot(), .35, .006, 'on a dense screen');
        await b.view(1000, 700, 1);
        // On a phone the picture has another frame: the shapes at its edge are cut, and only what is seen takes memory.
        const slim = html => html.replace('viewBox="0 0 400 300"', 'viewBox="150 40 200 150"');
        await start(b, slim(dark(kin(.5)))); const cut = await b.shot();
        await start(b, dark(kin()).replace('data-motion', 'data-motion data-narrow="150 40 200 150"')); await load(b); await staged(b); await seek(b, 5);
        await near(b, cut, await b.shot(), .35, .006, 'data-narrow');
        quiet(b);
    },
    async 'shape: without SIMD and without a worker the plain canvas shows the same'(b) {
        await start(b, dark(kin(.5))); const plain = await b.shot();
        await b.before('WebAssembly.validate=()=>false;if(location.search)window.Worker=undefined');
        for (const query of ['', '?alone']) {
            await start(b, dark(kin()), query); await load(b); await staged(b);
            if (await seek(b, 5)) fail('still the pixel painter');
            if ((await b.run('api.stats()')).worker === !!query) fail(query ? 'still a worker' : 'without a worker');
            await near(b, plain, await b.shot(), .35, .006, query || 'a worker');
            quiet(b);
        }
    },
    async 'shape: many pictures at once, built again and again, do not kill the page'(b) {
        // Three dots turn into a gear: enough work for the browser to compile the kernel a second time, better, while new pictures come. That is what killed WebKit.
        const gear = 'M44 8h12l2 12 10 4 10-7 8 8-7 10 4 10 12 2v12l-12 2-4 10 7 10-8 8-10-7-10 4-2 12h-12l-2-12-10-4-10 7-8-8 7-10-4-10-12-2v-12l12-2 4-10-7-10 8-8 10 7 10-4zM50 36A14 14 0 1 0 50 36z';
        const page = Array.from({ length: 9 }, (_, i) => `<div style="float:left;width:320px;height:228px"><svg data-motion viewBox="0 0 280 200" style="width:320px;height:228px"><rect width="280" height="200" fill="#0a1020"/><path id="gear${i}" d="${gear}" fill="none"/>
            <path transform="translate(142 109)" d="${[20, 50, 80].map(x => `M${x} 40a10 10 0 1 1 0 .1z`).join('')}" fill="#fd0" stroke="#4bf" stroke-opacity=".4" stroke-width="12" stroke-linejoin="round" data-move="keys" data-every="1.1" data-keys="0 x:-2 y:19 turn:2 ease-in; 30 shape:#gear${i} back; 80 shape:#gear${i}; 100 turn:-156"/></svg></div>`).join('');
        await start(b, page); await load(b); await staged(b, 9);
        for (let i = 1; i < 16; i += 1) { await sleep(300); await b.run(`(${i % 4 ? '' : 'api.refresh(),'}api.stats().then(()=>1))`).catch(() => fail(`the page is dead after ${i} rounds`)); }
        quiet(b);
    },
    async 'shape: what does not work gives one warning, and the rest of the motion goes on'(b) {
        const step = 'data-move="keys" data-every="10" data-keys="0 linear; 100 x:100 shape:#to"';
        const box = (more = '') => `<rect x="40" y="40" width="60" height="60" fill="#fd0" ${more}/>`;
        const filter = '<filter id="soft"><feGaussianBlur stdDeviation="3"/></filter>';
        const dent = d => `<path id="to" d="${d}"/>`;
        const TO = dent('M40 40H100V100H40z');
        // The element, or its shape the same as its own, stands 50 further halfway through.
        for (const [defs, inner, text] of [
            [TO, `<g ${step}>${box()}</g>`, 'shape: works on a path'],
            [TO, `<g ${step} data-each=".1">${box()}</g>`, 'does not work with data-each'],
            [TO, `<g ${step.replace('0 linear', '0 linear shape:#to')}>${box()}</g>`, 'shape: works on a path'],
            ['', box(step), 'shape:#to is not the #id'],
            [dent('M10 10L20'), box(step), 'shape:#to is not the #id'],
            [`<g id="to">${box()}</g>`, box(step), 'shape:#to is not the #id'],
            [TO, box(`${step} stroke="#fd0" stroke-dasharray="4 4"`), 'without stroke-dasharray'],
            [TO, box(`${step} data-draw="left"`), 'without data-draw'],
            [TO + filter, box(`${step} filter="url(#soft)"`), 'without a filter'],
            [TO + filter, `<g style="filter:drop-shadow(9px 9px 2px #e00)">${box(step)}</g>`, 'without a filter'],
            [`${TO}<marker id="tip" markerWidth="4" markerHeight="4"><path d="M0 0h4v4z"/></marker>`, `<path d="M40 40H100V100H40z" fill="#fd0" marker-end="url(#tip)" ${step}/>`, 'without markers'],
        ]) {
            await start(b, dark(`<defs>${defs}</defs>${inner}${FLOAT.replace('cy="60"', 'cy="250"')}`)); await load(b); await staged(b); await seek(b, 5);
            const said = b.logs.filter(l => l.includes('wingbeat:'));
            if (said.length !== 1 || !said[0].includes(text)) fail(`instead of "${text}": ${said.join(' | ')}`);
            await expect(b, text, [180, 105, YELLOW], [70, 105, NIGHT]);
            await b.run('(api.refresh(),1)'); await sleep(400);
            if (b.logs.filter(l => l.includes('wingbeat:')).length !== 1) fail(`"${text}" again after refresh()`);
        }
        await start(b, dark(box('data-move="keys" data-keys="0 shape:; 100"') + FLOAT)); await load(b); await staged(b);
        if (!b.logs.some(l => l.includes('unknown "shape:"') && l.includes('shape:#id'))) fail(`no word about an empty shape: ${b.logs.join(' | ')}`);
    },
    async 'a window with a line being drawn and light, with a wave and a passenger in a gust'(b) {
        // Halfway through the time the line has half its length, so the reference is a plain SVG with a dash.
        const how = { motion: long => 'data-move="keys" data-every="10" data-keys="0 linear; 100" data-draw', svg: long => `stroke-dasharray="${long / 2} 9999"` };
        const LIGHT = 'style="mix-blend-mode:plus-lighter"';
        const scenes = [
            k => `<g clip-path="url(#starcut)"><rect width="400" height="300" fill="#357"/><path d="M0 150H400" stroke="#653" stroke-width="70" ${LIGHT} ${k(400)}/></g>`,
            k => `<g mask="url(#blob)"><g opacity=".99"><rect width="400" height="300" fill="#123"/><path d="M60 60L340 240" stroke="#fd0" stroke-width="40" ${k(332.866)}/></g></g>`,
            k => `<g opacity=".5"><path d="M200 20V280" stroke="#0a7" stroke-width="80" ${k(260)}/><path d="M50 100H350" stroke="#fd0" stroke-width="50" ${k(300)}/></g>`,
        ];
        await start(b, GRID + scenes.map(s => board(s(how.svg))).join('')); const plain = await b.shot();
        for (const mode of ['', 'canvas']) {
            await start(b, GRID + scenes.map(s => board(s(how.motion), mode)).join('')); await load(b); await staged(b, 3);
            for (const i of [0, 1, 2]) if (await seek(b, 5, i) !== !mode) fail('wrong painter');
            await near(b, plain, await b.shot(), .3, .003, `line in a window ${mode}`);
            quiet(b);
        }
        const boat = '<g data-move="wave" data-pin="none" data-axis="y" data-by="12" data-every="4"><path d="M0 170h400v130H0z" fill="#06a"/><g data-move="float" data-by="3"><path d="M150 172l15 30h70l15-30z" fill="#742"/><path d="M200 172v-70l40 60z" fill="#fff"/></g></g>';
        const sea = (cut, mode) => dark(`<clipPath id="porthole"><circle cx="200" cy="150" r="90"/></clipPath><g ${cut}><rect width="400" height="300" fill="#8cf"/>${boat}</g>`).replace('data-motion', `data-gust="3" data-motion="${mode}"`);
        const shots = [];
        for (const mode of ['', 'canvas']) for (const cut of ['clip-path="url(#porthole)"', '']) {
            await start(b, sea(cut, mode)); await load(b); await staged(b);
            for (const t of [1.5, 5.2]) { if (await seek(b, t) !== !mode) fail('wrong painter'); shots.push(await b.shot()); }
            quiet(b);
        }
        for (const i of [0, 1, 2, 3]) await near(b, shots[i], shots[i + 4], .3, .001, `ship, image ${i}`);
        // Inside the circle the same image as without the window, and outside it only the background.
        const spots = Array.from({ length: 900 }, (_, i) => [10 + i % 30 * 20, 7 + Math.floor(i / 30) * 15]);
        const deep = spots.filter(([x, y]) => Math.hypot(x - 300, y - 225) < 130);
        const [inside, open] = [await colors(b, deep, shots[1]), await colors(b, deep, shots[3])];
        if (inside.some((c, i) => c.some((v, k) => Math.abs(v - open[i][k]) > 12))) fail('inside the window a different image than without it');
        await colors(b, spots.filter(([x, y]) => Math.hypot(x - 300, y - 225) > 140), shots[1]).then((list) => { if (list.some(c => !alike(c, NIGHT))) fail('the ship can be seen outside the window'); });
    },
    async 'a window on a group with data-each stands still, and the children move'(b) {
        const each = 'data-move="float" data-by="80" data-every="4" data-each=".5"';
        const bars = [0, 1, 2, 3].map(i => `<rect x="${110 + i * 50}" y="150" width="30" height="90" fill="hsl(${i * 80} 80% 60%)"/>`).join('');
        const cut = '<clipPath id="disc"><circle cx="200" cy="150" r="80"/></clipPath>';
        const word = (how, more) => `<g ${more}><text x="200" y="180" text-anchor="middle" font-size="90" font-weight="800" fill="#fd0" ${how}>MOST</text></g>`;
        for (const mode of ['', 'canvas']) for (const [one, two] of [[`<g ${each} clip-path="url(#disc)">${bars}</g>`, `<g clip-path="url(#disc)"><g ${each}>${bars}</g></g>`], [word(`${each} clip-path="url(#disc)"`, ''), word(each, 'clip-path="url(#disc)"')]]) {
            const shots = [];
            for (const inner of [one, two]) { await start(b, dark(cut + inner).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await seek(b, 1.3); shots.push(await b.shot()); quiet(b); }
            await near(b, ...shots, .02, .0002, `${mode} ${one.slice(0, 5)}`);
            await expect(b, 'outside the circle', [300, 90, NIGHT], [430, 225, NIGHT], [300, 350, NIGHT]);
        }
    },
    async 'specks with light, and a mesh under a text in the page\'s typeface'(b) {
        const SPARK = '<path d="M200 170l30 15-30 15-18-15z" fill="#742"/>';
        for (const mode of ['', 'canvas']) {
            await start(b, board('<g id="here"></g>'));
            await b.run(`import('/motion/painter.js').then(({particle})=>{const n={count:14,by:120,spread:60,turn:200,sway:20,every:4},H=document.querySelector('#here');let all='';
                for(let i=0;i<14;i++){const q=particle(n,i,2.6);all+='<path style="mix-blend-mode:plus-lighter" d="M200 170l30 15-30 15-18-15z" fill="#742" opacity="'+q.alpha+'" transform="translate('+(q.x+206)+' '+(q.y+185)+') rotate('+q.turn+') scale('+q.s+') translate(-206 -185)"/>'}H.innerHTML=all;return 1})`);
            const plain = await b.shot();
            await start(b, board(`<g data-move="particles" data-count="14" data-by="120" data-spread="60" data-turn="200" data-sway="20" data-every="4" style="mix-blend-mode:plus-lighter">${SPARK}</g>`, mode)); await load(b); await staged(b); await seek(b, 2.6);
            const shot = await b.shot();
            await near(b, plain, shot, .4, .005, `sparks ${mode}`);
            if (Math.max(...(await colors(b, Array.from({ length: 900 }, (_, i) => [100 + i % 30 * 4, 40 + Math.floor(i / 30) * 4]), shot)).map(c => c[0])) < 200) fail('the sparks do not brighten one another');
            quiet(b);
        }
        // The reference: the same mesh, and the text is a separate, plain SVG above it.
        const mesh = '<rect data-move="mesh" width="400" height="300" fill="#dfe8ff"/>';
        const word = how => `<text ${how} x="200" y="170" text-anchor="middle" font-size="52" font-weight="850" fill="#213">Zażółć WAT</text>`;
        const page = (inner, over = '') => `<style>${FACES('Face')}text{font-family:Face}</style><div class="box">${dark('').replace(/<rect.*?>/, inner).slice(17, -6)}${over}</div>`;
        const shots = [];
        for (const html of [page(mesh, `<svg viewBox="0 0 400 300" style="position:absolute;left:0;top:0;width:600px;height:450px">${word('')}</svg>`), page(mesh + word('data-move="cue" data-cue="view" data-every=".2" data-each=".03" data-keys="0 y:20 alpha:0; 100"'))]) {
            await start(b, html); await b.run('document.fonts.ready.then(()=>1)'); await load(b); await staged(b); await sleep(900);
            if (!await seek(b, 5)) fail('mesh without the pixel painter');
            shots.push(await b.shot()); quiet(b);
        }
        await near(b, ...shots, .35, .004, 'text on a mesh');
    },
    async 'data-narrow with data-draw: in the narrow frame the line has the same part of the way'(b) {
        const narrow = 'data-narrow="100 60 200 150"';
        for (const mode of ['', 'canvas']) {
            await start(b, dark('<path d="M120 100H280L200 180" fill="none" stroke="#fd0" stroke-width="14" stroke-dasharray="136.57 999"/>').replace('0 0 400 300', '100 60 200 150').replace('data-motion', '')); const plain = await b.shot();
            await start(b, dark('<path data-move="keys" data-every="10" data-keys="0 linear; 100" data-draw d="M120 100H280L200 180" fill="none" stroke="#fd0" stroke-width="14"/>').replace('data-motion', `${narrow} data-motion="${mode}"`)); await load(b); await staged(b); await seek(b, 5);
            await near(b, plain, await b.shot(), .1, .001, mode);
            quiet(b);
        }
    },
    async 'specks and a gust: nothing is cut off, and the image matches a plain SVG'(b) {
        const inner = `<g data-move="particles" data-count="9" data-by="-160" data-spread="120" data-fall="1" data-turn="300" data-sway="30" data-every="4"><path d="M200 20l24 6-24 6-14-6z" fill="#fd0"/></g>
            <g data-move="sway" data-by="12" data-origin="60 290" data-every="3" data-delay=".4"><path d="M56 290L60 170L64 290z" fill="#0a5"/></g><g data-move="sway" data-by="12" data-origin="340 290" data-every="3"><path d="M336 290L340 170L344 290z" fill="#4bf"/></g>`;
        const scene = dark(inner).replace('data-motion', 'data-motion data-gust="4"');
        for (const t of [1.1, 2.3, 9.4]) {
            await start(b, dark('<g id="here"></g>'));
            const bend = await b.run(`import('/motion/painter.js').then(({particle,blow})=>{const n={count:9,by:-160,spread:120,fall:1,turn:300,sway:30,every:4},H=document.querySelector('#here');let most=0;
                for(let i=0;i<9;i++){const q=particle(n,i,${t});H.innerHTML+='<path d="M200 20l24 6-24 6-14-6z" fill="#fd0" opacity="'+q.alpha+'" transform="translate('+(q.x+205)+' '+(q.y+26)+') rotate('+q.turn+') scale('+q.s+') translate(-205 -26)"/>'}
                for(const [x,delay,c] of [[60,.4,'#0a5'],[340,0,'#4bf']]){const a=12*blow({gust:4,far:x/400},${t})*Math.sin((${t}+delay)/3*2*Math.PI);most=Math.max(most,Math.abs(a));H.innerHTML+='<path d="M'+(x-4)+' 290L'+x+' 170L'+(x+4)+' 290z" fill="'+c+'" transform="rotate('+a+' '+x+' 290)"/>'}return most})`);
            if (t > 9 && bend < 13) fail(`the gust is too weak: ${bend.toFixed(1)}`);
            const plain = await b.shot();
            await start(b, scene); await load(b); await staged(b); await seek(b, t);
            await near(b, plain, await b.shot(), .5, .004, `t=${t}`, 60);
            quiet(b);
        }
    },
    async 'specks and a burst in a scaled and rotated group fly equally far and nothing cuts them off'(b) {
        const bad = [];
        const opts = { count: 14, by: 200, spread: 60, sway: 10, turn: 200, every: 4 };
        const attrs = Object.entries(opts).map(([k, v]) => `data-${k}="${v}"`).join(' ');
        // The element always lies at (200, 260), only the group changes.
        for (const [name, how, shape] of [
            ['smaller', 'scale(.25)', '<path d="M760 1000h80v80h-80z" fill="#fd0" ATTRS/>'],
            ['rotated', 'rotate(90 200 150)', '<path d="M300 140h20v20h-20z" fill="#fd0" ATTRS/>'],
            ['flipped', 'translate(0 300) scale(1 -1)', '<path d="M190 30h20v20h-20z" fill="#fd0" ATTRS/>'],
        ]) for (const mode of ['', 'canvas']) {
            const group = put => `<g transform="${how}">${shape.replace('ATTRS', put)}</g>`;
            await start(b, dark('<g id="here"></g>'));
            await b.run(`import('/motion/painter.js').then(({particle})=>{const n=${JSON.stringify({ kind: 'particles', ...opts })};for(let i=0;i<n.count;i++){const q=particle(n,i,3.3);document.querySelector('#here').innerHTML+='<g opacity="'+q.alpha+'" transform="translate('+(q.x+200)+' '+(q.y+260)+') rotate('+q.turn+') scale('+q.s+') translate(-200 -260)">'+${JSON.stringify(group(''))}+'</g>'}return 1})`);
            const plain = await b.shot();
            await start(b, dark(group(`data-move="particles" ${attrs}`)).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await seek(b, 3.3);
            const d = await compare(b, plain, await b.shot(), 60);
            if (d.far > .001) bad.push(`${mode} specks, ${name}: ${(d.far * 100).toFixed(2)} %`);
            // A tiny spark from the middle of the frame. Halfway through it is already far away, and with a negative data-by it flies from afar to
            // the centre: we count the yellow places further than 60 from it.
            const spark = { smaller: 'x="784" y="584" width="32" height="32"', rotated: 'x="196" y="146" width="8" height="8"', flipped: 'x="196" y="146" width="8" height="8"' }[name];
            for (const [from, by] of [[0, 130], [130, -120]]) {
                await start(b, dark(`<g transform="${how}"><rect ${spark} fill="#fd0" style="display:none" data-move="burst" data-cue="b" data-count="24" data-every="${by > 0 ? 1.6 : 6}" data-from="${from}" data-by="${by}"/></g>`).replace('data-motion', `data-motion="${mode}"`));
                await load(b); await staged(b); await b.run("(async()=>{const svg=document.querySelector('svg');api.play(svg,'b');await new Promise(r=>setTimeout(r,600));api.seek(svg);return 1})()"); await sleep(150); // the page waits by itself: a message to a busy browser can take longer than the whole burst
                const n = await b.run(`(async()=>{const i=new Image();i.src='data:image/png;base64,${await b.shot()}';await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);const d=g.getImageData(0,0,600,450).data;let n=0;for(let k=0;k<270000;k++)n+=d[4*k]>90&&d[4*k+2]<60&&Math.hypot(k%600-300,(k/600|0)-225)>90;return n})()`);
                if (n < 1200) bad.push(`${mode} burst from ${from} by ${by}, ${name}: only ${n} pixels of sparks far from the centre`);
            }
            quiet(b);
        }
        if (bad.length) fail(bad.join('; '));
    },
    async 'sparks and specks seen only in motion: display:none on the group or on what is inside it, with both painters'(b) {
        const hidden = 'style="display:none"';
        const parts = (how = '') => `<use href="#dot" ${how}/><circle cx="215" cy="150" r="5" fill="#e00" ${how}/>`;
        const particles = 'data-move="particles"', burst = 'data-move="burst" data-cue="b" data-from="40" data-every="6"';
        for (const mode of ['', 'canvas']) {
            const shoot = async (inner) => {
                await start(b, dark(`<defs><circle id="dot" cx="200" cy="150" r="9" fill="#fd0"/></defs>${inner}${FLOAT}`).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
                await b.run("(api.play(document.querySelector('svg'),'b'),1)"); await sleep(400); // sparks are at another moment every time, so there it is enough that they are seen
                await seek(b, 3); quiet(b);
                return b.shot();
            };
            const [bare, want] = [await shoot(''), await shoot(`<g ${particles}>${parts()}</g>`)];
            if ((await compare(b, bare, want)).far < .001) fail('nothing is drawn');
            await near(b, want, await shoot(`<g ${particles} ${hidden}>${parts()}</g>`), 0, 0, `${mode || 'pixels'}, a hidden group`);
            await near(b, want, await shoot(`<g ${particles}>${parts(hidden)}</g>`), 0, 0, `${mode || 'pixels'}, hidden parts`);
            for (const inner of [`<g ${burst} ${hidden}>${parts()}</g>`, `<g ${burst}>${parts(hidden)}</g>`]) if ((await compare(b, bare, await shoot(inner))).far < .001) fail(`${mode || 'pixels'}: no sparks from ${inner}`);
        }
    },
    async 'opacity outside the range 0-1 (the back curve, too strong a glow) looks like full or none'(b) {
        // On a plain canvas an opacity of 1.1 left the one the previous element had. Effects compute opacity in their own way, so we compare them
        // with the same effect at opacity 1.
        const back = 'data-every="100" data-keys="0 alpha:0 back; 100 alpha:1"'; // at 58% of the way the opacity is 1.1
        const faint = put => `<g data-move="keys" data-every="100" data-keys="0 alpha:.2"><rect x="40" y="100" width="60" height="60" fill="#fd0"/></g>${put}`;
        const cases = {
            'back after a faint element': [faint(`<rect x="200" y="100" width="60" height="60" fill="#fd0" data-move="keys" ${back}/>`), faint('<g data-move="float" data-by="0"><rect x="200" y="100" width="60" height="60" fill="#fd0"/></g>'), ['', 'canvas']],
            'an element in a group with back': [`<g data-move="keys" ${back}><rect x="200" y="100" width="60" height="60" fill="#fd0" data-move="keys" data-every="100" data-keys="0 alpha:.5"/></g>`, '<rect x="200" y="100" width="60" height="60" fill="#fd0" data-move="keys" data-every="100" data-keys="0 alpha:.5"/>', ['', 'canvas']],
            'glow in glow, both below zero': ['<g data-move="glow" data-by="1.8" data-every="116"><rect x="200" y="100" width="60" height="60" fill="#fd0" data-move="glow" data-by="1.8" data-every="116"/></g>', '<rect x="200" y="100" width="60" height="60" fill="#fd0" data-move="keys" data-every="100" data-keys="0 alpha:0"/>', ['', 'canvas']],
            planeta: [`<g data-move="keys" ${back}>${EFFECTS.globe}</g>`, `<g data-move="float" data-by="0">${EFFECTS.globe}</g>`, ['']],
            carving: [`<g data-move="keys" ${back}>${EFFECTS.relief}</g>`, `<g data-move="float" data-by="0">${EFFECTS.relief}</g>`, ['']],
            crystal: [`<g data-move="keys" ${back}>${EFFECTS.snowflake}</g>`, `<g data-move="float" data-by="0">${EFFECTS.snowflake}</g>`, ['']],
            cloud: [`<g data-move="keys" ${back}>${EFFECTS.swarm}</g>`, `<g data-move="float" data-by="0">${EFFECTS.swarm}</g>`, ['']],
        };
        const bad = [];
        for (const [name, [over, full, modes]] of Object.entries(cases)) for (const mode of modes) {
            const shots = [];
            for (const inner of [full, over]) { await start(b, dark(inner).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await seek(b, 58); shots.push(await b.shot()); quiet(b); }
            const { far, most } = await compare(b, ...shots, modes.length > 1 ? 6 : 24);
            if (!(far < .0005)) bad.push(`${mode} ${name}: difference ${most} on ${(far * 100).toFixed(2)} % of the image`);
        }
        if (bad.length) fail(bad.join('; '));
    },
    async 'a canvas trimmed to the motion shows the same as one over the whole picture: every motion in a rotated, scaled-down and travelling group'(b) {
        const bar = '<rect x="150" y="140" width="100" height="14" fill="#fd0" ATTRS/>';
        const kinds = {
            float: 'data-by="60"', sway: 'data-by="50" data-origin="150 150"', spin: 'data-origin="170 150"', pulse: 'data-by="1.2"', orbit: 'data-rx="90" data-ry="60" data-angle="70"', path: 'data-along="#track" data-turn data-rest=".7"',
            keys: 'data-keys="0 back; 30 x:60 y:-50 turn:140 s:1.4 back; 60 x:-70 turn:-90; 100"', particles: 'data-by="90" data-spread="100" data-turn="200" data-sway="20"', wave: 'data-pin="left" data-by="30"', swarm: 'data-count="900" data-every="1.5" data-shapes="sphere galaxy ring wave"', globe: 'data-map="#chart"', relief: 'data-map="#chart"', snowflake: 'data-every="8"',
        };
        const shapes = { swarm: '<circle cx="200" cy="150" r="45" fill="none" ATTRS/>', globe: '<circle cx="200" cy="150" r="45" fill="#28c" ATTRS/>', relief: '<rect x="160" y="120" width="80" height="50" fill="#654" ATTRS/>', snowflake: '<circle cx="200" cy="150" r="60" fill="none" ATTRS/>' };
        const groups = { rotated: el => `<g transform="rotate(35 200 150)">${el}</g>`, smaller: el => `<g transform="translate(100 75) scale(.5)">${el}</g>`, moving: el => `<g data-move="orbit" data-rx="30" data-ry="20"><g data-move="sway" data-by="20">${el}</g></g>` };
        const defs = '<defs><symbol id="chart" viewBox="0 0 200 100"><rect width="200" height="100" fill="#28c"/><circle cx="60" cy="40" r="25" fill="#4a3"/></symbol></defs><path id="track" fill="none" d="M150 147C150 40 260 40 260 147S330 230 250 230"/>';
        const corners = [[0, 0], [399, 299]].map(([x, y]) => `<rect x="${x}" y="${y}" width="1" height="1" fill="#0a1020" data-move="float" data-by="0"/>`).join(''); // motion in two corners: the canvas has to cover everything
        const list = Object.entries(kinds).flatMap(([kind, attrs]) => Object.entries(groups).map(([name, wrap]) => [`${kind}, group ${name}`, wrap((shapes[kind] || bar).replace('ATTRS', `data-move="${kind}" ${attrs}`))]));
        const bad = [];
        for (let from = 0; from < list.length; from += 12) {
            const part = list.slice(from, from + 12);
            const spots = part.map((_, i) => [0, 1].map(k => [(i * 2 + k) % 6 * 160, Math.floor(i / 3) * 120, 160, 120]));
            await start(b, part.map(([, inner], i) => [0, 1].map(k => `<svg data-motion viewBox="0 0 400 300" data-gust="3" style="position:absolute;left:${spots[i][k][0]}px;top:${spots[i][k][1]}px;width:160px;height:120px">${defs}<rect x="-9" y="-9" width="420" height="320" fill="#0a1020"/>${inner}${k ? corners : ''}</svg>`).join('')).join(''));
            await load(b); await staged(b, part.length * 2);
            for (const t of [1.1, 3.7, 7.3, 11.8]) {
                await b.run(`(document.querySelectorAll('svg[data-motion]').forEach(s=>api.seek(s,${t})),api.stats().then(()=>1))`); await sleep(120); // stats: every painter has done all it was asked for before
                const shot = JSON.stringify(await b.shot());
                const out = await b.run(`(async()=>{const i=new Image();i.src='data:image/png;base64,'+${shot};await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);return ${JSON.stringify(spots)}.map(two=>{const [a,b]=two.map(r=>g.getImageData(...r).data);let n=0;for(let p=0;p<a.length;p++)n+=Math.abs(a[p]-b[p])>24;return n})})()`);
                out.forEach((n, i) => { if (n > 9) bad.push(`${part[i][0]}, t=${t}: ${n}`); });
            }
            quiet(b);
        }
        if (bad.length) fail(bad.join('; '));
    },
    async 'an effect behind a window or in a group that turns and grows: the trimmed canvas shows the same as one over the whole picture'(b) {
        // SEED and ROUNDS look for more: SEED=7 ROUNDS=40.
        let seed = Number(process.env.SEED || 5);
        const rounds = Number(process.env.ROUNDS || 3);
        const rnd = () => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((seed ^ seed >>> 13) >>> 0) / 2 ** 32; };
        const real = (from, to) => +(from + (to - from) * rnd()).toFixed(1), pick = list => list[Math.floor(rnd() * list.length)];
        const rect = ([x, y, w, h]) => `x="${x}" y="${y}" width="${w}" height="${h}"`;
        const zone = (most) => { const [w, h] = [real(15, most), real(15, most)]; return [real(-10, 240 - w), real(-10, 180 - h), w, h]; };
        const blots = () => Array.from({ length: 9 }, (_, i) => `<rect ${rect(zone(60))} fill="${pick(['#fd0', '#e33', '#0a7', '#36f', '#fff'])}" ${i > 7 && rnd() < .3 ? 'data-move="float" data-by="9" data-every="3"' : ''}/>`).join('');
        const glass = () => { const z = zone(rnd() < .3 ? 150 : 70); return `<rect data-move="lens" ${rect(z)} rx="${real(0, Math.min(z[2], z[3]) / 2)}" data-by="${real(.3, 2)}" data-zoom="${real(1, 2)}" ${rnd() < .3 ? `data-blur="${real(1, 3)}"` : ''} fill="none"/>`; };
        const effects = {
            lens: glass, wide: () => glass().replace(/ width="[^"]*" height="[^"]*"/, ' width="190" height="16"'),
            water: () => `<rect data-move="water" data-squash="${real(.5, 1.5)}" x="0" y="${real(70, 140)}" width="240" height="180" fill="none"/>`,
            mesh: () => `<rect data-move="mesh" ${rect(zone(170))} fill="none"/>`,
            fog: () => `<rect data-move="fog" data-by=".9" data-colors="#fff" ${rect(zone(170))} fill="none"/>`,
        };
        const plain = id => inner => inner;
        const windows = [
            id => inner => `<mask id="${id}" maskUnits="userSpaceOnUse" ${rect(zone(80))}><rect x="-99" y="-99" width="500" height="500" fill="#fff"/></mask><g mask="url(#${id})">${inner}</g>`,
            id => inner => `<linearGradient id="${id}s"><stop stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity=".3"/></linearGradient><mask id="${id}"><rect ${rect(zone(80))} fill="url(#${id}s)"/></mask><g mask="url(#${id})">${inner}</g>`,
            id => inner => `<clipPath id="${id}"><rect ${rect(zone(80))} rx="9"/></clipPath><g clip-path="url(#${id})">${inner}</g>`,
        ];
        const pose = () => `x:${real(-60, 60)} y:${real(-40, 40)} turn:${real(-180, 180)} ${pick([`s:${real(.3, 1.4)}`, `sx:${real(.3, 1.4)} sy:${real(.3, 1.4)}`, ''])}`;
        const carriers = [
            () => inner => `<g data-move="keys" data-every="8" data-keys="0 ${pose()}; 40 ${pose()}; 100 ${pose()}">${inner}</g>`,
            () => inner => `<g data-move="keys" data-keys="0 turn:90 ${pick(['', 'sx:1.4', 'sy:1.4 x:300'])}" data-origin="120 90">${inner}</g>`,
            () => inner => `<g transform="rotate(${real(0, 90)} 120 90) scale(${real(.5, 1)} 1)"><g data-move="sway" data-by="60">${inner}</g></g>`,
            () => inner => `<g data-move="spin" data-origin="120 90"><g data-move="pulse" data-by=".4">${inner}</g></g>`,
        ];
        const corners = [[0, 0], [239, 179]].map(([x, y]) => `<rect x="${x}" y="${y}" width="1" height="1" fill="none" data-move="float" data-by="0"/>`).join(''); // the second canvas has to cover everything
        const bad = new Map();
        let trimmed = 0;
        for (const dpr of [1, 2]) {
            await b.view(1000, 700, dpr);
            for (let round = 0; round < rounds; round += 1) {
                const part = Array.from({ length: 6 }, (_, i) => {
                    const at = seed, kind = pick(['lens', 'lens', 'wide', 'water', 'mesh', 'fog']);
                    const [through, carried] = [i % 3 === 1 ? plain : pick(windows), i % 3 ? pick(carriers) : plain];
                    const how = [blots(), effects[kind](), through, carried(), seed];
                    return [`${dpr}x, ${round}.${i} ${kind}, seed ${at}`, k => { seed = how[4]; return how[0] + through(`w${i}${k}`)(how[3](how[1])); }];
                });
                const after = seed;
                const spots = part.map((_, i) => [0, 1].map(k => [(i * 2 + k) % 4 * 240, Math.floor(i / 2) * 180, 240, 180]));
                await start(b, part.map(([, draw], i) => [0, 1].map(k => `<svg data-motion viewBox="0 0 240 180" style="position:absolute;left:${spots[i][k][0]}px;top:${spots[i][k][1]}px;width:240px;height:180px"><rect x="-9" y="-9" width="260" height="200" fill="#0a1020"/>${draw(k)}${k ? corners : ''}</svg>`).join('')).join(''));
                seed = after;
                await b.run("import('/motion/ui/lens.js').then(()=>1)"); await load(b); await staged(b, part.length * 2);
                trimmed += await b.run("[...document.querySelectorAll('canvas')].filter(c=>c.offsetWidth*c.offsetHeight<240*180).length");
                for (const t of [.9, 3.7, 6.3]) {
                    await b.run(`(document.querySelectorAll('svg[data-motion]').forEach(s=>api.seek(s,${t})),api.stats().then(()=>1))`); await sleep(120); // stats: every painter has done all it was asked for before
                    const shot = await b.shot();
                    const out = await b.run(`(async()=>{const i=new Image();i.src='data:image/png;base64,${shot}';await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);return ${JSON.stringify(spots)}.map(two=>{const [a,b]=two.map(r=>g.getImageData(...r.map(v=>v*${dpr})).data);let n=0;for(let p=0;p<a.length;p++)n+=Math.abs(a[p]-b[p])>24;return n})})()`);
                    out.forEach((n, i) => { if (n > 9) bad.set(part[i][0], Math.max(n, bad.get(part[i][0]) || 0)); });
                    if (process.env.SHOTS && out.some(n => n > 9)) writeFileSync(`${process.env.SHOTS}/${b.kind}-trimmed-${dpr}-${round}-${t}.png`, Buffer.from(shot, 'base64'));
                }
                quiet(b);
            }
        }
        await b.view(1000, 700, 1);
        if (bad.size) fail(`${bad.size} differ: ${[...bad].map(one => one.join(': ')).join('; ')}`);
        if (trimmed < rounds * 6) fail(`only ${trimmed} canvases were trimmed`);
    },
    async 'a lens over something in the same translucent group: one line in the console, its plain shape, and everything else moves on'(b) {
        const picture = (group, motion = '') => `<svg ${motion && 'data-motion'} viewBox="0 0 400 300" style="position:absolute;left:0;top:0;width:400px;height:300px"><rect width="400" height="300" fill="#123"/>${group}
            <rect ${motion || 'transform="translate(90 0)"'} x="10" y="230" width="60" height="50" fill="#fd0"/></svg>`;
        const group = (attrs = '', lens = '') => `<g ${attrs}><rect x="60" y="40" width="280" height="160" fill="#e33"/><circle ${lens} cx="200" cy="120" r="70" fill="#fff" fill-opacity=".3"/><rect x="160" y="100" width="80" height="40" fill="#0a7"/></g>`;
        const motion = 'data-move="keys" data-every="4" data-keys="0 x:90; 40 x:90; 60 x:250; 100 x:250"';
        for (const [name, attrs, more] of [['opacity', 'opacity=".5"', ''], ['a soft mask', 'mask="url(#fade)"', '<linearGradient id="slope"><stop stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity=".2"/></linearGradient><mask id="fade"><rect width="400" height="300" fill="url(#slope)"/></mask>']]) {
            await start(b, picture(more + group(attrs)));
            const want = await b.shot();
            await start(b, picture(more + group(attrs, 'data-move="lens"'), motion));
            await b.run("import('/motion/ui/lens.js').then(()=>1)"); await load(b); await staged(b); await seek(b, 1); await sleep(400);
            const said = b.logs.filter(l => l.includes('wingbeat:'));
            if (said.length !== 1 || !said[0].includes('lens') || !said[0].includes('same translucent group')) fail(`${name}: ${said.join(' | ') || 'silence'}`);
            const d = await compare(b, want, await b.shot(), 24);
            if (d.far > .001) fail(`${name}: ${(d.far * 100).toFixed(2)} % differs from the plain picture`);
            await seek(b, 3);
            await expect(b, `${name}, later`, [40, 255, [17, 34, 51]], [290, 255, [255, 221, 0]]);
            b.logs.length = 0;
            quiet(b);
        }
        // A sharp window is fine: there the lens works.
        await start(b, picture(`<clipPath id="slot"><rect x="70" y="50" width="250" height="140"/></clipPath>${group('clip-path="url(#slot)"', 'data-move="lens"')}`, motion));
        await b.run("import('/motion/ui/lens.js').then(()=>1)"); await load(b); await staged(b); await seek(b, 1); await sleep(300);
        quiet(b);
    },
    async 'the tip of a sharp corner is not cut off, however thick the stroke'(b) {
        const parts = how => [
            ['<path d="M40 130L70 50L100 130" stroke-width="24"/>', 70, 90], ['<polygon points="160,130 175,60 190,130" stroke-width="14" stroke-miterlimit="12"/>', 175, 95], ['<path d="M250 60h100l-90 18z" stroke-width="10" stroke-miterlimit="9"/>', 300, 70],
            ['<g stroke-width="16"><polyline points="60,200 90,280 120,200"/></g>', 90, 240], ['<path d="M200 200L230 270L260 200" stroke-width="24" stroke-linejoin="round"/>', 230, 235], ['<rect x="300" y="190" width="60" height="60" stroke-width="20"/>', 330, 220],
            ['<path d="M110 140 130 190 150 140" stroke-width="20"/>', 130, 165], ['<path d="M10 210C30 180 38 160 40 140C42 160 50 180 70 210" stroke-width="16" stroke-miterlimit="12"/>', 40, 175]
        ].map(([shape, x, y]) => shape.replace(/ (?=d|points|x)/, ` ${POSES[how](x, y, { dx: 12, dy: 4 })} `)).join('');
        const picture = how => dark(`<g fill="none" stroke="#fd0">${parts(how)}</g>`);
        await start(b, picture('svg')); const want = await b.shot();
        for (const mode of ['', 'canvas']) {
            await start(b, picture('motion').replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await seek(b, 1);
            const d = await compare(b, want, await b.shot(), 60);
            if (d.far > 2e-5) fail(`${mode}: ${(d.far * 100).toFixed(4)} % differs`);
            quiet(b);
        }
    },
    async 'a fast stretch of motion is not cut off: a flight with a long pause, a turn on the spot, back, and tilting after the cursor'(b) {
        // The reference is the same shape drawn straight in that pose. Outside a short segment the motion does not reach there at all.
        const lot = '<path id="flight" d="M20 60H380" fill="none"/><path id="corner" d="M60 290V120H20" fill="none"/>';
        const ship = (attrs, at = 'x="10" y="50" width="20" height="20"') => `${lot}<rect ${at} fill="#fd0" data-move="path" ${attrs}/>`;
        const bar = attrs => `<rect x="100" y="140" width="200" height="16" fill="#fd0" ${attrs}/>`;
        const cases = {
            'a flight with a pause of .95': [ship('data-along="#flight" data-every="20" data-rest=".95"'), 'translate(324 0)', .9],
            'a flight with a pause of .995': [ship('data-along="#flight" data-every="20" data-rest=".995"'), 'translate(324 0)', .09],
            'nose into the corner': [ship('data-along="#corner" data-every="20" data-rest=".9" data-turn', 'x="-20" y="282" width="160" height="16"'), 'matrix(0 -1 1 0 -230 185)', 20 * .1 * 165 / 210],
            'the timetable of a flight in a single burst': [ship('data-along="#flight" data-every="20" data-keys="0 at:0; 50 at:0 linear; 50.4 at:100; 50.8 at:0; 100 at:0"'), 'translate(324 0)', 20 * .5036],
            'a turn in half a hundredth of the period': [bar('data-move="keys" data-every="20" data-keys="0 linear; 50; 50.5 turn:180; 100 turn:180"'), 'rotate(90 200 148)', 20 * .5025],
            'back beyond the target': [bar('data-move="keys" data-every="20" data-keys="0 y:-20; 50 y:-20 back; 50.5 y:120; 100 y:120"'), `translate(0 ${-20 + 140 * 1.0998})`, 20 * (.5 + .005 * .58)],
            'an arc of two curves in a rotated group': [`<g transform="rotate(45 200 150)">${bar('data-move="keys" data-every="20" data-keys="0; 50 x:0/ease-out y:0/ease-in; 50.5 x:120 y:120; 100"')}</g>`, 'rotate(45 200 150) translate(90 30)', 20 * .5025],
            'the pose right after a jump': [bar('data-move="keys" data-every="20" data-keys="0 step; 33.5 y:120 linear; 34; 100"'), 'translate(0 120)', 20 * .335 + 1e-5],
            'a bounce while narrowing': ['<rect x="100" y="90" width="200" height="120" fill="#fd0" data-move="keys" data-every="20" data-keys="0 sx:1.4; 50 x:0/bounce sx:1.4/linear; 50.5 x:80 sx:.4; 100 sx:.4"/>', 'matrix(1.03636 0 0 1 72.727 0)', 20 * (.5 + .005 * 4 / 11)],
            'a rotation that a negative data-delay starts before zero': ['<rect x="180" y="80" width="70" height="20" fill="#fd0" data-move="spin" data-by="90" data-every="80" data-delay="-20" data-origin="180 90"/>', 'rotate(-22.5 180 90)', 1e-3],
            'a rotation with back on a long arm': ['<rect x="260" y="130" width="40" height="40" fill="#fd0" data-move="keys" data-every="20" data-origin="-700 150" data-keys="0 turn:-24 back; 50 turn:246"/>', 'translate(0)', 20 * .5 * .019422],
            'eighty flights out of the frame': [`<path id="distance" d="M20 60H1200" fill="none"/><rect x="10" y="50" width="20" height="20" fill="#fd0" data-move="path" data-along="#distance" data-every="80" data-keys="${Array.from({ length: 81 }, (_, i) => `${i / .8} linear at:${i % 2 * 100}`).join('; ')}"/>`, 'translate(295 0)', .25],
            'many turns per period': [bar('data-move="spin" data-by="5760" data-every="96"'), 'rotate(90 200 148)', 1.5],
        };
        const bad = [];
        const check = async (name, plain) => { const d = await compare(b, plain, await b.shot(), 60); if (d.far > .0004) bad.push(`${name}: ${(d.far * 100).toFixed(3)} %`); };
        for (const mode of ['', 'canvas']) {
            for (const [name, [move, still, at]] of Object.entries(cases)) {
                const plain = move.replace(/ data-move="[^>]*?(?=\/>)/, ` transform="${still}"`).replace(/^<g transform[^>]*>(.*)<\/g>/, '$1');
                await start(b, dark(plain)); const want = await b.shot();
                await start(b, dark(move).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await seek(b, at);
                await check(`${mode} ${name}`, want); quiet(b);
            }
            // Tilting: the corner is highest halfway to the cursor, not at the end, and that with a long arm too.
            const arm = [[180, 100], [220, 100], [220, 140], [180, 140]].map(([x, y]) => { const a = -28.2 * Math.PI / 180; return [200 + (x - 200) * Math.cos(a) - (y - 8100) * Math.sin(a), 8100 + (x - 200) * Math.sin(a) + (y - 8100) * Math.cos(a)]; });
            for (const [name, d, origin, to] of [['tilt', 'M100 100H300V250H200L100 250z', '200 250', 168], ['tilt on a long arm', `M${arm.join('L')}z`, '200 8100', 141]]) {
                const head = `<path d="${d}" fill="#fd0" ATTRS/>`;
                await start(b, dark(head.replace('ATTRS', `transform="rotate(${to / 5} ${origin})"`))); const want = await b.shot();
                await start(b, dark(head.replace('ATTRS', `data-move="follow" data-by="0" data-turn="90" data-origin="${origin}"`)).replace('data-motion', `data-motion="${mode}" data-look="window"`)); await load(b); await staged(b);
                await b.run(`(dispatchEvent(new PointerEvent('pointermove',{clientX:${300 + to},clientY:100,pointerType:'mouse',bubbles:true})),1)`); await sleep(2500); // from the middle to the edge there are 450 px and 90 degrees
                await check(`${mode} ${name} after the cursor`, want); quiet(b);
            }
        }
        if (bad.length) fail(bad.join('; '));
    },
    async 'a blink: the closed eye is not cut off, although it comes at a different moment every time'(b) {
        // The pivot lies below the eye, and a data-by above 1 throws it over to the other side: no other pose reaches there.
        const eye = '<rect x="180" y="60" width="40" height="40" fill="#fd0" data-move="blink" data-by="1.6" data-origin="200 150"/>';
        for (const mode of ['', 'canvas']) {
            await start(b, dark(eye).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
            const shut = await b.run("import('/motion/painter.js').then(({MOVES})=>{const at=MOVES.blink({every:5.4,delay:0,by:1.6});let t=1;while(!(at(t).sy<-.59))t+=.004;return t})");
            await seek(b, 0); await expect(b, `${mode} open`, [300, 120, YELLOW], [300, 288, NIGHT]);
            await seek(b, shut); await expect(b, `${mode} closed`, [300, 120, NIGHT], [300, 275, YELLOW], [300, 302, YELLOW]);
            // data-each: the second child blinks just like the first, only a second later.
            await start(b, dark('<g data-move="blink" data-by="1" data-each="1"><rect x="80" y="60" width="40" height="40" fill="#fd0"/><rect x="280" y="60" width="40" height="40" fill="#fd0"/></g>').replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
            for (const [after, one, two] of [[0, NIGHT, YELLOW], [1, YELLOW, NIGHT]]) { await seek(b, shut + after); await expect(b, `${mode} data-each after ${after} s`, [150, 100, one], [450, 100, two]); }
            quiet(b);
        }
    },
    async 'clip-path: a crop of a huge shape is a small piece'(b) {
        const page = (y) => `<div class="box"><svg data-motion viewBox="0 0 1000 700" style="width:1000px;height:700px"><defs><clipPath id="c"><rect x="100" y="400" width="200" height="60"/></clipPath></defs><rect x="-9" y="-9" width="1020" height="720" fill="#024"/><circle cx="200" cy="${y}" r="30" fill="#fc3" ${y === 390 ? '' : 'data-move="float" data-by="20"'}/><g clip-path="url(#c)"><ellipse cx="500" cy="700" rx="900" ry="290" fill="#46a"/></g></svg></div>`;
        await start(b, page(390)); const plain = await b.shot();
        await start(b, page(410)); await load(b); await staged(b); await seek(b, 3);
        const [w, h] = await b.run("(r=>[r.width,r.height])(document.querySelector('canvas').getBoundingClientRect())");
        if (w * h > 300 * 200) fail(`canvas ma ${w}×${h}`);
        await near(b, plain, await b.shot(), .2, .002, 'crop');
        quiet(b);
    },
    async 'mask: a small window in front of a long reel is a small canvas, and it cuts nothing that the browser shows'(b) {
        const G = '<linearGradient id="fade" x2="0" y2="1"><stop stop-color="#000"/><stop offset=".3" stop-color="#fff"/><stop offset=".7" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>';
        const reel = Array.from({ length: 12 }, (_, i) => `<circle cx="${95 + i % 3 * 5}" cy="${20 + i * 50}" r="24" fill="${i % 2 ? '#fc3' : '#4bf'}"/>`).join('');
        const all = '<rect x="-900" y="-900" width="2400" height="2400" fill="#fff"/>', soft = '<rect x="60" y="200" width="80" height="90" fill="url(#fade)"/>';
        // [what, the mask, how much of the 200×600 picture may be painted at most (one side of the motion: 200×600), the reel, on a group (or on the reel itself)]
        const cases = [
            ['its region in units of the picture', `<mask id="m" maskUnits="userSpaceOnUse" x="60" y="200" width="80" height="90">${all}</mask>`, 90 * 100],
            ['its region in percent of the picture', `<mask id="m" maskUnits="userSpaceOnUse" x="30%" y="33.5%" width="40%" height="15%">${all}</mask>`, 90 * 100],
            ['the default region: what the mask shows', `<mask id="m">${soft}</mask>`, 90 * 100],
            ['a line in the mask is wider than its frame', '<mask id="m"><path d="M100 220v50" stroke="#fff" stroke-width="60"/></mask>', 190 * 180],
            ['a blur in the mask reaches beyond its frame', '<filter id="b" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="9"/></filter><mask id="m" maskUnits="userSpaceOnUse" x="20" y="170" width="160" height="160"><circle cx="100" cy="250" r="30" fill="#fff" filter="url(#b)"/></mask>', 165 * 165],
            ['the default region does not cut what comes from afar', `<mask id="m">${all}</mask>`, 200 * 600],
            ['a region in parts of the group', `<mask id="m" x="0" y=".3" width="1" height=".2" maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill="#fff"/></mask>`, 160 * 200, 'mask="url(#m)"', x => x.replace('><g', '><path d="M0-60H200V660H0" fill="none"/><g')],
            ['two masks', `<mask id="m">${soft}</mask><mask id="n" ><rect x="60" y="400" width="80" height="90" fill="#fff"/></mask>`, 200 * 600, 'style="mask:url(#m),url(#n)"'],
            ['together with clip-path', `<clipPath id="c"><rect x="100" y="100" width="90" height="400"/></clipPath><mask id="m">${soft}</mask>`, 50 * 100, 'clip-path="url(#c)" mask="url(#m)"'],
            ['a mask in a picture inside the picture', `<mask id="m" maskUnits="userSpaceOnUse">${all}</mask>`, 200 * 600, 'mask="url(#m)"', x => `<svg viewBox="0 0 200 1200" width="200" height="600" preserveAspectRatio="none">${x.replaceAll('cy="', 'cy="1').replaceAll('r="24"', 'r="20"')}</svg>`],
            ['on an element that moves', `<mask id="m" x="0" y=".3" width="1" height=".2">${all}</mask>`, 90 * 200, null],
            // What the browser does not measure makes no window smaller: only the region of the mask does.
            ['a filter that fills its own region', '<filter id="b" x="-4" y="-9" width="9" height="19"><feFlood flood-color="#fff"/></filter><mask id="m"><rect x="90" y="240" width="20" height="20" filter="url(#b)"/></mask>', 200 * 600],
            ['a filter that lifts what is empty, in a region', '<filter id="b" x="-4" y="-9" width="9" height="19"><feComponentTransfer><feFuncA type="linear" slope="0" intercept="1"/></feComponentTransfer><feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0"/></filter><mask id="m" maskUnits="userSpaceOnUse" x="20" y="100" width="160" height="300"><rect x="90" y="240" width="20" height="20" filter="url(#b)"/></mask>', 165 * 305],
            ['a large blur in parts of the frame', '<filter id="b" x="-4" y="-4" width="9" height="9" primitiveUnits="objectBoundingBox"><feGaussianBlur stdDeviation=".7"/></filter><mask id="m"><circle cx="100" cy="250" r="50" fill="#fff" filter="url(#b)"/></mask>', 200 * 600],
            ['a filter that moves things away', '<filter id="b" x="-1" y="-1" width="3" height="9"><feOffset dy="200"/></filter><mask id="m"><circle cx="100" cy="150" r="50" fill="#fff" filter="url(#b)"/></mask>', 200 * 600],
            ['a filter from a rule for what lies in a mask', '<style>mask > .soft { filter: drop-shadow(0 180px 9px #fff) }</style><mask id="m"><circle class="soft" cx="100" cy="150" r="50" fill="#fff"/></mask>', 200 * 600],
            ['sizes from a rule for what lies in a mask', '<style>mask > .tall { y: 60px; width: 90px; height: 400px } mask .big { r: 80px }</style><mask id="m"><rect class="tall" x="60" y="240" width="20" height="20" fill="#fff"/><g><circle class="big" cx="100" cy="500" r="3" fill="#fff"/></g></mask>', 190 * 540],
            ['sizes from a rule for what lies in a clip-path', '<style>clipPath > .slot { y: 60px; width: 90px; height: 400px }</style><clipPath id="c"><rect class="slot" x="60" y="240" width="20" height="20"/></clipPath>', 100 * 410, 'clip-path="url(#c)"'],
            ['a line from <use>', '<path id="n" d="M100 200v90" stroke="#fff" stroke-width="150"/><mask id="m"><use href="#n"/></mask>', 200 * 600],
            ['a text', '<mask id="m"><text x="40" y="300" font-size="130" font-style="italic" font-family="serif" fill="#fff" stroke="#fff" stroke-width="9">f</text></mask>', 200 * 600],
            ['the sharp corner of a line', '<mask id="m"><path d="M80 500L100 200L120 500" fill="none" stroke="#fff" stroke-width="12" stroke-miterlimit="20"/></mask>', 200 * 600],
            ['a marker with its origin far away', '<marker id="b" refX="-9" refY="9" markerWidth="9" markerHeight="9"><path d="M0 0h9v9h-9z" fill="#fff"/></marker><mask id="m"><path d="M-20 300h9" stroke="#fff" stroke-width="9" marker-start="url(#b)"/></mask>', 200 * 600],
        ];
        const page = moved => `<div class="box" style="display:flex;flex-wrap:wrap;width:2200px">${cases.map(([, mask, , how = 'mask="url(#m)"', around = x => x], i) => {
            const shift = moved ? 'data-move="keys" data-every="9" data-keys="0 y:-20; 100 y:-20"' : 'transform="translate(0 -20)"';
            const inner = how ? `<g ${how}><g ${shift}>${reel}</g></g>` : `<g ${shift} mask="url(#m)">${reel}</g>`;
            return `<svg ${moved ? 'data-motion' : ''} viewBox="0 0 200 600" style="width:200px;height:600px;flex:none"><rect width="200" height="600" fill="#024"/>${`<defs>${G}${mask}</defs>${around(inner)}`.replace(/(id="|#)([mncb]|fade)(?=[")])/g, `$1$2${i}`)}</svg>`;
        }).join('')}</div>`;
        await b.view(2200, 1200, 1);
        await start(b, page(false)); const plain = await b.shot();
        await start(b, page(true)); await load(b); await staged(b, cases.length); for (const i of cases.keys()) await seek(b, 3, i);
        const areas = await b.run("[...document.querySelectorAll('canvas')].map(c=>c.getBoundingClientRect()).map(r=>[r.width,r.height])");
        if (areas.length !== cases.length) fail(`${areas.length} canvases`);
        const now = await b.shot();
        if (process.env.SHOTS) { writeFileSync(`${process.env.SHOTS}/mask-a.png`, Buffer.from(plain, 'base64')); writeFileSync(`${process.env.SHOTS}/mask-b.png`, Buffer.from(now, 'base64')); }
        const same = await b.run(`diff('${plain}','${now}',24,${JSON.stringify(cases.map((_, i) => [i % 11 * 200, Math.floor(i / 11) * 600, 200, 600]))})`);
        // Firefox alone counts the percentages of the inner picture there, and has always shown it otherwise in a scene.
        const wrong = cases.flatMap(([what, , most], i) => [...(areas[i][0] * areas[i][1] > most ? [`${what}: the canvas has ${areas[i].join('×')}`] : []), ...((same[i].mean > .3 || same[i].far > .003) && !(b.kind === 'firefox' && /inside/.test(what)) ? [`${what}: the look is different, ${same[i].mean.toFixed(2)}, ${(100 * same[i].far).toFixed(2)} %`] : [])]);
        if (wrong.length) fail(wrong.join(' | '));
        quiet(b);
    },
    async 'motion led by scrolling'(b) {
        await start(b, `<div style="height:300px"></div>${dark('<g data-move="scroll" data-keys="0 linear; 100 x:200 turn:90"><rect x="50" y="130" width="60" height="40" fill="#4bf"/></g>')}<div style="height:2000px"></div>`);
        await load(b); await staged(b); await sleep(150);
        const at = () => b.run(`(async()=>{const i=new Image();i.src='data:image/png;base64,'+${JSON.stringify('')}+window.last;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);const d=g.getImageData(0,0,i.width,i.height);let n=0,x=0;for(let k=0;k<d.data.length;k+=4)if(d.data[k+2]>200&&d.data[k]<120){n++;x+=k/4%d.width}return x/n})()`);
        const where = async () => { const shot = await b.shot(); await b.run(`(window.last=${JSON.stringify(shot)},1)`); return at(); };
        const first = await where();
        await b.run('(scrollTo(0,375),1)'); await sleep(900); // halfway: the picture disappears at 750
        const half = await where();
        if (Math.abs(first - 120) > 3 || Math.abs(half - 270) > 6) fail(`the centre at ${first.toFixed(0)} and ${half.toFixed(0)} instead of 120 and 270`);
        // A single jump to a distant scene (an anchor, End), and a page loaded halfway down: the element is at once where it would be after a stir of
        // one pixel.
        for (const back of [true, false]) for (const early of [true, false]) {
            const scene = dark('<g data-move="scroll" data-keys="0 linear; 100 x:300"><rect x="20" y="130" width="40" height="40" fill="#fd0"/></g>');
            await start(b, `<div style="height:2200px"></div>${back ? scene : scene.replace('fill="#0a1020"', 'fill="none"')}<div style="height:3000px"></div>`);
            const row = async () => (await colors(b, Array.from({ length: 300 }, (_, i) => [i * 2, 325]))).findIndex(c => alike(c, YELLOW)) * 2;
            if (early) await b.run('(scrollTo(0,2100),1)');
            await load(b); await staged(b); await sleep(early ? 0 : 600);
            if (!early) { await b.run('(scrollTo(0,2100),1)'); await sleep(1500); }
            const was = await row();
            await b.run('(scrollTo(0,2101),1)'); await sleep(1500);
            const now = await row();
            if (was < 100 || Math.abs(was - now) > 6) fail(`${early ? 'loaded halfway down' : 'after the jump'}, background=${back}: ${was}, and after a stir ${now}`);
        }
        quiet(b);
    },
    async 'motion led by scrolling in a sticky section: from sticking to unsticking'(b) {
        const art = '<svg data-motion viewBox="0 0 400 300" style="width:600px;height:450px"><rect x="-9" y="-9" width="420" height="320" fill="#0a1020"/><g data-move="scroll" data-keys="0 linear; 100 x:300"><rect x="20" y="130" width="40" height="40" fill="#fd0"/></g></svg>';
        const page = (last) => `<div style="height:500px"></div><section style="height:2100px;padding:40px 0;border:0 solid"><h2 style="height:60px;margin:0"></h2><div style="position:sticky;top:50px;height:600px">${art}</div></section>${last ? '' : '<div style="height:1500px"></div>'}`;
        const where = async (y) => {
            await b.run(`(scrollTo(0,${y}),1)`); await sleep(900);
            const row = await b.run("Math.round(document.querySelector('svg').getBoundingClientRect().top+225)");
            return (await colors(b, Array.from({ length: 300 }, (_, i) => [i * 2, row]))).findIndex(c => alike(c, YELLOW)) * 2;
        };
        await start(b, page(false)); await load(b); await staged(b);
        // It sticks at 550 (600 above it, minus top) and unsticks 1440 px further: the section has 2100, the header 60, it has 600 itself.
        for (const [y, want] of [[300, 30], [540, 30], [910, 142], [1270, 255], [1990, 480], [2100, 480]]) { const x = await where(y); if (Math.abs(x - want) > 5) fail(`scrolled ${y}: ${x} instead of ${want}`); }
        // The last section: the page ends before the element, lower than the window, reaches the end of its parent, so the progress ends together
        // with the page.
        await start(b, page(true)); await load(b); await staged(b);
        for (const [y, want] of [[540, 30], [1e6, 480]]) { const x = await where(y); if (Math.abs(x - want) > 5) fail(`last section, scrolled ${y}: ${x} instead of ${want}`); }
        // Sticky, but with nowhere to go: the parent is the same size, so an ordinary pass through the window counts.
        const seen = [];
        for (const css of ['', 'position:sticky;top:50px']) { await start(b, `<div style="height:900px"></div><section><div style="${css}">${art}</div></section><div style="height:900px"></div>`); await load(b); await staged(b); seen.push([await where(700), await where(1100)]); }
        // The points on the image are 2 px apart, and on a busy computer the motion can still be one of them short of its target.
        if (seen[0].some((x, i) => Math.abs(x - seen[1][i]) > 2) || seen[0][0] >= seen[0][1]) fail(`sticky with nowhere to go: ${seen[1]} instead of ${seen[0]}`);
        quiet(b);
    },
    async 'a page\'s own motion: the element, the scroll progress, and moving also while scrolling on weak hardware'(b) {
        const scene = dark('<g data-move="wander" data-far="300"><rect x="20" y="130" width="40" height="40" fill="#fd0"/></g>');
        await start(b, `<div style="height:300px"></div>${scene}<div style="height:2000px"></div>`, '?fx=slow');
        await b.run("import('/motion/motion.js').then(m=>{window.api=m;m.addMove('wander',({el})=>(t,look,to)=>({x:Number(el.dataset.far)*to}))})");
        await staged(b); await sleep(300);
        const at = async () => (await colors(b, Array.from({ length: 300 }, (_, i) => [i * 2, 300 + 225 - 300]))).findIndex(c => alike(c, YELLOW)) * 2;
        // We scroll without a break around 300 px: the scene should paint and be where the page is, not only after stopping.
        const [n, x] = await b.run(`(async()=>{const a=(await api.stats()).drawn;const end=performance.now()+1200;while(performance.now()<end){scrollTo(0,300+Math.random()*2);await new Promise(requestAnimationFrame)}window.on=1;(async()=>{while(window.on){scrollTo(0,300+Math.random()*2);await new Promise(requestAnimationFrame)}})();return [(await api.stats()).drawn-a,0]})()`);
        const during = await at();
        await b.run('(window.on=0,scrollTo(0,300),1)'); await sleep(900);
        const after = await at();
        if (n < 24) fail(`only ${n} frames in 1.2 s of scrolling`);
        if (after < 100 || Math.abs(during - after) > 6) fail(`while scrolling at ${during}, and after it at ${after}`);
        quiet(b);
    },
    async 'data-narrow: a narrow picture has its own frame, also without a worker and after the page changes the viewBox'(b) {
        const [WIDE, SLIM, OTHER] = ['0 0 400 300', '140 20 150 200', '0 40 200 150'];
        const page = (box, width, rest = '') => `<div id="holder" style="width:${width}px">${sprites(true, `viewBox="${box}" preserveAspectRatio="xMidYMid slice" ${rest}`, 'width:100%;height:450px')}</div>`;
        const look = {};
        for (const [name, box, width] of [['wide', WIDE, 900], ['narrow', SLIM, 500], ['other', OTHER, 900]]) { await start(b, page(box, width)); look[name] = await b.shot(); }
        const box = () => b.run("document.querySelector('svg').getAttribute('viewBox')");
        const turn = async (width) => { await b.run(`(document.querySelector('#holder').style.width='${width}px',1)`); await sleep(700); await staged(b); };
        const same = async (name, mode) => { await seek(b, 0); await near(b, look[name], await b.shot(), .35, .006, `${mode}, ${name}`); };
        for (const mode of ['', 'canvas', 'without a worker']) {
            await start(b, page(WIDE, 500, `data-narrow="${SLIM}"`).replace('data-motion', `data-motion="${mode === 'canvas' ? mode : ''}"`));
            if (mode === 'without a worker') await b.run('(window.Worker=class{constructor(){throw new Error()}},1)');
            // The frame changes right when the engine starts, still in the plain SVG.
            const early = await b.run("import('/motion/motion.js').then(m=>{window.api=m;return document.querySelector('svg').getAttribute('viewBox')})");
            if (early !== SLIM) fail(`${mode}: before the scene was built the frame was ${early}`);
            await staged(b); await same('narrow', mode);
            await turn(900); await same('wide', mode);
            await turn(500); await same('narrow', mode);
            // The page changes its frame while the narrow one applies: the narrow one stays, and the new one waits for the width.
            await b.run(`(document.querySelector('svg').setAttribute('viewBox','${OTHER}'),api.refresh(),1)`); await sleep(500); await same('narrow', mode);
            await turn(900); await same('other', mode);
            await turn(500);
            await b.run("(document.dispatchEvent(new Event('turbo:before-cache')),1)");
            if (await box() !== OTHER) fail(`${mode}: after cleaning up the frame ${await box()} remained`);
            quiet(b);
        }
        await start(b, page(WIDE, 500, 'data-narrow="1 2 3"')); await load(b); await staged(b);
        await b.run('(api.refresh(),1)'); await sleep(400);
        if (await box() !== WIDE || b.logs.filter(l => l.includes('data-narrow="1 2 3"')).length !== 1) fail(`bad data-narrow: frame ${await box()}, console ${b.logs}`);
    },
    async 'data-still: with a pause from the start the chosen second shows'(b) {
        for (const mode of ['', 'canvas']) for (const scene of [sprites(true), EVERY]) {
            await start(b, scene.replace('data-motion', `data-motion="${mode}" data-still="2.3"`));
            await b.run("import('/motion/motion.js').then(m=>{window.api=m;m.pause(true)})"); await staged(b); await sleep(200);
            const still = await b.shot();
            await seek(b, 2.3);
            const sought = await b.shot();
            await near(b, still, sought, .02, 0, `${mode || 'pixels'}: paused from the start`);
            const { most } = await compare(b, still, sought); if (most > 1) fail(`${mode || 'pixels'}: ${most} levels off`); // a soft field is blended from two moments, and only seek counts it exactly
            await seek(b, 0);
            if ((await compare(b, still, await b.shot())).mean < .3) fail('the same as at the beginning');
            quiet(b);
        }
    },
    async 'ground: without a card a scene without a background gets an opaque canvas with what lies under it'(b) {
        const page = `<style>.box{width:640px;height:480px;background:linear-gradient(#123,#a4f)}</style>${sprites(false, '', 'position:absolute;left:13.4px;top:9.7px;width:600px;height:450px')}`;
        await start(b, page); const plain = await b.shot();
        await start(b, page, '?fx=slow'); await load(b);
        await b.run("(api.ground(document.querySelector('svg'),(c,{left,top})=>{const g=c.createLinearGradient(0,-top,0,480-top);g.addColorStop(0,'#123');g.addColorStop(1,'#a4f');c.fillStyle=g;c.fillRect(-left,-top,640,480)}),1)");
        await staged(b); await sleep(300);
        if (!await seek(b, 0)) fail('the scene stayed transparent');
        await near(b, plain, await b.shot(), .9, .009, 'ground');
        quiet(b);
    },
    async 'a ground that cannot be painted: the scene stays transparent and moves, also when the page says so late'(b) {
        const page = `<style>.box{width:640px;height:480px;background:linear-gradient(#123,#a4f)}</style>${sprites(false)}`;
        await start(b, page); const plain = await b.shot();
        for (const [paint, warning] of [['c=>{c.fillRect(0,0,999,999);return false}', ''], ["()=>{throw new Error('cannot')}", 'cannot'], ["async()=>{throw new Error('not today')}", 'not today']]) {
            await start(b, page, '?fx=slow'); await load(b);
            await b.run(`(api.ground(document.querySelector('svg'),${paint}),1)`);
            await staged(b); await sleep(200);
            if (await seek(b, 0)) fail(`${paint}: the scene has a background it was not given`);
            await near(b, plain, await b.shot(), .35, .006, paint);
            const told = b.logs.filter(l => /EXCEPTION|wingbeat:/.test(l));
            // A ground given during the first build is painted by both builds, this one and the next, so the warning may come twice.
            if (warning ? !told.length || !told.every(l => l.includes(warning)) : told.length) fail(`${paint}: ${told.join(' | ') || 'without a warning'}`);
        }
        // A scene lower on the page waits for its ground and lets the next ones go first: the answer "no" should build it too.
        await start(b, `<div style="height:900px"></div>${page}`, '?fx=slow'); await load(b);
        await b.run("(api.ground(document.querySelector('svg'),()=>new Promise(r=>setTimeout(()=>r(false),900))),1)");
        await staged(b); await b.run('(scrollTo(0,1e6),1)'); await sleep(200);
        if (!await pace(b)) fail('after a late refusal the scene stands still');
        quiet(b);
    },
    async 'a huge background: a canvas only where something moves'(b) {
        const page = `<div class="box"><svg data-motion viewBox="0 0 1000 700" style="width:1000px;height:700px"><defs><linearGradient id="n"><stop stop-color="#024"/><stop offset="1" stop-color="#836"/></linearGradient></defs><rect x="-9" y="-9" width="1020" height="720" fill="url(#n)"/><rect x="700" y="500" width="90" height="90" fill="#fc3" data-move="float" data-by="30"/><circle cx="90" cy="600" r="40" fill="#fff"/></svg></div>`;
        await start(b, page.replace('data-move="float"', 'transform="translate(0 -30)"')); const plain = await b.shot();
        await start(b, page); await load(b); await staged(b);
        if (!await seek(b, 3)) fail('wrong painter');
        const [w, h] = await b.run("(r=>[r.width,r.height])(document.querySelector('canvas').getBoundingClientRect())");
        if (w * h > 700 * 400) fail(`canvas ma ${w}×${h}`);
        // With a card and in WebKit a bitmap dithers a gradient at different places than the page: by one level, without a seam between the canvas
        // and the image.
        const shot = await b.shot();
        await near(b, plain, shot, b.kind === 'webkit' ? .9 : .7, .002, 'the image and the canvas together');
        await near(b, plain, shot, 1, .001, 'differences above three levels', 3);
        quiet(b);
    },
    async 'a canvas trimmed to the motion: everything visible moves whole, also in a tall scene, in a frame, on a phone, after a rotation and outside the picture'(b) {
        // A strip travels sideways: in every visible row it should be at the same place, and between the pictures at a different one.
        const bar = (y, height) => `<rect y="${y}" width="60" height="${height}" fill="#fd0" data-move="keys" data-every="1.7" data-keys="0 linear; 50 x:130; 100"/>`;
        const tall = (inner, attrs = '') => `<svg data-motion viewBox="0 0 200 1500" preserveAspectRatio="xMidYMin slice" ${attrs} style="width:100%;height:auto;aspect-ratio:200/1500"><rect x="-9" y="-9" width="999" height="1520" fill="#0a1020"/>${inner}</svg>`;
        const box = (html, style = '') => `<div class="box" style="width:400px;${style}">${html}</div>`;
        const over = `<svg data-motion viewBox="0 0 200 50" style="width:400px;height:100px;overflow:visible;margin-top:200px">${bar(200, 100)}</svg>`; // below the picture, from 600 to 800 px of the page
        const gap = '<div style="height:3000px"></div>';
        const rows = (from, to) => Array.from({ length: 12 }, (_, i) => Math.round(from + (to - from) * i / 11));
        const cases = {
            'at the top of a tall scene': [box(tall(bar(175, 50))), 'scrollTo(0,0)', rows(355, 445)],
            'in the middle of a tall scene': [box(tall(bar(800, 200))), 'scrollTo(0,1500)', rows(105, 495)],
            'at the very bottom': [box(tall(bar(1400, 99))) + gap, 'scrollTo(0,2700)', rows(105, 295)],
            'in a scrolling frame': [box(gap + tall(bar(175, 50)) + gap, 'height:500px;overflow:auto'), "document.querySelector('.box').scrollTop=3150", rows(205, 295)],
            'on a phone in the data-narrow frame': [box(tall(bar(60, 700), 'data-narrow="0 40 200 1400"').replace('200/1500', '200/1400'), 'width:390px'), 'scrollTo(0,500)', rows(20, 820), 390, 844, 2],
            'turned upside down': [box(tall(bar(20, 50) + bar(1400, 99)), 'transform:rotate(180deg)'), 'scrollTo(0,0)', rows(10, 190)],
            'flipped vertically': [box(tall(bar(20, 50) + bar(1400, 99)), 'scale:1 -1'), 'scrollTo(0,0)', rows(10, 190)],
            'outside a picture that has already left': [box(over) + gap, 'scrollTo(0,500)', rows(105, 295)],
        };
        const bad = [];
        for (const [name, [html, move, lines, width = 1000, height = 700, dots = 1]] of Object.entries(cases)) {
            await b.view(width, height, dots);
            await start(b, html); await load(b); await staged(b); await sleep(300);
            await b.run(`(${move},1)`); await sleep(500);
            const seen = [];
            for (let i = 0; i < 4; i += 1) {
                const all = await colors(b, lines.flatMap(y => Array.from({ length: 200 }, (_, x) => [x * 2 * dots, y * dots])));
                const edge = lines.map((_, r) => all.slice(r * 200, r * 200 + 200).findIndex(c => alike(c, YELLOW)) * 2);
                if (edge.some(x => x < 0) || Math.max(...edge) - Math.min(...edge) > 2) { bad.push(`${name}: rows from different moments: ${edge}`); break; }
                seen.push(edge[0]);
                await sleep(130 + 60 * i);
            }
            if (seen.length === 4 && Math.max(...seen) - Math.min(...seen) < 20) bad.push(`${name}: stands still: ${seen}`);
            quiet(b);
        }
        await b.view(1000, 700, 1);
        if (bad.length) fail(bad.join('; '));
    },
    async 'the light is under the cursor also when the SVG has padding or the page scales it'(b) {
        const lamp = (style = '') => `<svg data-motion viewBox="0 0 400 300" style="box-sizing:content-box;width:400px;height:300px;${style}"><symbol id="wall" viewBox="0 0 40 30"><rect width="40" height="30" fill="#888"/></symbol><rect width="400" height="300" fill="#222"/><rect data-move="relief" data-map="#wall" width="400" height="300" fill="#888"/></svg>`;
        const spots = Array.from({ length: 12 }, (_, i) => [20 + i % 4 * 120, 20 + (i >> 2) * 130]);
        for (const [name, html, left, top, scale] of [['ordinary', lamp(), 0, 0, 1], ['padding', lamp('padding:90px 0 0 250px'), 250, 90, 1], ['scale', `<div style="transform-origin:0 0;transform:scale(2)">${lamp()}</div>`, 0, 0, 2]]) {
            await start(b, html); await load(b); await staged(b);
            for (const [u, v] of [[80, 220], [320, 80]]) {
                const at = ([x, y]) => [left + x * scale, top + y * scale];
                const [clientX, clientY] = at([u, v]);
                await b.run(`(dispatchEvent(new PointerEvent('pointermove',{clientX:${clientX},clientY:${clientY},pointerType:'mouse',bubbles:true})),1)`); await sleep(1500);
                const [here, ...light] = (await colors(b, [[u, v], ...spots].map(at))).map(c => c[0] + c[1] + c[2]);
                const beside = Math.max(...light.filter((_, i) => Math.hypot(spots[i][0] - u, spots[i][1] - v) > 90));
                if (here < beside + 60) fail(`${name}: under the cursor at (${u}, ${v}) brightness ${here}, and beside it ${beside}`);
            }
            quiet(b);
        }
    },
    async 'change of size and cleaning up'(b) {
        await start(b, dark(EFFECTS.fog).replace('viewBox', 'preserveAspectRatio="xMidYMid slice" viewBox')); await load(b); await staged(b);
        for (const w of [300, 731, 450]) { await b.run(`(document.querySelector('svg').style.width='${w}px',1)`); await sleep(350); }
        const [s, c] = await b.run("['svg','img.motion-layer'].map(q=>{const r=document.querySelector(q).getBoundingClientRect();return [r.x,r.y,r.width,r.height]})");
        if (s.some((v, i) => Math.abs(v - c[i]) > 1)) fail(`the layer ${c} does not match the SVG ${s}`);
        for (let i = 0; i < 25; i += 1) await b.run(`(show(${JSON.stringify(dark(EFFECTS.swarm))}),api.scan(),new Promise(r=>setTimeout(r,20)).then(()=>1))`);
        await b.run('(show(""),api.scan(),1)');
        if ((await b.run('api.stats()')).scenes) fail('the scenes stayed after the SVG was removed');
        quiet(b);
    },
    async 'an effect without a full background stays a still picture'(b) {
        await start(b, `<div class="box"><svg data-motion viewBox="0 0 400 300" style="width:600px">${EFFECTS.water}<circle cx="60" cy="60" r="20" data-move="float"/></svg></div>`);
        await load(b); await staged(b);
        if (!b.logs.some(l => l.includes('need a background'))) fail('no hint in the console');
    },
    async 'a mesh over the whole picture is its own background, also with a fractional size'(b) {
        const page = (rest, size = 'width:600.4px;height:449.7px') => `<div class="box"><svg data-motion viewBox="0 0 400 300" preserveAspectRatio="none" style="${size}">${rest}</svg></div>`;
        const mesh = (rest = '') => `<rect data-move="mesh" data-colors="#e00 #00e" width="400" height="300" fill="#456" ${rest}/>`;
        await start(b, page(`${mesh()}${FLOAT}`)); await load(b); await staged(b);
        if (!await seek(b, 0)) fail('the mesh was not enough for a background');
        const at = [[2, 2], [597, 2], [2, 446], [597, 446], [300, 220]];
        for (const [i, [r, g, blue]] of (await colors(b, at.map(p => [...p]))).entries()) if (g > 40 || r + blue < 180) fail(`at ${at[i]} colour ${[r, g, blue]}`);
        quiet(b);
        // One that is too small or hidden by a state is not a background: the motion stays on a plain canvas, and the rectangle shows its fill.
        await start(b, page(`${mesh('height="200"').replace('height="300"', '')}${FLOAT}`)); await load(b); await staged(b); await seek(b, 0);
        await expect(b, 'too small', [300, 200, [68, 85, 102]], [90, 90, YELLOW], [300, 400, WHITE]);
    },
    async 'addEffect: a name of the engine is refused with one line in the console, and the same add-on twice is one'(b) {
        const paint = body => `URL.createObjectURL(new Blob([${JSON.stringify(body)}],{type:'text/javascript'}))`;
        const dot = colour => paint(`export const createEffects = ({ tiles }) => ({ dot: (p) => [] });//${colour}`);
        await start(b, dark(`${EFFECTS.globe}${FLOAT}`)); await load(b); await staged(b); await b.run('api.stats()');
        await b.run(`(window.one=${dot('one')},window.two=${dot('two')},window.pixels=api.seek(document.querySelector('svg'),0),1)`); await sleep(150);
        const before = await b.shot();
        await b.run(`(['draw','shape','globe','float','cue'].forEach(name=>api.addEffect(name,{file:one})),api.refresh(),1)`); await sleep(900); await b.run('api.stats()');
        const said = () => b.logs.filter(l => /addEffect/.test(l));
        if (said().length !== 5 || !said().every(l => /wingbeat: addEffect\("\w+"\): this name is taken/.test(l))) fail(`the names of the engine: ${b.logs.join(' | ')}`);
        await near(b, before, await b.shot(), .05, .0005, 'the globe after the refusal');
        b.logs.length = 0;
        // What every object has is not a name of the engine, so an add-on may have it.
        await b.run("(api.addEffect('constructor',{file:one}),api.addEffect('constructor',{file:one}),1)"); if (said().length) fail(`the same twice: ${said()}`);
        await b.run("(api.addEffect('constructor',{file:two}),1)"); if (said().length !== 1) fail(`another file under the same name: ${b.logs.join(' | ')}`);
        const known = await b.run(`(async()=>{const say=console.warn,got=[];console.warn=(...a)=>got.push(a.join(' '));document.querySelector('svg').insertAdjacentHTML('beforeend','<g data-move="nosuch"><path d="M0 0h9v9z"/></g>');api.refresh();await new Promise(r=>setTimeout(r,900));console.warn=say;return got.join()})()`);
        if (known.split('constructor').length !== 2) fail(`the name is not known exactly once: ${known}`);
    },
    async 'an unknown motion does not spoil the picture'(b) {
        await start(b, dark('<circle r="9" data-move="nosuch"/>')); await load(b); await sleep(300);
        if (await b.run("document.querySelectorAll('.is-motion, canvas').length")) fail('hid the picture');
        await start(b, dark('<circle cx="60" cy="60" r="30" fill="#fd0"/>')); await load(b); await sleep(300);
        if (!b.logs.some(l => l.includes('nothing moves'))) fail(`a picture without motion: ${b.logs.join(' | ')}`);
    },
    async 'seek and lead go straight to the painter, and the first picture shows as soon as the painter says it is on the screen'(b) {
        await b.before("window.asked=0;{const ask=requestAnimationFrame;window.requestAnimationFrame=f=>{asked+=f.name!=='conduct';return ask(f)}}"); // the beat for the workers of Safari is no work for a command
        const icon = '<div style="position:relative"><svg data-motion viewBox="0 0 90 90" style="width:90px;height:90px"><rect y="40" width="10" height="10" fill="#fd0" data-lead="at" data-move="keys" data-keys="0 linear; 100 x:80"/></svg></div>';
        await start(b, icon); await load(b); await staged(b); await sleep(400);
        const same = await b.run(`(async()=>{
            const svg=document.querySelector('svg'),was=asked; let read=0; const box=Element.prototype.getBoundingClientRect; Element.prototype.getBoundingClientRect=function(){read+=1;return box.call(this)};
            for(let i=0;i<20;i+=1){api.lead(svg,{at:i/20},{time:0});api.seek(svg);await api.stats()}
            await new Promise(r=>setTimeout(r,200)); Element.prototype.getBoundingClientRect=box; return [asked-was,read].join();})()`);
        if (same !== '0,0') fail(`20 calls of seek on a finished scene took frames of the page and reads of the layout: ${same}`);
        await expect(b, 'the last number', [76 + 5, 45, YELLOW]);
        // How many frames of the page pass between the message of the painter and the swap. That nothing flashes then: the next test, on film.
        await start(b, icon); await b.run("(document.addEventListener('motion:ready',()=>{window.at=asked}),1)");
        const frames = await b.run(`(async()=>{const W=window.Worker;window.Worker=class extends W{set onmessage(f){super.onmessage=e=>{if(e.data.shown)window.first??=asked;f(e)}}};window.api=await import('/motion/motion.js');while(window.at===undefined)await new Promise(r=>setTimeout(r,20));return at-first})()`);
        if (frames) fail(`the swap waited ${frames} frames of the page`);
        quiet(b);
    },
    async 'from the plain SVG to the scene without an empty frame'(b) {
        const many = Array.from({ length: 24 }, (_, i) => `<g data-move="float" data-by="${10 + i}"><circle cx="${40 + i * 14}" cy="${60 + (i * 53) % 200}" r="${20 + i}" fill="hsl(${i * 15} 80% 60%)"/></g>`).join('');
        for (let k = 0; k < 8; k += 1) {
            await start(b, `<style>body{background:#f0f}svg{width:933px!important;height:700px!important}</style>${dark(many)}`);
            const frames = await b.film(async () => { await load(b); await staged(b); await sleep(250); });
            const seen = []; // whether the scene can be seen in the frame; before the first such one the page is only appearing
            for (const f of frames) seen.push(alike((await colors(b, [[3, 440]], f))[0], NIGHT));
            if (!seen.includes(true) || seen.slice(seen.indexOf(true)).includes(false)) fail(`start ${k}: for a frame the page shows instead of the scene (${seen.map(Number)})`);
        }
        // A translucent scene without a background: the SVG and the canvas never shine together, and between them nothing disappears. The same when
        // layers are exchanged.
        const half = `<style>body{background:#000}</style>${dark('<rect x="250" y="50" width="100" height="100" fill="#fff" opacity=".5"/><rect x="50" y="50" width="100" height="100" fill="#fff" opacity=".5" data-move="float" data-by=".01"/><path d="M0 200h9v9z" data-move="float"/>').replace('fill="#0a1020"', 'fill="none"')}`;
        const swaps = { 'from the SVG to the scene': async () => { await load(b); await staged(b); }, 'exchange of layers': () => b.run("(document.querySelector('svg').dataset.motion='canvas',document.querySelector('svg').firstElementChild.setAttribute('fill','#000'),api.refresh(),1)") };
        for (let k = 0; k < 4; k += 1) {
            await start(b, half);
            for (const [what, work] of Object.entries(swaps)) {
                const frames = await b.film(async () => { await work(); await sleep(400); });
                const seen = [];
                for (const f of frames) { const both = await colors(b, [[150, 150], [450, 150]], f); const [c] = both[1]; if (seen.length || (c > 60 && c < 250)) seen.push(both.map(v => v[0]).join('/')); } // at the beginning the page is sometimes still empty
                if (!seen.length || seen.some(s => s.split('/').some(v => Math.abs(v - 128) > 12))) fail(`${what}, trial ${k}: brightness ${seen} instead of 128`);
            }
        }
        // A ground given when the scene already stands: an opaque canvas comes under the old, translucent layer, and until the swap it must not shine
        // from under it.
        for (let k = 0; k < 4; k += 1) {
            await start(b, half); await load(b); await staged(b); await sleep(200);
            const frames = await b.film(async () => { await b.run("(api.ground(document.querySelector('svg'),(c)=>{c.fillStyle='#000';c.fillRect(0,0,600,450)}),1)"); await sleep(500); });
            const seen = [];
            for (const f of frames) seen.push((await colors(b, [[150, 150], [450, 150]], f)).map(v => v[0]).join('/'));
            if (seen.some(s => s.split('/').some(v => Math.abs(v - 128) > 12))) fail(`a ground under a finished scene, trial ${k}: brightness ${seen} instead of 128`);
        }
    },
    async 'a scene and a planet\'s map hidden with visibility: hidden'(b) {
        await start(b, `<div id="h" style="visibility:hidden">${dark(EFFECTS.wave)}</div>`); await b.run("(h.style.visibility='',1)"); const plain = await b.shot();
        await b.run("(h.style.visibility='hidden',1)"); await load(b); await staged(b); await seek(b, 0); await b.run("(h.style.visibility='',1)"); await sleep(200);
        if ((await compare(b, plain, await b.shot())).mean > 6) fail('after uncovering the picture cannot be seen');
        await expect(b, 'the uncovered scene', [30, 30, NIGHT], [260, 180, [238, 68, 68]]);
        await start(b, `<svg style="visibility:hidden;position:absolute;width:0;height:0"><symbol id="map" viewBox="0 0 200 100"><rect width="200" height="100" fill="#fd0"/></symbol></svg>${dark('<circle data-move="globe" data-map="#map" data-sun="0 0 1" cx="200" cy="150" r="90" fill="#222"/>')}`);
        await load(b); await staged(b); await sleep(300);
        const [[red, , blue]] = await colors(b, [[300, 225]]);
        if (red < 150 || blue > 90) fail(`the middle of the planet: ${red}, …, ${blue}`);
        quiet(b);
    },
    async 'a change of the screen\'s density builds the scene anew'(b) {
        if (b.kind !== 'firefox') return 'only in Firefox can we switch the density alone, without changing the window';
        await start(b, dark(FLOAT)); await load(b); await staged(b);
        const size = () => b.run("document.querySelector('canvas').width");
        const one = await size();
        await b.view(1000, 700, 2); await sleep(900); const two = await size();
        await b.view(1000, 700, 1); await sleep(900); const back = await size();
        if (Math.abs(two / one - 2) > .1 || back !== one) fail(`the canvas had ${one}, at density 2 it has ${two}, and after returning ${back}`);
    },
    async 'hidden, taken out and put back'(b) {
        await start(b, dark(FLOAT)); await load(b); await staged(b); await sleep(200);
        const set = (code) => b.run(`(window.z ||= document.querySelector('svg'),${code},1)`);
        await set("z.style.display='none'"); await sleep(300); await expect(b, 'display: none', [30, 200, WHITE], [90, 90, WHITE]);
        await set("z.style.display='block'"); await sleep(300); await expect(b, 'back again', [30, 200, NIGHT], [90, 90, YELLOW]);
        await set('z.remove()'); await sleep(400);
        if (await b.run("document.querySelectorAll('.motion-layer').length")) fail('after the SVG was taken out the layers stayed');
        await set("document.querySelector('.box').append(z)"); await staged(b); await sleep(200); await expect(b, 'put back', [30, 200, NIGHT], [90, 90, YELLOW]);
        // refresh() in a hidden tab: the new colours show when the tab is shown.
        await start(b, `<style>circle{fill:#fd0}.night circle{fill:#0a5}</style>${dark(FLOAT)}`); await load(b); await staged(b); await sleep(200);
        await b.run("(document.querySelector('.box').style.display='none',1)"); await sleep(300);
        await b.run("(document.body.className='night',api.refresh(),1)"); await sleep(300);
        await b.run("(document.querySelector('.box').style.display='',1)"); await sleep(700); await expect(b, 'after refresh() while hidden', [90, 80, GREEN]);
        // Taken out while being built, when it is waiting for a bitmap to be decoded.
        await start(b, dark(FLOAT));
        await b.run("(()=>{const d=Image.prototype.decode;Image.prototype.decode=async function(){if(!window.out){const z=window.out=document.querySelector('svg'),p=z.parentNode;z.remove();setTimeout(()=>p.append(z),500)}return d.call(this)}})()");
        await load(b); await sleep(700); await staged(b); await sleep(200);
        if (!await b.run('!!window.out')) fail('the scene did not decode a bitmap');
        await expect(b, 'after being taken out while being built', [30, 200, NIGHT], [90, 90, YELLOW]);
        quiet(b);
    },
    async 'a picture taken off the page is let go by itself, and one that returns stands where it stood'(b) {
        const icon = (i, x) => `<div style="position:absolute;left:${i * 100}px;top:0"><svg data-motion viewBox="0 0 90 90" style="width:90px;height:90px"><rect width="90" height="90" fill="#0a1020"/><rect y="40" width="10" height="10" fill="#fd0" ${x}/></svg></div>`;
        const RUN = 'data-move="keys" data-every="100" data-keys="0 linear; 100 x:800"', LED = 'data-lead="at" data-move="keys" data-keys="0 linear; 100 x:80"';
        await start(b, `<div class="box" style="height:90px">${icon(0, RUN)}${icon(1, LED)}${icon(2, RUN)}${icon(3, RUN)}${icon(4, RUN)}</div>`); await load(b); await staged(b, 5);
        await b.run("(window.all=[...document.querySelectorAll('.box>div')],api.seek(all[0].firstChild,5),api.lead(all[1].firstChild,{at:.5},{time:0}),all[2].style.display='none',1)"); await sleep(400);
        const left = async (count, what) => { let now; for (let i = 0; i < 60; i += 1) { now = await b.run('api.stats()'); if (now.scenes === count) return now; await sleep(50); } fail(`${what}: the engine still knows ${now.scenes} pictures, not ${count}`); };
        // The third one is hidden, so its going away changes no size and no observer speaks up: it goes together with the others.
        await b.run('(all.slice(0,4).forEach(e=>e.remove()),1)');
        await left(1, 'after remove()');
        if (await b.run("document.querySelectorAll('.is-motion').length+all[0].children.length") !== 2) fail('something of the engine stayed in the picture');
        await b.run("(document.querySelector('.box').append(...all.slice(0,2)),1)"); await staged(b, 3); await left(3, 'after the return'); await sleep(150);
        await expect(b, 'the held one', [45, 45, YELLOW], [15, 45, NIGHT]); await expect(b, 'the led one', [145, 45, YELLOW], [115, 45, NIGHT]);
        if (b.kind === 'chrome') { // nothing of ours holds a picture that the page has forgotten
            await b.run("(window.refs=all.slice(0,4).map(e=>new WeakRef(e.firstChild)),window.all=null,document.querySelector('.box').replaceChildren(),1)");
            await left(0, 'after replaceChildren()'); await sleep(300);
            for (let i = 0; i < 20 && await b.run('refs.filter(r=>r.deref()).length'); i += 1) { await b.send('HeapProfiler.collectGarbage'); await sleep(100); }
            const kept = await b.run('refs.map(r=>r.deref()?1:0).join()'); if (kept !== '0,0,0,0') fail(`pictures that are gone stay in memory: ${kept}`);
        }
        quiet(b);
    },
    async 'a faulty effect from outside shows its plain shape and takes the effects from no other picture'(b) {
        const file = body => `URL.createObjectURL(new Blob([${JSON.stringify(body)}],{type:'text/javascript'}))`;
        const FAULTS = { 'createEffects throws': "export const createEffects = () => { throw new Error('faulty'); };", 'no such effect in the file': 'export const createEffects = () => ({});', 'the effect throws': "export const createEffects = () => ({ bad: () => { throw new Error('faulty'); } });",
            'returns nothing': 'export const createEffects = () => ({ bad() {} });', 'a broken kernel': "export const KERNEL = 'not wasm'; export const createEffects = () => ({ bad: () => [] });", 'a negative size': 'export const createEffects = ({ alloc }) => ({ bad: () => { alloc(-1e5); alloc(4e5); return []; } });' };
        for (const [what, body] of Object.entries(FAULTS)) {
            await start(b, ''); await load(b);
            await b.run(`(api.addEffect('bad',{file:${file(body)}}),show(${JSON.stringify(dark(`${FLOAT}<rect data-move="bad" x="200" y="100" width="100" height="100" fill="#e00"/>`).replace('width:600px;height:450px', 'width:400px;height:300px'))}),api.scan(),1)`); await staged(b); await sleep(300);
            await expect(b, what, [250, 150, RED], [60, 60, YELLOW], [350, 250, NIGHT]);
            await b.run(`(document.body.insertAdjacentHTML('beforeend',${JSON.stringify(dark(EFFECTS.fog + FLOAT))}),api.scan(),1)`); await staged(b, 2);
            if (await seek(b, 1, 1) !== true) fail(`${what}: a picture built later has lost its effects: ${b.logs.join(' | ')}`);
            if (b.logs.filter(l => l.includes('wingbeat:')).length !== 1) fail(`${what}: ${b.logs.join(' | ')}`);
        }
    },
    async 'names that every object has are good names of effects and of numbers'(b) {
        const file = "URL.createObjectURL(new Blob(['export const createEffects = () => { const f = () => []; return { constructor: f, toString: f, [\"__proto__\"]: f, undefined: f }; };'],{type:'text/javascript'}))";
        for (const name of ['constructor', 'toString', '__proto__', 'undefined']) {
            await start(b, ''); await load(b);
            const inner = `${FLOAT}<rect data-move="${name}" x="200" y="100" width="100" height="100" fill="#e00"/><rect data-lead="${name}" data-move="keys" data-keys="0 linear; 100 x:300" y="250" width="40" height="40" fill="#0a5"/>`;
            await b.run(`(api.addEffect(${JSON.stringify(name)},{file:${file}}),show(${JSON.stringify(dark(inner))}),api.lead(document.querySelector('svg'),{[${JSON.stringify(name)}]:.5},{time:0}),api.scan(),1)`); await staged(b); await sleep(300);
            quiet(b);
            if (await seek(b, 1) !== true) fail(`${name}: a plain canvas`);
            // The effect paints nothing, so the place of its shape is empty.
            await expect(b, name, [375, 225, NIGHT], [255, 405, GREEN], [30, 405, NIGHT]);
        }
    },
    async 'a hidden picture and a failed one are let go too when they alone leave the page'(b) {
        const icon = inner => `<div><svg data-motion viewBox="0 0 90 90" style="width:90px;height:90px"><rect width="90" height="90" fill="#0a1020"/>${inner}</svg></div>`;
        const DOT = '<circle cx="45" cy="45" r="20" fill="#fd0" data-move="float"/>';
        await start(b, `<div class="box">${icon(DOT)}${icon(DOT)}${icon('')}${icon('')}${icon(DOT)}</div>`); await load(b); await staged(b, 3);
        await b.run("(window.all=[...document.querySelectorAll('.box>div')],all[0].style.display=all[2].style.display='none',1)"); await sleep(500);
        const known = () => b.run('api.stats().then(s=>s.scenes)');
        if (await known() !== 5) fail(`the engine knows ${await known()} pictures, not 5`);
        for (const [i, what] of ['a hidden one', 'one far from any other', 'a failed and hidden one', 'a failed one'].entries()) {
            await b.run(`(all[${i}].remove(),1)`);
            for (let k = 0; k < 40 && await known() !== 4 - i; k += 1) await sleep(50);
            if (await known() !== 4 - i) fail(`${what}: the engine still knows ${await known()} pictures, not ${4 - i}`);
        }
        // They come back in one go, the hidden one first shows itself later.
        await b.run("(document.querySelector('.box').prepend(all[0],all[1]),1)"); await staged(b, 2); await sleep(300);
        await b.run("(all[0].style.display='',1)"); await staged(b, 3); await sleep(300);
        await expect(b, 'the hidden one after its return', [45, 45, YELLOW], [3, 3, NIGHT]);
    },
    async 'scan() while a picture is off the page: it still starts by itself when it returns, and stands where it was stopped'(b) {
        await start(b, `<div class="box" style="height:90px"><svg data-motion viewBox="0 0 90 90" style="width:90px;height:90px"><rect width="90" height="90" fill="#0a1020"/><rect y="40" width="10" height="10" fill="#fd0" data-move="keys" data-every="100" data-keys="0 linear; 100 x:800"/></svg></div>`);
        await load(b); await staged(b);
        await b.run("(window.svg=document.querySelector('svg'),window.box=svg.parentElement,api.seek(svg,5),api.seek(svg,false),1)"); await sleep(300);
        // The answer with the second comes when the engine has already let the picture go.
        await b.run('(api.seek(svg),svg.remove(),api.scan(),1)'); await sleep(300);
        if ((await b.run('api.stats()')).scenes) fail('the engine still knows the picture');
        await b.run('(box.append(svg),1)'); await staged(b); await sleep(200);
        await expect(b, 'after the return', [47, 45, YELLOW], [15, 45, NIGHT]);
        quiet(b);
    },
    async 'a picture moved about the page: its layers go with it, and it goes on from the same moment'(b) {
        const icon = (i, color) => `<svg data-motion id="p${i}" viewBox="0 0 90 90" style="width:90px;height:90px;margin:5px"><rect width="90" height="90" fill="${color}"/><rect y="40" width="10" height="10" fill="#fd0" data-move="keys" data-every="1000" data-keys="0 linear; 100 x:8000"/></svg>`;
        const side = (x, inner) => `<div style="position:absolute;left:${x}px;top:0;width:200px;height:400px">${inner}</div>`;
        await start(b, `${side(0, icon(1, '#e00') + icon(2, '#0a5'))}${side(300, '')}${side(600, '<section></section>')}`); await load(b); await staged(b, 2);
        await b.run("(window.built=0,document.addEventListener('motion:ready',()=>{built+=1}),window.one=document.querySelector('#p1'),window.two=document.querySelector('#p2'),window.sides=[...document.querySelectorAll('body>div')],document.querySelectorAll('canvas').forEach(c=>c.old=1),api.seek(one,5),api.seek(two,5),1)"); await sleep(300);
        const bad = [];
        const at = async (what, ...places) => {
            const points = places.flatMap(([x, y, color]) => [[x + 8, y + 8, color], [x + 47, y + 45, YELLOW]]);
            let wrong;
            for (let i = 0; i < 8; i += 1) { const all = await colors(b, points); wrong = all.findIndex((c, k) => !alike(c, points[k][2])); if (wrong < 0) break; await sleep(150); }
            const lost = await b.run("[built,[...document.querySelectorAll('canvas')].filter(c=>!c.old).length,document.querySelectorAll('svg.is-motion').length].join()");
            if (wrong >= 0) bad.push(`${what}: ${points[wrong].join()}`); if (lost !== '0,0,2') bad.push(`${what}: built anew, new canvases, playing: ${lost}`);
        };
        await at('at the start', [5, 5, RED], [5, 100, GREEN]);
        await b.run('(one.before(two),1)'); await at('the other order', [5, 5, GREEN], [5, 100, RED]);
        await b.run('(sides[1].append(two),1)'); await at('to the same place in another parent', [305, 5, GREEN], [5, 5, RED]);
        await b.run('(sides[2].firstChild.append(two),1)'); await at('deeper', [605, 5, GREEN], [5, 5, RED]);
        await b.run('(two.remove(),sides[2].firstChild.append(two),1)'); await at('out and back in one task', [605, 5, GREEN], [5, 5, RED]);
        await b.run("(async()=>{const s=sides[2].firstChild;s.remove();await new Promise(r=>setTimeout(r,60));sides[1].append(s);return 1})()"); await at('out, and a moment later in another place', [305, 5, GREEN], [5, 5, RED]);
        await b.run("(async()=>{const s=sides[1].firstChild;s.style.display='none';await new Promise(r=>setTimeout(r,400));s.remove();sides[2].append(s);s.style.display='';return 1})()"); await at('moved while hidden', [605, 5, GREEN], [5, 5, RED]);
        if (bad.length) fail(bad.join(' | '));
        quiet(b);
    },
    async 'thirty pictures put on the page and taken off ten times leave nothing behind'(b) {
        const icon = i => `<svg data-motion viewBox="0 0 90 90" style="width:60px;height:60px;display:inline-block">${i % 3 ? '<rect width="90" height="90" fill="#0a1020"/>' : ''}${i % 6 !== 1 ? '' : EFFECTS.fog.replace('width="400" height="200"', 'width="90" height="90"')}<circle cx="45" cy="45" r="20" fill="#fd0" data-move="float"/></svg>`;
        await start(b, `<div class="box">${dark(FLOAT)}</div><div id="many"></div>`); await b.run('window.crew=0'); await b.run('(()=>{const W=Worker;window.Worker=class extends W{constructor(...a){super(...a);crew+=1}terminate(){crew-=1;super.terminate()}}})()');
        await load(b); await staged(b); await sleep(300);
        const state = () => b.run("api.stats().then(s=>({scenes:s.scenes,megabytes:s.megabytes,layers:document.querySelectorAll('.motion-layer').length,crew,known:s.crew.length}))");
        const before = await state();
        for (let round = 0; round < 10; round += 1) {
            await b.run(`(document.querySelector('#many').innerHTML=${JSON.stringify(Array.from({ length: 30 }, (_, i) => icon(i)).join(''))},api.scan(),1)`);
            if (round % 3) await staged(b, round % 3 === 1 ? 31 : 8); // all of them, some, or none are built
            await b.run(round % 2 ? "(document.querySelector('#many').innerHTML='',1)" : "(async()=>{const m=document.querySelector('#many');m.style.display='none';await new Promise(r=>setTimeout(r,250));m.replaceChildren();m.style.display='';return 1})()");
        }
        await sleep(6500);
        const after = await state();
        if (JSON.stringify(after) !== JSON.stringify({ ...before, crew: 1, known: 1 })) fail(`before ${JSON.stringify(before)}, after ${JSON.stringify(after)}`);
        quiet(b);
    },
    async 'a picture stopped where it is stands there also after its worker has failed'(b) {
        for (const away of [false, true]) { // the second one is off the page at that moment
            await start(b, dark('<rect y="40" width="20" height="20" fill="#fd0" data-move="keys" data-every="100" data-keys="0 linear; 100 x:4000"/>'));
            await b.run('(()=>{const W=Worker;window.crew=[];window.Worker=class extends W{constructor(...a){super(...a);crew.push(this)}}})()');
            await load(b); await staged(b);
            await b.run("(window.svg=document.querySelector('svg'),window.box=svg.parentElement,api.seek(svg,5),api.seek(svg,false),1)"); await sleep(400);
            await b.run('(api.seek(svg),1)'); await b.run('api.stats()'); await sleep(150);
            const before = await b.shot();
            await b.run(`(${away} && box.remove(),crew.forEach(w=>w.onerror(new Event('error'))),1)`); await sleep(300);
            await b.run('(document.body.append(box),1)'); await staged(b); await b.run('api.stats()'); await sleep(200);
            if ((await b.run('api.stats()')).worker) fail('the workers are still there');
            await near(b, before, await b.shot(), .05, .0005, `after the failure${away ? ' and the return' : ''}`);
        }
    },
    async 'a picture taken out in the middle of its build and put back before anybody could notice is built'(b) {
        await b.before(BREAKS);
        for (const n of [1, 3, 6]) for (const refresh of [false, true]) {
            await start(b, dark(FLOAT));
            const out = `window.count=0;window.inBreak=()=>{if((count+=1)===${n}){const box=document.querySelector('.box');window.gone=1;box.remove();setTimeout(()=>document.body.append(box))}}`;
            await b.run(`(()=>{window.gone=0;${refresh ? '' : out}})()`); await load(b);
            if (refresh) { await staged(b); await b.run(`(()=>{${out};api.refresh()})()`); }
            for (let i = 0; i < 40 && !await b.run('gone'); i += 1) await sleep(25);
            if (!await b.run('gone')) fail('there was no such break');
            await staged(b); await sleep(500);
            await expect(b, `break ${n}${refresh ? ' of a refresh' : ''}`, [90, 90, YELLOW], [300, 300, NIGHT]);
            quiet(b);
        }
    },
    async 'questions asked while a picture changes its painter are answered, also when the picture goes away'(b) {
        for (const [what, ends, left] of [['removed', 'svg.remove()', 0], ['a motion of its own that fails', "api.addMove('mine',()=>{throw new Error('mine')})", 1], ['taken over', '0', 1]]) {
            await start(b, dark(FLOAT));
            // The moment between the painters: the old one has been asked to give the scene away and has not answered yet.
            await b.run("(()=>{const W=Worker;window.Worker=class extends W{postMessage(m,t){super.postMessage(m,t);if(m.do==='drop'&&window.between){const f=between;window.between=null;f()}}}})()");
            await load(b); await staged(b);
            const got = await b.run(`(async()=>{const svg=document.querySelector('svg');api.addMove('mine',()=>t=>({x:t}));svg.querySelector('[data-move]').dataset.move='mine';
                const asked=new Promise(done=>{window.between=()=>{done([api.stats(svg).then(rows=>Array.isArray(rows)),(api.seek(svg),api.stats().then(s=>s.scenes))]);${ends}}});
                api.refresh(svg);return JSON.stringify(await Promise.all((await asked).map(q=>Promise.race([q,new Promise(r=>setTimeout(r,2500,'nothing'))]))))})()`);
            if (got !== `[true,1]` && got !== `[true,0]`) fail(`${what}: ${got}`);
            await sleep(300);
            if (await b.run('api.stats().then(s=>s.scenes)') !== left) fail(`${what}: wrong number of scenes`);
        }
    },
    async 'the first frame of an earlier build does not show the layers of the next one'(b) {
        const picture = (back, more = '') => `<rect x="-9" y="-9" width="420" height="320" fill="${back}"/>${FLOAT}${more}`;
        slow.add('/motion/draw.js');
        try {
            await start(b, `<div class="box"><svg data-motion viewBox="0 0 400 300" style="width:600px;height:450px">${picture('#0a1020')}</svg></div>`);
            // The news of the first frame waits until the page has sent the next build.
            await b.run("(()=>{const W=Worker;window.sent=0;window.Worker=class extends W{postMessage(m,t){super.postMessage(m,t);if(m.do==='scene'&&(sent+=1)===2)late.splice(0).forEach(f=>f())}set onmessage(f){super.onmessage=e=>{if(e.data.shown&&sent<2)late.push(()=>f(e));else f(e)}}};window.late=[]})()");
            await load(b);
            for (let i = 0; i < 100 && !await b.run('late.length'); i += 1) await sleep(50);
            await b.run(`(document.querySelector('svg').innerHTML=${JSON.stringify(picture('#e00', '<path data-move="keys" data-keys="0 linear; 100" data-draw d="M100 250H300" stroke="#0a5" stroke-width="9"/>'))},api.refresh(),1)`);
            for (let i = 0; i < 100 && await b.run('sent<2'); i += 1) await sleep(50);
            await sleep(200);
            if (await b.run("document.querySelectorAll('.is-motion').length")) fail('the second build shows before it is painted');
            await expect(b, 'before the second build is painted', [300, 150, RED], [20, 20, RED]);
            await staged(b); await sleep(200);
            await expect(b, 'the second build', [300, 150, RED], [20, 20, RED], [90, 90, YELLOW]);
            quiet(b);
        } finally { slow.delete('/motion/draw.js'); }
    },
    async 'a failure of an earlier build does not stop the one that repairs it'(b) {
        await b.before(BREAKS); broken.add('/gone/effect.js');
        // The file of the effect is missing, so the painter gives the first build up. The news of it comes in the middle of the second one, or before it begins.
        for (const when of ['window.count=0;window.inBreak=()=>{if((count+=1)===5)report.splice(0).forEach(f=>f())}', 'report.splice(0).forEach(f=>f())']) {
            await start(b, ''); await b.run("(()=>{window.report=[];const W=Worker;window.Worker=class extends W{set onmessage(f){super.onmessage=e=>{if(e.data.problem)report.push(()=>f(e));else f(e)}}}})()");
            await load(b);
            await b.run(`(api.addEffect('gone',{file:location.origin+'/gone/effect.js'}),show(${JSON.stringify(dark(`${FLOAT}<rect data-move="gone" x="200" y="100" width="100" height="100" fill="#e00"/>`))}),api.scan(),1)`);
            for (let i = 0; i < 60 && !await b.run('report.length'); i += 1) await sleep(50);
            await b.run(`(()=>{const svg=document.querySelector('svg');svg.lastElementChild.remove();api.refresh(svg);${when}})()`);
            await staged(b); await sleep(300);
            await expect(b, 'the second build', [90, 90, YELLOW], [375, 225, NIGHT]);
            if (await b.run('report.length')) fail('the news of the failure has not come');
        }
    },
    async 'a failure of an earlier build that is heard of only after the next one has gone to the painter does not stop that one'(b) {
        broken.add('/gone/late.js');
        await start(b, '');
        await b.run("(()=>{const W=Worker;window.sent=0;window.late=[];window.Worker=class extends W{postMessage(m,t){super.postMessage(m,t);if(m.do==='scene'&&(sent+=1)===2)late.splice(0).forEach(f=>f())}set onmessage(f){super.onmessage=e=>{if(e.data.problem&&sent<2)late.push(()=>f(e));else f(e)}}}})()");
        await load(b);
        await b.run(`(api.addEffect('gone',{file:location.origin+'/gone/late.js'}),show(${JSON.stringify(dark(`${FLOAT}<rect data-move="gone" x="200" y="100" width="100" height="100" fill="#e00"/>`))}),api.scan(),1)`);
        for (let i = 0; i < 60 && !await b.run('late.length'); i += 1) await sleep(50);
        await b.run("(()=>{const svg=document.querySelector('svg');svg.lastElementChild.remove();api.refresh(svg)})()");
        for (let i = 0; i < 60 && await b.run('sent<2'); i += 1) await sleep(50);
        await sleep(600); await staged(b);
        await expect(b, 'the second build', [90, 90, YELLOW], [375, 225, NIGHT]);
    },
    async 'seek several times in a row: a picture that is built again stands at the last of them'(b) {
        await start(b, dark('<rect y="40" width="20" height="20" fill="#fd0" data-move="keys" data-every="100" data-keys="0 linear; 100 x:4000"/>')); await load(b); await staged(b);
        for (const [asked, second] of [['1,2,null', 2], ['null,5,null', 5], ['4,null,3', 3]]) {
            await b.run(`([${asked}].forEach(t=>api.seek(document.querySelector('svg'),t)),api.stats().then(()=>1))`); await sleep(100);
            for (const what of ['at once', 'built again']) {
                await expect(b, `seek ${asked}, ${what}`, [second * 60 + 15, 75, YELLOW], [second * 60 - 15, 75, NIGHT]);
                await b.run("(api.refresh(),1)"); await sleep(300); await b.run('api.stats()'); await sleep(100);
            }
        }
        quiet(b);
    },
    async 'a page that throws out only the still background of a picture gets it back'(b) {
        await start(b, dark('<circle data-move="float" cx="60" cy="60" r="20" fill="#fd0"/><rect x="200" y="150" width="100" height="100" fill="#0a5"/>')); await load(b); await staged(b); await sleep(200);
        if (!await b.run("document.querySelectorAll('img.motion-layer').length")) fail('there is no such layer here');
        await b.run("(document.querySelector('img.motion-layer').remove(),1)"); await sleep(600);
        if (await b.run("document.querySelectorAll('svg.is-motion+img+canvas').length") !== 1) fail('the layers do not lie in their order');
        await expect(b, 'the picture', [375, 300, GREEN], [20, 430, NIGHT], [90, 90, YELLOW]);
        quiet(b);
    },
    async 'a picture taken off the page is let go also while the page keeps changing beside it'(b) {
        await start(b, `<div id="log">${dark(FLOAT).replace('<svg', '<p>0</p><svg')}</div>${dark(FLOAT)}`); await load(b); await staged(b, 2);
        await b.run("(setInterval(()=>{const p=document.createElement('p');p.textContent=Date.now();document.querySelector('#log p').replaceWith(p)},50),document.querySelector('#log .box svg').remove(),1)");
        for (let i = 0; i < 20 && await b.run('api.stats().then(s=>s.scenes)') > 1; i += 1) await sleep(100);
        const left = await b.run("api.stats().then(s=>[s.scenes,document.querySelectorAll('#log .motion-layer').length].join())");
        if (left !== '1,0') fail(`scenes, layers: ${left}`);
        quiet(b);
    },
    async 'a neighbour that disappears in the middle of a build and comes back: the layers lie on the picture'(b) {
        const small = '<svg data-motion viewBox="0 0 150 100" style="width:150px;height:100px"><rect width="150" height="100" fill="#0a1020"/><circle data-move="float" data-by="2" cx="75" cy="50" r="20" fill="#fd0"/></svg>';
        await start(b, `<div style="display:flex;gap:10px"><div id="next" style="width:150px;height:100px"></div>${small}</div>`); await load(b); await staged(b); await sleep(200);
        const bad = await b.run(`(async()=>{const rest=ms=>new Promise(r=>setTimeout(r,ms)),next=document.querySelector('#next').style,svg=document.querySelector('svg'),bad=[];
            const off=()=>document.querySelector('.motion-layer').getBoundingClientRect().left-svg.getBoundingClientRect().left;const own=off();
            for(let n=0;n<14;n++){api.refresh(svg);for(let i=0;i<n;i++)await new Promise(r=>{const c=new MessageChannel();c.port1.onmessage=r;c.port2.postMessage(0)});next.display='none';await rest(60);next.display='';await rest(600);if(Math.abs(off()-own)>1)bad.push(n+': '+(off()-own))}return bad.join()})()`);
        if (bad) fail(`the layers lie beside the picture: ${bad}`);
        quiet(b);
    },
    async 'refresh: what moves does not vanish for a frame, also when the SVG has an opacity of its own'(b) {
        for (const [what, style, back] of [['plain', '', true], ['opacity 1 left behind by a script', 'opacity:1', true], ['the same, transparent', 'opacity:1', false], ['in a transition', 'transition:opacity .6s', true]]) {
            await start(b, `<div class="box"><svg data-motion viewBox="0 0 400 300" style="width:600px;height:450px;${style}">${back ? '<rect x="-9" y="-9" width="420" height="320" fill="#0a1020"/>' : ''}${FLOAT}</svg></div>`); await load(b); await staged(b); await sleep(what === 'in a transition' ? 0 : 200);
            const seen = await b.run(`(async()=>{let least=1,on=true;const look=()=>{for(const e of document.querySelectorAll('.motion-layer')){const s=getComputedStyle(e);least=Math.min(least,s.visibility==='hidden'?0:s.opacity)}if(on)requestAnimationFrame(look)};look();for(let i=0;i<3;i++){api.refresh();await new Promise(r=>setTimeout(r,250))}on=false;return least})()`);
            if (seen < 1) fail(`${what}: a layer has the opacity ${seen} for a moment`);
            quiet(b);
        }
    },
    async 'a motion of the page that has a number of its own called data-lead gets it, and its time goes on'(b) {
        await start(b, dark('<g data-move="mine" data-lead="5"><rect y="40" width="20" height="20" fill="#fd0"/></g><g data-move="mine" data-lead="dial"><rect y="80" width="20" height="20" fill="#0a5"/></g>'));
        await b.run("import('/motion/motion.js').then(m=>{window.api=m;window.got={};m.addMove('mine',p=>t=>{got[p.el.dataset.lead]=[p.lead,t];return {}})})"); await staged(b); await sleep(300);
        await b.run("(api.lead(document.querySelector('svg'),{dial:.7},{time:0}),1)"); await sleep(200);
        const { 5: number, dial } = await b.run('got');
        if (number[0] !== 5 || !(number[1] > .2)) fail(`a number of its own: lead ${number[0]}, at ${number[1]} s`);
        if (dial[1] !== .7) fail(`a name: ${dial}`);
        quiet(b);
    },
    async 'the browser refuses a second worker: both pictures move, and also after the first one has died'(b) {
        await start(b, dark(FLOAT) + dark(FLOAT));
        await b.run("(()=>{const W=Worker;window.crew=[];window.Worker=class extends W{constructor(...a){if(crew.length)throw new Error('no more');super(...a);crew.push(this)}}})()");
        await load(b); await staged(b, 2);
        const first = await b.run('api.stats()');
        if (!first.worker || first.crew.length !== 1) fail(`${first.crew.length} painters, a worker: ${first.worker}`);
        await b.run("(crew[0].onerror(new Event('error')),1)"); await sleep(1500); await staged(b, 2);
        const moved = await b.run("(async()=>{const pick=()=>Promise.all([...document.querySelectorAll('svg')].map(async s=>(await api.stats(s))[0].tiles));return pick()})()");
        if (moved.length !== 2 || moved.some(n => !(n > 0))) fail(`after the death of the worker: ${moved}`);
    },
    async 'the file of the painter does not arrive once, after the last worker has gone: the next pictures try again'(b) {
        const name = `${b.kind}-once`; // a page with files of its own, because other tests need theirs at the same moment
        const show = html => b.run(`(document.body.innerHTML=${JSON.stringify(html)},api.scan(),1)`);
        await b.go(stamped(name, dark(EFFECTS.water))); await staged(b);
        await show(''); await sleep(6500);
        for (const file of ['painter', 'water', 'pixels']) broken.add(`/${name}/motion/${file}-stamp.js`);
        await show(dark(EFFECTS.water)); await sleep(1200);
        if (await b.run("document.querySelectorAll('.is-motion').length")) fail('it does not need the files here, so this test says nothing');
        mend(name);
        await sleep(6000); await staged(b);
        if (!(await b.run('api.stats()')).worker) fail('no worker any more');
        if (!await pace(b)) fail('the picture stands still');
    },
    async 'a rule of the page for what lies in two groups does not change how a mask is measured'(b) {
        const picture = k => `<style>svg > g > rect { display: none }</style>${dark(`<mask id="m"><rect x="40" y="40" width="200" height="200" fill="#fff"/></mask><g mask="url(#m)"><path d="M20 20H300V280H20z" fill="#fd0" ${k}/></g>`)}`;
        await start(b, picture('')); const want = await b.shot();
        for (const mode of ['', 'canvas']) {
            await start(b, picture('data-move="float" data-by="0"').replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await seek(b, 1);
            await near(b, want, await b.shot(), .05, .0005, `${mode} what the mask shows`);
            quiet(b);
        }
    },
    async 'a page that writes its content again and keeps the SVG, but not our layers, gets them back'(b) {
        const WAYS = { 'emptied and filled': 'box.innerHTML="";box.append(svg)', replaceChildren: 'box.replaceChildren(svg)', 'only what the page knows stays, and its classes': 'for(const e of [...box.children])if(e!==svg)e.remove();svg.removeAttribute("class")', 'the parent is new': 'const n=box.cloneNode();n.append(svg);box.replaceWith(n)' };
        const bad = [];
        for (const mode of ['', 'canvas']) for (const [what, code] of Object.entries(WAYS)) {
            await start(b, dark('<rect y="40" width="20" height="20" fill="#fd0" data-move="keys" data-every="1000" data-keys="0 linear; 100 x:40000"/>').replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
            await b.run("(window.built=0,document.addEventListener('motion:ready',()=>{built+=1}),api.seek(document.querySelector('svg'),5),1)"); await sleep(200);
            const now = await b.run(`(async()=>{const svg=document.querySelector('svg'),box=svg.parentElement;${code};await null;return document.querySelectorAll('.motion-layer').length})()`); await sleep(700);
            if (!now && !what.startsWith('only')) bad.push(`${mode} ${what}: an empty place for a moment`);
            const state = await b.run("[document.querySelectorAll('svg.is-motion+img+canvas,svg.is-motion+canvas').length,built].join()");
            const [spot, night] = await colors(b, [[315, 75], [30, 300]]);
            if (state !== '1,0' || !alike(spot, YELLOW) || !alike(night, NIGHT)) bad.push(`${mode} ${what}: ${state}, ${spot}, ${night}`);
        }
        if (bad.length) fail(bad.join(' | '));
        quiet(b);
    },
    async 'stats() counts ordinary canvases too, also the smallest'(b) {
        const icon = '<svg data-motion viewBox="0 0 24 24" style="width:24px;height:24px"><path d="M4 13l5 5L20 6" fill="none" stroke="#123" stroke-width="2" data-move="float" data-by="2"/></svg>';
        const total = async (n) => { await start(b, `<div class="box">${icon.repeat(n)}</div>`); await load(b); await staged(b, n); return (await b.run('api.stats()')).megabytes; };
        const [one, ten] = [await total(1), await total(10)];
        // The canvas (about 20×20) and the bitmap of the tick, 4 bytes for a pixel.
        if (!(one > .002 && one < .02) || Math.abs(ten / one - 10) > .1) fail(`one icon ${one} MB, ten ${ten} MB`);
        const rows = await b.run("api.stats(document.querySelector('svg')).then(list=>list.map(({el,...r})=>r))");
        if (rows.length !== 2 || rows[0].megabytes !== one || !(rows[1].megabytes > 0 && rows[1].megabytes < one)) fail(JSON.stringify([one, rows]));
        quiet(b);
    },
    async 'a background colour from CSS'(b) {
        const inner = (color) => `<div class="box" style="background:#fff"><svg data-motion viewBox="0 0 400 300" style="width:600px;height:450px;overflow:visible;background:${color}">${FLOAT}</svg></div>`;
        for (const [color, pixels] of [['#0a5', true], ['rgba(0,170,85,.5)', false]]) {
            await start(b, inner(color)); const [plain] = await colors(b, [[400, 300]]);
            await load(b); await staged(b);
            if (await seek(b, 0) !== pixels) fail(`${color}: wrong painter`);
            await expect(b, color, [400, 300, plain], [3, 447, plain], [90, 90, YELLOW]);
        }
    },
    async 'a fixed and sticky parent; on the SVG itself a warning'(b) {
        const inner = (style) => `<svg data-motion viewBox="0 0 400 300" style="width:600px;height:450px;${style}"><rect x="-9" y="-9" width="420" height="320" fill="#0a1020"/>${FLOAT}</svg>`;
        const gap = () => b.run("['svg','canvas'].map(q=>document.querySelector(q).getBoundingClientRect().y).reduce((a,b)=>b-a)");
        for (const style of ['position:fixed;top:0;left:0', 'position:sticky;top:0']) {
            await start(b, `<div style="height:3000px"><div style="${style}">${inner('')}</div></div>`); await load(b); await staged(b);
            const before = await gap();
            await b.run('(scrollTo(0,500),1)'); await sleep(300);
            if (Math.abs(await gap() - before) > .5) fail(`${style}: the canvas moved away`);
            quiet(b);
        }
        await start(b, `<div style="height:3000px">${inner('position:sticky;top:0')}</div>`); await load(b); await staged(b);
        if (!b.logs.some(l => l.includes('on the parent of the picture'))) fail('no warning about position: sticky on the SVG');
    },
    async 'a fractional size leaves no line at the edge'(b) {
        await start(b, `<div class="box" style="background:#0a5;width:900px;height:600px"><svg data-motion viewBox="0 0 400 300" style="width:600.3px;height:450.3px"><rect x="-900" y="-900" width="2400" height="2400" fill="#0a1020"/><g data-move="float" data-by="4"><rect x="-50" y="240" width="500" height="200" fill="#00e"/></g></svg></div>`);
        await load(b); await staged(b); await seek(b, 0);
        await expect(b, 'edge', [600, 420, GREEN], [300, 450, GREEN], [300, 440, BLUE]);
    },
    async 'with a fractional position and size the canvas lies to the pixel where the plain SVG does'(b) {
        for (const dots of b.kind === 'firefox' ? [1, 1.25] : [1]) { // Chrome rounds an emulated density of 1.25 differently from a real one
            await b.view(1000, 700, dots);
            const spots = [.25, .4, .6, .75].flatMap((at, i) => [.2, .4, .5, .7].map((size, k) => [20 + 150 * k + at, 20 + 120 * i + at, 120 + size, 90 + size]));
            spots.push([20.34375, 500.34375, 120.15625, 90.15625], [172.4, 500.4, 120, 90], [320, 500, 120.4, 92.4]); // the end or the start exactly at half a pixel, the last two at 1.25
            // A red parent comes out from under a scene that is too short, and one that is too long enters the white page.
            await start(b, spots.map(([x, y, w, h]) => `<div style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:#e00"><svg data-motion viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" style="width:100%;height:100%"><rect x="-200" y="-200" width="900" height="700" fill="#00e"/><circle cx="200" cy="150" r="60" fill="#fd0" data-move="float"/></svg></div>`).join(''));
            const whole = v => Math.round(Math.round(v * dots * 64) / 64);
            const points = spots.flatMap(([x, y, w, h]) => {
                const [left, top, right, bottom] = [x, y, x + w, y + h].map(whole);
                return [[left - 1, top + 9, WHITE], [left, top + 9, BLUE], [right - 1, top + 9, BLUE], [right, top + 9, WHITE], [left + 9, top - 1, WHITE], [left + 9, top, BLUE], [left + 9, bottom - 1, BLUE], [left + 9, bottom, WHITE]];
            });
            await expect(b, `plain SVG, density ${dots}`, ...points);
            await load(b); await staged(b, spots.length); await expect(b, `engine, density ${dots}`, ...points);
        }
        await b.view(1000, 700, 1);
    },
    async 'a jump to a scene that is not built yet shows the plain SVG'(b) {
        // A slow photo holds up the building for a second and a half.
        const scene = dark(`${FLOAT}<image href="/slow/jump/photo.svg" x="200" y="100" width="100" height="100"/>`);
        for (const gap of [6000, 1050]) { // from afar and from outside the window, but already within the observers' reach
            await start(b, `<div style="height:${gap}px"></div>${scene}<div style="height:900px"></div>`); await load(b); await sleep(300);
            if (!await b.run("document.querySelector('svg').matches('.is-waiting')")) fail('an unbuilt scene off screen does not wait hidden');
            // In the very first frame after the jump: what remains at the end of the frame counts.
            const first = await b.run(`(async()=>{scrollTo(0,${gap});await new Promise(requestAnimationFrame);await new Promise(r=>{const c=new MessageChannel();c.port1.onmessage=r;c.port2.postMessage(0)});return document.querySelector('svg').className.baseVal})()`);
            if (first) fail(`in the first frame after a jump by ${gap}: ${first}`);
            await expect(b, `after a jump by ${gap}`, [90, 90, YELLOW], [300, 400, NIGHT]);
            await staged(b);
            await expect(b, 'after building', [450, 80, NIGHT], [310, 160, [221, 51, 51]]);
        }
        quiet(b);
    },
    async 'a photo with data-href is downloaded only by the engine'(b) {
        const address = `/${b.kind}-deferred/photo.svg`;
        const asked = () => hits.filter(h => h === address).length;
        await start(b, dark(`${FLOAT}<image data-href="${address}" x="200" y="100" width="100" height="100"/>`)); await sleep(400);
        if (asked()) fail('the browser downloaded it at once');
        await load(b); await staged(b);
        await expect(b, 'after building', [90, 90, YELLOW], [310, 160, [221, 51, 51]]);
        if (!await b.run(`document.querySelector('image').getAttribute('href')==='${address}'`)) fail('the SVG itself was left without the photo');
        // A tab of the page that nobody has opened, or the other version of a picture (for phones): no scene, so no photo either.
        const other = `/${b.kind}-hidden/photo.svg`;
        await start(b, `${dark(FLOAT)}<div id="tab" style="display:none">${dark(`${FLOAT}<image data-href="${other}" x="200" y="100" width="100" height="100"/>`)}</div>`);
        await load(b); await staged(b); await sleep(600);
        if (hits.includes(other)) fail('downloaded for a hidden picture');
        await b.run("(document.querySelector('.box').remove(),document.getElementById('tab').style.display='',1)"); await staged(b);
        await expect(b, 'the hidden one, shown', [90, 90, YELLOW], [310, 160, [221, 51, 51]]);
        quiet(b);
    },
    async 'a slow or failed photo does not hold up other scenes'(b) {
        const photo = (path) => dark(`<image href="${path}" width="100" height="100"/>${FLOAT}`);
        const ready = () => b.run("[...document.querySelectorAll('svg[data-motion]')].map(s=>s.classList.contains('is-motion')).join()");
        await start(b, `<style>.box svg{height:300px!important}</style>${photo('/slow/photo.svg')}${dark(FLOAT)}`); await load(b); await sleep(150);
        await b.run("(document.querySelector('.box').style.height='320px',1)"); // a second entry into the queue during the download
        await sleep(700);
        if (await ready() !== 'false,true') fail(`ready during the download: ${await ready()}`);
        await staged(b, 2);
        const path = `/${b.kind}/photo.svg`;
        broken.add(path);
        await start(b, photo(path)); await load(b); await sleep(700);
        if (await ready() !== 'false') fail('the scene without a photo');
        broken.delete(path);
        await b.run('(api.refresh(),1)'); await staged(b);
    },
    async 'a picture moved by its sibling'(b) {
        await start(b, `<div style="display:flex;justify-content:center;align-items:center;height:500px;width:1000px;position:relative"><h1 id="t" style="font:40px Arial;white-space:nowrap">Hero heading</h1><svg data-motion viewBox="0 0 400 300" style="width:400px;height:300px"><rect x="-9" y="-9" width="420" height="320" fill="#0a1020"/>${FLOAT}</svg></div>`);
        await load(b); await staged(b);
        const edges = () => b.run("['svg','img.motion-layer'].map(q=>document.querySelector(q).getBoundingClientRect().x)");
        const [was] = await edges();
        await b.run("(t.style.fontSize='52px',1)"); await sleep(900);
        const [svg, layer] = await edges();
        if (Math.abs(svg - was) < 5 || Math.abs(svg - layer) > 1) fail(`the SVG went from ${was} to ${svg}, and the layer stands at ${layer}`);
    },
    async 'a signal is not lost: before building, when paused, without motion and after a worker\'s failure'(b) {
        const play = "api.play(document.querySelector('svg'),'enter')";
        const ways = {
            'right after the import': async () => { await b.run(`import('/motion/motion.js').then(m=>{window.api=m;${play}})`); await staged(b); },
            'when paused': async () => { await load(b); await staged(b); await b.run('(api.pause(true),1)'); await expect(b, 'before the signal', [300, 150, NIGHT]); await b.run(`(${play},1)`); },
            'when paused, before the scene exists': async () => { await b.run(`import('/motion/motion.js').then(m=>{window.api=m;m.pause(true);${play}})`); await staged(b); },
            'at level 5': async () => { await load(b); await staged(b); await b.run(`(crew.forEach(w=>w.postMessage({do:'slow',to:5})),${play},1)`); },
            'before the worker\'s failure': async () => { await load(b); await staged(b); await b.run(`(${play},1)`); await sleep(300); await b.run("(crew.forEach(w=>w.onerror(new Event('error'))),1)"); await sleep(600); if ((await b.run('api.stats()')).worker) fail('still a worker'); },
            'with reduced motion': b.calm && (async () => { await b.calm(true); await load(b); await staged(b); await b.run(`(${play},1)`); }),
        };
        try {
            for (const [way, act] of Object.entries(ways)) if (act) {
                await start(b, dark(GATE));
                await b.run('(()=>{window.crew=[];const W=Worker;window.Worker=class extends W{constructor(...a){super(...a);crew.push(this)}}})()');
                await act(); await sleep(400);
                await expect(b, way, [300, 150, YELLOW]);
            }
        } finally { await b.calm?.(false); }
        await b.run('(api.pause(false),1)');
    },
    async 'a number set by the page leads any motion: in the first frame, softly and at once, when paused, without motion and after a worker\'s failure'(b) {
        const square = (at, more = '') => `<rect x="20" y="${at}" width="40" height="40" fill="#fd0" ${more}/>`;
        // A slider, a strip that goes round, a flight, a line, two in turn, a quarter of a turn, and one that waits for another number.
        const led = `${square(10, 'data-move="keys" data-lead="volume" data-keys="0; 100 x:300"')}
            <g clip-path="url(#slot)"><g data-move="keys" data-lead="digit loop" data-keys="0; 100 y:-120"><path d="M340 100h40v60h-40zM340 220h40v60h-40z" fill="#e00"/><path d="M340 160h40v60h-40z" fill="#00e"/></g></g>
            <path id="way" d="M40 90H240" fill="none"/>${square(70, 'data-move="path" data-along="#way" data-lead="volume"').replace('x="20"', 'x="20" id="flyer"')}
            <path d="M20 280H320" fill="none" stroke="#fff" stroke-width="20" data-move="keys" data-draw data-lead="volume"/>
            <g data-move="keys" data-lead="volume" data-each=".5" data-keys="0; 50 x:200; 100 x:200">${square(120)}${square(165)}</g>
            <rect x="80" y="220" width="60" height="16" fill="#0a5" data-move="spin" data-by="-90" data-origin="80 236" data-lead="volume"/>${square(215, 'data-move="keys" data-lead="other" data-keys="0; 100 x:300"')}`;
        const page = (mode = '') => dark(`<clipPath id="slot"><rect x="330" y="100" width="60" height="60"/></clipPath>${led}`).replace('data-motion', `data-motion="${mode}"`);
        const at = (x, y, color) => [Math.round(x * 1.5), Math.round(y * 1.5), color];
        const zero = [at(40, 30, YELLOW), at(340, 30, NIGHT), at(360, 130, RED), at(40, 90, YELLOW), at(30, 280, NIGHT), at(40, 140, YELLOW), at(40, 185, YELLOW), at(120, 228, GREEN), at(40, 235, YELLOW)];
        const half = [at(190, 30, YELLOW), at(40, 30, NIGHT), at(360, 130, BLUE), at(140, 90, YELLOW), at(150, 280, WHITE), at(190, 280, NIGHT), at(240, 140, YELLOW), at(40, 185, YELLOW), at(40, 235, YELLOW)];
        const full = [at(340, 30, YELLOW), at(40, 30, NIGHT), at(360, 130, RED), at(240, 90, YELLOW), at(310, 280, WHITE), at(240, 140, YELLOW), at(240, 185, YELLOW), at(120, 228, NIGHT), at(72, 200, GREEN), at(40, 235, YELLOW)];
        const lead = (volume, digit, time) => `api.lead(document.querySelector('svg'),{volume:${volume},digit:${digit}},{time:${time}})`;
        const slow = lead(.5, .5, 60); // a minute: whoever finds it on its way there has not gone at once
        const soon = `import('/motion/motion.js').then(m=>{window.api=m;`;
        const ways = {
            'before the build': async () => { await b.run(`${soon}${slow}})`); await staged(b); },
            'while building': async () => { await b.run(`(()=>{const P=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...x){P.call(this,m,...x);if(m.do==='scene'){Worker.prototype.postMessage=P;${slow}}}})()`); await load(b); await staged(b); },
            'when paused': async () => { await load(b); await staged(b); await b.run(`(api.pause(true),${slow},1)`); },
            'when paused, before the scene exists': async () => { await b.run(`${soon}m.pause(true);${slow}})`); await staged(b); },
            'on its way when the pause comes': async () => { await load(b); await staged(b); await b.run(`(${slow},1)`); await b.run('(api.pause(true),1)'); },
            'at level 5': async () => { await load(b); await staged(b); await b.run(`(crew.forEach(w=>w.postMessage({do:'slow',to:5})),${slow},1)`); },
            'after seek()': async () => { await load(b); await staged(b); await seek(b, 0); await b.run(`(${slow},1)`); },
            'before the worker\'s failure': async () => { await load(b); await staged(b); await b.run(`(${lead(.5, .5, 0)},1)`); await b.run("(crew.forEach(w=>w.onerror(new Event('error'))),1)"); await sleep(600); if ((await b.run('api.stats()')).worker) fail('still a worker'); },
            'after a change of size': async () => { await load(b); await staged(b); await b.run(`(${lead(.5, .5, 0)},document.querySelector('svg').style.cssText='width:500px;height:375px',1)`); await sleep(500); await b.run("(document.querySelector('svg').style.cssText='width:600px;height:450px',1)"); await sleep(500); await staged(b); },
            'with reduced motion': b.calm && (async () => { await b.calm(true); await load(b); await staged(b); await b.run(`(${slow},1)`); }),
        };
        try {
            for (const [way, act] of Object.entries(ways)) if (act) {
                await start(b, page());
                await b.run('(()=>{window.crew=[];const W=Worker;window.Worker=class extends W{constructor(...a){super(...a);crew.push(this)}}})()');
                await act(); await sleep(300);
                await expect(b, way, ...half); quiet(b);
            }
        } finally { await b.calm?.(false); }
        await b.run('(api.pause(false),1)');
        for (const mode of ['', 'canvas', 'still']) {
            await start(b, page(mode)); await load(b); await staged(b); await sleep(300);
            await expect(b, `${mode}: nothing set yet`, ...zero);
            if (await pace(b)) fail(`${mode}: does not sleep before a number comes`);
            for (const [what, act, want] of [['at once', lead(.5, .5, 0), half], ['softly', lead(1, 1, .4), full], ['past the end', lead(3, 2.5, .2), full.with(2, half[2])], ['back', lead(0, -7, .4), zero]]) {
                await b.run(`(${act},1)`); await sleep(1500);
                if (await pace(b)) fail(`${mode}, ${what}: did not fall asleep again`);
                await expect(b, `${mode}, ${what}`, ...want);
            }
            await b.run(`(${slow},1)`); await sleep(400);
            if (mode !== 'still') { if (!await pace(b)) fail(`${mode}: the way to the number is not shown`); await expect(b, `${mode}: at the start of a long way`, ...zero.slice(0, 1)); }
            quiet(b);
        }
        await b.run("(api.lead(document.querySelector('svg'),{volume:'much',digit:0}),api.lead(null,{volume:1}),1)");
        if (b.logs.filter(l => /lead: "volume" is not a number/.test(l)).length !== 1) fail(`no warning about a number that is not one: ${b.logs}`);
    },
    async 'what a clock cannot count with stops at the border of the page: the times and numbers of lead and seek, and the markup'(b) {
        const square = (at, more, fill = '#fd0') => `<rect x="20" y="${at}" width="40" height="40" fill="${fill}" ${more}/>`;
        const at = (x, y, color) => [Math.round(x * 1.5), Math.round(y * 1.5), color];
        const where = (x) => [20, 170, 320].map(left => at(left + 20, 30, left === x ? YELLOW : NIGHT)); // where the first square is
        const svg = "document.querySelector('svg')";
        await start(b, dark(square(10, 'data-move="keys" data-lead="n" data-keys="0; 100 x:300"')));
        await load(b); await staged(b); await sleep(300);
        // Such a time means at once. The next call comes before any frame and is slow, so whoever did not go at once is still at the start.
        for (const time of ['-1', 'NaN', 'Infinity', '-Infinity', "'soon'", 'null', '1e-310']) {
            await b.run(`(api.lead(${svg},{n:0},{time:0}),1)`); await sleep(120);
            await b.run(`(api.lead(${svg},{n:.5},{time:${time}}),api.lead(${svg},{n:.5},{time:60}),1)`); await sleep(120);
            await expect(b, `the time ${time}`, ...where(170));
        }
        // A finite one, however long, is a way, and an hour at most.
        const longest = await b.run(`(()=>{const P=Worker.prototype.postMessage;const seen=[];Worker.prototype.postMessage=function(m,...x){if(m.do==='lead')seen.push(m.time);P.call(this,m,...x)};
            try{api.lead(${svg},{n:1},{time:1e308});api.lead(${svg},{n:1},{time:'2'})}finally{Worker.prototype.postMessage=P}return seen.join()})()`);
        if (longest !== '3600,2') fail(`the times that went to the painter: ${longest}`);
        await sleep(300); await b.run(`(api.lead(${svg},{n:1e308},{time:0}),1)`); await sleep(200); await expect(b, 'a huge number', ...where(320));
        quiet(b);
        // A second that is not a number changes nothing, and the clock goes on being one: with nothing to do the painter sleeps.
        await b.run(`(api.lead(${svg},{n:.5},{time:0}),1)`);
        for (const time of ['NaN', 'Infinity', "'soon'", "'4.2'", '1e308']) {
            await b.run(`(api.seek(${svg},${time}),api.seek(${svg},false),1)`); await sleep(300);
            if (await pace(b)) fail(`after seek(${time}) the painter does not sleep`);
            await expect(b, `after seek(${time})`, ...where(170));
        }
        const warned = b.logs.filter(l => /seek: "(NaN|Infinity|soon)" is not a number/.test(l)).length;
        if (warned !== 3 || b.logs.filter(l => /wingbeat:/.test(l)).length !== 3) fail(`warnings: ${b.logs.join(' | ')}`);
        // In the markup: a delay, a period, a gust, a step of data-each and a still pose. Everything stays in the picture, and what moves moves.
        await start(b, dark(`${square(10, 'data-move="keys" data-lead="n loop" data-delay="1e308" data-keys="0; 100 x:300"')}${square(60, 'data-move="keys" data-every="1e-310" data-keys="0; 50 x:9; 100"')}
            ${square(110, 'data-move="sway" data-by="0" data-origin="0 0"')}<g data-move="keys" data-each="1e308" data-keys="0; 50 x:9; 100">${square(160, '')}${square(210, '')}</g>
            <rect x="200" y="164" width="40" height="80" fill="#e00" data-move="spin" data-delay="-1e308" data-every="2" data-origin="240 204"/>`).replace('data-motion', 'data-motion data-still="Infinity" data-gust="1e-310"'));
        await b.run("(()=>{const P=Worker.prototype.postMessage;window.sent=[];Worker.prototype.postMessage=function(m,...x){if(m.do==='scene')sent.push(m.data);P.call(this,m,...x)}})()");
        await load(b); await staged(b); await b.run(`(api.lead(${svg},{n:1e308},{time:0}),1)`); await sleep(300);
        await expect(b, 'the markup', ...where(20), ...[60, 110, 160, 210].map(y => at(40, y + 20, YELLOW)));
        const numbers = await b.run('sent.flatMap(d=>[d.still,...d.nodes.flatMap(n=>[n.delay,n.every,n.gust??0])]).map(String).join()');
        if (!numbers || /NaN|Infinity/.test(numbers)) fail(`what the painter got: ${numbers}`);
        if (!await pace(b)) fail('stands still after a huge delay');
        const sides = new Set(); // of a half turning round, one or the other covers this place for a second
        for (let i = 0; i < 40 && sides.size < 2; i += 1) { const [c] = await colors(b, [at(220, 204)]); sides.add(alike(c, RED)); await sleep(130); }
        if (sides.size < 2) fail('what turns after a huge delay does not turn');
        quiet(b);
    },
    async 'a state changed when paused and while building'(b) {
        const tall = '<div class="box"><svg data-motion data-state="a" viewBox="0 0 400 2400" style="width:400px;height:2400px"><rect x="-9" y="-9" width="420" height="2420" fill="#0a1020"/><g data-when="a"><rect y="20" width="60" height="2300" fill="#e00"/></g><g data-when="b"><rect y="20" width="60" height="2300" fill="#00e"/></g><circle cx="200" cy="60" r="30" fill="#fd0" data-move="float"/></svg></div>';
        await start(b, tall); await load(b); await staged(b); await sleep(200); await expect(b, 'state a', [20, 100, RED]);
        await b.run("(api.pause(true),document.querySelector('svg').dataset.state='b',1)"); await sleep(200); await expect(b, 'when paused', [20, 100, BLUE]);
        await b.run('(scrollTo(0,1400),1)'); await sleep(300); await expect(b, 'when paused, lower down', [20, 100, BLUE], [20, 650, BLUE]);
        await start(b, tall);
        await b.run("(()=>{const P=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...x){P.call(this,m,...x);if(m.do==='scene')document.querySelector('svg').dataset.state='b'}})()");
        await load(b); await staged(b); await sleep(300); await expect(b, 'while building', [20, 100, BLUE]);
    },
    async 'the plain SVG goes on paper'(b) {
        if (!b.print) return 'we cannot switch this browser to print';
        await start(b, `${dark(FLOAT)}${dark(FLOAT)}`); await load(b); await staged(b, 2);
        await b.run("(document.querySelectorAll('svg')[1].classList.replace('is-motion','is-waiting'),1)");
        await b.print(true);
        const seen = await b.run("[...document.querySelectorAll('svg')].map(s=>getComputedStyle(s).opacity).concat([...document.querySelectorAll('.motion-layer')].map(s=>getComputedStyle(s).display)).join()");
        await b.print(false);
        if (!/^1,1(,none)+$/.test(seen)) fail(seen);
    },
    async 'the pause button after the page is replaced, and measuring after a worker\'s failure'(b) {
        const html = `${dark(FLOAT)}<button data-motion-toggle aria-pressed="false">Pause</button>`;
        await start(b, html); await load(b); await staged(b);
        await b.run(`(document.querySelector('button').click(),document.body.innerHTML=${JSON.stringify(html)},document.dispatchEvent(new Event('turbo:load')),1)`); await sleep(100);
        const pressed = await b.run("document.querySelector('button').getAttribute('aria-pressed')");
        await b.run('(api.pause(false),1)');
        if (pressed !== 'true') fail('after the page is replaced the button says that nothing is paused');
        await start(b, html);
        await b.run('(()=>{const W=Worker;window.Worker=class extends W{constructor(...a){super(...a);window.painter=this}}})()');
        await load(b); await staged(b);
        const told = await b.run("(async()=>{painter.postMessage=()=>{};const s=api.stats();painter.onerror(new Event('error'));return Promise.race([s.then(()=>1),new Promise(r=>setTimeout(r,1000,0))])})()");
        if (!told) fail('stats() does not answer after a worker\'s failure');
    },
    async 'a reflection of what lies right above the water'(b) {
        // Only water, so the scene moves nothing above it: the canvas has to reach by itself for what is reflected.
        const inner = '<rect y="60" width="400" height="60" fill="#fd0"/><rect y="150" width="400" height="150" fill="#024" data-move="water" data-by="0"/>';
        await start(b, dark(inner)); await load(b); await staged(b); await seek(b, 0);
        const [[red, , blue], [r2, , b2]] = await colors(b, [[300, 300], [300, 440]]);
        if (red < blue + 40 || r2 > b2 + 40) fail(`water under the yellow strip: ${red}, …, ${blue}; deeper ${r2}, …, ${b2}`);
    },
    async 'definitions straight in the SVG do not switch the scene off'(b) {
        await start(b, dark(`<clipPath id="k"><rect width="50" height="50"/></clipPath><linearGradient id="l"><stop stop-color="#fd0"/></linearGradient><filter id="f"><feOffset dx="0"/></filter><mask id="m"><rect width="400" height="300" fill="#fff"/></mask><marker id="n"/><pattern id="p"/><title>Title</title><rect x="150" y="50" width="100" height="100" fill="url(#l)"/>${FLOAT}`));
        await load(b); await staged(b); await sleep(100); await expect(b, 'scene', [300, 150, YELLOW], [90, 90, YELLOW]);
        quiet(b);
    },
    async 'an error in the motion of one scene leaves its plain SVG, and the neighbouring one moves on'(b) {
        await start(b, `<style>svg{height:300px!important}</style>${['bad', 'good'].map(move => dark(FLOAT.replace('float', move))).join('')}`); await load(b);
        await b.run("(window.end=performance.now()+600,api.addMove('bad',()=>()=>{if(performance.now()>end)throw new Error('bad motion');return {}}),api.addMove('good',()=>t=>({x:20*Math.sin(9*t)})),api.refresh(),1)"); await staged(b, 2); await sleep(1000);
        const ready = await b.run("[...document.querySelectorAll('svg')].map(s=>s.classList.contains('is-motion')).join()");
        if (ready !== 'false,true') fail(`on bitmaps: ${ready}`);
        if (await pace(b) < 10) fail('the neighbouring scene stopped');
        await b.run(`(show(${JSON.stringify(FLOAT_CLEAR.replace('"float"', '"table" data-delay="-1"'))}),api.addMove('table',()=>t=>[{},{},{},{},{},{},{}][Math.floor(t)].x??{}),api.scan(),1)`); await sleep(500);
        const text = await b.run('document.body.textContent');
        if (text.trim()) fail(`after an error in the first frame the page has the text "${text}"`);
    },
    async 'a negative data-delay above a swarm'(b) {
        const swarm = `<g data-move="float" data-delay="-3">${EFFECTS.swarm}</g>`;
        await start(b, dark(swarm) + dark(swarm)); await load(b); await staged(b, 2); await sleep(500);
        if (!(await b.run('api.stats()')).worker) fail('the worker died');
        const drawn = await b.shot();
        await start(b, dark(''));
        const { mean } = await compare(b, drawn, await b.shot());
        if (mean < 1) fail(`the points can hardly be seen (${mean.toFixed(2)})`);
        quiet(b);
    },
    async 'stats(svg): the cost of the elements starting from the most expensive'(b) {
        const inner = '<g data-move="float" data-every="2"><rect id="large" x="20" y="20" width="300" height="200" fill="#36c"/><g id="small" data-move="spin" data-every="3"><rect x="60" y="60" width="20" height="20" fill="#fd0"/></g></g><circle id="still" cx="350" cy="260" r="20" fill="#e00"/>';
        for (const mode of ['', 'canvas']) {
            await start(b, dark(inner).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
            const rows = await b.run("api.stats(document.querySelector('svg')).then(list=>list.map(({el,...r})=>({...r,id:el.id||el.localName})))");
            if (await b.run("Promise.all([1,2].map(()=>api.stats(document.querySelector('svg')))).then(([a,b])=>a[0].tiles!==b[0].tiles)")) fail('two questions at once get in each other\'s way');
            const [all, big, small, still] = ['svg', 'large', 'small', 'still'].map(id => rows.find(r => r.id === id));
            const said = JSON.stringify(rows);
            if (rows.length !== 4 || rows.some((r, i) => i && r.tiles > rows[i - 1].tiles) || rows.some(r => !(r.megabytes >= 0))) fail(said);
            if (all.move !== 'whole scene' || big.move !== 'float' || small.move !== 'spin' || still.move !== 'still') fail(`names of the motions: ${said}`);
            // A blue rectangle of 450×300 is at least 8×19 tiles, and a small square at most 2×5. On a plain canvas what stands still is pasted too.
            if (big.tiles < 100 || big.tiles > 220 || small.tiles > 11 || all.tiles < big.tiles || all.tiles > 300 || (mode ? !still.tiles : still.tiles)) fail(`${mode || 'pixels'}: ${said}`);
            if (all.megabytes < (mode ? .5 : 2) || big.megabytes < .4 || small.megabytes > .05) fail(`memory: ${said}`);
            quiet(b);
        }
        await start(b, dark(EFFECTS.swarm + FLOAT)); await load(b); await staged(b);
        const swarm = (await b.run("api.stats(document.querySelector('svg')).then(list=>list.map(({el,...r})=>r))")).find(r => r.move === 'swarm');
        if (!(swarm?.tiles > 80 && swarm.megabytes > .1)) fail(`a swarm 290 px across takes over 80 tiles, and stats gives ${JSON.stringify(swarm)}`);
        await start(b, dark(inner)); await load(b); await staged(b);
        await b.run('(api.pause(true),1)');
        if ((await b.run("api.stats(document.querySelector('svg'))")).length !== 4) fail('does not answer when paused');
        await b.run('(api.pause(false),1)');
        for (const mode of ['', 'canvas']) {
            await start(b, EVERY.replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b);
            const rows = await b.run("api.stats(document.querySelector('svg')).then(list=>list.map(({el,...r})=>[el.id||(el.closest('#film,#sea')||el).id||el.localName,r]))");
            const said = JSON.stringify(rows);
            for (const id of ['svg', 'sea', 'raft', 'line', 'grass', 'sparks', 'label', 'film', ...(mode ? [] : ['grid'])]) if (!rows.some(([name, r]) => name === id && (r.megabytes > 0 || id === 'sparks') && r.tiles > 0)) fail(`${mode || 'pixels'}: ${id} is missing from ${said}`);
            if (rows.filter(([id]) => id === 'label').length > 1) fail(`letters separately: ${said}`);
            quiet(b);
        }
    },
    async 'seek holds a frame, and seek(svg, false) lets the motion go'(b) {
        await start(b, `${dark(EFFECTS.wave)}<div style="height:4000px"></div>`); await load(b); await staged(b);
        await seek(b, 2); const still = await b.shot();
        await start(b, dark(EFFECTS.wave)); await b.run("import('/motion/motion.js').then(m=>{window.api=m;m.seek(document.querySelector('svg'),2);return 1})"); await staged(b);
        await near(b, still, await b.shot(), .02, .0001, 'seek right after the import');
        await start(b, `${dark(EFFECTS.wave)}<div style="height:4000px"></div>`); await load(b); await staged(b); await seek(b, 2);
        await b.run('(scrollTo(0,3500),1)'); await sleep(200); await b.run('(scrollTo(0,0),1)'); await sleep(400);
        await near(b, still, await b.shot(), .02, .0001, 'after returning on screen');
        await seek(b, false); await sleep(500);
        if ((await compare(b, still, await b.shot())).far < .002) fail('did not start');
    },
    async 'points of a path just as getPointAtLength gives them'(b) {
        await b.go(root); await sleep(200); await load(b);
        const [path, off] = await b.run(`(${(rounds) => {
            let seed = 7;
            const rnd = () => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return (seed >>> 0) / 2 ** 32; };
            const pick = (list) => list[Math.floor(rnd() * list.length)];
            const number = () => { const v = rnd() * 300 - 90; return pick([v.toFixed(2), String(Math.round(v)), v.toExponential(3), (v / 200).toFixed(3).replace('0.', '.')]); };
            const svg = document.body.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
            let worst = ['', 0];
            for (let i = 0; i < rounds; i += 1) {
                let d = `M${number()} ${number()}`;
                for (let n = 1 + rnd() * 9; n > 0; n -= 1) {
                    const letter = pick(i % 5 ? 'LlHhVvCcSsQqTtZzMm' : 'LlCcQqAaAaZzMm');
                    d += letter;
                    const size = { M: 2, L: 2, T: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, Z: 0, A: 7 }[letter.toUpperCase()];
                    for (let k = 0; k < size * pick([1, 1, 2]); k += 1) {
                        const v = size < 7 || k % 7 > 4 ? number() : k % 7 < 2 ? String(20 + Math.round(rnd() * 90)) : k % 7 === 2 ? pick(['0', '30', '-75']) : pick('01');
                        d += (!k || v[0] === '-' ? '' : pick([' ', ',', ...(size > 6 && k % 7 > 3 && k % 7 < 6 ? [''] : [])])) + v; // after an arc flag a space is not needed
                    }
                }
                const path = svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
                path.setAttribute('d', d);
                const all = path.getTotalLength();
                // Exactly at the jump between subpaths browsers differ even among themselves, so a point right beside it counts too.
                api.route(path).forEach(({ x, y }, k) => {
                    const far = Math.min(...[0, -5e-5, 5e-5].map((o) => { const p = path.getPointAtLength(all * (k / 120 + o)); return Math.hypot(p.x - x, p.y - y); }));
                    if (!(far <= worst[1])) worst = [d, far];
                });
                path.remove();
            }
            return worst;
        }})(400)`);
        // Browsers themselves measure arcs differently: half of an ellipse 1602.46 long is 1602.14 in WebKit and 1602.66 in Firefox.
        if (!(off < .35)) fail(`a distance of ${off} on path ${path}`);
    },
    async 'a look given in the page\'s CSS: gradient, filter, clip and a text in a link'(b) {
        const css = '<style>.a{fill:url(#g)}.f{filter:url(#blur)}.c{clip-path:url(#cut)}.n{fill:#c30;font:700 34px Arial;letter-spacing:2px}</style>';
        const body = `<g class="a"><circle cx="80" cy="70" r="40" data-move="float"/></g><rect x="20" y="180" width="90" height="70" style="fill:url(#g)" data-move="sway"/>
            <circle class="f" cx="190" cy="220" r="26" fill="#a0f" data-move="float"/><rect class="c" x="250" y="40" width="100" height="80" fill="#c3c" data-move="pulse"/><rect class="a" x="260" y="250" width="120" height="30"/>
            <g data-move="float"><text class="n" x="220" y="200"><a>Label</a> <tspan>two</tspan></text></g>`;
        for (const back of [true, false]) {
            await start(b, css + sprites(back).replace(BODY, body)); const plain = await b.shot();
            await load(b); await staged(b); await seek(b, 0);
            await near(b, plain, await b.shot(), .35, .006, `background=${back}`);
            quiet(b);
        }
    },
    async 'a marker at the end of a moving line is not cut off'(b) {
        const marks = `<defs><marker id="arrowhead" viewBox="0 0 10 10" refX="2" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#d22"/></marker>
            <marker id="dot" markerUnits="userSpaceOnUse" refX="15" refY="15" markerWidth="30" markerHeight="30"><circle cx="15" cy="15" r="15" fill="#08c"/></marker></defs>`;
        const lines = `<g data-move="float"><path d="M40 60H200" stroke="#222" stroke-width="6" marker-end="url(#arrowhead)" marker-start="url(#arrowhead)"/></g><polyline data-move="float" points="60,150 160,220 260,150" fill="none" stroke="#222" stroke-width="2" marker-mid="url(#dot)"/>
            <g marker-end="url(#arrowhead)" data-move="float"><path d="M300 250V80" stroke="#085" stroke-width="5"/></g>`;
        for (const mode of ['', 'canvas']) {
            await start(b, dark(marks + lines).replace('data-motion', `data-motion="${mode}"`).replace('#0a1020', '#eef3da')); const plain = await b.shot();
            await load(b); await staged(b); await seek(b, 0);
            await near(b, plain, await b.shot(), .1, .001, `${mode || 'pixels'}: markers`); // clipped ones give .0068, and a card alone smooths the edges of an SVG differently: .0006
            quiet(b);
        }
    },
    async 'currentColor in a symbol takes the colour of the place of use, and in a pattern and a mask its own'(b) {
        const icon = (attrs) => `<use href="#ik" width="60" height="60" ${attrs}`;
        const inner = `<g style="color:#0a5"><defs><symbol id="ik" viewBox="0 0 20 20"><rect width="20" height="20" fill="currentColor"/><path d="M4 10h12" stroke="currentColor" fill="none"/></symbol><symbol id="ik2" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="2"/></symbol></defs></g>
            <g fill="#e00"><defs><pattern id="wz" width="20" height="20" patternUnits="userSpaceOnUse"><rect width="10" height="20"/><rect x="10" width="10" height="20" fill="currentColor"/></pattern></defs></g><g fill="#fff"><mask id="ma"><rect x="300" y="100" width="50" height="60"/></mask></g>
            <g style="color:#e00">${icon('x="20" y="20" data-move="float" data-by="0"/>')}</g>${icon('class="ik" x="100" y="20" data-move="float" data-by="0"/>')}<g class="ik" data-move="float" data-by="0">${icon('x="180" y="20"/>')}<use href="#ik2" x="260" y="20" width="60" height="60" fill="#fd0"/></g>
            <rect x="20" y="100" width="200" height="60" fill="url(#wz)" data-move="float" data-by="0"/><rect x="250" y="100" width="130" height="60" fill="#36d" mask="url(#ma)" data-move="float" data-by="0"/>${icon('x="20" y="200"/>')}`;
        // The same from CSS rules instead of attributes: the colour from the place of use, unless something in the symbol has its own.
        const ruled = `<g style="color:#0a5"><defs><symbol id="ik" viewBox="0 0 20 20"><rect class="back" width="20" height="20"/><path class="stroke" d="M4 10h12"/><g class="own"><rect class="back" y="14" width="20" height="6"/></g></symbol>
            <g id="group"><rect class="back" width="50" height="50"/><rect x="50" width="20" height="50" fill="#0a5"/></g><linearGradient id="gr"><stop class="stop"/><stop offset="1" stop-color="#fff"/></linearGradient></defs></g>
            <g style="color:#e00">${icon('x="20" y="20" data-move="float" data-by="0"/>')}</g>${icon('class="ik" x="100" y="20" data-move="float" data-by="0"/>')}<g class="ik" data-move="float" data-by="0"><use href="#group" x="200" y="20"/></g><use href="#group" x="290" y="20"/>
            <rect class="ik" x="20" y="100" width="200" height="60" fill="url(#gr)" data-move="float" data-by="0"/>`;
        const rules = '.back{fill:currentColor}.stroke{stroke:currentColor;stroke-width:3}.own{color:#fd0}.stop{stop-color:currentColor}';
        for (const scene of [dark(inner), dark(inner).replace('fill="#0a1020"', 'fill="none"'), dark(ruled)]) {
            await start(b, `<style>body{color:#a3c}.ik{color:#0af}${rules}</style>${scene}`); const plain = await b.shot();
            await load(b); await staged(b); await seek(b, 0);
            await near(b, plain, await b.shot(), .35, .006, 'colours');
            quiet(b);
        }
    },
    async 'an element entirely outside its clip-path does not spoil the others'(b) {
        const inner = `<defs><clipPath id="k"><rect x="300" y="20" width="50" height="80"/></clipPath></defs><rect x="180" y="150" width="100" height="100" fill="#36d" data-move="float" data-by="0"/><rect x="20" y="20" width="160" height="80" fill="#fd0" clip-path="url(#k)" data-move="float" data-by="0"/>
            <circle cx="150" cy="220" r="25" fill="#e00" data-move="float" data-by="0"/><rect x="330" y="230" width="40" height="40" fill="#0a5" data-move="float" data-by="0"/><path d="M20 130H300" stroke="#fff" stroke-width="4" data-move="float" data-by="0"/>`;
        await start(b, dark(inner)); const plain = await b.shot();
        await load(b); await staged(b); await seek(b, 0);
        await near(b, plain, await b.shot(), .35, .003, 'the other elements');
        quiet(b);
    },
    async 'a scene much taller than the window: the middle moves too, and when paused nothing is cut off'(b) {
        const rows = Array.from({ length: 30 }, (_, i) => `<g data-move="keys" data-every="1.3" data-keys="0 linear; 50 x:700; 100"><circle cx="100" cy="${i * 100 + 50}" r="30" fill="#fd0"/></g>`).join('');
        await start(b, `<div class="box"><svg data-motion viewBox="0 0 1000 3000" style="width:1000px;height:3000px"><rect x="-9" y="-9" width="1020" height="3020" fill="#0a1020"/>${rows}</svg></div><div style="height:900px"></div>`);
        await load(b); await staged(b); await sleep(400);
        const glide = (to) => b.run(`(async()=>{while(Math.abs(${to}-scrollY)>1){scrollBy(0,Math.max(-40,Math.min(40,${to}-scrollY)));await new Promise(requestAnimationFrame)}return 1})()`);
        /** The position of the circle in every visible row. */
        const places = async () => { const all = await colors(b, Array.from({ length: 7 * 100 }, (_, i) => [i % 100 * 10, Math.floor(i / 100) * 100 + 50])); return Array.from({ length: 7 }, (_, r) => all.slice(r * 100, r * 100 + 100).findIndex(c => alike(c, YELLOW))); };
        for (const top of [1000, 1500, 2000]) {
            await glide(top); await sleep(300);
            const one = await places(); await sleep(170); const two = await places(); await sleep(90); const three = await places();
            const still = one.filter((x, r) => x < 0 || (x === two[r] && x === three[r])).length; // twice is not enough: on the way back the circles pass the same place
            if (still > 1) fail(`at ${top} ${still} of 7 rows stand still: ${one}, ${two} and ${three}`);
        }
        await b.run('(api.pause(true),1)'); await sleep(200);
        for (const top of [1400, 300, 2300]) {
            await glide(top); await sleep(250);
            const all = await places();
            if (Math.max(...all) - Math.min(...all) > 1) fail(`when paused at ${top} rows from different moments: ${all}`);
        }
        await b.run('(api.pause(false),1)');
        quiet(b);
    },
    async 'refresh after changing a motion to the page\'s own and back: the scene changes its painter and goes on from the same moment'(b) {
        for (const mode of ['', 'canvas']) {
            // The strip at the top is a clock (15 px of the picture per second), the middle one started on a signal, and the bottom one changes its
            // motion.
            await start(b, dark(`<rect y="20" width="20" height="20" fill="#fd0" data-move="keys" data-every="20" data-keys="0 linear; 100 x:300"/>
                <rect y="100" width="20" height="20" fill="#fd0" data-move="cue" data-cue="go" data-every="6" data-keys="0 linear; 100 x:300"/>
                <rect id="ten" x="300" y="200" width="40" height="40" fill="#fd0" data-move="float" data-by="4"/>`).replace('data-motion', `data-motion="${mode}"`) + '<div style="height:4000px"></div>');
            await load(b); await staged(b); await b.run("(api.addMove('beside',()=>t=>({x:-200+5*Math.sin(9*t)})),api.play(document.querySelector('svg'),'go'),1)"); await sleep(1200);
            const where = async (y) => (await colors(b, Array.from({ length: 300 }, (_, i) => [i * 2, y * 1.5]))).findIndex(c => alike(c, YELLOW)) * 2 / 1.5;
            const worker = () => b.run("(()=>{try{document.querySelector('canvas').getContext('2d');return false}catch{return true}})()");
            // The change must not flash: in every frame some image lies on the page.
            await b.run("(()=>{window.gaps=0;const look=()=>{if(!document.querySelector('.is-motion')||!document.querySelector('canvas'))gaps+=1;requestAnimationFrame(look)};look()})()");
            for (const [move, want, there] of [['beside', 100, false], ['float', 300, true]]) {
                const [since, clock, cue] = [Date.now(), await where(30), await where(110)]; // a screenshot takes time too
                await b.run(`(document.getElementById('ten').dataset.move='${move}',api.refresh(document.querySelector('svg')),1)`); await sleep(900);
                const [now, played, gone] = [await where(30), await where(110), (Date.now() - since) / 1000];
                const what = `${mode} change to ${move}`;
                const x = await where(220);
                if (Math.abs(x - want) > 8) fail(`${what}: the element at ${x} instead of ${want}; ${b.logs.join(' | ')}`);
                if (now < clock + 5 || now > clock + gone * 15 + 6) fail(`${what}: the clock went from ${clock} to ${now} in ${gone} s`);
                if (played < Math.min(cue + 15, 298) || played > cue + gone * 50 + 12) fail(`${what}: the motion on a signal went from ${cue} to ${played} in ${gone} s`);
                if (await worker() !== there) fail(`${what}: paints ${there ? 'the main thread' : 'worker'}`);
                if (await pace(b) < 10) fail(`${what}: the scene stands still`);
            }
            if (await b.run('gaps')) fail(`${mode}: ${await b.run('gaps')} frames without an image`);
            await b.run('(scrollTo(0,3000),1)'); await sleep(500);
            if (await pace(b)) fail(`${mode}: a scene far off screen still paints`);
            await b.run('(scrollTo(0,0),1)');
            quiet(b);
        }
    },
    async 'a signal sent together with a refresh() that changes the painter is not lost'(b) {
        for (const mode of ['', 'canvas']) for (const [from, to] of [['float', 'beside'], ['beside', 'float']]) {
            await start(b, ''); await load(b);
            await b.run(`(api.addMove('beside',()=>t=>({y:4*Math.sin(t)})),show(${JSON.stringify(dark(`<rect y="100" width="20" height="20" fill="#fd0" data-move="cue" data-cue="go" data-every=".4" data-keys="0 linear; 100 x:300"/><rect id="ten" x="300" y="200" width="40" height="40" fill="#fd0" data-move="${from}" data-by="4"/>`).replace('data-motion', `data-motion="${mode}"`))}),api.scan(),1)`);
            await staged(b); await sleep(300);
            // A scene without a painter would not get the signal, so the old one should keep it until the new one takes it.
            await b.run(`(document.getElementById('ten').dataset.move='${to}',api.refresh(document.querySelector('svg')),api.play(document.querySelector('svg'),'go'),1)`); await sleep(1500);
            const x = (await colors(b, Array.from({ length: 300 }, (_, i) => [i * 2, 165]))).findIndex(c => alike(c, YELLOW)) * 2 / 1.5;
            if (Math.abs(x - 300) > 3) fail(`${mode} ${from} to ${to}: the element after the signal at ${x} instead of 300`);
            quiet(b);
        }
    },
    async 'when a scene changes painters, a cue does not end other motions, and a stopped scene stands at the same moment'(b) {
        // Three bars travel 10 units per second: two on a cue, the third by itself.
        const row = (y, how) => `<rect y="${y}" width="20" height="20" fill="#fd0" ${how} data-every="30" data-keys="0 linear; 100 x:300"/>`;
        const page = row(20, 'data-move="cue" data-cue="once"') + row(80, 'data-move="cue" data-cue="two"') + row(140, 'data-move="keys"') + '<rect id="ten" x="300" y="220" width="40" height="40" fill="#fd0" data-move="float" data-by="4"/>';
        const where = async () => { const all = await colors(b, [30, 90, 150].flatMap(y => Array.from({ length: 300 }, (_, i) => [i * 2, y * 1.5]))); return [0, 1, 2].map(i => all.slice(i * 300, i * 300 + 300).findIndex(c => alike(c, YELLOW)) * 2 / 1.5); };
        /**
         * Changes the painter and runs code in the middle: when the worker has been told to give the scene up, or when it has just received it. Waits
         * until the old image is gone.
         */
        const swap = (to, code) => b.run(`(()=>{const old=document.querySelector('canvas.motion-layer'),P=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...x){P.call(this,m,...x);if(m.do==='${to === 'beside' ? 'drop' : 'scene'}'){Worker.prototype.postMessage=P;${code}}};
            document.getElementById('ten').dataset.move='${to}';api.refresh(s);return new Promise(done=>{const look=()=>{if(old.isConnected)requestAnimationFrame(look);else done(1)};look()})})()`);
        for (const mode of ['', 'canvas']) {
            await start(b, dark(page).replace('data-motion', `data-motion="${mode}"`)); await load(b);
            await b.run("(api.addMove('beside',()=>t=>({y:4*Math.sin(t)})),window.s=document.querySelector('svg'),1)"); await staged(b);
            for (const to of ['beside', 'float']) {
                await b.run("(api.play(s,'once'),1)"); await sleep(600);
                const [before] = await where();
                await swap(to, "api.play(s,'two')");
                const [first, second] = await where();
                if (before < 2 || first < before || first > before + 60 || second < 0 || second > 40) fail(`${mode} a cue during the change to ${to}: the first motion from ${before} to ${first}, the second at ${second}`);
            }
            for (const [early, during] of [['api.seek(s)', ''], ['api.seek(s,0)', ''], ['api.seek(s,1)', ''], ['', 'api.seek(s)'], ['api.seek(s,1)', 'api.seek(s,false)']]) for (const to of ['beside', 'float']) {
                const what = `${mode} ${early || 'moving'}, changed to ${to}${during && `, meanwhile ${during}`}`;
                await b.run(`(${early || 0},1)`); await sleep(100);
                const [, , set] = await where();
                await swap(to, during);
                const [, , at] = await where(); await sleep(500); const [, , later] = await where();
                const stands = during !== 'api.seek(s,false)';
                if (stands ? later !== at || (early && at !== set) : later < at + 3) fail(`${what}: the element at ${set}, after the change at ${at}, and after a while at ${later}`);
                await b.run('(api.seek(s,false),1)');
            }
            // A scene that gave back all its memory is built from scratch on return and has nothing to take over: it is the page that remembers the
            // moment.
            await b.run('(api.seek(s),1)'); await sleep(100);
            const [, , set] = await where();
            await b.run('(window.box=s.parentNode,s.remove(),api.refresh(s),1)'); await sleep(100);
            if (await b.run("document.querySelectorAll('.motion-layer').length")) fail(`${mode}: a picture taken out keeps its layers`);
            await b.run('(box.append(s),api.refresh(s),1)'); await staged(b);
            const [, , at] = await where();
            if (set < 3 || at !== set) fail(`${mode} after the return at ${at} instead of ${set}`);
            quiet(b);
        }
    },
    async 'a motion of the page\'s own watches the cursor: also alone in a scene, rotated, with still and with scrolling, and it is not cut off'(b) {
        // The eyes follow the cursor, the hand turns towards it, and the third motion takes both the cursor and the scrolling.
        const moves = "addMove('eyes',()=>(t,look)=>({x:look.x*150,y:look.y*100,still:5})),api.addMove('hand',()=>(t,{x,y})=>({turn:Math.atan2(y,x)*180/Math.PI})),api.addMove('both',()=>(t,look,to)=>({x:look.x*150,y:look.y*100+to*0}))";
        const eyes = '<rect x="190" y="140" width="20" height="20" fill="#fd0" ATTRS/>';
        const hand = '<rect x="200" y="146" width="140" height="8" fill="#fd0" data-origin="200 150" ATTRS/>';
        const bad = [];
        for (const mode of ['', 'canvas']) for (const [name, shape, how] of [['eyes', eyes, 'translate(150 100)'], ['both', eyes, 'translate(150 100)'], ['hand', hand, 'rotate(90 200 150)']]) {
            const side = shape === eyes; // sideways and down as far as it goes, or straight down
            await start(b, dark(shape.replace('ATTRS', `transform="${how}"`))); const want = await b.shot();
            await start(b, ''); await load(b);
            await b.run(`(api.${moves},show(${JSON.stringify(dark(shape.replace('ATTRS', `data-move="${name}"`)).replace('data-motion', `data-motion="${mode}" data-look="window"`))}),api.scan(),1)`); await staged(b); await sleep(300);
            await b.run(`(dispatchEvent(new PointerEvent('pointermove',{clientX:${side ? '300+innerWidth' : 300},clientY:225+innerHeight,pointerType:'mouse',bubbles:true})),1)`); await sleep(2000);
            const d = await compare(b, want, await b.shot(), 60);
            if (d.far > .0004) bad.push(`${mode} ${name}: ${(d.far * 100).toFixed(3)} %`);
            quiet(b);
        }
        if (bad.length) fail(bad.join('; '));
    },
    async 'a thin border right at the edge of the picture stays, also when the edge falls between pixels'(b) {
        // With a fraction the last pixel is partly covered. An opaque canvas does not know what lies under it on the page, so the colour of the frame
        // counts, not its strength.
        const bad = [];
        for (const [w, h] of [[400, 300], [400.4, 300.4], [400.6, 300.6]]) {
            const page = still => `<style>svg{position:absolute;left:20px;top:20px}</style><svg data-motion viewBox="0 0 ${w} ${h}" style="width:${w}px;height:${h}px"><rect width="${w}" height="${h}" fill="#0a1020"/><path d="M${w - 1} 0h1v${h}H0v-1H${w - 1}z" fill="#e00"/><circle cx="60" cy="60" r="30" fill="#fd0" ${still ? '' : 'data-move="float" data-by="0"'}/></svg>`;
            await start(b, page(true)); const want = await b.shot();
            await start(b, page(false)); await load(b); await staged(b);
            const got = await b.shot();
            const last = [[19 + Math.round(w), 150], [200, 19 + Math.round(h)], [19 + Math.round(w), 19 + Math.round(h)]];
            const [svg, now] = [await colors(b, last, want), await colors(b, last, got)];
            for (const [k, [red, green]] of now.entries()) if (red < green + 60) bad.push(`${w}×${h}, ${['right edge', 'bottom edge', 'corner'][k]}: ${now[k]} instead of ${svg[k]}`);
            if (w === 400) { const { far, most } = await compare(b, want, got, 60); if (far) bad.push(`${w}×${h}: difference ${most} on ${(far * 100).toFixed(2)} % of the image`); }
            quiet(b);
        }
        if (bad.length) fail(bad.join('; '));
    },
    async 'a scene with a page\'s own motion does not push others out of memory'(b) {
        await start(b, FLOAT_CLEAR.replace('"float"', '"mine"') + `<div style="height:500px"></div>${dark(FLOAT)}`.repeat(10));
        await b.run("import('/motion/motion.js').then(m=>{window.api=m;m.addMove('mine',()=>t=>({x:10*Math.sin(t)}));m.refresh()})");
        await staged(b, 11);
        await b.run('(scrollTo(0,1e6),1)'); await sleep(900);
        const ready = await b.run("document.querySelectorAll('.is-motion').length");
        if (ready < 11) fail(`after scrolling ${ready} of 11 are ready`);
        quiet(b);
    },
    async 'a ground that does not come does not hold up other scenes'(b) {
        await start(b, `<div style="height:900px"></div>${FLOAT_CLEAR}${dark(FLOAT)}`, '?fx=slow');
        await b.run("import('/motion/motion.js').then(m=>{window.api=m;m.ground(document.querySelector('svg'),c=>new Promise(r=>{window.go=()=>{c.fillStyle='#0a5';c.fillRect(0,0,600,450);r()}}))})");
        await staged(b);
        const kinds = () => b.run("[...document.querySelectorAll('svg')].map(s=>s.classList.contains('is-motion')&&(api.seek(s,false)?'full':'transparent')).join()");
        if (await kinds() !== 'false,full') fail(`while the ground is being painted: ${await kinds()}`);
        await b.run('(scrollTo(0,800),1)'); await staged(b, 2); // on screen nobody waits for the ground
        if (await kinds() !== 'transparent,full') fail(`on screen without a ground: ${await kinds()}`);
        await b.run('(go(),1)'); for (let i = 0; i < 60 && await kinds() !== 'full,full'; i += 1) await sleep(50);
        if (await kinds() !== 'full,full') fail(`when the ground came: ${await kinds()}`);
        // The painter already has the ground, but the old layer stays until the new one is on screen: those few frames must not last longer.
        for (let i = 0; i < 20 && await b.run("[...document.querySelectorAll('.motion-layer')].some(c=>c.style.opacity)"); i += 1) await sleep(25);
        await expect(b, 'ground', [500, 300, GREEN]);
        quiet(b);
    },
    async 'Firefox without a card: a canvas that paints at once gives it away, not a busy computer'(b) {
        let own;
        // The clock stands still and moves only by as many ms as the n-th painting of the test should cost. Other browsers tell about the card
        // themselves, so the test does not concern them.
        for (const [what, cost, want] of [['card', '0', -1], ['card and a busy computer', 'n===9?80:0', -1], ['processor', '.3', 0]]) {
            await start(b, dark(FLOAT));
            await b.run(`(()=>{let t=0,n=0;const p=CanvasRenderingContext2D.prototype,draw=p.drawImage;performance.now=()=>t;p.drawImage=function(...a){n+=1;t+=${cost};return draw.apply(this,a)};window.back=()=>{delete performance.now;p.drawImage=draw}})()`);
            await load(b); await b.run('(back(),1)'); await staged(b);
            const { level } = await b.run('api.stats()');
            if (level !== (b.kind === 'firefox' ? want : own ??= level)) fail(`${what}: level ${level}`);
            quiet(b);
        }
    },
    async 'Firefox with a card: WebGL pastes the pieces, and the image is like on a plain canvas'(b) {
        if (b.kind !== 'firefox') return 'concerns only Firefox';
        // The window of the tests composites the page on the CPU. A clock that stands still when the engine asks about the card pretends to be one;
        // the worker's card is real, and it dies on a signal.
        const worker = `const g=OffscreenCanvas.prototype.getContext;OffscreenCanvas.prototype.getContext=function(k,...a){const c=g.call(this,k,...a);if(k==='webgl2')self.gl=c;return c};
            new BroadcastChannel('card').onmessage=()=>gl.getExtension('WEBGL_lose_context').loseContext()`;
        const spy = card => `(()=>{const file=code=>URL.createObjectURL(new Blob([code],{type:'text/javascript'})),W=Worker;window.told=[];
            window.Worker=class extends W{constructor(url,o){super(file('import "'+file(${JSON.stringify(worker)})+'";import "'+url+'"'),o)}postMessage(m,...x){told.push([this,m]);super.postMessage(m,...x)}};
            if(${card})performance.now=()=>0})()`;
        const light = '<rect width="400" height="300" fill="#024" data-move="glow"/><circle cx="150" cy="150" r="90" fill="url(#r)" style="mix-blend-mode:plus-lighter" data-move="float"/><circle cx="240" cy="150" r="90" fill="#777" style="mix-blend-mode:screen" data-move="sway"/>';
        const modes = ['overlay', 'darken', 'color-dodge', 'hard-light', 'difference', 'soft-light'].map((mode, i) => `<circle cx="${60 + i % 3 * 130}" cy="${90 + (i > 2) * 120}" r="50" fill="#c90" style="mix-blend-mode:${mode}"/>`).join('');
        const tones = `<rect x="10" y="10" width="380" height="280" fill="url(#g)"/>${modes}<circle cx="200" cy="150" r="120" fill="url(#r)" style="mix-blend-mode:plus-lighter" data-move="float"/>`;
        const clear = inner => dark(DEFS + inner).replace('fill="#0a1020"', 'fill="none"');
        for (const [what, html, glued] of [['pieces', sprites(false).replace(' opacity=".8"', '').replace('</svg>', LATE), true], ['light', clear(light), true], ['modes', clear(tones), false], ['icon', clear(light).replace('width:600px;height:450px', 'width:120px;height:90px'), false], ['window', clear(WINDOWS[2]('motion')), false]]) for (const dpr of [1, 2]) {
            await b.view(1000, 700, dpr);
            const shots = [];
            for (const card of [false, true]) {
                await start(b, html); await b.run(spy(card));
                await load(b); await b.run('(delete performance.now,1)'); await staged(b);
                const { level } = await b.run('api.stats()');
                const way = await b.run("told.find(([,m])=>m.do==='scene')[1].data.glued");
                if (way !== (card && glued) || level !== (card ? -1 : 0)) fail(`${what}, card ${card}: WebGL ${way}, level ${level}`);
                await seek(b, 1.3); shots.push(await b.shot());
            }
            await near(b, ...shots, .5, .0005, `${what}, dpr ${dpr}`); // with a pulsing opacity a card rounds differently from a CPU by 1/255
            if (what !== 'pieces') continue;
            const rest = on => b.run(`(()=>{const [w,m]=told.find(([,m])=>m.do==='scene');w.postMessage({do:'rest',id:m.id,on:${on}});return new Promise(r=>setTimeout(r,200))})()`);
            await rest(true); const { far } = await compare(b, shots[1], await b.shot()); if (far < .003 || far > .2) fail(`the thumbnail differs from the sharp image at ${far}`);
            await rest(false); await near(b, shots[1], await b.shot(), 0, 0, 'after the thumbnail');
            quiet(b);
            await burn(b, "new BroadcastChannel('card').postMessage(1)"); await seek(b, 1.3);
            if (await b.run("told.findLast(([,m])=>m.do==='scene')[1].data.glued")) fail('after losing the card WebGL again');
            await near(b, shots[0], await b.shot(), .02, .0001, 'after losing the card');
        }
        await b.view(1000, 700, 1);
    },
    async 'a Firefox that makes pixels up (resistFingerprinting): background, lines and texts as in a plain SVG'(b) {
        if (b.kind !== 'firefox') return 'concerns only Firefox';
        const own = await open('firefox', { dpr: 2, prefs: 'user_pref("privacy.resistFingerprinting", true);' });
        try {
            await start(b, ''); // an ordinary browser compares the screenshots, because the protected one cannot read its own
            for (const [what, html] of [['full background', sprites(true)], ['without a background', sprites(false)], ['a line being drawn', dark('<path data-move="keys" data-draw d="M20 150C100 20 300 280 380 150" fill="none" stroke="#e05" stroke-width="9"/>')]]) {
                await start(own, html); const plain = await own.shot();
                await load(own); await staged(own); await seek(own, 0);
                await near(b, plain, await own.shot(), .35, .006, what);
                quiet(own);
            }
            if (await own.run("api.poster(document.createElement('canvas')).then(()=>'image',()=>'refusal')") !== 'refusal') fail('poster() gave an image of made-up pixels');
        } finally { await own.close(); }
    },
    async 'a transparent scene paints, falls asleep, returns and changes size'(b) {
        const blocks = '<g data-move="float"><rect x="40" y="40" width="160" height="160" fill="#fd0"/><path d="M240 60v180M260 60v180M280 60v180" stroke="#e00" stroke-width="6"/></g>';
        const page = width => `<style>body{background:#0a5}</style><div style="height:20px"></div>${dark(blocks).replace('fill="#0a1020"', 'fill="none"').replace('600px;height:450px', `${width}px;height:${width * .75}px`)}<div style="height:4000px"></div>`;
        for (const query of ['', '?fx=slow']) {
            await start(b, page(440), query); await load(b); await staged(b); await seek(b, 0); const small = await b.shot();
            await start(b, page(600), query);
            await b.run('(()=>{window.told=[];const P=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...x){told.push([this,m]);P.call(this,m,...x)}})()');
            await load(b); await staged(b);
            if (await pace(b) < 5) fail(`${query}: does not paint`);
            await seek(b, 0); const sharp = await b.shot();
            // The page is moving: a Firefox without a window composites it on the CPU, so it paints on new buffers; nobody tells the others about it.
            // The image is the same.
            const told = () => b.run("told.filter(([,m])=>m.do==='roll').map(([,m])=>m.on)");
            await b.run('new Promise(r=>{scrollTo(0,30);requestAnimationFrame(()=>{scrollTo(0,0);setTimeout(r,60,1)})})');
            await seek(b, false); await sleep(100); await seek(b, 0); await near(b, sharp, await b.shot(), 0, 0, `${query}: while scrolling`);
            const going = await told(); await sleep(1300);
            const [want, all, level] = [b.kind === 'firefox' ? 'true' : '', await told(), (await b.run('api.stats()')).level];
            if (`${going}` !== want || `${all}` !== want.replace('true', 'true,false') || (want && level)) fail(`${query}: the workers heard ${going}, then ${all}, level ${level}`);
            // The thumbnail stays on the canvas as long as the scene sleeps: here it is on screen, so that it can be seen.
            const rest = on => b.run(`(()=>{const [w,m]=told.find(([,m])=>m.do==='scene');w.postMessage({do:'rest',id:m.id,on:${on}});return new Promise(r=>setTimeout(r,200))})()`);
            await rest(true); const soft = await b.shot(); const [[square], { far }] = [await colors(b, [[180, 200]], soft), await compare(b, sharp, soft)];
            if (!alike(square, YELLOW) || far < .003) fail(`${query}: the thumbnail has the colour ${square}, and it differs from the sharp image at ${far}`);
            await rest(false); await near(b, sharp, await b.shot(), 0, 0, `${query}: after the thumbnail`);
            await seek(b, false); await b.run('(scrollTo(0,3000),1)'); await sleep(2600); await b.run('(scrollTo(0,0),1)'); await sleep(300);
            if (await pace(b) < 5) fail(`${query}: did not return`);
            await seek(b, 0); await near(b, sharp, await b.shot(), 0, 0, `${query}: after the return`);
            await b.run("(Object.assign(document.querySelector('svg').style,{width:'440px',height:'330px'}),1)"); await sleep(700); await seek(b, 0);
            await near(b, small, await b.shot(), .05, .0005, `${query}: after the change of size`);
            quiet(b);
        }
    },
    async 'unveil(): a veil in the background colour fades above a card and disappears'(b) {
        const page = `<style>body{background:#0a1020}.card{width:300px;height:200px;margin:40px;border:3px solid #fd0;border-radius:40px;background:#fd0}</style><div class="card"></div><div style="height:1500px"></div><div class="card" style="position:relative"></div>`;
        const card = 'document.querySelectorAll(".card")';
        const veiled = () => b.run("document.querySelectorAll('.motion-layer').length");
        const masked = () => b.run(`${card}[0].matches('.is-veiled')`);
        await start(b, page); await load(b);
        // In the middle of a very long fading: the centre and the border halfway between the background and the card, and the corner, beyond the arc,
        // still in the background colour.
        await b.run(`(window.done=0,api.unveil(${card}[0],{color:'#0a1020',wait:-5e5,time:1e6,ease:'linear'}).then(()=>{done=1}),1)`); await sleep(200);
        const half = [133, 119, 16];
        if (!await masked()) fail('a veiled card does not have the class is-veiled');
        await expect(b, 'halfway', [190, 140, half], [41, 140, half], [42, 42, NIGHT], [38, 140, NIGHT], [390, 140, NIGHT]);
        await b.run("(document.dispatchEvent(new Event('turbo:before-cache')),1)");
        if (await veiled() || await masked() || !await b.run('done') || await b.run(`${card}[0].style.length`)) fail('before Turbo saved the page something was left');
        // Outside the window it waits, and then it fades to the end.
        await b.run(`(window.done=0,api.unveil(${card}[1],{color:'#0a1020',time:300}).then(()=>{done=1}),1)`); await sleep(700);
        if (await veiled() !== 1 || await b.run('done')) fail('faded before the card could be seen');
        await b.run('(scrollTo(0,1e6),1)'); for (let i = 0; i < 40 && !await b.run('done'); i += 1) await sleep(50);
        if (await veiled() || !await b.run('done')) fail('did not fade');
        if (await b.run(`${card}[1].getAttribute('style')`) !== 'position: relative;') fail(`the card was left with the style ${await b.run(`${card}[1].getAttribute('style')`)}`);
        quiet(b);
        // Three cards spanning the full width of the window: the first, with a bad number, stays unveiled, and the next two fade as always. The veils
        // do not make the page wider.
        await start(b, `${page}<style>body{margin:0}.card{width:auto;height:90px;margin:0;border-radius:0}</style><div class="card"></div>`);
        await load(b); b.logs.length = 0;
        const size = () => b.run('[document.documentElement.scrollWidth,document.documentElement.scrollHeight]'); const plain = `${await size()}`;
        await b.run(`(window.gone=[],[...${card}].forEach((c,i)=>api.unveil(c,{color:'#0a1020',time:300,spare:30,wait:i?0:NaN}).then(()=>gone.push(i),()=>gone.push('error'))),1)`);
        if (await veiled() !== 2 || `${await size()}` !== plain) fail(`a veil on a card with a bad number, or the page grew from ${plain} to ${await size()}`);
        await b.run('(scrollTo(0,1e6),1)'); for (let i = 0; i < 40 && await veiled(); i += 1) await sleep(50);
        if (`${await b.run('gone')}` !== 'error,1,2') fail(`faded: ${await b.run('gone')}`);
        // A second call waits for the veil that is already there.
        if (await b.run(`(async()=>{const c=${card}[1],o={color:'#0a1020',time:300};api.unveil(c,o);await api.unveil(c,o);return document.querySelectorAll('.motion-layer').length})()`)) fail('the promise was fulfilled under the veil');
        quiet(b);
        // A background from a function: the page paints it, by the position of the veil in the window, also when the card moved before the veil
        // started to fade. The spare separately on every side.
        const sides = `<style>body{background:linear-gradient(90deg,#24c 192px,#0a5 0)}a{color:#fd0}</style><div style="height:900px"></div><div class="card" style="margin-left:32px"><a href="#">a</a></div>`;
        const ground = "(c,{left,width,height})=>{painted+=1;for(const [x,k] of [[-left,'#24c'],[192-left,'#0a5']]){c.fillStyle=k;c.fillRect(x,0,900,height)}}";
        await start(b, page.replace('<div class="card"></div>', sides)); await load(b);
        await b.run(`(window.painted=0,api.unveil(${card}[0],{paint:${ground},spare:[0,1,-60,20],wait:-5e5,time:1e6,ease:'linear'}),${card}[0].style.marginLeft='0px',scrollTo(0,900),1)`); await sleep(250);
        const [BLUE, over] = [[34, 68, 204], c => c.map((v, i) => (v + YELLOW[i]) / 2)];
        await expect(b, 'background from a function', [100, 60, over(BLUE)], [240, 60, over([0, 170, 85])], [150, 225, YELLOW], [150, 160, over(BLUE)]);
        if (await b.run('painted') !== 2) fail(`background painted ${await b.run('painted')} times`);
        // Whoever enters by keyboard sees the card at once; a card that already has someone inside gets no veil either. We send the event ourselves:
        // a browser without a window does not consider the page active.
        await b.run("(document.querySelector('.card a').focus({preventScroll:true}),document.activeElement.dispatchEvent(new FocusEvent('focusin',{bubbles:true})),1)");
        if (await veiled() || await masked()) fail('a veil despite the focus');
        if (await b.run(`api.unveil(${card}[0],{color:'red'}).then(()=>document.querySelectorAll('.motion-layer').length)`)) fail('a veil on a card with focus');
        quiet(b);
        // The page cannot paint the background or gives a bad spare: the card stays unveiled.
        if (await b.run(`api.unveil(${card}[1],{paint(){throw new Error('cannot')}}).then(()=>1)`) !== 1 || !/cannot/.test(b.logs.splice(0))) fail('an error in paint without a warning');
        if (await b.run(`api.unveil(${card}[1],{color:'red',spare:'many'}).catch(e=>e.name)`) !== 'TypeError' || await veiled() || await b.run("document.querySelectorAll('.is-veiled').length")) fail('a veil despite bad data');
        quiet(b);
        // A picture of the engine straight inside a card without position, built under the veil: after it, its layer stays in place.
        await start(b, `<style>body{background:#0a1020}.card{width:300px;margin:140px 0 0 240px;background:#333}</style>${dark(FLOAT).replace('class="box"', 'class="card"').replace('600px;height:450px', '200px;height:150px').replace('fill="#0a1020"', 'fill="none"')}`);
        await b.run(`import('/motion/motion.js').then((m)=>{window.api=m;window.done=0;m.unveil(${card}[0],{color:'#0a1020',time:1500}).then(()=>{done=1});return 1})`);
        await staged(b);
        const place = () => b.run("(()=>{const [a,c]=['svg','canvas:not([style*=\"2147483647\"])'].map(s=>document.querySelector(s).getBoundingClientRect());return [c.left-a.left,c.top-a.top].map(Math.round)})()");
        const [under, veil] = [await place(), await veiled()];
        for (let i = 0; i < 60 && !await b.run('done'); i += 1) await sleep(50);
        if (veil < 2 || `${await place()}` !== `${under}`) fail(`the picture's layer jumped from ${under} to ${await place()} (layers under the veil: ${veil})`);
        quiet(b);
        // Reduced motion: the card stands ready at once.
        await start(b, page);
        await b.run("(()=>{const ask=matchMedia;window.matchMedia=q=>q.includes('reduced')?{matches:true,addEventListener(){}}:ask(q)})()"); await load(b);
        await b.run(`api.unveil(${card}[0],{color:'#0a1020'}).then(()=>1)`);
        if (await veiled()) fail('a veil despite reduced motion');
    },
    async 'the worker dies while building'(b) {
        const crash = "crew.forEach(w=>w.onerror(new Event('error')))";
        const ways = {
            'before we ask it about the background': `const d=Image.prototype.decode;Image.prototype.decode=async function(){if(!window.dead){window.dead=1;${crash};await new Promise(r=>setTimeout(r,60))}return d.call(this)}`,
            'after asking about the background': 'window.deaf="back"',
            'after sending the scene': 'window.deaf="scene"',
        };
        for (const [way, code] of Object.entries(ways)) {
            await start(b, `<style>svg{height:300px!important}</style>${dark(FLOAT)}${sprites(false)}`);
            await b.run(`(()=>{window.crew=[];const W=Worker;window.Worker=class extends W{constructor(...a){super(...a);crew.push(this)}postMessage(m,...x){if(window.deaf!==m.do)return super.postMessage(m,...x);setTimeout(()=>{${crash}},40)}};${code}})()`);
            await load(b); await staged(b, 2); await sleep(100);
            if ((await b.run('api.stats()')).worker) fail(`${way}: still a worker`);
            await expect(b, way, [160, 60, YELLOW], [120, 20, NIGHT]);
        }
    },
    async 'a change of size and a removal while building'(b) {
        const listen = (code, when = 'back') => b.run(`(()=>{window.told=[];const P=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...x){P.call(this,m,...x);told.push(m.do+m.id);if(m.do==='${when}'&&!window.once){window.once=1;const s=document.querySelector('svg');${code}}}})()`);
        await start(b, sprites(true, '', 'width:450px;height:338px')); const plain = await b.shot();
        await start(b, sprites(true)); await listen("s.style.width='450px';s.style.height='338px'");
        await load(b); await staged(b); await sleep(500); await seek(b, 0);
        await near(b, plain, await b.shot(), .35, .006, 'after the change of size');
        const left = async (when, wanted = 'back,drop,forget') => {
            await sleep(600);
            const [scenes, layers, told] = await b.run("(async()=>[(await api.stats()).scenes,document.querySelectorAll('.motion-layer').length,told.filter(t=>/^(back|scene|drop|forget)/.test(t)).map(t=>t.replace(/\\d+/,'')).join()])()");
            if (scenes || layers || told !== wanted) fail(`after the removal ${when}: scenes ${scenes}, layers ${layers}, messages ${told}`);
        };
        await start(b, sprites(true)); await listen('s.remove();api.scan()');
        await load(b); await left('in the first build');
        // The new painter already got the background but did not take the scene over: it should forget it too, and only once. The same goes for the
        // old one, which has just been told to give it up.
        for (const [from, to, when, wanted] of [['beside', 'float', 'back', 'back,forget'], ['float', 'beside', 'drop', 'drop']]) {
            await start(b, ''); await load(b);
            await b.run(`(api.addMove('beside',()=>t=>({y:4*Math.sin(t)})),show(${JSON.stringify(dark(FLOAT.replace('data-move="float"', `data-move="${from}"`)))}),api.scan(),1)`); await staged(b); await listen('s.remove();api.scan()', when);
            await b.run(`(document.querySelector('[data-move]').dataset.move='${to}',api.refresh(document.querySelector('svg')),1)`); await left(`during the change of painter to ${to}`, wanted);
        }
        quiet(b);
    },
    async 'the card disappears just when a scene changes painters: this scene and the next ones start all the same'(b) {
        await start(b, dark(FLOAT)); await load(b); await staged(b);
        await b.run(`(()=>{api.addMove('beside',()=>t=>({y:4*Math.sin(t)}));const P=Worker.prototype.postMessage;
            Worker.prototype.postMessage=function(m,...x){P.call(this,m,...x);if(m.do==='drop'){Worker.prototype.postMessage=P;this.onmessage({data:{id:m.id,problem:'the card took the WebGL context away',lost:true}})}};
            const s=document.querySelector('svg');s.querySelector('[data-move]').dataset.move='beside';api.refresh(s);return new Promise(done=>setTimeout(done,300))})()`);
        await staged(b);
        await b.run(`(document.body.insertAdjacentHTML('beforeend',${JSON.stringify(dark(FLOAT))}),api.scan(),1)`); await staged(b, 2);
    },
    async 'after building no bitmaps and no blob: addresses remain'(b) {
        const lost = dark(`${FLOAT}<symbol id="broken" viewBox="0 0 9 9"><image href="http://127.0.0.1:1/x.png" width="9" height="9"/></symbol><circle data-move="globe" data-map="#broken" cx="200" cy="150" r="60"/>`); // an error after the sprites have been drawn
        await start(b, `<style>.box svg{width:240px!important;height:180px!important}body{display:flex;flex-wrap:wrap}</style>${sprites(true)}${sprites(false)}${dark(EFFECTS.globe)}${dark(EFFECTS.swarm)}${dark(EFFECTS.relief)}${lost}`);
        await b.run(`(()=>{window.kept=[];window.urls=new Set();const c=createImageBitmap,u=URL.createObjectURL,r=URL.revokeObjectURL;window.createImageBitmap=async(...a)=>{const m=await c(...a);kept.push(m);return m};
            URL.createObjectURL=f=>{const a=u.call(URL,f);urls.add(a);return a};URL.revokeObjectURL=a=>{urls.delete(a);r.call(URL,a)}})()`);
        await load(b); await staged(b, 5); await sleep(300);
        const left = () => b.run('[kept.length,kept.filter(m=>m.width).length,urls.size]');
        const [all, open, urls] = await left();
        if (all < 10 || open || urls) fail(`of ${all} bitmaps ${open} remained, addresses ${urls}`);
        // A picture taken out when the bitmap is already there and the scene is not yet.
        await b.run(`(()=>{const c=window.createImageBitmap;window.createImageBitmap=async(...a)=>{const m=await c(...a);document.querySelector('.box svg')?.remove();return m};document.body.innerHTML=${JSON.stringify(sprites(true))};api.scan()})()`); await sleep(700);
        const [more, still, kept] = await left();
        if (more <= all || still || kept) fail(`after the picture was taken out ${still} bitmaps remained, addresses ${kept}`);
        // The build failed, and the page is only finishing painting the ground.
        const broken = `<div style="height:200vh"></div>${dark(`${FLOAT}<g data-move="float"><image href="http://127.0.0.1:1/x.png" width="9" height="9"/></g>`)}`;
        await start(b, broken, '?fx=slow');
        await b.run(`(()=>{window.kept=[];const c=createImageBitmap;window.createImageBitmap=async(...a)=>{const m=await c(...a);kept.push(m);return m}})()`);
        await b.run("import('/motion/motion.js').then(m=>m.ground(document.querySelector('svg[data-motion]'),async c=>{await new Promise(r=>setTimeout(r,900));c.fillRect(0,0,900,900);window.painted=1}))");
        for (let i = 0; i < 60 && !await b.run('window.painted||0'); i += 1) await sleep(50);
        await sleep(200);
        const [made, stay] = await b.run('[kept.length,kept.filter(m=>m.width).length]');
        if (!made || stay) fail(`after a failed build ${made} bitmaps of ${stay} remained`);
    },
    async 'a late ground: the scene starts without it, and the swap neither blinks nor moves the motion back'(b) {
        const html = `<style>.box{width:600px;height:450px;background:#a4f}</style><div class="box"><svg data-motion viewBox="0 0 400 300" style="width:600px;height:450px"><rect x="20" y="20" width="60" height="60" fill="#0a5"/><g data-move="keys" data-every="16" data-keys="0 linear; 100 x:320"><rect x="20" y="200" width="40" height="40" fill="#fd0"/></g></svg></div>`;
        await start(b, html, '?fx=slow');
        await b.run("import('/motion/motion.js').then(m=>{window.api=m;window.tint='#a4f';const wait=new Promise(r=>{window.go=r});m.ground(document.querySelector('svg'),async c=>{await wait;c.fillStyle=tint;c.fillRect(0,0,600,450)})})");
        await staged(b);
        const kind = () => b.run("api.seek(document.querySelector('svg'),false)");
        if (await kind()) fail('the scene waited for the ground');
        await sleep(1200);
        const where = async (shot) => { const row = await colors(b, Array.from({ length: 300 }, (_, i) => [i * 2, 330]), shot); return row.findIndex(c => alike(c, YELLOW)) * 2; };
        const before = await where();
        let frames = [];
        const swap = async () => { await b.run('(go(),1)'); for (let i = 0; i < 60 && !await kind(); i += 1) await sleep(50); await sleep(250); };
        if (b.film) frames = await b.film(swap); else await swap();
        if (!await kind()) fail('the scene stayed transparent');
        const after = await where();
        if (before < 50 || after < before) fail(`the motion went back from ${before} to ${after}`);
        for (const f of frames) { const [c] = await colors(b, [[75, 75]], f); if (!alike(c, GREEN)) fail(`${c} flashed`); }
        await b.run("(window.tint='#24c',api.refresh(),1)"); await sleep(700);
        await expect(b, 'a new ground after refresh()', [300, 60, [34, 68, 204]], [75, 75, GREEN]);
        quiet(b);
    },
    async 'poster: an image from a canvas, also after a worker\'s failure'(b) {
        for (const deaf of ['', 'still']) {
            await start(b, dark(FLOAT));
            await b.run(`(()=>{const P=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...x){if(m.do!==${JSON.stringify(deaf)})P.call(this,m,...x);else setTimeout(()=>this.onerror(new Event('error')),30)}})()`);
            await load(b); await staged(b);
            await b.run(`(async()=>{const c=Object.assign(document.createElement('canvas'),{width:300,height:200});const g=c.getContext('2d');g.fillStyle='#0a5';g.fillRect(0,0,300,200);g.fillStyle='#fd0';g.fillRect(0,0,150,200);const i=await api.poster(c);i.style.cssText='position:absolute;left:0;top:0';document.body.append(i)})()`);
            await expect(b, deaf ? 'after the failure' : 'from the worker', [75, 100, YELLOW], [225, 100, GREEN]);
        }
    },
    async 'the painter sleeps when nothing happens, and a signal, a state, the cursor and scrolling wake it'(b) {
        const calm = dark(`<g data-move="cue" data-cue="jump" data-every=".4" data-keys="0; 50 y:-60; 100 x:40"><rect x="60" y="150" width="60" height="60" fill="#4bf"/></g><g data-when="b"><circle cx="200" cy="60" r="30" fill="#fd0"/></g>
            <g data-move="follow" data-by="20"><circle cx="300" cy="150" r="30" fill="#0a5"/></g><g data-move="scroll" data-keys="0 linear; 100 x:300"><rect x="20" y="240" width="40" height="40" fill="#e00"/></g>`);
        const wakes = {
            'signal': "api.play(document.querySelector('svg'),'jump')", 'stan': "document.querySelector('svg').dataset.state='b'", 'scrolling': 'scrollTo(0,150)',
            'cursor': "dispatchEvent(new PointerEvent('pointermove',{clientX:590,clientY:20,pointerType:'mouse',bubbles:true}))",
        };
        for (const mode of ['', 'canvas']) {
            await start(b, `${calm.replace('data-motion', `data-motion="${mode}"`)}<div style="height:3000px"></div>`); await load(b); await staged(b); await sleep(700);
            for (const [name, act] of Object.entries(wakes)) {
                if (await pace(b)) fail(`${mode}: does not sleep before ${name} comes`);
                const before = await b.shot();
                await b.run(`(${act},1)`); await sleep(2600); // that is how long the gaze and the scrolling take to catch up
                if (await pace(b)) fail(`${mode}, ${name}: did not fall asleep again`);
                if ((await compare(b, before, await b.shot())).far < .001) fail(`${mode}: ${name} changed nothing`);
            }
            quiet(b);
        }
    },
    async 'data-glance: without a cursor it glances towards the given thing and back, and the cursor comes first'(b) {
        const face = (glance) => dark('<g data-move="follow" data-by="60"><circle cx="200" cy="150" r="20" fill="#fff"/></g>').replace('data-motion', `data-motion data-glance="${glance}"`);
        await start(b, `<style>#aim{position:fixed;left:0;top:150px;width:20px;height:20px}</style><i id="aim"></i>${face('#aim')}${face('.mistake[')}`); // a bad selector beside it must not stop anyone
        await load(b); await staged(b);
        // Firefox sometimes holds up a page that reads a canvas painted by a worker, for exactly 10 s. With a motion of its own the page paints by itself.
        if (b.kind.startsWith('firefox')) {
            await b.run("(()=>{const svg=document.querySelector('svg[data-motion]');api.addMove('own',()=>()=>({x:0}));svg.insertAdjacentHTML('beforeend','<rect data-move=\"own\" x=\"300\" y=\"146\" width=\"8\" height=\"8\" fill=\"#123\"/>');api.refresh(svg);return 1})()"); await sleep(600); await staged(b);
            if (!await b.run("(()=>{try{return +!!document.querySelector('canvas.motion-layer').getContext('2d')}catch{return 0}})()")) fail('a worker paints: the page would read its canvas');
        }
        // The page itself writes down where the dot is, every 40 ms: a screenshot of a busy browser can take longer than a whole glance.
        await b.run(`(()=>{const layer=document.querySelector('canvas.motion-layer'),c=document.createElement('canvas'),g=c.getContext('2d',{willReadFrequently:true}),seen=[];let from=0;
            setInterval(()=>{const {left,width}=layer.getBoundingClientRect();c.width=layer.width;c.height=1;g.drawImage(layer,0,layer.height>>1,layer.width,1,0,0,layer.width,1);
                const {data}=g.getImageData(0,0,c.width,1);let sum=0,n=0;for(let x=0;x<c.width;x++)if(data[4*x]>150){sum+=x;n++}if(n)seen.push([performance.now(),left+sum/n/c.width*width])},40);
            window.dot={mark(){from=performance.now()},last:()=>seen.at(-1)?.[1],
                async until(test,ms){for(;;){const hit=seen.find(([t,x])=>t>=from&&t<=from+ms&&test(x));if(hit){from=hit[0];return 1}if(performance.now()>from+ms+100)return 0;await new Promise(r=>setTimeout(r,50))}},
                async never(test,after,ms){dot.mark();await new Promise(r=>setTimeout(r,after+ms));return +!seen.some(([t,x])=>t>from+after&&test(x))}}})()`);
        await sleep(200);
        const rest = 300; // the middle of the picture
        const until = async (test, ms, what) => { if (!await b.run(`dot.until(x=>${test},${ms})`)) fail(`${what}: rests at ${rest.toFixed()}, now at ${(await b.run('dot.last()')).toFixed()}`); };
        await b.run('(dot.mark(),1)');
        await until(`x<${rest - 50}`, 14000, 'did not glance');
        await until(`Math.abs(x-${rest})<12`, 9000, 'did not look back');
        await until(`x<${rest - 50}`, 14000, 'did not glance for the second time');
        await b.run('(api.pause(true),1)'); await sleep(2200); await b.run('(api.pause(false),dot.mark(),1)');
        await until(`Math.abs(x-${rest})<12`, 1000, 'after the pause it still looks sideways');
        await b.run("(dispatchEvent(new PointerEvent('pointermove',{clientX:innerWidth-5,clientY:160,pointerType:'mouse',bubbles:true})),1)");
        if (!await b.run(`dot.never(x=>x<${rest + 30},1200,3000)`)) fail('glances although the cursor has just moved');
        const said = b.logs.filter(l => /EXCEPTION|wingbeat:/.test(l));
        if (said.length !== 1 || !said[0].includes('data-glance')) fail(`about the bad selector: ${said.join(' | ') || 'silence'}`);
    },
    async 'data-look="window": the gaze takes in the whole window, data-turn tilts, and a finger moves nothing'(b) {
        const face = (look, inner) => `<svg data-motion ${look} viewBox="0 0 300 150" style="width:300px;height:150px"><rect x="-9" y="-9" width="320" height="170" fill="#0a1020"/>${inner}</svg>`;
        const dot = '<circle cx="150" cy="75" r="12" fill="#fd0" data-move="follow" data-by="100"/>';
        await start(b, [face('', dot), face('data-look="window"', dot), face('', '<rect x="90" y="70" width="120" height="10" fill="#fd0" data-move="follow" data-by="0" data-turn="90"/>')].map(svg => `<div class="box">${svg}</div>`).join(''));
        await load(b); await staged(b, 3);
        // The cursor 225 px to the right of the centre: that is already outside the picture, and in a window of 1000 × 700 half of the way sideways
        // (450 px) and, in the second picture, almost half of the way up.
        const look = async (x, type) => { await b.run(`(dispatchEvent(new PointerEvent('pointermove',{clientX:${x},clientY:75,pointerType:'${type}',bubbles:true})),1)`); await sleep(1500); };
        const check = what => expect(b, what, [250, 75, YELLOW], [200, 192, YELLOW], [250, 225, NIGHT], [150, 330, YELLOW], [100, 375, NIGHT]);
        await look(375, 'mouse'); await check('after the cursor');
        await look(5, 'touch'); await check('after a touch with a finger');
        quiet(b);
    },
    async 'time goes on during the sleep'(b) {
        // Two identical flights with a pause, side by side. In the second scene something spins, so its painter does not sleep.
        const fly = (more) => dark(`<path id="flight" d="M40 60H360" fill="none"/><g data-move="path" data-along="#flight" data-every="2.6" data-rest=".6"><circle r="20" fill="#fff"/></g>${more}`);
        await start(b, `<style>body{display:flex}.box svg{width:480px!important;height:360px!important}</style>${fly('')}${fly('<g data-move="spin" data-every="1"><rect x="380" y="280" width="4" height="4" fill="#e00"/></g>')}`);
        await load(b); await staged(b, 2); await sleep(300);
        const row = Array.from({ length: 480 }, (_, x) => x);
        const middle = (list) => { const lit = row.filter(x => list[x][0] > 180); return lit.length ? lit.reduce((x, y) => x + y) / lit.length : -1; };
        const seen = [];
        for (let i = 0; i < 12; i += 1) {
            const line = await colors(b, [...row, ...row.map(x => x + 480)].map(x => [x, 72]));
            seen.push([middle(line.slice(0, 480)), middle(line.slice(480))]);
            await sleep(230);
        }
        const both = seen.filter(([x, y]) => x > 0 && y > 0);
        if (both.length < 2 || seen.filter(([x, y]) => x < 0 && y < 0).length < 2) fail(`positions: ${JSON.stringify(seen)}`);
        const most = Math.max(...both.map(([x, y]) => Math.abs(x - y)));
        if (most > 26) fail(`the sleeping scene is ${most.toFixed(0)} px away from the one that does not sleep: ${JSON.stringify(seen)}`); // a frame is 6 px
    },
    async 'Safari: the page beats time for a painter that paints, and not at rest; the others need no beat'(b) {
        const during = async (ms) => { await b.run('(beats=0,1)'); await sleep(ms); return b.run('beats'); };
        await start(b, sprites(false));
        await b.run("(()=>{window.beats=0;const tell=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...more){beats+=m.do==='strike';return tell.call(this,m,...more)}})()");
        await load(b); await staged(b); await sleep(1200);
        const moving = await during(1000);
        await b.run('(api.pause(true),1)'); await sleep(1500);
        const resting = await during(500);
        await b.run('(api.pause(false),1)'); await sleep(1000);
        const again = await during(1000);
        const beats = `${moving} beats, ${resting} at rest, ${again} afterwards`;
        if (resting || (b.kind === 'webkit' ? Math.min(moving, again) < 10 : moving + again)) fail(beats);
        quiet(b);
    },
    async 'a page that forbids inline styles (CSP) gets its styles back, and nothing is reported'(b) {
        await start(b, '');
        const styles = await b.run(`(() => {
            document.head.insertAdjacentHTML('beforeend', '<meta http-equiv="Content-Security-Policy" content="style-src-attr \\'none\\'">');
            window.bans = []; addEventListener('securitypolicyviolation', e => bans.push(e.violatedDirective));
            document.body.innerHTML = \`${dark(`<g data-when="night" id="night"><rect x="20" y="20" width="60" height="60" fill="#0f0"/></g>${FLOAT}`).replace(/ style="[^"]*"/, '')}\`;
            const [svg, night] = [document.querySelector('svg'), document.querySelector('#night')];
            svg.style.width = '600px'; svg.style.height = '450px'; svg.style.setProperty('--mine', '7'); night.style.display = 'none';
            window.styles = () => [svg, night].map(el => el.getAttribute('style')).join(' | ');
            return styles();
        })()`);
        await load(b); await staged(b); await b.run('(api.refresh(),1)'); await sleep(500); await staged(b);
        const after = await b.run('styles()');
        if (after !== styles) fail(`styles after the build: ${after} instead of ${styles}`);
        const bans = await b.run('bans.join()');
        if (bans) fail(`the CSP broken: ${bans}`);
        quiet(b);
    },
    async 'the author\'s mistakes: one warning with the value and the list, the bad motion stands still, and the rest of the scene works'(b) {
        const box = (attrs, inner = '') => `<g ${attrs}><rect x="150" y="150" width="20" height="20" fill="#0a5"/>${inner}</g>`;
        const mistakes = {
            'data-move="flota"': /unknown motion data-move="flota" \(known: float, sway/,
            'data-move="constructor"': /unknown motion data-move="constructor" \(known: float, sway/, // what every object has is not a motion
            'data-move="float" data-by="much"': /data-by="much": expected a number/,
            'data-move="float" data-every="6s"': /data-every="6s": expected a number/,
            'data-move="spin" data-origin="50%"': /data-origin="50%": expected 2 numbers/,
            'data-move="keys" data-keys="0; 50 ypsilon:4; 100"': /unknown "ypsilon:4" in keyframe "50 ypsilon:4" \(known: x:number.*alpha:number/,
            'data-move="keys" data-keys="0; 50 far:60; 100"': /unknown "far:60" .*at:number/,
            'data-move="keys" data-keys="0; 50 y:4 ease-inn; 100"': /unknown "ease-inn" .*\(known: linear.*bounce/,
            'data-move="keys" data-keys="0; 50 y:4/fast; 100"': /unknown "fast"/,
            'data-move="keys" data-keys="0; y:4; 100"': /keyframe "y:4" has to start with a percentage/,
            'data-move="keys" data-keys="0; 50 at:30; 100"': /at: is a place on a path/,
            'data-move="scroll"': /no keyframes/,
            'data-move="cue" data-keys="0 alpha:0; 100"': /needs data-cue/,
            'data-move="path" data-along="#missing"': /data-along="#missing": expected the #id of a path/,
            'data-move="path"': /needs data-along/,
            'data-move="path" data-along="##"': /data-along="##"/,
            'data-move="orbit" data-behind="#missing"': /data-behind="#missing"/,
            'data-move="float" data-each="fast"': /data-each="fast": expected a number of seconds/,
            'data-move="follow" data-each=".1"': /data-each means nothing with data-move="follow"/,
            'data-move="wave" data-pin="west"': /data-pin="west": expected left/,
            'data-move="globe" data-map="#still"': /data-map="#still": expected the #id of a <symbol>/,
            'data-move="fog" data-colors="#fff pinkish"': /"pinkish" is not a colour/,
            'data-move="swarm" data-shapes="ball"': /data-shapes="ball"/,
            'data-move="float" data-lead=""': /data-lead="": expected the name of a number/,
            'data-move="spin" data-lead="turn round"': /data-lead="turn round": expected the name of a number, optionally followed by loop/,
            'data-move="blink" data-lead="wink"': /data-lead means nothing with data-move="blink"/,
            'data-move="sway" data-lead="wind loop" data-every="3"': /data-every means nothing with data-move="sway"/,
            'data-move="particles" data-density=".5"': /data-density means nothing with data-move="particles"/,
        };
        const harmless = 'data-move="float" data-by="0" data-spread="3" data-bs-toggle="x" data-testid="a"'; // a typo in a name: a warning, but the motion works
        await start(b, dark(`${Object.keys(mistakes).map(attrs => box(attrs)).join('')}${box('id="still"')}${box(harmless)}
            <text x="9" y="9">a<tspan data-move="float">b</tspan></text><symbol id="w" viewBox="0 0 9 9"><circle r="3" data-move="spin"/></symbol><use href="#w" width="9" height="9"/>${FLOAT}`));
        await load(b); await staged(b); await b.run('(api.refresh(),1)'); await sleep(700);
        const told = b.logs.filter(l => l.includes('wingbeat:'));
        for (const [attrs, want] of [...Object.entries(mistakes), ['', /data-spread means nothing with data-move="float" \(known: by, every/], ['', /part of a text does not move on its own/], ['', /motion inside <use> does not work/]]) {
            const found = told.filter(l => want.test(l));
            if (found.length !== 1) fail(`${attrs || want}: ${found.length} warnings, and all of them are ${told.join(' | ').slice(0, 900)}`);
        }
        if (told.length !== Object.keys(mistakes).length + 3) fail(`there are ${told.length} warnings: ${told.join(' | ')}`);
        await seek(b, 0); await expect(b, 'at the beginning', [240, 240, GREEN], [90, 90, YELLOW]);
        await seek(b, 3); await expect(b, 'a good motion works', [240, 240, GREEN], [90, 52, YELLOW]);
    },
    async 'data-each: the same as every child written by hand, also after a signal, nested and random'(b) {
        const row = (attrs) => [0, 1, 2, 3].map(i => `<rect x="${20 + i * 38}" y="40" width="26" height="${30 + i * 8}" fill="hsl(${i * 70} 80% 60%)" ${attrs(i)}/>`).join('');
        const same = {
            'continuous motion': ['data-move="sway" data-by="30" data-every="2" data-each=".2"', i => `data-move="sway" data-by="30" data-every="2" data-delay="${-.2 * i}"`],
            'data-origin shared by all': ['data-move="sway" data-by="8" data-each="-.3" data-origin="95 160" data-delay="1"', i => `data-move="sway" data-by="8" data-delay="${1 + .3 * i}" data-origin="95 160"`],
            'signal': ['data-move="cue" data-cue="enter" data-every=".5" data-each=".3" data-delay=".1" data-keys="0 y:90 alpha:0 back; 100"', i => `data-move="cue" data-cue="enter" data-every=".5" data-delay="${.1 + .3 * i}" data-keys="0 y:90 alpha:0 back; 100"`],
        };
        // The left half with data-each, the right one written by hand: the same painter and the same moment.
        const halves = async (shot) => b.run(`(async()=>{const i=new Image();i.src='data:image/png;base64,${shot}';await i.decode();const c=document.createElement('canvas');c.width=600;c.height=450;const g=c.getContext('2d');g.drawImage(i,0,0);const [p,q]=[0,300].map(x=>g.getImageData(x,0,300,450).data);let far=0,ink=0;for(let k=0;k<p.length;k+=4){if([0,1,2].some(n=>Math.abs(p[k+n]-q[k+n])>40))far++;if(p[k]+p[k+1]+p[k+2]>150)ink++}return [far,ink]})()`);
        const check = async (what) => { const [far, ink] = await halves(await b.shot()); if (far > 60 || ink < 900) fail(`${what}: ${far} pixels of ${ink} differ`); };
        for (const mode of ['', 'canvas']) {
            for (const [name, [group, own]] of Object.entries(same)) {
                await start(b, dark(`<g ${group}>${row(() => '')}</g><g transform="translate(200 0)">${row(own)}</g>`).replace('data-motion', `data-motion="${mode}"`));
                await load(b); await staged(b);
                if (name === 'signal') { await b.run("(api.play(document.querySelector('svg'),'enter'),1)"); await sleep(700); await b.run('(api.pause(true),1)'); await sleep(80); await check(`${mode} ${name}`); await b.run('(api.pause(false),1)'); await sleep(1500); await check(`${mode} ${name}, end`); } else for (const t of [.4, 3.1]) { await seek(b, t); await check(`${mode} ${name} at ${t} s`); }
                quiet(b);
            }
        }
        // An entrance in order, and inside it a constant floating with an offset; inside a child, a motion of its own.
        await start(b, dark(`<g data-move="keys" data-every="4" data-each=".5" data-keys="0 x:-20; 50 x:20; 100 x:-20"><g data-move="float" data-by="40" data-every="3" data-each=".4">${row(() => '')}</g></g><g transform="translate(200 0)">${[0, 1, 2, 3].map(i => `<g data-move="keys" data-every="4" data-delay="${-.5 * i}" data-keys="0 x:-20; 50 x:20; 100 x:-20"><g data-move="float" data-by="40" data-every="3" data-delay="${-.4 * i}">${row(() => '').split('/>')[i]}/></g></g>`).join('')}</g>`));
        await load(b); await staged(b); for (const t of [1, 2.7]) { await seek(b, t); await check(`nested at ${t} s`); }
        quiet(b);
        // The only child has a motion of its own, but without data-each: it moves as a whole, not piece by piece.
        const whole = how => `<g data-move="float" data-by="40" data-every="3" ${how}><g data-move="sway" data-by="40" data-every="2">${row(() => '')}</g></g>`;
        await start(b, dark(`${whole('data-each=".4"')}<g transform="translate(200 0)">${whole('')}</g>`));
        await load(b); await staged(b); await seek(b, .7); await check('the only child with a motion but without data-each');
        quiet(b);
        // A random order differs from going in order, but it is the same every time.
        const shots = [];
        for (const how of ['.4', '.4 random', '.4 random']) { await start(b, dark(`<g data-move="float" data-by="90" data-every="4" data-each="${how}">${row(() => '')}</g>`)); await load(b); await staged(b); await seek(b, 1.7); shots.push(await b.shot()); }
        await near(b, shots[1], shots[2], 0, 0, 'random order');
        if ((await compare(b, shots[0], shots[1])).far < .003) fail('random changed nothing');
    },
    async 'the curve of a single value, the timetable of a flight (at:) and frames of a drawing'(b) {
        const square = (at) => `<rect x="180" y="130" width="40" height="40" fill="#fd0" ${at}/>`;
        const lot = (keys, more = '') => `<path id="flight" d="M60 60H340V260" fill="none"/>${square(`data-move="path" data-along="#flight" data-every="10" ${more} data-keys="${keys}"`)}`;
        const film = `<g data-move="frames" data-every="4"><title>Bird</title>${[40, 140, 240].map(x => `<rect x="${x}" y="80" width="60" height="60" fill="#fd0"/>`).join('')}</g>`;
        const cases = [
            [square('data-move="keys" data-every="10" data-keys="0 y:100/ease-in x:-80 linear; 100"'), square('transform="translate(-40 75)"'), 5],
            [square('data-move="keys" data-every="10" data-keys="0 x:-80 step; 50 x:80/step alpha:0 linear; 100"'), square('transform="translate(-80 0)"'), 4.9],
            [square('data-move="keys" data-every="10" data-keys="0 y:-100 bounce; 100"'), square('transform="translate(0 -25)"'), 10 * 6 / 11],
            [square('data-move="keys" data-every="10" data-keys="0 y:-100 back; 100"'), square('transform="translate(0 8.75)"'), 5],
            [lot('0 at:0; 20 at:50; 70 at:50; 100 at:100'), square('transform="translate(100 -90)"'), 5],
            [lot('0 at:0 linear; 50 at:100 linear; 100 at:0', 'data-turn'), '<path d="M100 40h40v40h-40z" fill="#fd0"/>', 9.375],
            [lot('0 linear; 100 alpha:1'), square('transform="translate(140 -90)"'), 10 * 280 / 480 - .00001],
            [lot('0 s:2 linear; 100 s:2'), square('transform="translate(-60 -240) scale(2)"'), 10 * 280 / 480 - .00001],
            [film, '<rect x="40" y="80" width="60" height="60" fill="#fd0"/>', 1.3], [film, '<rect x="140" y="80" width="60" height="60" fill="#fd0"/>', 1.4], [film, '<rect x="240" y="80" width="60" height="60" fill="#fd0"/>', 3.9],
        ];
        for (const mode of ['', 'canvas']) for (const [move, still, at] of cases) {
            await start(b, dark(still)); const plain = await b.shot();
            await start(b, dark(move).replace('data-motion', `data-motion="${mode}"`)); await load(b); await staged(b); await seek(b, at);
            await near(b, plain, await b.shot(), .35, .003, `${move.slice(0, 160)} at ${at} s`);
            quiet(b);
        }
        // Before the engine starts, or without it, only the first frame shows.
        await start(b, dark(film)); await expect(b, 'without the engine', [100, 160, YELLOW], [260, 160, NIGHT], [400, 160, NIGHT]);
    },
    async 'data-cue="view": without the engine it shows after 2.5 s, and a late engine hides nothing any more'(b) {
        const at = [300, 150];
        await start(b, dark(ENTRY)); await sleep(300); await expect(b, 'at the beginning', [...at, WHITE]);
        await sleep(2700); await expect(b, 'the engine did not start', [...at, YELLOW], [20, 20, NIGHT]);
        const work = async () => { await load(b); await staged(b); await sleep(500); };
        const film = async (spot, what) => { for (const frame of b.film ? await b.film(work) : [await work()].slice(1)) if (!alike((await colors(b, [spot], frame))[0], YELLOW)) fail(what); };
        await film(at, 'the engine hid a picture that someone was already looking at');
        await expect(b, 'with the engine', [...at, YELLOW]);
        await start(b, dark(FLOAT)); await expect(b, 'without an entrance nothing waits', [90, 90, YELLOW]); await film([90, 90], 'the background alone flashed when the SVG was replaced by the canvas');
        // A scene that will not build shows at once.
        await start(b, dark(`${ENTRY}<image href="http://127.0.0.1:1/x.png" width="9" height="9" data-move="float"/>`)); await load(b); await sleep(900); await expect(b, 'failed build', [...at, YELLOW]);
        if (b.print) { await start(b, dark(ENTRY)); await b.print(true); const seen = await b.run("getComputedStyle(document.querySelector('svg')).opacity"); await b.print(false); if (seen !== '1') fail('empty in print'); }
    },
    async 'data-cue="view": the entrance starts by itself, once, when a third of the scene is visible'(b) {
        const at = [300, 150];
        const scene = dark(ENTRY);
        const gap = '<div style="height:1500px"></div>';
        await start(b, `${scene}${gap}${scene}${gap}${scene.replace(/450px/, '3000px').replace('viewBox', 'preserveAspectRatio="xMidYMin slice" viewBox')}${gap}`);
        await b.run("(window.heard=[],document.addEventListener('motion:ready',e=>heard.push([...document.querySelectorAll('svg')].indexOf(e.target))),1)");
        const shown = () => b.run("[...document.querySelectorAll('svg')].map(s=>+s.matches('.is-shown')).join('')");
        const work = async () => { await load(b); await staged(b); await sleep(600); };
        const frames = b.film ? await b.film(work) : [await work()].slice(1);
        const seen = [];
        for (const frame of frames) seen.push(alike((await colors(b, [at], frame))[0], YELLOW));
        if (seen.lastIndexOf(false) > seen.indexOf(true) && seen.includes(true)) fail(`before the entrance the finished picture flashed: ${seen.map(Number)}`);
        await expect(b, 'visible at once', [...at, YELLOW]);
        for (let i = 0; i < 60 && await b.run('heard.length') < 3; i += 1) await sleep(50);
        if (await shown() !== '100') fail(`before scrolling ${await shown()} entered`);
        await b.run('(scrollTo(0,1950-700+100),1)'); await sleep(300);
        if (await shown() !== '100') fail('entered when less than a third is visible');
        await expect(b, 'before the entrance', [300, 620, NIGHT]);
        await b.run('(scrollTo(0,1950-700+170),1)'); await sleep(600);
        if (await shown() !== '110') fail('did not enter although a third is visible');
        await b.run('(scrollTo(0,3900-700+200),1)'); await sleep(300);
        if (await shown() !== '110') fail('a tall scene entered too early');
        await b.run('(scrollTo(0,3900-700+300),1)'); await sleep(300);
        if (await shown() !== '111') fail('a tall scene did not enter although it takes up 40 % of the window');
        await b.run('(scrollTo(0,0),1)'); await sleep(300);
        for (const frame of b.film ? await b.film(() => sleep(400)) : []) if (!alike((await colors(b, [at], frame))[0], YELLOW)) fail('the entrance played twice');
        await b.run('(api.refresh(),1)'); await sleep(700); await expect(b, 'after the rebuild', [...at, YELLOW]);
        const heard = (await b.run('heard')).sort().join();
        if (heard !== '0,1,2') fail(`motion:ready from scenes ${heard}`);
        // A jump to a scene that is not built yet: the finished picture does not flash, and the entrance starts.
        await start(b, `${`${dark(EFFECTS.relief)}${gap}`.repeat(4)}<div style="height:12000px"></div>${scene}`); await load(b);
        const jump = async () => { await b.run('(scrollTo(0,1e6),1)'); await sleep(900); };
        const spot = [300, 400]; // 450 px from the bottom of the window plus 150
        const after = [];
        for (const frame of b.film ? await b.film(jump) : [await jump()].slice(1)) after.push(alike((await colors(b, [spot], frame))[0], YELLOW));
        if (after.includes(true) && after.lastIndexOf(false) > after.indexOf(true)) fail(`after the jump the finished picture flashed: ${after.map(Number)}`);
        await expect(b, 'after the jump', [...spot, YELLOW]);
        // When the safety catch from CSS has already shown it, a jump shows the finished picture, and nobody hides it afterwards.
        await start(b, `<div style="height:12000px"></div>${scene}`); await load(b); await sleep(2800); await jump();
        await expect(b, 'a late jump', [...spot, YELLOW]);
        quiet(b);
    },
    async 'data-cue="view": pause and Turbo'(b) {
        const at = [300, 150];
        const page = `<div style="height:1500px"></div>${dark(ENTRY)}`;
        await start(b, page); await load(b); await staged(b); await b.run('(api.pause(true),1)'); await b.run('(scrollTo(0,1e6),1)'); await sleep(400);
        await expect(b, 'when paused the whole at once', [300, 400, YELLOW]);
        await b.run('(api.pause(false),scrollTo(0,0),1)');
        // This is how Turbo puts a page away: before-cache, a clone, new content, and after "back" the clone returns.
        await start(b, `${dark(ENTRY)}${page}`); await load(b); await staged(b, 2); await sleep(500); await expect(b, 'entered', [...at, YELLOW]);
        await b.run(`(document.dispatchEvent(new Event('turbo:before-cache')),window.kept=[...document.body.childNodes].map(n=>n.cloneNode(true)),document.body.innerHTML=${JSON.stringify(dark(ENTRY.replace('#fd0', '#0a5')))},document.dispatchEvent(new Event('turbo:load')),1)`);
        await staged(b); await sleep(500); await expect(b, 'the new page has an entrance of its own', [...at, GREEN]);
        const back = async () => { await b.run("(document.dispatchEvent(new Event('turbo:before-cache')),document.body.replaceChildren(...kept),document.dispatchEvent(new Event('turbo:load')),1)"); await staged(b, 2); await sleep(400); };
        for (const frame of b.film ? await b.film(back) : [await back()].slice(1)) if (!alike((await colors(b, [at], frame))[0], YELLOW) && !alike((await colors(b, [at], frame))[0], GREEN)) fail('after the return the picture disappeared for a moment');
        await expect(b, 'after the return', [...at, YELLOW]);
        if (await b.run("[...document.querySelectorAll('svg')].map(s=>+s.matches('.is-shown')).join('')") !== '10') fail('a further scene entered without being looked at');
        // A Turbo frame replaces only its own content and does not send turbo:load.
        await b.run(`(document.body.innerHTML=${JSON.stringify(dark(FLOAT))},document.dispatchEvent(new Event('turbo:frame-load')),1)`); await staged(b);
        quiet(b);
    },
    async 'a text in the page\'s typeface: whole, by letters and by words the same as in the SVG'(b) {
        const same = async (b, dpr) => {
            await start(b, lettered('')); await b.run('document.fonts.ready.then(()=>1)'); await sleep(200);
            const plain = await b.shot();
            await b.run("(window.wide=[...document.querySelectorAll('text')].map(t=>t.getComputedTextLength()),1)");
            for (const [how, mode] of [['data-move="float" data-by="0"', ''], ['data-move="float" data-by="0" data-each=".1"', ''], ['data-move="float" data-by="0" data-each=".1 words"', ''], ['data-move="float" data-by="0" data-each=".1"', 'canvas']]) {
                await start(b, lettered(how, mode)); const text = await b.run("document.querySelector('svg').textContent");
                await load(b); await staged(b); await seek(b, 0);
                await near(b, plain, await b.shot(), .3, .003, `${how} ${mode} dpr ${dpr} level ${(await b.run("api.stats()")).level}`, 48);
                if (await b.run("document.querySelector('svg').textContent") !== text || await b.run("document.querySelectorAll('svg text [style], svg text[style*=ligatures]').length")) fail('the engine changed the text in the SVG');
                if (b.read && !(await b.read()).includes('Zażółć AVATAR WAT')) fail('a screen reader does not see the whole text');
                quiet(b);
            }
        };
        await same(b, 1);
        const dense = await open(b.kind, { dpr: 2 });
        try { await same(dense, 2); } finally { await dense.close(); }
        // The letters move separately: halfway through the entrance the first stands in place, and the last is not there yet.
        await start(b, lettered('data-move="keys" data-every="10" data-each=".5" data-keys="0 alpha:0 step; 10 step; 100"')); await load(b); await staged(b); await seek(b, 2.6);
        const half = await b.shot(); await seek(b, 9.99);
        if ((await compare(b, half, await b.shot())).far < .004) fail('the letters do not enter in order');
        // What cannot be split moves as a whole.
        for (const whole of ['<path id="arc" d="M50 200Q200 50 350 200" fill="none"/><text ATTR><textPath href="#arc">Label</textPath></text>', '<text x="350" y="150" direction="rtl" ATTR>שלום עולם</text>', '<text x="200" y="40" writing-mode="vertical-rl" ATTR>Żaba 日本</text>']) {
            await start(b, dark(whole.replace('ATTR', 'font-family="sans-serif" fill="#fd0" font-size="40" data-move="float" data-by="0" data-each=".1"'))); const plain = await b.shot();
            await load(b); await staged(b); await seek(b, 0); await near(b, plain, await b.shot(), .35, .006, whole);
            if (b.logs.filter(l => l.includes('cannot be split')).length !== 1) fail(`${whole}: no warning: ${b.logs.join(' | ')}`);
        }
    },
    async 'letters are as heavy as on the page, also where the system smooths them in colour'(b) {
        // Coloured smoothing (LCD) on a transparent bitmap makes letters bolder, by a fifth to a third. We count the ink of every line, because its
        // sum is the same with coloured edges and with grey ones.
        const FLOAT_0 = 'data-move="float" data-by="0"';
        const FOX = 'font-family="sans-serif" font-size="16">The quick brown fox jumps over the lazy dog</text>';
        const line = how => `<text x="10" y="24" ${how} ${FOX}`;
        const file = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="30">${line('')}</svg>`)}`;
        const words = { 'a still text in the background': line(''), 'a whole text': line(FLOAT_0), 'letters': line(`${FLOAT_0} data-each="0"`), 'a still text above what moves': line('') };
        const files = Object.fromEntries([1, 2, 3, 4].map(n => [`line ${n}`, `<image href="${file}" width="400" height="30" ${FLOAT_0}/>`]));
        const paper = '<rect width="400" height="120" fill="#fff"/>';
        const scenes = Object.entries({ 'on a background': ['', paper, words], 'on a background, plain canvas': ['canvas', paper, words], 'without a background': ['', '', words], 'only in an SVG file': ['', paper, files] });
        const names = scenes.flatMap(([scene, [, , lines]]) => Object.keys(lines).map(name => `${scene}, ${name}`));
        const html = scenes.map(([, [mode, back, lines]]) => `<div class="box"><svg data-motion="${mode}" viewBox="0 0 400 120" style="width:400px;height:120px">${back}${Object.values(lines).map((what, i) => `<g transform="translate(0 ${i * 30})">${what}</g>`).join('')}</svg></div>`).join('');
        const both = async (b) => {
            await start(b, html); await sleep(200); const plain = await b.shot();
            await load(b); await staged(b, scenes.length); for (const i of scenes.keys()) await seek(b, 0, i);
            return [plain, await b.shot()];
        };
        const ink = shot => b.run(`(async()=>{const i=new Image();i.src='data:image/png;base64,${shot}';await i.decode();const c=document.createElement('canvas');c.width=400;c.height=480;const g=c.getContext('2d');g.drawImage(i,0,0);return Array.from({length:16},(_,k)=>g.getImageData(0,k*30,400,30).data.reduce((n,v)=>n+255-v,0))})()`);
        const [plain, now] = await Promise.all((await both(b)).map(ink));
        const own = b.kind === 'chrome' ? 0 : -1; // the first line keeps the colours of the system, and here the page has none: it is compared below
        const bad = now.map((v, i) => (i === own || (plain[i] > 1e4 && Math.abs(v / plain[i] - 1) < .05) ? '' : `${names[i]}: ${(100 * v / plain[i]).toFixed(1)} %`)).filter(Boolean);
        if (bad.length) fail(`ink against the page: ${bad.join('; ')}`);
        quiet(b);
        if (b.kind !== 'chrome') return;
        // With colours allowed a still text in an opaque background keeps them: the same as on the page, to the pixel.
        const free = await open(b.kind, { colour: true });
        try {
            const [page, scene] = await both(free);
            const [{ most }] = await free.run(`diff(${JSON.stringify(page)}, ${JSON.stringify(scene)}, 0, [[0, 0, 400, 30]])`);
            if (most) fail(`a still text in the background differs from the page by ${most}`);
        } finally { await free.close(); }
    },
    async 'a page with thinner letters (font-smoothing) and one written from right to left: the text is the same as in the SVG'(b) {
        const FLOAT_0 = 'data-move="float" data-by="0"';
        const lines = [
            `<text x="200" y="30" ${FLOAT_0}>The quick brown fox</text>`, `<text x="200" y="60" text-anchor="end" ${FLOAT_0}>jumps, over (the</text>`, `<text x="200" y="90" text-anchor="middle" ${FLOAT_0}>lazy dog!</text>`,
            '<text x="200" y="120">A still one, too.</text>', `<g direction="ltr" ${FLOAT_0}><text x="200" y="150">In a group</text></g>`, `<text x="200" y="180" ${FLOAT_0}>שלום, world!</text>`,
            `<text x="200" y="210" style="direction:rtl;unicode-bidi:bidi-override" ${FLOAT_0}>Backwards</text>`, `<text x="200" y="240" ${FLOAT_0}>One <tspan style="unicode-bidi:bidi-override;direction:rtl">two</tspan> three</text>`,
        ];
        for (const [what, page] of [['antialiased', '-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale'], ['from right to left', 'direction:rtl']]) for (const mode of ['', 'canvas']) {
            await start(b, `<style>.box{width:400px;${page}}svg{width:400px;height:260px;font:18px sans-serif}</style><div class="box"><svg data-motion="${mode}" viewBox="0 0 400 260"><rect width="400" height="260" fill="#fff"/>${lines.join('')}</svg></div>`);
            const plain = await b.shot();
            await load(b); await staged(b); await seek(b, 0);
            const now = await b.shot();
            const ink = shot => b.run(`(async()=>{const i=new Image();i.src='data:image/png;base64,${shot}';await i.decode();const c=document.createElement('canvas');c.width=400;c.height=260;const g=c.getContext('2d');g.drawImage(i,0,0);return ${JSON.stringify(lines)}.map((_,k)=>g.getImageData(0,k*30+10,400,30).data.reduce((n,v)=>n+255-v,0))})()`);
            const [page_, scene] = [await ink(plain), await ink(now)];
            const bad = scene.map((v, i) => (page_[i] > 1e4 && Math.abs(v / page_[i] - 1) < .05 ? '' : `line ${i}: ${(100 * v / page_[i]).toFixed(1)} %`)).filter(Boolean);
            if (bad.length) fail(`${what} ${mode}: ink against the page: ${bad.join('; ')}`);
            const rows = await b.run(`diff('${plain}','${now}',48,${JSON.stringify(lines.map((_, k) => [0, k * 30 + 10, 400, 30]))})`);
            const off = rows.map(({ mean, far }, i) => (mean < .8 && far < .008 ? '' : `line ${i}: ${mean.toFixed(2)}, ${(100 * far).toFixed(2)} %`)).filter(Boolean);
            if (off.length) fail(`${what} ${mode}: differs from the page: ${off.join('; ')}`);
            quiet(b);
        }
    },
    async 'a typeface from another domain: with permission the same, without it a warning and a readable text'(b) {
        const page = (name, more) => `${more}<div class="box"><svg data-motion viewBox="0 0 400 300" style="width:600px;height:450px"><rect x="-9" y="-9" width="420" height="320" fill="#fff"/><text x="20" y="100" font-family="${name}, monospace" font-weight="900" font-size="44" data-move="float" data-by="0">Żaba na wozie</text></svg></div>`;
        const extent = (shot) => b.run(`(async()=>{const i=new Image();i.src='data:image/png;base64,${shot}';await i.decode();const c=document.createElement('canvas');c.width=600;c.height=450;const g=c.getContext('2d');g.drawImage(i,0,0);const d=g.getImageData(0,0,600,450).data;let [a,z,n]=[1e9,0,0];for(let k=0;k<d.length;k+=4)if(d[k]<99){const x=k/4%600;a=Math.min(a,x);z=Math.max(z,x);n++}return [a,z,n]})()`);
        const inside = FACES('Ob6').replace(/url\(\/([\w-]+)\.woff2\)/g, (_, file) => `url(data:font/woff2;base64,${readFileSync(new URL(`./${file}.woff2`, import.meta.url)).toString('base64')})`);
        const cases = [
            ['a stylesheet pulled in by @import', 'Ob4', '<style>@import url("/faces.css?name=Ob4");</style>', null, true],
            ['a file with another extension', 'Ob5', `<style>${FACES('Ob5').replaceAll('.woff2)', '.bin)')}</style>`, null, true],
            ['a typeface written into the stylesheet', 'Ob6', `<style>${inside}</style>`, null, true],
            ['a stylesheet and a file with permission', 'Ob1', `<link rel="stylesheet" href="${foreign}faces.css?name=Ob1&cors">`, null, true],
            ['a stylesheet without permission', 'Ob2', `<link rel="stylesheet" href="${foreign}faces.css?name=Ob2">`, /the typeface Ob2 is missing from the image.*crossorigin/, false],
            ['a file without permission, and the next one on the list on the page', 'Ob3, Spare', `<style>${FACES('Ob3', foreign.slice(0, -1))}${FACES('Spare')}</style>`, /the typeface Ob3.* is missing from the image/, b.kind !== 'webkit'], // Playwright's WebKit shows such a typeface on the page despite the missing permission,
        ];
        for (const [what, name, more, warning, exact] of cases) {
            await start(b, page(name, more)); await sleep(500);
            await b.run(`document.fonts.load('900 44px ${name}','aŻ').then(()=>1,()=>1)`); await sleep(200);
            const plain = await b.shot();
            await load(b); await staged(b); await seek(b, 0);
            const shot = await b.shot();
            if (exact) await near(b, plain, shot, .35, .004, what);
            const [[a, z, n], [a2, z2, n2]] = [await extent(plain), await extent(shot)];
            if (Math.abs(a - a2) > 6 || Math.abs(z - z2) > 6 || n2 < n * .3) fail(`${what}: the text from ${a2} to ${z2} (${n2} pixels) instead of from ${a} to ${z} (${n})`);
            const told = b.logs.filter(l => l.includes('wingbeat:'));
            if (warning ? told.length !== 1 || !warning.test(told[0]) : told.length) fail(`${what}: ${told.join(' | ') || 'no warning'}`);
        }
    },
    async 'a typeface is downloaded and encoded once, and a scene without a text does nothing with typefaces'(b) {
        const spy = "(()=>{window.read=0;window.asked=0;const R=FileReader.prototype.readAsDataURL;FileReader.prototype.readAsDataURL=function(f){read+=1;return R.call(this,f)};const L=FontFaceSet.prototype.load;FontFaceSet.prototype.load=function(...a){asked+=1;return L.apply(this,a)}})()";
        const text = `<text x="20" y="100" font-family="Once" font-size="40" fill="#fff" data-move="float" data-each=".1">Żaba na wozie</text>`;
        const style = `<style>${FACES('Once', `/${b.kind}-once`)}svg{width:400px!important;height:300px!important}</style>`;
        await start(b, `${style}${dark(FLOAT)}`); await b.run(spy); await load(b); await staged(b); await sleep(200);
        const [read, asked] = await b.run('[read,asked]');
        if (read || asked) fail(`the scene without a text asked for typefaces ${asked} times and read ${read} files`);
        await start(b, `${style}${dark(text).repeat(4)}`); await b.run(spy); await b.run('document.fonts.ready.then(()=>1)'); await sleep(200);
        const from = hits.length;
        await load(b); await staged(b, 4); await b.run('(api.refresh(),1)'); await sleep(700);
        const fetched = hits.slice(from).filter(path => path.startsWith(`/${b.kind}-once/`)).length;
        if (await b.run('read') !== 2 || fetched > 2) fail(`4 scenes and a rebuild: ${await b.run('read')} files encoded, ${fetched} downloaded`);
        quiet(b);
    },
};
// These tests change the browser for good, so each gets its own.
const FALLBACKS = {
    'without a worker': ['window.Worker=class{constructor(){setTimeout(()=>this.onerror&&this.onerror(new Event("error")),30)}postMessage(){}terminate(){}}', async (b) => { if ((await b.run('api.stats()')).worker) fail('still a worker'); }],
    'the worker is forbidden (another domain, CSP)': ["window.Worker=class{constructor(){throw new DOMException('not allowed','SecurityError')}}", async (b) => { if ((await b.run('api.stats()')).worker) fail('still a worker'); }],
    'without WebAssembly': ['delete window.WebAssembly', async (b) => { if (await seek(b, 1)) fail('still the pixel painter'); }],
    'without OffscreenCanvas': ['delete window.OffscreenCanvas', async (b) => { if ((await b.run('api.stats()')).worker) fail('still a worker'); }],
    'without createImageBitmap from an SVG image': ["const make=window.createImageBitmap;window.createImageBitmap=(s,...a)=>s instanceof HTMLImageElement?Promise.reject(new Error('cannot')):make(s,...a)", async (b) => { if (!(await b.run('api.stats()')).worker) fail('without a worker'); }],
};

/** A mock card (in Firefox: the test on a 256 px canvas costs nothing), so every browser starts from full mode. */
const CARD = `{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){return t==='webgl'?{getExtension:()=>null,getParameter:()=>'Card'}:get.call(this,t,...a)};
    const draw=CanvasRenderingContext2D.prototype.drawImage;CanvasRenderingContext2D.prototype.drawImage=function(...a){if(this.canvas.width!==256)draw.apply(this,a)}}`;
/**
 * A long page in full mode. limit(n): the page and the workers get one tick and lose the next n; 1 means 30 frames, as with battery saving (in Safari
 * only the page, a worker has its own clock). limit(n, true): every sixth frame is late as well, and the next one therefore comes too early, as on a
 * busy computer. scroll(ms, jam): scrolling in which the page works jam ms in every frame. A worker that is only starting asks the page about the
 * limit.
 */
const throttled = async (b, dots = 1) => {
    const limit = `(()=>{const raf=self.requestAnimationFrame.bind(self),news=new BroadcastChannel('limit');let [skip,uneven]=[0,false];news.onmessage=e=>{if(e.data)[skip,uneven]=e.data;else if(self.document)news.postMessage([skip,uneven])};if(!self.document)news.postMessage(0);
        self.requestAnimationFrame=f=>{let left=skip;const go=t=>{if(left-->0)raf(go);else f(t+(uneven&&Math.round(t/33.33)%6===0?14:0))};return raf(go)};self.limit=(...to)=>{[skip,uneven]=to;news.postMessage(to)}})();`;
    await b.before(`${limit}${CARD}
        const file=code=>URL.createObjectURL(new Blob([code],{type:'text/javascript'})),W=window.Worker;
        if(${b.kind !== 'webkit'})window.Worker=class extends W{constructor(url,o){super(file('import "'+file(${JSON.stringify(limit)})+'";import "'+url+'"'),o)}};
        window.jam=0;const busy=()=>{for(const end=performance.now()+jam;performance.now()<end;);requestAnimationFrame(busy)};requestAnimationFrame(busy)`);
    await b.view(600, 500, dots);
    await start(b, `${sprites(true)}<div style="height:9000px"></div>`); await load(b); await staged(b); await sleep(3300);
    return {
        level: () => b.run('api.stats()').then(s => s.level),
        floor: () => b.run("sessionStorage.getItem('motion-floor')"),
        scroll: (ms, jam = 0) => b.run(`(async()=>{window.jam=${jam};const end=performance.now()+${ms};while(performance.now()<end){scrollBy(0,scrollY>6000?-6000:9);await new Promise(requestAnimationFrame)}window.jam=0;return 1})()`),
    };
};
// These need a fresh browser too, but each checks something else.
const ALONE = {
    async 'Safari older than 16.4: without the stylesheet constructor and a worker the scene moves, with the page\'s typeface'(b) {
        await b.before("window.CSSStyleSheet=Object.assign(function(){throw new TypeError('Illegal constructor')},{prototype:CSSStyleSheet.prototype});delete Document.prototype.adoptedStyleSheets;delete window.OffscreenCanvas;delete HTMLCanvasElement.prototype.transferControlToOffscreen");
        await start(b, `<style>${FACES('Old')}</style>${dark(`${FLOAT}<text x="20" y="200" font-family="Old" font-size="50" fill="#fff" data-move="float">Żaba fika</text>`)}`);
        await b.run('document.fonts.ready.then(()=>1)'); await sleep(200); const plain = await b.shot();
        await load(b); await staged(b); await seek(b, 0);
        await near(b, plain, await b.shot(), .35, .006, 'scene');
        quiet(b);
    },
    // WebKit does not wait with a read for overdue drawing once a frame has passed since: roughly once in five visits the moving parts were missing.
    async 'without a worker all the moving parts are there from the first frame, also when the kernel takes longer to load'(b) {
        await b.before("window.Worker=undefined;const c=WebAssembly.compile;WebAssembly.compile=async(x)=>{const m=await c.call(WebAssembly,x);await new Promise(r=>requestAnimationFrame(()=>setTimeout(r)));return m}");
        await b.view(1000, 700, 2);
        const spots = Array.from({ length: 150 }, (_, i) => `<circle cx="${40 + i * 97 % 320}" cy="${40 + i * 61 % 220}" r="30" fill="hsl(${i * 7} 80% 50%)" filter="url(#haze)"/>`).join('');
        await start(b, dark(`<filter id="haze"><feGaussianBlur stdDeviation="3"/></filter><g data-move="float">${spots}</g>`)); const plain = await b.shot();
        await load(b); await staged(b);
        if (!await seek(b, 0)) fail('without the pixel painter');
        await near(b, plain, await b.shot(), 3, .002, 'patches'); // empty: 61 and .32; Chrome rounds 150 translucent layers a little differently: 1.8 and 0
        quiet(b);
    },
    async 'the worker asks about the card, and after the import the page already knows the answer'(b) {
        // A substituted worker answers with what stands in the address, or stays silent. The main thread has a mock card and counts how many times it
        // was asked about it.
        await b.before(`window.asks=0;window.sent=[];window.events=[];document.addEventListener('motion:slow',e=>events.push(e.detail));
            const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){return t==='webgl'?(window.asks+=1,{getExtension:()=>null,getParameter:()=>'Card'}):get.call(this,t,...a)};
            const draw=CanvasRenderingContext2D.prototype.drawImage;CanvasRenderingContext2D.prototype.drawImage=function(...a){if(this.canvas.width!==256)draw.apply(this,a)};
            const said={yes:false,no:true,unable:null}[location.search.slice(1).split('&')[0]],W=window.Worker;
            window.Worker=class extends W{postMessage(m,...x){sent.push(m.do);if(m.do!=='cardless')super.postMessage(m,...x);else if(said!==undefined)setTimeout(()=>this.onmessage({data:{ticket:m.ticket,value:said}}),150)}};
            if(decodeURI(location.search)==='?yes&remembers')sessionStorage.setItem('motion-floor','0')`);
        for (const [query, asks, slow] of [['yes', 0, false], ['no', 0, true], ['unable', 1, false], ['silent', 1, false], ['yes&fx=slow', 0, true], ['yes&remembers', 0, true]]) {
            const known = query.includes('&');
            const own = { firefox: 0, webkit: +!known }[b.kind]; // Firefox checks a plain canvas (here a mock, fast one), Safari asks the page itself about the card
            const light = slow && (known || own === undefined);
            await start(b, dark(FLOAT) + dark(FLOAT.replace('"float"', '"mine"')), encodeURI(`?${query}`)); // a motion of its own added right after the import should make it before the building
            const got = await b.run(`import('/motion/motion.js').then(async m=>{window.api=m;m.addMove('mine',()=>t=>({x:9*Math.sin(t)}));const now=[document.documentElement.classList.contains('fx-slow'),events.join(),asks,sent.includes('cardless'),sent.includes('scene')];return [...now,(await m.stats()).level].join(' | ')})`);
            const want = [light, light ? 0 : '', own ?? asks, own === undefined && !known, false, light ? 0 : -1].join(' | ');
            if (got !== want) fail(`${query}: class, events, questions to the page, question to the worker, scene before the answer, level: ${got}, but should be ${want}`);
            await staged(b, 2);
            if (await pace(b) < 5) fail(`${query}: the scene does not move`);
            quiet(b);
        }
    },
    async 'a ready answer about the card is known at once to every module that imports the engine, not only the first'(b) {
        const module = `<script type="module">import * as api from '/motion/motion.js';window.api=api;(window.seen??=[]).push(document.documentElement.matches('.fx-slow'))</script>`;
        pages.set('/modules', `<!doctype html><meta charset="utf-8"><script type="importmap">{"imports":{"/motion/motion.css":"data:application/javascript,"}}</script><link rel="stylesheet" href="/motion/motion.css">${module.repeat(3)}<body>${dark(FLOAT)}`);
        for (const query of ['?fx=slow', '']) { // the second time the answer is remembered
            await b.go(`${root}modules${query}`); await staged(b);
            const seen = await b.run('seen.join()');
            if (seen !== 'true,true,true') fail(`${query || 'motion-floor'}: the modules see fx-slow: ${seen}`);
            await b.run("(sessionStorage.setItem('motion-floor','0'),1)");
        }
        quiet(b);
    },
    async 'without JS a picture with an entrance shows at once'(b) {
        if (!b.scripts) return 'we cannot switch scripts off in this browser';
        pages.set('/no-js', `<!doctype html><link rel="stylesheet" href="/motion/motion.css"><style>body{margin:0}</style>${dark(ENTRY)}`);
        await b.scripts(false); await b.go(`${root}no-js`); await sleep(300);
        const shot = await b.shot();
        await b.scripts(true); await b.go(root); await sleep(200);
        const [entry, back] = await colors(b, [[300, 150], [20, 20]], shot);
        if (!alike(entry, YELLOW) || !alike(back, NIGHT)) fail(`${entry} shows on a background of ${back}`);
    },
    async 'without a worker a line draws itself too, and a mesh is the background'(b) {
        await b.before("window.Worker=class{constructor(){throw new DOMException('not allowed','SecurityError')}}");
        const line = '<path data-move="keys" data-every="10" data-keys="0 linear; 100" data-draw d="M20 60H380" stroke="#fd0" stroke-width="20"/>';
        await start(b, dark('').replace(/<rect.*?>/, `<rect data-move="mesh" data-colors="#00e #008" width="400" height="300"/>${line}`) + dark(line)); await load(b); await staged(b, 2);
        for (const i of [0, 1]) if (!await seek(b, 5, i)) fail(`scene ${i} without the pixel painter`);
        await expect(b, 'halfway', [270, 90, YELLOW], [270, 540, YELLOW], [340, 540, NIGHT]);
        const [r, g, blue] = (await colors(b, [[340, 90]]))[0];
        if (r + g > 40 || blue < 120) fail(`behind the line the colour ${[r, g, blue]} instead of the mesh`);
        quiet(b);
    },
    async 'extras are downloaded only by a page whose pictures use them, and without an extra the plain SVG stays'(b) {
        const line = '<path data-move="keys" data-every="10" data-keys="0 linear; 100" data-draw d="M20 60H380" stroke="#fd0" stroke-width="20"/>';
        const all = dark(FLOAT) + dark(EFFECTS.aurora) + dark(line) + dark(line).replace('data-motion', 'data-motion="canvas"');
        for (const where of ['worker', 'page']) {
            if (where === 'page') await b.before('window.Worker=undefined');
            const name = `${b.kind}-extras-${where}`;
            let from = hits.length;
            const asked = async () => { await sleep(300); const fresh = hits.slice(from); from = hits.length; return fresh.filter(path => path.startsWith(`/${name}/`)).map(path => path.match(/(\w+)-stamp/)?.[1] || path); };
            const go = async (html, count) => { b.logs.length = 0; await b.go(stamped(name, html)); await staged(b, count); };
            await go(dark(FLOAT) + dark(ENTRY), 2);
            const few = await asked();
            if (!few.includes('pixels') || few.some(file => !['motion', 'painter', 'pixels'].includes(file))) fail(`${where}: the page without extras downloaded ${few}`);
            await go(all, 4); quiet(b);
            const more = await asked();
            if (!['fields', 'effects', 'draw'].every(file => more.includes(file)) || more.some(file => !['motion', 'painter', 'pixels', 'fields', 'effects', 'draw'].includes(file))) fail(`${where}: the page with extras downloaded ${more}`);
            for (const i of [0, 1, 2, 3]) if (await seek(b, 5, i) !== i < 3) fail(`${where}: scene ${i} has the wrong painter`);
            await expect(b, `${where}: the line halfway`, [60, 330, YELLOW], [140, 330, NIGHT], [60, 480, YELLOW], [140, 480, NIGHT]);
            await go(dark(EFFECTS.swarm + EFFECTS.water) + dark(EFFECTS.fluid + EFFECTS.globe + EFFECTS.relief + EFFECTS.snowflake), 2);
            quiet(b);
            const mixed = await asked();
            if (!['swarm', 'water', 'fluid', 'globe', 'relief', 'snowflake'].every(file => mixed.includes(file)) || mixed.includes('effects') || mixed.includes('draw')) fail(`${where}: two scenes downloaded ${mixed}`);
            for (const file of ['effects', 'draw']) broken.add(`/${name}/motion/${file}-stamp.js`);
            await go(all, 1); await sleep(400);
            const looks = await b.run("[...document.querySelectorAll('svg[data-motion]')].map(s=>s.classList.contains('is-waiting')?'waiting':s.classList.contains('is-motion')).join()");
            if (looks !== 'true,false,false,false') fail(`${where}: after a failed download the scenes started ${looks}`);
            if (!await seek(b, 0) || await pace(b)) fail(`${where}: the neighbouring scene lost the pixel painter`);
            await b.run('(api.seek(document.querySelector("svg"),false),1)');
            if (await pace(b) < 3) fail(`${where}: the neighbouring scene stands still`);
            if (b.logs.filter(l => l.startsWith('wingbeat:')).length !== 3) fail(`${where}: warnings: ${b.logs.join(' | ')}`);
            mend(name);
            const shapes = dark(FLOAT) + dark('<circle id="dot" r="0"/><path data-move="keys" data-every="10" data-keys="0; 100 shape:#dot" d="M20 60H380V90z" fill="#fd0"/>');
            await asked(); await go(shapes, 2); quiet(b);
            const both = await asked();
            if (!both.includes('shape') || !both.includes('morph') || both.includes('draw')) fail(`${where}: a page with shapes downloaded ${both}`);
            for (const file of ['shape', 'morph']) {
                broken.add(`/${name}/motion/${file}-stamp.js`);
                await go(shapes, 1); await sleep(400);
                const state = await b.run("[...document.querySelectorAll('svg[data-motion]')].map(s=>s.classList.contains('is-waiting')?'waiting':s.classList.contains('is-motion')).join()");
                if (state !== 'true,false' || b.logs.filter(l => l.startsWith('wingbeat:')).length !== 1) fail(`${where}: without ${file}.js the scenes started ${state}, warnings: ${b.logs.join(' | ')}`);
                mend(name);
                // The server is well again: one refresh() is enough.
                await b.run('(api.refresh(),1)'); await staged(b, 2);
            }
            // When the bad answer comes, the page has already given the element another motion. The scene does not need the file any more.
            const file = `/${name}/motion/shape-stamp.js`;
            broken.add(file); slow.add(file);
            await b.go(stamped(name, shapes)); await asked();
            await b.run("(()=>{const p=document.querySelector('path[data-move]');p.dataset.keys='0; 100 x:20';api.refresh();return 1})()"); await staged(b, 2); await sleep(1500);
            mend(name);
            await staged(b, 2);
        }
    },
    async 'the canvas of a distant scene sleeps, and a jump to it does not show an empty space'(b) {
        const lines = `<g data-move="float" data-by="1"><rect y="100" width="400" height="100" fill="#fd0"/><path d="${Array.from({ length: 12 }, (_, i) => `M${20 + i * 8} 20v60`).join('')}" stroke="#fff" stroke-width="4"/><path d="M0 299H400"/></g>`;
        for (const where of ['worker', 'page']) {
            if (where === 'page') await b.before("window.Worker=class{constructor(){setTimeout(()=>this.onerror(new Event('error')),30)}postMessage(){}terminate(){}}");
            await start(b, `<div style="height:3000px;background:#00e"></div>${dark(lines)}`); await load(b);
            await b.run('(scrollTo(0,1e6),1)');
            const top = await b.run("document.querySelector('.box').getBoundingClientRect().top");
            await staged(b); await seek(b, 0);
            const sharp = await b.shot();
            await seek(b, false);
            // As long as someone scrolls, the canvas stays whole: a change of size loses a frame. It falls asleep only when the page has stood still
            // for a while (STILL in motion.js: 2 s). On a busy computer two of these scrolls may lie further apart than that, and then it is right
            // to sleep. So the page measures the longest gap, and only a short one says anything; after a long one we scroll again.
            const wide = () => b.run("document.querySelector('canvas').width");
            const full = await wide();
            await b.run("(window.gap=0,window.last=performance.now(),window.rest=()=>{const now=performance.now();gap=Math.max(gap,now-last);last=now;return gap},addEventListener('scroll',rest),1)");
            for (let tries = 0; tries < 5; tries += 1) {
                for (let i = 0; i < 14; i += 1) { await b.run(`(scrollTo(0,${i % 2 * 40}),1)`); await sleep(200); }
                const [width, gap] = await b.run("[document.querySelector('canvas').width,rest()]");
                if (width === full) break;
                if (gap < 1900) fail(`${where}: the canvas fell asleep while scrolling, with at most ${Math.round(gap)} ms between two scrolls`);
                await b.run('(scrollTo(0,1e6),1)'); for (let i = 0; i < 60 && await wide() !== full; i += 1) await sleep(50);
                await b.run('(gap=0,last=performance.now(),1)');
            }
            await b.run('(scrollTo(0,0),1)'); await sleep(2600);
            const plain = where === 'page' && b.kind !== 'chrome-gpu';
            if (plain) for (let i = 0; i < 50 && await wide() === full; i += 1) await sleep(100);
            const width = await wide();
            if (plain && width !== 38) fail(`the canvas of a distant scene is ${width} wide`); // with a card a canvas gets ready bitmaps, and its own size means nothing
            // held: what is on the canvas in every frame of the page after the jump. A screenshot of Firefox that begins at the very moment of the jump
            // lacks the canvases painted by workers, and the page finds the thumbnail there: so for that one picture the page is right.
            const jump = () => b.run(`(()=>{const c=document.querySelector('canvas'),g=new OffscreenCanvas(1,1).getContext('2d',{willReadFrequently:true});window.held=[];
                const look=()=>{g.clearRect(0,0,1,1);g.drawImage(c,c.width/2,c.height/2,1,1,0,0,1,1);held.push([...g.getImageData(0,0,1,1).data].slice(0,3));requestAnimationFrame(look)};
                scrollTo(0,1e6);requestAnimationFrame(look);return new Promise(r=>{setTimeout(r,600)})})()`);
            let [blurred, torn] = [0, b.kind === 'firefox' && where === 'worker'];
            for (const frame of b.film ? await b.film(jump) : [await jump()].slice(1)) {
                const [block, line, gap] = await colors(b, [[300, top + 225], [78, top + 75], [84, top + 75]], frame);
                if (alike(block, BLUE)) continue; // still before the jump
                if (!alike(block, YELLOW) && !torn) fail(`${where}: in place of the scene there is ${block}`);
                if (line[0] - gap[0] < 150) blurred += 1;
                torn = false;
            }
            const held = await b.run('held'), empty = held.filter(c => !alike(c, YELLOW));
            if (held.length < 3 || empty.length) fail(`${where}: in ${empty.length} of ${held.length} frames after the jump the canvas holds ${empty[0]}`);
            if (blurred > 2) fail(`${where}: the thumbnail shows for ${blurred} frames`);
            await seek(b, 0);
            await near(b, sharp, await b.shot(), 0, 0, `${where}: after the return`);
            quiet(b);
        }
    },
    async 'little memory: there are fewer finished scenes, but the one on screen is always there'(b) {
        await b.before("Object.defineProperty(Navigator.prototype,'deviceMemory',{configurable:true,get:()=>4})");
        await b.view(1000, 700, 2);
        await start(b, dark(EFFECTS.wave).replace('viewBox', 'preserveAspectRatio="xMidYMid slice" viewBox').replace('width:600px;height:450px', 'width:1000px;height:1600px').repeat(8));
        await load(b); await staged(b); await sleep(1500);
        for (const y of [0, 4800, 1e6, 0]) {
            await b.run(`(scrollTo(0,${y}),1)`);
            const seen = () => b.run("(()=>{const all=[...document.querySelectorAll('svg[data-motion]')];return [all.filter(s=>s.classList.contains('is-motion')).length,all.filter(s=>{const r=s.getBoundingClientRect();return r.top<690&&r.bottom>10}).every(s=>s.classList.contains('is-motion'))]})()");
            for (let i = 0; i < 40 && !(await seen())[1]; i += 1) await sleep(50);
            await sleep(400);
            const [ready, visible] = await seen();
            if (!visible || ready > 3) fail(`at ${y}: ready ${ready}, on screen ${visible ? 'present' : 'none'}`); // without this threshold it would be 6 or 7
        }
        quiet(b);
    },
    async 'overloaded hardware steps down from double density, and the image stays'(b) {
        await b.before('const W=window.Worker;window.Worker=class extends W{constructor(...a){super(...a);window.painter=this}}');
        await b.view(1000, 700, 2);
        const width = () => b.run("document.querySelector('canvas').width");
        for (const back of [true, false]) {
            await start(b, sprites(back)); await load(b); await staged(b);
            await seek(b, 0);
            const [full, sharp] = [await width(), await b.shot()];
            await b.run('(painter.onmessage({data:{level:0}}),painter.onmessage({data:{level:1}}),1)');
            for (let i = 0; i < 40 && await width() === full; i += 1) await sleep(50);
            await sleep(200); await seek(b, 0);
            if (Math.abs(await width() * 2 / full - 1) > .01) fail(`background=${back}: the canvas has ${await width()} instead of ${full / 2}`);
            await near(b, sharp, await b.shot(), 1.5, .02, `background=${back}: the image after the change of density`, 60);
            quiet(b);
        }
        // The density of an ordinary screen does not drop, so a scene built while out of breath also has denser bitmaps of whatever rotates: nobody
        // will rebuild it later.
        await b.view(600, 450, 1);
        const heavy = () => b.run("api.stats(document.querySelector('svg')).then(rows=>rows.find(r=>r.move==='sway').megabytes)");
        await start(b, dark('<rect x="100" y="80" width="150" height="150" fill="#fd0" data-move="sway"/>')); await load(b); await staged(b);
        const calm = await heavy();
        await b.run('(painter.onmessage({data:{level:2}}),api.refresh(),1)'); await sleep(900);
        if (await heavy() !== calm) fail(`a scene built at level ${(await b.run('api.stats()')).level} has ${await heavy()} MB instead of ${calm}`);
    },
    async 'an enlarged page on a dense screen is sharp, and a phone and the lighter mode paint as before'(b) {
        await b.before(`${CARD}const W=window.Worker;window.Worker=class extends W{constructor(...a){super(...a);window.painter=this}}`);
        const dots = () => b.run("(c=>c.width/c.getBoundingClientRect().width)(document.querySelector('canvas'))");
        const check = async (what, want) => { const got = await dots(); if (Math.abs(got - want) > .01) fail(`${what}: the canvas has density ${got.toFixed(2)} instead of ${want}`); };
        for (const [dpr, want, light] of [[2.2, 2.2, 2], [2.5, 2.5, 2], [2.625, 2, 2], [3, 2, 2], [1.5, 1.5, 1.5]]) {
            await b.view(700, 500, dpr);
            await start(b, sprites(true)); const plain = await b.shot();
            await load(b); await staged(b); await seek(b, 0);
            await check(`screen ${dpr}`, want);
            if (dpr === want) await near(b, plain, await b.shot(), .35, .006, `screen ${dpr}`);
            for (const [level, to] of [[-1, light], [0, light], [1, 1]]) { // -1: the painter cannot keep up and gives up only the extra density, but the glass of the page stays
                await b.run(`(painter.onmessage({data:{level:${level}}}),1)`);
                if (await b.run("document.documentElement.matches('.fx-slow')") !== level >= 0) fail(`screen ${dpr}: the report ${level} changed the mode of the page`);
                for (let i = 0; i < 40 && Math.abs(await dots() - to) > .01; i += 1) await sleep(50);
                await check(`screen ${dpr}, level ${level}`, to);
            }
            quiet(b);
        }
        // An ordinary screen does not change its density, so entering light mode has to add the ground to a scene without a background by itself.
        await b.view(700, 500, 1);
        await start(b, sprites(false)); await load(b);
        await b.run("(api.ground(document.querySelector('svg'),(c,{width,height})=>{c.fillStyle='#8af';c.fillRect(0,0,width,height)}),1)"); await staged(b);
        if (await seek(b, 0)) fail('a ground already in full mode');
        await b.run('(painter.onmessage({data:{level:0}}),1)');
        for (let i = 0; i < 40 && !await seek(b, 0); i += 1) await sleep(50);
        if (!await seek(b, 0)) fail('in light mode still without a ground');
        quiet(b);
    },
    async 'a small picture is as sharp as the text around it: density 3 on a phone, and with a text of its own never below 2'(b) {
        await b.before(`${CARD}const W=window.Worker;window.Worker=class extends W{constructor(...a){super(...a);window.painter=this}}`);
        const svg = (size, inner) => `<svg data-motion viewBox="0 0 24 24" style="position:absolute;left:${size > 99 ? 200 : size}px;top:${inner.includes('text') ? 260 : 0}px;width:${size}px;height:${size}px">${inner}</svg>`;
        const tick = `<path d="M4 13l5 5L20 6" fill="none" stroke="#123" stroke-width="2" ${SWAY.replace('10', '0')}/>`, word = `<text x="3" y="17" font-size="14" font-family="sans-serif" ${SWAY.replace('10', '0')}>42</text>`;
        const all = [svg(24, tick), svg(24, word), svg(220, word), svg(230, tick)]; // a square of 223 px is the largest small one
        const page = `<div class="box" style="height:500px">${all.join('')}</div>`;
        const dots = () => b.run("[...document.querySelectorAll('svg')].map(s=>{const c=s.nextElementSibling;return Math.floor(10*c.width/c.getBoundingClientRect().width+.1)/10}).join(' ')");
        const check = async (what, want) => { let got; for (let i = 0; i < 40; i += 1) { got = await dots(); if (got === want) return; await sleep(50); } fail(`${what}: densities ${got} instead of ${want}`); };
        const report = level => b.run(`(painter.onmessage({data:{level:${level}}}),1)`);
        for (const [dpr, want, calm, low] of [[3, '3 3 3 2', '2 2 2 2', '1 2 2 1'], [2.625, '2.6 2.6 2.6 2', '2 2 2 2', '1 2 2 1'], [2, '2 2 2 2', '2 2 2 2', '1 2 2 1'], [1.5, '1.5 1.5 1.5 1.5', '1.5 1.5 1.5 1.5', '1 1.5 1.5 1']]) {
            await b.view(700, 520, dpr);
            await start(b, page); const plain = await b.shot();
            await load(b); await staged(b, 4); for (const i of all.keys()) await seek(b, 0, i);
            await check(`screen ${dpr}`, want);
            // What stands at rest as a plain SVG and wakes up as a scene must not change its look. A browser that only imitates a fractional screen
            // stretches the canvas by a part of a pixel; on a real one the pictures are equal there too.
            const spots = JSON.stringify([[24, 0, 24, 24], [24, 260, 24, 24], [200, 260, 220, 220]].map(r => r.map(v => Math.ceil(v * dpr)))); // the last one is only cut a little smaller
            const now = await b.run(`diff('${plain}','${await b.shot()}',24,${spots})`);
            // Letters: on Linux, with other fonts, the browser draws them a little differently in a picture than on the page (1.8 of 255 levels).
            if (Number.isInteger(dpr)) now.forEach(({ mean, far }, i) => { if (mean > (i ? 2 : 1.6) || far > .025) fail(`screen ${dpr}: picture ${i} looks different after it woke up: ${mean.toFixed(2)}, ${(100 * far).toFixed(2)} %`); });
            for (const mode of ['full', 'light']) { // both give up only the extra density first
                await b.run(`(sessionStorage.${mode === 'full' ? "removeItem('motion-floor')" : "setItem('motion-floor','0')"},1)`);
                await start(b, page); await load(b); await staged(b, 4);
                if (await b.run("document.documentElement.matches('.fx-slow')") !== (mode === 'light')) fail(`not in ${mode} mode`);
                await check(`screen ${dpr}, ${mode} mode`, want);
                await report(mode === 'light' ? 0 : -1); await check(`screen ${dpr}, ${mode} mode, the painter cannot keep up`, calm);
                await report(1); await check(`screen ${dpr}, level 1`, low);
            }
            await b.run("(sessionStorage.removeItem('motion-floor'),1)");
            quiet(b);
        }
    },
    async 'after being out of breath for a moment full quality returns, and after a failed attempt the next one comes twice as late'(b) {
        await b.before('const W=window.Worker;window.Worker=class extends W{constructor(...a){super(...a);window.painter=this}}');
        await b.view(600, 500, 2);
        await start(b, sprites(true, '', 'width:300px;height:225px')); await load(b); await staged(b); await sleep(300);
        const low = await b.run('api.stats()').then(s => s.level); // a browser without a card starts from level 0
        const width = await b.run("document.querySelector('canvas').width");
        await b.run("(window.steps=[],document.addEventListener('motion:slow',e=>steps.push([e.detail,performance.now()])),painter.onmessage({data:{level:2}}),1)");
        for (let i = 0; i < 260 && (await b.run('api.stats()')).level !== low; i += 1) await sleep(100);
        const steps = await b.run('steps');
        if (steps.map(s => s[0]).join() !== `2,1,${low}`) fail(`levels: ${JSON.stringify(steps)}`);
        const wait = steps[1][1] - steps[0][1];
        if (steps[2][1] - steps[1][1] > 1.6 * wait) fail(`a successful attempt made the wait longer: ${JSON.stringify(steps)}`);
        await sleep(500);
        if (await b.run("document.querySelector('canvas').width") !== width) fail('the density did not return');
        const n = await b.run('(async()=>{const a=(await api.stats()).drawn;await new Promise(r=>setTimeout(r,1000));return (await api.stats()).drawn-a})()');
        if (n < 40) fail(`after the return only ${n} frames/s`);
        await b.run('(()=>{const now=performance.now.bind(performance);performance.now=()=>now()+2e4;painter.onmessage({data:{level:2}});return 1})()'); // 20 s after the attempt it is bad again, so the attempt failed
        for (let i = 0; i < 260 && (await b.run('steps.length')) < 5; i += 1) await sleep(100);
        const again = await b.run('steps');
        if (!again[4] || again[4][1] - again[3][1] < 1.7 * wait) fail(`too soon after a failed attempt: ${JSON.stringify(again)}`);
        quiet(b);
    },
    async 'full quality returns only when the page stops moving'(b) {
        await b.before('const W=window.Worker;window.Worker=class extends W{constructor(...a){super(...a);window.painter=this}};const later=setTimeout;window.setTimeout=(f,ms,...a)=>later(f,ms===6000?500:ms,...a)');
        await b.view(600, 500, 2);
        const long = `${sprites(true, '', 'width:300px;height:225px')}<div style="height:3000px"></div>`;
        const level = async () => (await b.run('api.stats()')).level;
        for (const [what, html] of [['page', long], ['holder', `<div id="holder" style="height:500px;overflow:auto">${long}</div>`]]) {
            await start(b, html); await load(b); await staged(b); await sleep(300);
            const low = await level();
            await b.run(`(window.roll=setInterval(()=>(window.holder||window).scrollBy(0,1),50),painter.onmessage({data:{level:1}}),1)`);
            await sleep(2500);
            if (await level() !== 1) fail(`${what}: while scrolling level ${await level()}`);
            await b.run('(clearInterval(roll),1)');
            for (let i = 0; i < 40 && await level() !== low; i += 1) await sleep(100);
            if (await level() !== low) fail(`${what}: after scrolling level ${await level()} instead of ${low}`);
        }
        quiet(b);
    },
    async 'as long as scenes are being built nothing stops'(b) {
        await b.before("const W=window.Worker;window.Worker=class extends W{constructor(...a){super(...a);window.painter=this}postMessage(m,...x){super.postMessage(m,...x);if(m.do==='scene'&&!window.seen){window.seen=1;for(const level of [4,5])this.onmessage({data:{level}})}}}");
        await start(b, dark(FLOAT).repeat(3)); await load(b); await staged(b, 3);
        const level = async () => (await b.run('api.stats()')).level;
        if (await level() !== 4) fail(`while building level ${await level()}`);
        await b.run('(painter.onmessage({data:{level:5}}),1)');
        if (await level() !== 5) fail(`after building level ${await level()}`);
        quiet(b);
    },
    async 'when scrolling itself stutters, the page goes to light mode and remembers it'(b) {
        await b.before(`${CARD}
            window.jam=0;const busy=()=>{for(const end=performance.now()+jam;performance.now()<end;);requestAnimationFrame(busy)};requestAnimationFrame(busy)`);
        await b.view(600, 500, 1);
        await start(b, `${sprites(true)}<div style="height:9000px"></div>`); await load(b); await staged(b); await sleep(2900);
        const level = () => b.run('api.stats()').then(s => s.level);
        const scroll = (ms, jam) => b.run(`(async()=>{window.jam=${jam};const end=performance.now()+${ms};while(performance.now()<end){scrollBy(0,scrollY>6000?-6000:9);await new Promise(requestAnimationFrame)}window.jam=0;return 1})()`);
        await scroll(1500, 0);
        if (await level() !== -1) fail('smooth scrolling switched light mode on');
        await scroll(1600, 55);
        if (await level() < 0) fail('stutter did not change the mode');
        if (await b.run("sessionStorage.getItem('motion-floor')")) fail('remembered already after the first time');
        for (let i = 0; i < 160 && await level() >= 0; i += 1) await sleep(100);
        if (await level() !== -1) fail('after a quiet while full mode did not return');
        await scroll(1600, 55);
        if (await level() < 0) fail('the second stutter did not change the mode');
        if (await b.run("sessionStorage.getItem('motion-floor')") !== '0') fail('not remembered');
        quiet(b);
    },
    async 'Firefox with a card that cannot keep up with compositing the page enters light mode before any scrolling, but not with a limit of 30 frames'(b) {
        if (b.kind !== 'firefox') return 'concerns only Firefox';
        for (const [what, calm, stall] of [['overload', 0], ['limit', 31], ['a single long stop, e.g. the page in the background', 0, true]]) {
            await start(b, sprites(false));
            // A frame of the page takes two ticks: always (a limit), or only when the painters paint (overload). A clock that stands still when the
            // engine asks about the card pretends to be one.
            await b.run(`(()=>{let work=${stall ? 0 : 31};const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...x){if(m.do==='hush')work=m.on?${calm}:31;post.call(this,m,...x)};
                const busy=()=>{for(const end=Date.now()+work;Date.now()<end;);requestAnimationFrame(busy)};requestAnimationFrame(busy);
                window.levels=[];document.addEventListener('motion:slow',e=>levels.push(e.detail));performance.now=()=>0})()`);
            await load(b); if (stall) await b.run('(setTimeout(()=>{for(const end=Date.now()+700;Date.now()<end;);},2600),1)'); await b.run('(delete performance.now,1)'); await staged(b); await sleep(5000);
            const levels = await b.run('levels');
            if (calm || stall ? levels.length : levels[0] !== 0) fail(`${what}: levels ${levels}`);
        }
        quiet(b);
    },
    async 'from the heaviest levels the page returns one step at a time, and when frames are missing it stays where it was'(b) {
        // The six seconds of waiting and their doubling take fifteen times less here, and window.slow gives the page 10 frames per second.
        await b.before(`const W=window.Worker;window.Worker=class extends W{constructor(...a){super(...a);window.painter=this}};const later=setTimeout;window.setTimeout=(f,ms,...a)=>later(f,ms&&ms%6000===0?ms/15:ms,...a);
            const raf=requestAnimationFrame;window.requestAnimationFrame=f=>raf(t=>window.slow?later(()=>f(performance.now()),100):f(t))`);
        await b.view(600, 500, 2);
        await start(b, sprites(true, '', 'width:300px;height:225px')); await load(b); await staged(b); await sleep(300);
        const low = (await b.run('api.stats()')).level;
        const width = await b.run("document.querySelector('canvas').width");
        await b.run("(window.steps=[],document.addEventListener('motion:slow',e=>steps.push(e.detail+(document.documentElement.matches('.fx-still')?' still':''))),painter.onmessage({data:{level:5}}),1)");
        await sleep(100);
        const drawn = await b.run('(async()=>{const a=(await api.stats()).drawn;await new Promise(r=>setTimeout(r,250));return (await api.stats()).drawn-a})()');
        if (drawn) fail(`at level 5 the painter drew ${drawn} frames`);
        const back = async (what, to) => { for (let i = 0; i < 150 && (await b.run('api.stats()')).level !== to; i += 1) await sleep(100); const steps = await b.run('steps.splice(0)'); if (steps.join() !== what) fail(`levels ${steps} instead of ${what}`); };
        await back(`5 still,4,3,2,1,${low}`, low);
        for (let i = 0; i < 40 && await b.run("document.querySelector('canvas').width") !== width; i += 1) await sleep(50);
        if (await b.run("document.querySelector('canvas').width") !== width || !await pace(b)) fail('after the return there is no full quality or no motion');
        await b.run('(window.slow=true,painter.onmessage({data:{level:3}}),1)');
        await sleep(3500);
        const held = await b.run('steps.slice()');
        if (held.join() !== '3') fail(`at 10 frames per second levels ${held}`);
        await b.run('(window.slow=false,1)');
        await back('3,2,1,0', 0); // out of breath for the second time in a row: it does not try full mode any more
        quiet(b);
    },
    async 'with a known limit of 30 frames the page also returns from a lower level, and a new painter knows the limit at once'(b) {
        // Light mode, because only there does the painter take every rare frame for weakness, unless it knows about a limit.
        await b.before(`sessionStorage.setItem('motion-floor','0');const later=setTimeout;window.setTimeout=(f,ms,...a)=>later(f,ms===6000?500:ms,...a);window.caps=[];{const W=window.Worker;window.Worker=class extends W{constructor(...a){super(...a);window.painter=this}}}
            const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...a){if(m.do==='cap')caps.push(m.to);return post.call(this,m,...a)}`);
        const { level } = await throttled(b);
        await b.run('(limit(1),1)');
        if (b.kind === 'webkit') await b.run('(painter.onmessage({data:{doubt:true}}),1)'); // here a worker has its own clock and would not ask by itself
        for (let i = 0; i < 80 && !await b.run('caps.at(-1)||0'); i += 1) await sleep(100);
        if (await level() !== 0 || !await b.run('caps.at(-1)||0')) fail(`the limit was not recognised, level ${await level()}`);
        await b.run("(window.steps=[],document.addEventListener('motion:slow',e=>steps.push(e.detail)),painter.onmessage({data:{level:3}}),1)");
        for (let i = 0; i < 80 && await level(); i += 1) await sleep(100);
        if (await b.run('steps.join()') !== '3,2,0') fail(`the return through levels ${await b.run('steps.join()')}`);
        await b.run(`(steps.length=0,document.body.insertAdjacentHTML('afterbegin',${JSON.stringify(sprites(true))}),api.scan(),1)`); await staged(b, 2);
        await sleep(5500);
        if (await b.run('steps.length')) fail(`a new scene changed the level to ${await b.run('steps.join()')}`);
        quiet(b);
    },
    async 'a limit of 30 frames does not change the level, and a real overload after it still does'(b) {
        const { level, floor, scroll } = await throttled(b);
        await b.run('(limit(1),1)');
        await sleep(2000);
        for (const time of ['the first', 'the second']) {
            await scroll(1600);
            if (time === 'the second' && await level() !== -1) fail(`the limit is already known, yet scrolling changed the level to ${await level()}`);
            await sleep(2500);
            if (await level() !== -1) fail(`after ${time} scrolling with a limit level ${await level()}`);
        }
        if (await floor()) fail('the limit was remembered as weak hardware');
        await b.run('(limit(0),1)');
        await scroll(1000);
        await scroll(1600, 30);
        if (await level() < 0) fail('after the end of the limit an overload did not change the level');
        quiet(b);
    },
    async 'a limit also shows on a busy computer, when frames are sometimes late, and the density of 2.5 returns together with the level'(b) {
        await b.before('window.crew=[];{const W=window.Worker;window.Worker=class extends W{constructor(...a){super(...a);crew.push(this)}}}');
        const { level, floor, scroll } = await throttled(b, 2.5);
        const width = () => b.run("document.querySelector('canvas').width");
        const full = await width();
        await b.run('(limit(1,true),1)');
        await scroll(1600);
        await b.run('(crew[0].onmessage({data:{level:1}}),1)'); // before the page recognises the limit, the painter has time to step down even lower
        await sleep(2500);
        if (await level() !== -1 || await floor()) fail(`level ${await level()}, motion-floor ${await floor()}`);
        for (let i = 0; i < 40 && await width() !== full; i += 1) await sleep(50);
        if (await width() !== full) fail(`the canvas has ${await width()} px instead of ${full}`);
        quiet(b);
    },
    async 'a limit right after a real loss of breath and switched on again: full mode returns, and the losses are counted'(b) {
        await b.before('const later=setTimeout;window.setTimeout=(f,ms,...a)=>later(f,ms===6000?500:ms,...a)'); // after being out of breath it tries to return after just half a second
        const { level, floor, scroll } = await throttled(b);
        await scroll(1600, 55);
        if (await level() < 0) fail('an overload did not change the level');
        for (let i = 0; i < 80 && await level() >= 0; i += 1) await sleep(50);
        for (const time of ['first', 'second']) {
            await b.run('(limit(1),1)');
            await scroll(1600); await sleep(2500);
            if (await level() !== -1 || await floor()) fail(`${time} limit: level ${await level()}, motion-floor ${await floor()}`);
            await b.run('(limit(0),1)');
            await scroll(1000);
        }
        await scroll(1600, 55);
        if (await level() < 0 || await floor() !== '0') fail(`the second real loss of breath: level ${await level()}, motion-floor ${await floor()}`);
        quiet(b);
    },
    async 'a known limit: 20 frames per second is already an overload, and the page asks again after 2 minutes at most'(b) {
        // Long pauses between questions take a moment here, and their real length stays in waits.
        await b.before(`window.waits=[];const later=setTimeout;window.setTimeout=(f,ms,...a)=>later(f,ms>=60000?(waits.push(ms),1500):ms,...a);
            window.caps=[];const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...a){if(m.do==='cap')caps.push(m.to);return post.call(this,m,...a)}`);
        const { level, scroll } = await throttled(b);
        await b.run('(limit(1),1)');
        await scroll(1600);
        for (let i = 0; i < 200 && (await b.run('waits.length')) < 4; i += 1) await sleep(100);
        const waits = await b.run('waits');
        if (waits.length < 4 || Math.max(...waits) > 120000) fail(`pauses between the questions: ${waits}`);
        await b.run('(limit(2),1)'); await scroll(1600);
        if (await level() < 0) fail('50 ms per frame with a limit of 33 ms did not change the level');
        await b.run('(limit(0),1)');
        for (let i = 0; i < 80 && await b.run('caps.at(-1)'); i += 1) await sleep(100);
        if (await b.run('caps.at(-1)') !== 0) fail('nobody scrolls and the end of the limit goes unnoticed');
        quiet(b);
    },
    async 'glass on the page that takes an even 33 ms to composite is not a limit: scrolling switches light mode on'(b) {
        const { level, scroll } = await throttled(b);
        await b.run("(limit(1),document.addEventListener('motion:slow',e=>limit(+(e.detail<0))),1)"); // light mode switches the glass off
        await sleep(5000);
        await scroll(1600); await sleep(2500);
        if (await level() !== 0) fail(`level ${await level()}`);
        quiet(b);
    },
    async 'reduced motion: the picture stands still, also as a bitmap'(b) {
        if (!b.calm) return 'we cannot switch this browser to reduced motion';
        await b.calm(true);
        await start(b, sprites(true)); const plain = await b.shot();
        await load(b); await staged(b); await sleep(200);
        const one = await b.shot();
        await near(b, plain, one, .35, .006, 'reduced motion');
        await sleep(500);
        if ((await compare(b, one, await b.shot())).mean) fail('it moves nevertheless');
        await b.calm(false); await sleep(900);
        if ((await compare(b, one, await b.shot())).mean < .3) fail('did not start after reduced motion was switched off');
        await b.calm(true);
        const slide = dark('<rect x="20" y="20" width="40" height="40" fill="#fd0" data-move="scroll" data-keys="0 linear; 100 x:300"/>');
        for (const [html, ...at] of [[slide, [60, 60, YELLOW], [510, 60, NIGHT]], [slide.replace('data-motion', 'data-motion data-still-scroll="100"'), [510, 60, YELLOW], [60, 60, NIGHT]]]) {
            await start(b, html); await load(b); await staged(b); await sleep(200);
            await expect(b, 'a scroll story stands at data-still-scroll', ...at);
        }
        await b.calm(false);
    },
    async 'a snowflake grows once, then its scene sleeps; what may not move shows it finished'(b) {
        const flake = (attrs = '', more = '') => dark(`<circle data-move="snowflake" data-every="1.5" cx="200" cy="150" r="140" fill="none" ${attrs}/>`).replace('data-motion', `data-motion ${more}`);
        /** Pixels of ice in the picture. */
        const ice = async () => b.run(`(async()=>{const i=new Image();i.src='data:image/png;base64,${await b.shot()}';await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);const d=g.getImageData(0,0,600,450).data;let n=0;for(let k=0;k<d.length;k+=4)n+=d[k+2]>140;return n})()`);
        /** Until the painter sleeps: on a busy computer the crystal needs more than its 1.7 s. */
        const finished = async () => { await sleep(1500); for (let i = 0; i < 12; i += 1) if (!await pace(b)) return; fail('does not sleep when it is finished'); };
        await start(b, flake()); await load(b); await staged(b); await finished();
        const whole = await ice();
        if (whole < 20000) fail(`${whole} pixels of ice in a finished crystal`);
        await seek(b, .4); const young = await ice();
        if (young > whole / 4) fail(`${young} pixels of ice after a seek back`);
        await seek(b, 0); await b.run("(api.seek(document.querySelector('svg'),false),1)"); await finished();
        const anew = await ice(); // the glow may differ by a level, so a few pixels cross the threshold
        if (Math.abs(anew - whole) > whole / 200) fail(`grown anew, it has ${anew} pixels of ice instead of ${whole}`);
        quiet(b);
        await start(b, flake('data-kind="cube"')); await load(b); await sleep(500);
        if (!b.logs.some(l => l.includes('dendrite, star, fern, needles'))) fail(`warnings: ${b.logs.join(' | ')}`);
        if (!b.calm) return undefined;
        await b.calm(true);
        for (const [attrs, more, least, most] of [['', '', .98, 1.02], ['data-delay="-3"', '', .98, 1.02], ['', 'data-still=".4"', 0, .25]]) {
            await start(b, flake(attrs, more)); await load(b); await staged(b); await sleep(200);
            const share = await ice() / whole;
            if (share < least || share > most) fail(`reduced motion ${attrs} ${more}: ${(share * 100).toFixed()}% of the ice`);
        }
        await b.calm(false);
        return undefined;
    },
    async 'a paused fluid and swarm are not an empty patch'(b) {
        if (!b.calm) return 'we cannot switch this browser to reduced motion';
        await b.calm(true);
        for (const name of ['fluid', 'swarm']) {
            await start(b, dark(EFFECTS[name])); const plain = await b.shot();
            await load(b); await staged(b); await sleep(200);
            const { mean } = await compare(b, plain, await b.shot());
            if (mean < .8) fail(`${name}: empty (${mean.toFixed(2)})`);
        }
    },
    async 'a failure of the card\'s process does not leave a sleeping scene empty'(b) {
        if (b.kind !== 'chrome-gpu') return 'concerns only Chrome with a card';
        for (const mode of ['', 'canvas']) {
            await start(b, dark('<g data-when="a"><rect x="50" y="50" width="100" height="100" fill="#e00"/></g><g data-when="b"><rect x="250" y="50" width="100" height="100" fill="#fd0"/></g>').replace('data-motion', `data-motion="${mode}" data-state="a"`));
            await load(b); await staged(b); await sleep(700);
            if (await pace(b)) fail('does not sleep');
            await b.crash().catch(() => {}); await sleep(2500);
            await expect(b, `${mode || 'pixels'} after the failure`, [150, 150, RED], [450, 150, NIGHT], [300, 400, NIGHT]);
            await b.run("(document.querySelector('svg').dataset.state='b',1)"); await sleep(400);
            await expect(b, `${mode || 'pixels'}, state after the failure`, [150, 150, NIGHT], [450, 150, YELLOW]);
        }
    },
    async 'losing the graphics card: the same image without it'(b) {
        if (b.kind !== 'chrome-gpu') return 'concerns only Chrome with a card';
        // Without a worker, so that the test has the engine's shared WebGL context at hand.
        await b.before(`window.Worker=class{constructor(){setTimeout(()=>this.onerror(new Event('error')),30)}postMessage(){}terminate(){}};
            const g=OffscreenCanvas.prototype.getContext;OffscreenCanvas.prototype.getContext=function(k,o){const c=g.call(this,k,o);if(k==='webgl2')window.card=c;return c}`);
        await start(b, sprites(true).replace('</svg>', LATE)); await load(b); await staged(b); await seek(b, 0);
        if (!await b.run('!!window.card')) fail('the engine did not use the card');
        const before = await b.shot();
        await burn(b, "card.getExtension('WEBGL_lose_context').loseContext()"); await seek(b, 0);
        await near(b, before, await b.shot(), .05, .0005, 'after losing the card');
    },
};

const kinds = process.argv[2] ? [process.argv[2]] : available();
const wanted = (name) => name.includes(process.argv[3] || '');
let failed = 0;
const attempt = async (kind, name, run) => { const s = Date.now(); try { const skipped = await run(); console.log(skipped ? `– ${kind}: ${name} — skipped, ${skipped}` : `✓ ${kind}: ${name} (${((Date.now() - s) / 1000).toFixed(1)} s)`); return true; } catch (e) { failed += 1; console.log(`✗ ${kind}: ${name}\n    ${e.message.slice(0, 600)}`); return false; } };
await Promise.all(kinds.flatMap((kind) => {
    // Every browser takes the next test from the queue; after a failed one, a new browser, so that it does not infect the next ones.
    const queue = Object.keys(TESTS).filter(wanted);
    const main = Array.from({ length: Math.min(process.env.LANES || 7, queue.length) }, async () => {
        let b = await open(kind);
        for (let n; (n = queue.shift());) {
            // Nothing passes to the next test: the window goes back to its size, and a script that runs before every page needs a new browser.
            const { view, before } = b;
            let [size, clean] = ['', true];
            b.view = (...to) => { size = to.join(); return view(...to); };
            if (before) b.before = (script) => { clean = false; return before(script); };
            clean = await attempt(kind, n, () => TESTS[n](b)) && clean;
            Object.assign(b, { view, before });
            if (!clean) { await b.close(); b = await open(kind); } else if (size && size !== '1000,700,1') await b.view(1000, 700, 1);
        }
        await b.close();
    });
    const other = (async () => {
        for (const [name, [source, verify]] of Object.entries(FALLBACKS).filter(([n]) => wanted(n))) {
            const b = await open(kind);
            await attempt(kind, name, async () => {
                await b.before(source); await start(b, sprites(true)); const plain = await b.shot();
                await load(b); await staged(b); await verify(b); await seek(b, 0);
                await near(b, plain, await b.shot(), .35, .006, name);
            });
            await b.close();
        }
        for (const [name, run] of Object.entries(ALONE).filter(([n]) => wanted(n))) { const b = await open(kind); await attempt(kind, name, () => run(b)); await b.close(); }
    })();
    return [...main, other];
}));
server.close();
stranger.close();
process.exit(failed ? 1 : 0);
