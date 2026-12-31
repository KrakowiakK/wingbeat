/*
 * Builds dist from src, without dependencies: removes comments (slim.mjs), pastes motion.css into style.js, adds the licence line to wingbeat.js.
 *   node tools/build.mjs           writes src/style.js and dist
 *   node tools/build.mjs --check   writes nothing, fails when they are out of date
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { slim, slimCss } from './slim.mjs';

const [src, dist] = ['src', 'dist'].map(name => new URL(`../${name}/`, import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const read = file => readFileSync(new URL(file, src), 'utf8');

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
for (const file of readdirSync(src, { recursive: true }).filter(f => f.endsWith('.js')).concat('style.js')) {
    const code = file === 'style.js' ? style : read(file);
    const short = slim(code);
    if (short === code) throw new Error(`${file}: unclear code, comments cannot be removed`);
    const banner = file === 'wingbeat.js' ? `/*! Wingbeat ${version} | MIT License | (c) 2026 Kris Krakowiak | https://github.com/KrakowiakK/wingbeat */\n` : '';
    files.set(new URL(file, dist), banner + short);
}

const same = (url, text) => { try { return readFileSync(url, 'utf8') === text; } catch { return false; } };
const wanted = new Set([...files.keys()].map(String));
const extra = () => { try { return readdirSync(dist, { recursive: true }).filter(f => /\.\w+$/.test(f)).map(f => new URL(f, dist)).filter(url => !wanted.has(String(url))); } catch { return []; } };
export const stale = () => [...[...files].filter(([url, text]) => !same(url, text)).map(([url]) => url), ...extra()].map(url => url.pathname.split('/').slice(-2).join('/'));

if (process.argv[1]?.endsWith('build.mjs')) {
    if (process.argv.includes('--check')) {
        if (stale().length) { console.error(`out of date, run "npm run build": ${stale().join(', ')}`); process.exit(1); }
        console.log('dist is up to date');
    } else {
        const old = stale();
        for (const url of files.keys()) mkdirSync(new URL('./', url), { recursive: true });
        for (const url of extra()) rmSync(url);
        for (const [url, text] of files) if (!same(url, text)) writeFileSync(url, text);
        console.log(old.length ? `written: ${old.join(', ')}` : 'nothing changed');
    }
}
