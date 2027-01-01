// The repository agrees with itself: dist with src, numbers with dist, the guide with the engine, links and addresses: node tests/package.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const list = (dir, end) => readdirSync(new URL(dir, root)).filter(f => f.endsWith(end)).map(f => `${dir}${f}`);
const DOCS = ['README.md', 'README.pl.md', 'CONTRIBUTING.md', 'CHANGELOG.md', ...list('docs/', '.md')];
const PAGES = [...list('examples/', '.html'), ...list('examples/ui/', '.html')];
const pack = JSON.parse(read('package.json'));
const ELEMENTS = [...read('src/ui/ui.js').matchAll(/^ {4}(\w+): \(\) => import\('\.\/([\w-]+)\.js'\),/gm)]; // of the add-on: [, name, file]

for (const [name, script] of [['dist is built from src', 'build'], ['the numbers in the README and the docs come from dist', 'numbers']]) test(name, () => {
    execFileSync(process.execPath, [fileURLToPath(new URL(`tools/${script}.mjs`, root)), '--check'], { stdio: 'pipe' });
});

test('everything package.json points to exists, and nothing has to be installed', () => {
    const paths = [pack.main, ...Object.values(pack.exports).flatMap(to => (typeof to === 'string' ? to : Object.values(to))), ...pack.files].filter(p => !p.includes('*'));
    for (const path of paths) assert.ok(existsSync(new URL(path, root)), path);
    assert.equal(pack.dependencies ?? pack.devDependencies ?? pack.peerDependencies, undefined);
    assert.match(read('dist/wingbeat.js'), new RegExp(`Wingbeat ${pack.version.replaceAll('.', '\\.')} \\| MIT License`));
    assert.ok(read('CHANGELOG.md').includes(`[${pack.version}]`), 'the version is missing from CHANGELOG.md');
});

test('an import by the name of the package finds the engine, the add-on, the lens alone and both style sheets, and npm publishes them', () => {
    const NAMES = { wingbeat: 'dist/wingbeat.js', 'wingbeat/motion.css': 'dist/motion.css', 'wingbeat/ui': 'dist/ui/ui.js', 'wingbeat/ui.css': 'dist/ui/ui.css', 'wingbeat/ui/lens.js': 'dist/ui/lens.js', 'wingbeat/ui/lens-paint.js': 'dist/ui/lens-paint.js', 'wingbeat/dist/painter.js': 'dist/painter.js' };
    // Node finds a package by its own name inside it, through the same "exports" that a bundler reads.
    for (const [name, path] of Object.entries(NAMES)) assert.equal(import.meta.resolve(name), new URL(path, root).href, name);
    assert.throws(() => import.meta.resolve('wingbeat/src/motion.js'), /exports/);
    assert.equal(pack.exports['./ui'].types, './dist/ui/ui.d.ts');
    for (const file of [...Object.values(NAMES), 'dist/ui/ui.d.ts', 'docs/ui.md']) assert.ok(existsSync(new URL(file, root)) && pack.files.some(from => file === from || file.startsWith(`${from}/`)), `${file} is not published`);
    // Every file that ui.js can ask for is an address of its own, so a plain copy of the folder works too; tests/ui/set.test.mjs opens one.
    for (const [, , file] of ELEMENTS) assert.ok(existsSync(new URL(`dist/ui/${file}.js`, root)), file);
});

