#!/usr/bin/env node
/*
 * Is the warm-up long enough?
 *   node over-time.mjs [chrome|firefox] [--density 2] [--pages wingbeat-character,css-character] [--seconds 12]
 * The work of the CPU every half a second, from entering the page, in millions of instructions per second: it should be steady after the first 2 s.
 * The browser is not left to calm down first, so in Firefox its own housekeeping can show up as a jump.
 */
import { open, sleep } from './browser.mjs';
import { state } from './meter.mjs';
import { serve } from './server.mjs';

const args = process.argv.slice(2), option = (name, otherwise) => { const i = args.indexOf(`--${name}`); return i < 0 ? otherwise : args.splice(i, 2)[1]; };
const density = +option('density', '1'), pages = option('pages', 'wingbeat-character,css-character').split(','), seconds = +option('seconds', '12'), kind = args.shift() || 'chrome';
const server = await serve(), browser = await open(kind, { density });
for (const page of ['none-character', ...pages]) {
    const tab = await browser.tab(), out = [];
    let a = state(browser.processes());
    const began = a.t;
    await tab.go(server.visit(`${page}.html`).url);
    while (a.t - began < (page === 'none-character' ? 3 : seconds) * 1e9) {
        await sleep(450);
        const b = state(browser.processes()), work = [...b.p].reduce((n, [pid, x]) => n + x.instructions - (a.p.get(pid)?.instructions || 0), 0);
        out.push(Math.round(work * 1e3 / (b.t - a.t)));
        a = b;
    }
    console.log(`${kind} ${density}x ${page.padEnd(24)} ${out.join(' ')}`);
    await tab.close();
}
await browser.close();
server.stop();
process.exit(0);
