/*
 * Builds dist from src, without dependencies: removes comments (slim.mjs), pastes motion.css into style.js, adds the licence line to wingbeat.js and
 * ui/ui.js. The styles of the add-on, one file per element in src/ui, become one file: dist/ui/ui.css.
 *   node tools/build.mjs           writes src/style.js and dist
 *   node tools/build.mjs --check   writes nothing, fails when they are out of date
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { slim, slimCss } from './slim.mjs';

const [src, dist] = ['src', 'dist'].map(name => new URL(`../${name}/`, import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const read = file => readFileSync(new URL(file, src), 'utf8');
/** The files of a folder by their paths, those of the add-on too: motion.js, ui/ui.js. */
const inside = (dir) => { try { return readdirSync(dir, { recursive: true }).map(f => f.replaceAll('\\', '/')).filter(f => /\.\w+$/.test(f)).sort(); } catch { return []; } };

const css = slimCss(read('motion.css'));
const style = `// Generated from motion.css by "npm run build", do not edit. A browser cannot import CSS from a module, so the styles come in here.
// A constructed stylesheet needs no style-src 'unsafe-inline'. Nothing waits here, so the styles are in place before the engine starts.
const CSS = ${JSON.stringify(css)};
try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
} catch { // Safari older than 16.4
    document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
}
`;

/** What the build should give: address -> content. */
export const files = new Map([[new URL('style.js', src), style], [new URL('motion.css', dist), css]]);
// Always in the same order: base.css first, because it holds what the elements share, and then the elements by name. All the rules come with a weight
// of zero or name their element, so nothing depends on which element comes first.
const sheets = inside(src).filter(f => /^ui\/.*\.css$/.test(f)).sort((a, b) => (b === 'ui/base.css') - (a === 'ui/base.css') || (a < b ? -1 : 1));
if (sheets.length) files.set(new URL('ui/ui.css', dist), sheets.map((file) => {
    const short = slimCss(read(file));
    if (short.includes('/*')) throw new Error(`${file}: a comment in CSS has to take whole lines, otherwise it stays in dist`);
    return short;
}).join(''));
for (const file of inside(src).filter(f => f.endsWith('.d.ts'))) files.set(new URL(file, dist), read(file));
for (const file of new Set([...inside(src).filter(f => f.endsWith('.js')), 'style.js'])) {
    const code = file === 'style.js' ? style : read(file);
    const short = slim(code);
    if (short === code) throw new Error(`${file}: unclear code, comments cannot be removed`);
    const banner = file === 'wingbeat.js' || file === 'ui/ui.js' ? `/*! Wingbeat ${version} | MIT License | (c) 2026 Kris Krakowiak | https://github.com/KrakowiakK/wingbeat */\n` : '';
    files.set(new URL(file, dist), banner + short);
}

const same = (url, text) => { try { return readFileSync(url, 'utf8') === text; } catch { return false; } };
const wanted = new Set([...files.keys()].map(String));
const extra = () => inside(dist).map(f => new URL(f, dist)).filter(url => !wanted.has(String(url)));
export const stale = () => [...[...files].filter(([url, text]) => !same(url, text)).map(([url]) => url), ...extra()].map(url => url.pathname.split(/\/(?=(?:src|dist)\/)/).at(-1));

if (process.argv[1]?.endsWith('build.mjs')) {
    if (process.argv.includes('--check')) {
        if (stale().length) { console.error(`out of date, run "npm run build": ${stale().join(', ')}`); process.exit(1); }
        console.log('dist is up to date');
    } else {
        const old = stale();
        mkdirSync(new URL('ui/', dist), { recursive: true });
        for (const url of extra()) rmSync(url);
        for (const [url, text] of files) if (!same(url, text)) writeFileSync(url, text);
        console.log(old.length ? `written: ${old.join(', ')}` : 'nothing changed');
    }
}
