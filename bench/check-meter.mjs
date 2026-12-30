#!/usr/bin/env node
/*
 * Does the meter tell the truth?
 *   node check-meter.mjs [chrome|firefox] [page,page…]         the pages by their names in public/pages, for example wingbeat-crowd
 * Three independent sources watch the same 6 seconds: our meter, ps (CPU time) and the system's top (instructions and cycles). top starts and ends a moment
 * apart from the meter, so with a changing load of the computer the two can differ by several per cent.
 */
import { execFileSync, spawn } from 'node:child_process';
import { open, sleep, until } from './browser.mjs';
import { state } from './meter.mjs';
import { serve } from './server.mjs';

const [kind = 'chrome', pages = 'wingbeat-crowd,css-crowd,pixi-crowd,dotlottie-character'] = process.argv.slice(2);
const server = await serve(), browser = await open(kind), SECONDS = 6;
/** The time of ps, [[hours:]minutes:]seconds, in seconds. */
const time = text => text.trim().split(':').reduce((sum, x) => sum * 60 + +x, 0);
const ps = pids => execFileSync('ps', ['-o', 'time=', '-p', pids.join(',')]).toString().trim().split('\n').reduce((sum, x) => sum + time(x), 0);
/** The numbers of top have an ending: 12K, 3M, 1.5G. */
const amount = (text) => { const m = String(text).match(/^([\d.]+)([KMGBT]?)/); return m ? m[1] * ({ K: 1e3, M: 1e6, G: 1e9, B: 1e9, T: 1e12 }[m[2]] || 1) : 0; };
const top = pids => new Promise((done) => {
    const child = spawn('top', ['-l', '2', '-s', String(SECONDS), '-stats', 'pid,instrs,cycles', ...pids.flatMap(pid => ['-pid', pid])]);
    let text = '';
    child.stdout.on('data', (x) => { text += x; });
    child.once('exit', () => {
        const rows = text.split(/^PID.*$/m).at(-1).trim().split('\n').map(row => row.trim().split(/\s+/)), sum = column => rows.reduce((n, row) => n + amount(row[column]), 0) / 1e6 / SECONDS;
        done({ instructions: sum(1), cycles: sum(2) });
    });
});
for (const page of pages.split(',')) {
    const tab = await browser.tab();
    await tab.go(server.visit(`${page}.html`).url);
    if (!await until(tab, 'window.bench?.first', 30000)) { console.log(kind, page, 'DID NOT START'); await tab.close(); continue; }
    await sleep(2500);
    const processes = browser.processes(), pids = processes.map(p => String(p[0])), other = top(pids);
    await sleep(700); // top needs a moment for its first sample
    const a = state(processes), pa = ps(pids);
    await sleep(SECONDS * 1000);
    const b = state(processes), pb = ps(pids), seconds = (b.t - a.t) / 1e9, t = await other;
    const meter = q => ([...b.p].reduce((n, [pid, x]) => n + x[q] - (a.p.get(pid)?.[q] || 0), 0) / 1e6 / seconds).toFixed(0).padStart(5);
    console.log(`${kind} ${page.padEnd(20)} CPU time ms/s: meter ${meter('ns')}, ps ${((pb - pa) * 1000 / seconds).toFixed(0).padStart(5)}   M instr/s: meter ${meter('instructions')}, top ${t.instructions.toFixed(0).padStart(5)}   M cycles/s: meter ${meter('cycles')}, top ${t.cycles.toFixed(0).padStart(5)}`);
    await tab.close();
}
await browser.close();
server.stop();
process.exit(0);