test('the engine loads only its own files, by relative addresses', () => {
    for (const file of [...list('dist/', '.js'), ...list('dist/ui/', '.js')]) {
        const code = read(file).replace(/^export const KERNEL = .*$/m, '');
        for (const [, name] of code.matchAll(/(?:from|import\(?|urlOf\(|new URL\()\s*'([^']+)'/g)) assert.ok(/^\.\.?\//.test(name) && existsSync(new URL(name, new URL(file, root))), `${file} loads ${name}`);
    }
});

test('the guide describes every attribute and every function, and no others', () => {
    const [engine, guide] = [read('src/motion.js'), read('docs/guide.md')];
    const table = engine.match(/^const KNOWS = \{([^]*?)^\};/m)[1];
    const kinds = [...table.matchAll(/(\w+): '([^']*)'/g)];
    assert.ok(kinds.length > 20);
    for (const [, kind, attributes] of kinds) {
        assert.ok(guide.includes(`\`${kind}\``), `the motion ${kind} is missing`);
        const row = guide.split('\n').find(line => line.startsWith(`| \`${kind}\` |`)) ?? '';
        for (const name of attributes.split(' ').filter(Boolean)) {
            assert.ok(guide.includes(`data-${name.replace('*', '')}`), `${kind}: data-${name} is missing`);
            // without an asterisk it has to be a number: the guide must not show it as if the name alone did something
            if (!name.endsWith('*')) assert.ok(!row.includes(`\`data-${name}\` =`), `${kind}: data-${name} is shown without a number`);
        }
    }
    const code = `${engine}${read('src/painter.js')}${read('src/motion.css')}${list('src/ui/', '.js').map(read).join('')}`;
    for (const [, name] of guide.matchAll(/data-([a-z]+(?:-[a-z]+)*)/g)) {
        if (name === 'chart-id') continue; // an example of a name of one's own
        const inScript = name.replace(/-(\w)/g, (all, c) => c.toUpperCase());
        assert.ok(code.includes(`data-${name}`) || new RegExp(`dataset\\.${inScript}\\b`).test(code) || new RegExp(`[' ]${name}[*' ]`).test(table) || new RegExp(`\\b${inScript}\\b`).test(code), `the engine does not know data-${name}`);
    }
    const names = (text, end) => text.match(new RegExp(`\\{ ([\\w, ]+) \\} from '${end}'`))[1].split(', ').sort();
    const open = names(read('src/wingbeat.js'), './motion.js');
    assert.deepEqual(names(guide.split('### JavaScript API')[1], '/wingbeat/wingbeat.js'), open, 'the import under JavaScript API names all the functions');
    for (const name of open) assert.match(guide, new RegExp(`\`${name}\\(`), `the function ${name} is missing`);
    const internal = ['modules', 'route']; // for bundlers and for the tests
    assert.deepEqual([...engine.matchAll(/^export (?:const|async function|function) (\w+)/gm)].map(([, name]) => name).filter(name => !internal.includes(name)).sort(), open);
});

test('links in the documentation and in the examples lead somewhere', () => {
    const anchors = path => [...read(path).matchAll(/^#+ (.+)$/gm)].map(([, t]) => t.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-'));
    for (const file of [...DOCS, ...PAGES]) for (const [, a, b] of read(file).replace(/```[^]*?```|`[^`\n]*`|&lt;.*?&gt;/g, '').matchAll(/\]\(([^)\s]+)\)|(?:href|src)="([^"]+)"/g)) {
        const link = a ?? b;
        if (/^(https?:|#x)/.test(link)) continue;
        const [path, anchor] = link.split(/[?#]/);
        const to = path ? new URL(path, new URL(file, root)) : new URL(file, root);
        assert.ok(existsSync(to), `${file}: ${link}`);
        if (anchor && link.includes('#')) assert.ok(anchors(to.href.slice(root.href.length)).includes(anchor), `${file}: no heading for ${link}`);
    }
});

test('documentation and examples hold no scripts that do not parse', () => {
    for (const file of DOCS) for (const [, code] of read(file).matchAll(/^```js\n([^]*?)^```$/gm)) execFileSync(process.execPath, ['--input-type=module', '--check'], { input: code, stdio: 'pipe' });
    for (const file of PAGES) for (const [, code] of read(file).matchAll(/<script type="module">([^]*?)<\/script>/g)) execFileSync(process.execPath, ['--input-type=module', '--check'], { input: code, stdio: 'pipe' });
});

// ---------- the add-on, src/ui ----------

test('the add-on uses only the public file of the engine, and the engine does not know about it', () => {
    for (const file of list('src/ui/', '.js')) for (const [, name] of read(file).replace(/^export const KERNEL = .*$/m, '').matchAll(/(?:from|import\(?)\s*'([^']+)'/g)) {
        assert.ok(/^\.\/[\w-]+\.js$/.test(name) || name === '../wingbeat.js', `${file} imports ${name}`);
    }
    for (const file of list('src/', '.js')) assert.ok(!/\bui\//.test(read(file)), `${file} mentions ui/`);
});

test('every element has its script, its styles, its page and its test, and the guide names it', () => {
    assert.deepEqual(ELEMENTS.map(([, name]) => name), ['copy', 'dial', 'heart', 'lens', 'pill', 'play', 'wave']);
    for (const [, name, file] of ELEMENTS) {
        assert.equal(file, name === 'lens' ? 'lens-box' : name); // lens.js is the effect alone, for any picture of the engine
        assert.match(read(`src/ui/${file}.js`), /^export default /m, `src/ui/${file}.js has no default export`);
        for (const path of [`src/ui/${name}.css`, `examples/ui/${name}.html`, `tests/ui/${name}.test.mjs`]) assert.ok(existsSync(new URL(path, root)), path);
        assert.ok(read('docs/ui.md').includes(`\`${name}\``), `docs/ui.md does not name ${name}`);
        assert.ok(read('examples/ui/index.html').includes(`href="${name}.html"`), `examples/ui/index.html does not lead to ${name}`);
    }
    const functions = [read('src/ui/ui.js'), read('dist/ui/ui.d.ts')].map(code => [...code.matchAll(/^export (?:const|async function|function) (\w+)/gm)].map(([, name]) => name).sort());
    assert.deepEqual(...functions, 'ui.d.ts describes other functions than ui.js has');
    // document and window hear the events too, and querySelector('#save') gives an Element: addEventListener() looks into these two.
    for (const map of ['GlobalEventHandlersEventMap', 'ElementEventMap']) assert.ok(read('dist/ui/ui.d.ts').includes(`interface ${map} extends UiEvents`), map);
});

test('the custom properties in docs/ui.md are the ones in base.css', () => {
    const [css, docs] = [read('src/ui/base.css'), read('docs/ui.md')];
    const found = [...css.matchAll(/^ {4}(--ui-[\w-]+): (?:light-dark\((#\w+), (#\w+)\)|([^;]+));$/gm)];
    assert.ok(found.length > 7);
    for (const [, name, light, dark, value] of found) assert.ok(docs.includes(light ? `| \`${name}\` | \`${light}\` | \`${dark}\` |` : `| \`${name}\` | \`${value}\` |`), `${name} in docs/ui.md`);
});

test('the sizes stay within their budgets', () => {
    const sizes = JSON.parse(read('docs/sizes.json')).files;
    const gzip = (...names) => names.reduce((sum, name) => {
        const code = readFileSync(new URL(`dist/${name}`, root));
        return sum + (sizes[name]?.bytes === code.length ? sizes[name].gzip : gzipSync(code, { level: 9 }).length); // see tools/numbers.mjs: zlib differs a little between computers
    }, 0);
    const within = (what, size, most) => assert.ok(size <= most, `${what}: ${size} B gzip, at most ${most}`);
    // The add-on: every file as large as it is now, rounded up to 50 B, so that growth is a decision. The sheet is one for the whole set.
    const ADDON = {
        'ui.js': 2900, 'ui.css': 4750, 'icon.js': 1800, 'copy.js': 2700, 'copy-scene.js': 2600, 'dial.js': 3900, 'dial-move.js': 1750, 'heart.js': 1750,
        'lens.js': 550, 'lens-box.js': 3750, 'lens-paint.js': 7350, 'pill.js': 2500, 'play.js': 1200, 'wave.js': 3050,
    };
    assert.deepEqual([...list('dist/ui/', '.js'), ...list('dist/ui/', '.css')].map(path => path.slice(8)).sort(), Object.keys(ADDON).sort(), 'every file of the add-on has a limit');
    for (const [file, most] of Object.entries(ADDON)) within(file, gzip(`ui/${file}`), most);
    // The core is downloaded by every page. In 0.3.0 these four files had 68,145 B; both sockets of 0.4.0, data-lead and addEffect, get 1,000.
    // Repairs are counted apart: whoever makes one adds its bytes here and says them in the commit. Of 0.3.0: the text 29, the density of small pictures
    // 122, the region of a mask 210, removed pictures and stats 153, the first picture and seek 11, names every object has 22, the first frame after a
    // nap 1, a guide in another picture 6, memory 190. After a review of the whole, the sockets among it: what data-lead counts 156, what a clock cannot
    // count with 45, the life of a scene 162, what an effect reaches, windows, masks and sharp corners 394, and 3 for putting these together. For even
    // motions: the rhythm of short ones, Safari's clock and the first picture after a rest 367; a number that goes on with the hand between two events,
    // a number and a signal that turn round or stop softly, and heavy pictures in Safari 320. Messages that say when they were sent, and pictures of up
    // to 14 ms on the beat of Safari's page 29; a hand that is not left behind, because the number goes where it will be when the picture is seen 66.
    // After two reviews of the finished 0.4.0: the life of scenes and workers, also when a file does not arrive once, 210; numbers and signals 133; what
    // lies behind a window, sharp corners and a lens 44; a hand that gives one event for every picture, and even steps in Firefox 50.
    const repairs = 744 + 760 + 367 + 320 + 29 + 66 + 210 + 133 + 44 + 50;
    // And what has been saved since, without changing what the engine does. The kernel: characters that pack better 324, no list of the instructions to
    // swap 98. What slim.mjs leaves out 292, shorter warnings 254, and what only stats(svg) needs, now in meter.js, 581.
    const saved = 324 + 98 + 292 + 254 + 581;
    within('the core', gzip('motion.js', 'painter.js', 'pixels.js', 'wingbeat.js'), 68145 + 1000 + repairs - saved);
});
