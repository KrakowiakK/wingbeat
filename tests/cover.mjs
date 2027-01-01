// How much of the engine the tests cover: what at least one test ran, in Node or in Chrome without a card. No dependencies, Node 22+.
//
//   node tests/cover.mjs [directory] [file]
//
// An empty or missing directory: runs the tests first and saves the counters in it. file (e.g. pixels, '' = every one): also lists the pieces nobody
// ran. MOTION=directory checks another copy of the engine.
// The routes for a card, Firefox and Safari come out as not run. COVER=directory node tests/browser.test.mjs chrome-gpu adds Chrome with a card: it
// does not change the percentages, but the pieces that ran there are marked [with a card].
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FILES = ['motion', 'painter', 'pixels', 'effects', 'fields', 'swarm', 'fluid', 'water', 'globe', 'relief', 'snowflake', 'draw', 'shape', 'morph', 'meter'];
const self = fileURLToPath(import.meta.url);

/** Attached to a test in Node (--import), it counts the calls of the kernel's functions: V8 gives no counters for WASM. */
function countKernel() {
    const [calls, real] = [{}, WebAssembly.instantiate];
    WebAssembly.instantiate = async (...how) => {
        const got = await real.apply(WebAssembly, how), { exports } = got.instance ?? got; // from bytes it is a pair: a module and an instance
        const counted = { exports: Object.fromEntries(Object.entries(exports).map(([name, f]) => { calls[name] ??= 0; return [name, typeof f === 'function' ? (...a) => { calls[name] += 1; return f(...a); } : f]; })) };
        return got.instance ? { ...got, instance: counted } : counted;
    };
    process.on('exit', () => { if (Object.keys(calls).length) writeFileSync(join(process.env.COVER, `kernel-${process.argv[1].match(/(\w+)\.test/)[1]}.json`), JSON.stringify(calls)); });
}

