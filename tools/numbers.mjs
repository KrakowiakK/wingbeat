/*
 * Fills in the numbers in README.md, README.pl.md, docs/internals.md and docs/ui.md, between <!-- numbers:name --> and <!-- /numbers:name -->.
 *   node tools/numbers.mjs            measures dist, writes docs/sizes.json and the tables
 *   node tools/numbers.mjs --check    writes nothing, fails when they are out of date
 * Sizes: every file of dist separately, gzip level 9, 1 kB = 1000 B. Results of races with other libraries come from docs/benchmarks.json:
 * status "measured", date, conditions (sentences: the computer, the system, the browsers, what was measured and how), columns and rows of the table;
 * later: scenes measured on another day, each { date, wingbeat: the version }. They get a mark and a note under the table.
 */
import { gzipSync } from 'node:zlib';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

globalThis.document ??= {}; // without it painter.js takes itself for a worker
const { extras } = await import('../src/painter.js');

const at = path => new URL(`../${path}`, import.meta.url);
const text = path => readFileSync(at(path), 'utf8');
const known = (() => { try { return JSON.parse(text('docs/sizes.json')).files; } catch { return {}; } })();
const files = Object.fromEntries(readdirSync(at('dist/'), { recursive: true }).map(f => f.replaceAll('\\', '/')).filter(f => /\.(js|css)$/.test(f)).sort().map((file) => {
    const code = readFileSync(at(`dist/${file}`));
    const now = { bytes: code.length, gzip: gzipSync(code, { level: 9 }).length };
    // zlib compresses a little differently in different versions of Node and on different processors: the saved size stays when it is within 5%.
    // A change in a file almost always changes its length, and that is compared exactly.
    const was = known[file], same = was?.bytes === now.bytes;
    if (same && Math.abs(was.gzip - now.gzip) < now.gzip / 20) return [file, was];
    if (was) console.error(`${file}: ${was.bytes} B, gzip ${was.gzip} -> ${now.bytes} B, gzip ${now.gzip}`);
    return [file, now];
}));
const sum = list => list.reduce((n, file) => n + files[file].gzip, 0);
const START = ['wingbeat.js', 'style.js', 'motion.js', 'painter.js'];
const js = list => list.map(name => `${name}.js`);
/** What a page downloads, depending on what its pictures use; tests/usage.test.mjs checks it in a browser. */
const pages = [
    ['Motions', 'Ruchy', [...START, 'pixels.js']],
    ['… and `data-draw`', '… i `data-draw`', [...START, 'pixels.js', ...js(extras(['draw']))]],
    ['… and `shape:`', '… i `shape:`', [...START, 'pixels.js', 'shape.js', ...js(extras(['shape']))]],
    ['… and `water`', '… i `water`', [...START, 'pixels.js', ...js(extras(['water']))]],
    ['… and `mesh`', '… i `mesh`', [...START, 'pixels.js', ...js(extras(['mesh']))]],
    ['… and the `lens`', '… i soczewka `lens`', [...START, 'pixels.js', 'ui/lens.js', 'ui/lens-paint.js']],
    ['Everything', 'Wszystko', Object.keys(files).filter(f => f.endsWith('.js') && !f.startsWith('ui/') && f !== 'meter.js')], // without the add-on and what only stats(svg) asks for
    ['Motions, when every picture has `data-motion="canvas"`', 'Ruchy, gdy każdy rysunek ma `data-motion="canvas"`', START],
].map(([name, pl, list]) => ({ name, pl, files: list, gzip: sum(list) }));
/**
 * What a page with one element of Wingbeat UI downloads: with the page, when the box comes near the screen, and when somebody uses it for the first
 * time. Looked up in Chrome, element by element; after a change of an import() in src/ui look again.
 */
