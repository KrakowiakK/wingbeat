// The meter from meter.c for the scripts: compiled here when the program is missing.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const METER = fileURLToPath(new URL('meter', import.meta.url));
if (process.platform !== 'darwin') { console.error('The meter asks the macOS kernel, so the work of the CPU can be measured only on a Mac.'); process.exit(2); }
if (!existsSync(METER)) execFileSync('cc', ['-O2', '-o', METER, `${METER}.c`], { stdio: 'inherit' });

/** The state of processes ([pid, type] of browser.mjs) at this moment: t, the clock in ns, and p, the numbers of meter.c by pid. */
export const state = (processes) => { const s = JSON.parse(execFileSync(METER, processes.map(p => p[0])).toString()); return { t: s.t, p: new Map(s.processes.map(p => [p.pid, p])) }; };
