// The repository agrees with itself: dist with src, numbers with dist, the guide with the engine, links and addresses: node tests/package.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const list = (dir, end) => readdirSync(new URL(dir, root)).filter(f => f.endsWith(end)).map(f => `${dir}${f}`);
const DOCS = ['README.md', 'README.pl.md', 'CONTRIBUTING.md', 'CHANGELOG.md', ...list('docs/', '.md')];
const PAGES = list('examples/', '.html');
const pack = JSON.parse(read('package.json'));

for (const [name, script] of [['dist is built from src', 'build'], ['the numbers in the README and the docs come from dist', 'numbers']]) test(name, () => {
    execFileSync(process.execPath, [fileURLToPath(new URL(`tools/${script}.mjs`, root)), '--check'], { stdio: 'pipe' });
});

test('everything package.json points to exists, and nothing has to be installed', () => {
    const paths = [pack.main, ...Object.values(pack.exports), ...pack.files].filter(p => !p.includes('*'));
    for (const path of paths) assert.ok(existsSync(new URL(path, root)), path);
    assert.equal(pack.dependencies ?? pack.devDependencies ?? pack.peerDependencies, undefined);
    assert.match(read('dist/wingbeat.js'), new RegExp(`Wingbeat ${pack.version.replaceAll('.', '\\.')} \\| MIT License`));
    assert.ok(read('CHANGELOG.md').includes(`[${pack.version}]`), 'the version is missing from CHANGELOG.md');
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
    for (const file of [...DOCS, ...PAGES]) for (const [, a, b] of read(file).replace(/```[^]*?```|`[^`\n]*`/g, '').matchAll(/\]\(([^)\s]+)\)|(?:href|src)="([^"]+)"/g)) {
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
