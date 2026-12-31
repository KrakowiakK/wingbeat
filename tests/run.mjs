// Runs the tests: node tests/run.mjs node | chrome | chrome-gpu | firefox | webkit (one or more). Without arguments: node.
// In a browser also the tests of the add-on, tests/ui, a file after a file.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = new URL('./', import.meta.url);
const inside = dir => readdirSync(new URL(dir, here)).filter(f => f.endsWith('.test.mjs')).map(f => `${dir}${f.slice(0, -9)}`);
const BROWSER = ['usage', 'browser', ...inside('ui/')]; // these need a browser; the others run in Node
const quick = inside('./').map(name => name.slice(2)).filter(name => !BROWSER.includes(name));
const run = (name, args = []) => new Promise((done) => {
    const began = Date.now();
    const child = spawn(process.execPath, [fileURLToPath(new URL(`${name}.test.mjs`, here)), ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    for (const pipe of [child.stdout, child.stderr]) pipe.on('data', (d) => { text += d; if (args.length) process.stdout.write(d); });
    child.on('exit', (code) => {
        if (code && !args.length) console.log(text);
        console.log(`${code ? '✗' : '✓'} ${[name, ...args].join(' ')} (${((Date.now() - began) / 1000).toFixed(1)} s)`);
        done(!code);
    });
});
const results = [];
for (const where of process.argv.length > 2 ? process.argv.slice(2) : ['node']) {
    if (where === 'node') for (const name of quick) results.push(await run(name));
    else for (const name of BROWSER) results.push(await run(name, [where]));
}
const bad = results.filter(ok => !ok).length;
console.log(bad ? `failed: ${bad} of ${results.length}` : `all ${results.length} passed`);
process.exit(bad ? 1 : 0);