const FRAME = ['ui/ui.css', 'ui/ui.js'];
const elements = [
    ['copy', ['ui/copy.js', 'ui/icon.js'], [...START, 'ui/copy-scene.js'], ['shape.js', ...js(extras(['shape']))]],
    ['dial', ['ui/dial.js', 'ui/dial-move.js'], [...START, ...js(extras(['draw']))]],
    ['lens', ['ui/lens-box.js'], [...START, 'pixels.js', 'ui/lens.js', 'ui/lens-paint.js']],
    ['heart', ['ui/heart.js', 'ui/icon.js'], START, js(extras(['draw']))],
    ['pill', ['ui/pill.js']],
    ['play', ['ui/play.js']],
    ['wave', ['ui/wave.js']],
].map(([name, page, near = [], use = []]) => ({ name, page: [...FRAME, ...page], near, use, gzip: sum([...FRAME, ...page, ...near, ...use]) }));
const kB = n => (n / 1000).toFixed(1);
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map((h, i) => (i ? '---:' : '---')).join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n');

const race = JSON.parse(text('docs/benchmarks.json'));
const EN = {
    scenes: { character: 'Character', crowd: 'Crowd', large: 'Large shapes', still: 'Mostly still', line: 'Line drawing', parallax: 'Parallax', morph: 'Shape morph' },
    head: ['Scene', 'Wingbeat', 'CSS, layers', 'CSS, one SVG', 'Lottie, SVG', 'Lottie, canvas', 'dotLottie', 'Skottie', 'PixiJS, canvas', 'Rive'], number: n => n.toLocaleString('en'),
    pending: 'Not measured yet in the final setup. The table will appear here when the results are in `docs/benchmarks.json`.', no: 'no', screen: '× screen', rest: 'The other three tables: Chrome on a 2× screen, Firefox on 1× and 2×',
    legend: 'Million CPU cycles per second above the same page standing still, median of five rounds. Less is better, the least is in bold. \\* with the still background taken out by hand. † fewer than 57 frames per second reached the screen.',
    later: ({ date, wingbeat }, before) => ` ‡ added later: measured on ${date} with Wingbeat ${wingbeat}, all the contestants together. The other scenes are from ${before.date}, with Wingbeat ${before.wingbeat}.`,
    small: ['Character, 1× screen, Chrome', 'Download, gzip', 'First moving frame', 'Memory', 'Main thread'],
};
const PL = {
    scenes: { character: 'Postać', crowd: 'Tłum', large: 'Duże kształty', still: 'Prawie nieruchoma', line: 'Rysowana kreska', parallax: 'Panorama', morph: 'Zmiana kształtu' },
    head: ['Scena', 'Wingbeat', 'CSS, warstwy', 'CSS, jedno SVG', 'Lottie, SVG', 'Lottie, canvas', 'dotLottie', 'Skottie', 'PixiJS, canvas', 'Rive'], number: n => n.toLocaleString('pl').replace(/\s/g, ' '),
    pending: 'Jeszcze nie zmierzone w ostatecznych warunkach. Tabela pojawi się tutaj, gdy wyniki trafią do `docs/benchmarks.json`.', no: 'nie umie', screen: '×', rest: 'Pozostałe trzy tabele: Chrome przy gęstości 2×, Firefox przy 1× i 2×',
    legend: 'Miliony cykli procesora na sekundę ponad tę samą stronę bez ruchu, mediana z pięciu serii. Mniej znaczy lepiej, najmniejsza liczba jest pogrubiona. \\* z nieruchomym tłem wydzielonym ręcznie. † na ekran trafiało mniej niż 57 klatek na sekundę.',
    later: ({ date, wingbeat }, before) => ` ‡ dodane później: zmierzone ${date} z Wingbeat ${wingbeat}, wszyscy uczestnicy razem. Pozostałe sceny są z ${before.date}, z Wingbeat ${before.wingbeat}.`,
    small: ['Postać, gęstość 1×, Chrome', 'Do pobrania, gzip', 'Pierwsza klatka ruchu', 'Pamięć', 'Główny wątek'],
};
const benchmarks = (words) => {
    if (race.status !== 'measured') return `> ${words.pending}`;
    const ids = race.libraries.map(l => l.id), of = (list, id, more = () => true) => list.find(r => r.library === id && more(r));
    const cycles = (browser, dpr) => table(words.head, Object.entries(words.scenes).map(([scene, name]) => {
        const row = race.results.filter(r => r.browser === browser && r.dpr === dpr && r.scene === scene), least = Math.min(...row.filter(r => r.cycles && !r.dropped).map(r => r.cycles.median));
        return [`${name}${race.later?.[scene] ? '‡' : ''}`, ...ids.map((id) => { const r = of(row, id); if (!r.cycles) return words.no; const n = words.number(r.cycles.median); return `${r.cycles.median === least ? `**${n}**` : n}${r.split ? '\\*' : ''}${r.dropped ? '†' : ''}`; })];
    }));
    const before = { date: race.date, wingbeat: race.libraries.find(l => l.id === 'wingbeat').version }, legend = words.legend + Object.values(race.later ?? {}).map(l => words.later(l, before)).join('');
    const title = (browser, dpr) => `**${{ chrome: 'Chrome', firefox: 'Firefox' }[browser]}, ${dpr}${words.screen}**`;
    const small = table(words.small, race.libraries.map(({ id, name, version }) => {
        const r = of(race.results, id, x => x.browser === 'chrome' && x.dpr === 1 && x.scene === 'character');
        return [`${name}${version ? ` ${version}` : ''}`, `${words.number(of(race.download, id).kilobytes)} kB`, `${words.number(of(race.start, id, x => x.browser === 'chrome').ms.median)} ms`, `${r.memory} MB`, `${Math.round(r.main)} ms/s`];
    }));
    return [title('chrome', 1), '', cycles('chrome', 1), '', legend, '', `<details><summary>${words.rest}</summary>`, '', ...[['chrome', 2], ['firefox', 1], ['firefox', 2]].flatMap(([b, d]) => [title(b, d), '', cycles(b, d), '']), '</details>', '', small].join('\n');
};
const BLOCKS = {
    size: ['README.md', () => table(['What the pictures on the page use', 'Download, gzip'], pages.map(p => [p.name, `${kB(p.gzip)} kB`]))],
    'size-pl': ['README.pl.md', () => table(['Czego używają rysunki na stronie', 'Do pobrania, gzip'], pages.map(p => [p.pl, `${kB(p.gzip).replace('.', ',')} kB`]))],
    benchmarks: ['README.md', () => benchmarks(EN)],
    'benchmarks-pl': ['README.pl.md', () => benchmarks(PL)],
    elements: ['docs/ui.md', () => table(['`data-ui`', 'With the page', 'Near the screen', 'At the first use', 'Together'], elements.map(e => [`[\`${e.name}\`](#${e.name})`, ...[e.page, e.near, e.use].map(list => (list.length ? `${kB(sum(list))} kB` : '–')), `${kB(e.gzip)} kB`]))],
    files: ['docs/internals.md', () => `${table(['File', 'Bytes', 'gzip −9'], Object.entries(files).map(([f, n]) => [`\`${f}\``, n.bytes.toLocaleString('en'), n.gzip.toLocaleString('en')]))}\n\nMeasured on \`dist\` by \`npm run numbers\`, each file compressed separately. \`motion.css\` holds the same styles as \`style.js\`, for a \`<link>\` in the page.`],
};
const out = new Map([['docs/sizes.json', `${JSON.stringify({ unit: 'bytes, each file compressed separately with gzip level 9', files, pages: pages.map(({ pl, ...p }) => p), elements }, null, 2)}\n`]]);
for (const [name, [path, make]] of Object.entries(BLOCKS)) {
    const [from, to] = [`<!-- numbers:${name} -->`, `<!-- /numbers:${name} -->`];
    const now = out.get(path) ?? text(path);
    const [a, b] = [now.indexOf(from), now.indexOf(to)];
    if (a < 0 || b < a) throw new Error(`${path}: no place for ${name}`);
    out.set(path, `${now.slice(0, a + from.length)}\n${make()}\n${now.slice(b)}`);
}
const old = [...out].filter(([path, body]) => { try { return text(path) !== body; } catch { return true; } });
if (process.argv.includes('--check')) {
    if (old.length) { console.error(`out of date, run "npm run numbers": ${old.map(([p]) => p).join(', ')}`); process.exit(1); }
    console.log('numbers are up to date');
} else {
    for (const [path, body] of old) writeFileSync(at(path), body);
    console.log(old.length ? `written: ${old.map(([p]) => p).join(', ')}` : 'nothing changed');
    for (const p of pages) console.log(`${kB(p.gzip).padStart(6)} kB  ${p.name}`);
}