async function collect(dir) {
    const test = (name, args, env) => new Promise((done) => {
        const child = spawn(process.execPath, [...args, join(self, '..', `${name}.test.mjs`), ...(name === 'browser' ? ['chrome'] : [])], { env: { ...process.env, COVER: dir, ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
        let text = '';
        child.stdout.on('data', (d) => { text += d; });
        child.on('exit', (code) => { writeFileSync(join(dir, `${name}.log`), text); console.log(`${name}: ${code ? `ERROR, see ${join(dir, `${name}.log`)}` : 'passed'}`); done(); });
    });
    await Promise.all([...['painter', 'kernel', 'match', 'pace'].map(name => test(name, ['--import', pathToFileURL(self).href], { NODE_V8_COVERAGE: join(dir, 'node') })), test('browser', [])]);
}

/** The characters that are code (1), that is, not a comment, a space or mere punctuation, and the number of functions. */
export function scan(text) {
    const code = new Uint8Array(text.length);
    let functions = 0;
    let [last, before] = ['', '']; // the last significant character or word and the one before it: they decide whether a slash starts a regular expression, and a bracket a method
    const heads = []; // what stands before every open round bracket
    let head = '';
    const mark = (a, b) => { for (let i = a; i < b; i += 1) if (/[\p{L}\p{N}_$]/u.test(text[i])) code[i] = 1; };
    const read = (at, end) => { // up to the brace that closes an insertion in a template
        for (let i = at, deep = 0; i < text.length;) {
            const c = text[i];
            const two = text.slice(i, i + 2);
            if (two === '//' || two === '/*') { const to = two === '//' ? text.indexOf('\n', i) : text.indexOf('*/', i) + 2; i = to < 0 ? text.length : to; continue; }
            if (c === end && !deep) return i;
            if (c === '{') deep += 1;
            if (c === '}') deep -= 1;
            const [word] = /[\p{L}\p{N}_$]/u.test(c) ? text.slice(i, i + 80).match(/^[\p{L}\p{N}_$]+/u) : [''];
            let to = i + (word.length || 1);
            if (c === "'" || c === '"' || (c === '/' && /^([(,=:[!&|?{};+\-*%<>~^]|return|typeof|case|)$/.test(last))) {
                for (let set = false; to < text.length; to += 1) { if (text[to] === '\\') to += 1; else if (c === '/' && text[to] === '[') set = true; else if (text[to] === ']') set = false; else if (text[to] === c && !set) break; }
                to += 1;
            } else if (c === '`') {
                for (; text[to] !== '`'; to += 1) { if (text[to] === '\\') to += 1; else if (text.slice(to, to + 2) === '${') { mark(i, to); i = to = read(to + 2, '}'); } }
                to += 1;
            }
            if (c === '(') heads.push(before !== 'function' && /^(?!(if|for|while|switch|catch|function)$)[\p{L}_$]/u.test(last) ? last : '');
            if (c === ')') head = heads.pop();
            if (two === '=>' || word === 'function' || (c === '{' && last === ')' && head)) functions += 1;
            if (word || c.trim()) [before, last] = [last, word || c];
            mark(i, to);
            i = to;
        }
        return text.length;
    };
    read(0, '');
    return { code, functions };
}

/**
 * How many times each character of the file ran, in all reads together. A character belongs to the tightest function it lies in. A read without
 * division into blocks says only that the function was called.
 */
function paint(text, functions) {
    const own = new Map();
    for (const f of functions) { const { startOffset: a, endOffset: b } = f.ranges[0]; const key = `${a}-${b}`; if (!own.has(key)) own.set(key, { a, b, name: f.functionName, shapes: [] }); const one = own.get(key); one.run ||= f.ranges[0].count > 0; if (f.isBlockCoverage) one.shapes.push(f.ranges); }
    const list = [...own.values()].sort((x, y) => x.a - y.a || y.b - x.b);
    const owner = new Int32Array(text.length).fill(-1);
    list.forEach((f, k) => owner.fill(k, f.a, f.b));
    const done = new Float64Array(text.length);
    list.forEach((f, k) => {
        for (const shape of f.shapes) {
            const seen = new Float64Array(f.b - f.a);
            for (const { startOffset, endOffset, count } of shape) seen.fill(count, startOffset - f.a, endOffset - f.a);
            for (let i = f.a; i < f.b; i += 1) if (owner[i] === k && seen[i - f.a]) { done[i] += seen[i - f.a]; f.run = true; }
        }
    });
    return { done, functions: list.slice(1) }; // the first one is the whole file
}

function load(dir) {
    const found = { node: {}, chrome: {}, card: {} };
    const from = (where, path) => {
        for (const { url, functions } of JSON.parse(readFileSync(path, 'utf8')).result || []) {
            const [, name] = url.match(/\/motion\/(\w+?)(?:-stamp)?\.js(?:[?#].*)?$/) || url.match(/^file:.*\/(\w+)\.js$/) || [];
            if (FILES.includes(name)) (found[where][name] ||= []).push(...functions);
        }
    };
    for (const file of readdirSync(dir)) if (/^chrome-.*\.json$/.test(file)) from(file.startsWith('chrome-gpu') ? 'card' : 'chrome', join(dir, file));
    try { for (const file of readdirSync(join(dir, 'node'))) if (file.endsWith('.json')) from('node', join(dir, 'node', file)); } catch { /* without the tests in Node */ }
    return found;
}

export function report(dir) {
    const found = load(dir);
    return FILES.map((name) => {
        const text = readFileSync(process.env.MOTION ? join(process.env.MOTION, `${name}.js`) : new URL(`../src/${name}.js`, import.meta.url), 'utf8');
        const { code, functions } = scan(text);
        const starts = [0]; for (let i = 0; i < text.length; i += 1) if (text[i] === '\n') starts.push(i + 1);
        for (const [i, from] of starts.entries()) if (/^export const KERNEL =/.test(text.slice(from, from + 30))) code.fill(0, from, starts[i + 1]);
        const measure = (list) => {
            const { done, functions: known } = paint(text, list);
            const lines = { all: 0, whole: 0, some: 0 };
            let [chars, ran] = [0, 0];
            for (const [i, from] of starts.entries()) {
                let [n, k] = [0, 0];
                for (let at = from; at < (starts[i + 1] ?? text.length); at += 1) if (code[at]) { n += 1; k += +(done[at] > 0); }
                if (!n) continue;
                lines.all += 1; if (n === k) lines.whole += 1; if (k) lines.some += 1; chars += n; ran += k;
            }
            return { lines, chars, ran, done, called: known.filter(f => f.run).length, known };
        };
        const share = (done, from, to) => { let [n, k] = [0, 0]; for (let i = from; i < to; i += 1) if (code[i]) { n += 1; k += +(done[i] > 0); } return k / n; };
        const place = (at) => { let i = starts.length - 1; while (starts[i] > at) i -= 1; return [i + 1, at - starts[i] + 1]; };
        const [node, chrome, both, card] = [['node'], ['chrome'], ['node', 'chrome'], ['card']].map(from => measure(from.flatMap(where => found[where][name] || [])));
        // The pieces nobody ran: neighbouring ones, separated only by punctuation, a space or a comment, go together.
        const holes = [];
        for (let i = 0, open = null; i <= text.length; i += 1) {
            if (i < text.length && !code[i]) continue;
            if (i < text.length && !both.done[i]) { if (open) open.to = i + 1; else holes.push(open = { from: i, to: i + 1 }); } else open = null;
        }
        return { name, functions, node, chrome, both, holes: holes.map(({ from, to }) => ({ from: place(from), to: place(to - 1), card: share(card.done, from, to), whole: both.known.filter(f => !f.run && f.a <= from && f.b >= to).map(f => f.name || '(no name)').pop(), text: text.slice(from, to) })) };
    });
}

function kernel(dir) {
    const all = {};
    for (const test of ['kernel', 'painter']) try { for (const [name, n] of Object.entries(JSON.parse(readFileSync(join(dir, `kernel-${test}.json`), 'utf8')))) (all[name] ||= {})[test] = n; } catch { /* this test was not there */ }
    return all;
}

if (/\.test\.mjs$/.test(process.argv[1])) countKernel();
else if (realpathSync(process.argv[1]) === self) {
    const dir = process.argv[2] || mkdtempSync(join(tmpdir(), 'motion-cover-'));
    mkdirSync(dir, { recursive: true });
    if (!readdirSync(dir).some(f => f.endsWith('.json'))) await collect(dir);
    const part = (a, b) => `${(100 * a / b).toFixed(1).padStart(5)}%`;
    const list = report(dir);
    console.log(`\nCounters: ${dir}\nfile      functions: Node, Chrome, together            lines run in full: Node, Chrome, together (together at least in part)   code in characters`);
    for (const { name, functions: f, node, chrome, both } of list) {
        const lines = both.lines.all;
        console.log(`${name.padEnd(9)} ${part(node.called, f)} ${part(chrome.called, f)} ${part(both.called, f)} (${both.called}/${f})`.padEnd(54), `${part(node.lines.whole, lines)} ${part(chrome.lines.whole, lines)} ${part(both.lines.whole, lines)} (${both.lines.whole}/${lines}, ${part(both.lines.some, lines).trim()})`.padEnd(66), part(both.ran, both.chars));
    }
    const calls = Object.entries(kernel(dir));
    const idle = calls.filter(([name, n]) => !n.kernel && name !== 'memory').map(([name, n]) => `${name}${n.painter ? ` (painter: ${n.painter})` : ''}`);
    if (calls.length) console.log(`kernel    the kernel test calls ${calls.length - idle.length} of ${calls.length} functions${idle.length ? `, does not call: ${idle.join(', ')}` : ''}`);
    if (process.argv[3] !== undefined) for (const { name, holes } of list) if (name.includes(process.argv[3])) for (const h of holes) console.log(`${name}.js:${h.from.join(':')}–${h.to.join(':')}${h.whole ? ` [all of ${h.whole}]` : ''}${h.card ? ` [with a card${h.card < 1 ? ': part' : ''}]` : ''} ${h.text.replace(/\s+/g, ' ').slice(0, 160)}`);
}
