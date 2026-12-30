#!/usr/bin/env node
/*
 * Tables from the measurements of measure.mjs:
 *   node summary.mjs <result.json…> [--join all.json]       --join also writes all the visits together to one file
 * From every visit it subtracts the page without motion of the same round, scene, density and browser. A number is the median of the rounds, in brackets the
 * smallest and the largest.
 * The order is decided by CYCLES and not by instructions: Wingbeat does fewer instructions per cycle than the others (in the race of 2026-12-30 a median of 1.4,
 * css 3.3, dotLottie 6.3), so instructions alone would flatter it. Cycles depend a little on the cores the system chose for the work (the column "fast":
 * which part of the instructions ran on the performance cores), instructions do not.
 * "× wb" divides numbers of the same round by those of Wingbeat, so common disturbances cancel out; when the range contains 1, there is no difference to announce (≈).
 */
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2), join = args.indexOf('--join'), target = join < 0 ? null : args.splice(join, 2)[1];
if (!args.length) { console.error('Which results? node summary.mjs <result.json…> [--join all.json]'); process.exit(2); }
const key = x => [x.browser, x.link, x.mode, x.density, x.scene, x.id, x.round].join(' '), visits = new Map();
for (const file of args) for (const x of JSON.parse(readFileSync(file, 'utf8'))) { const s = visits.get(key(x)); if (!s || (s.at < x.at && !x.error)) visits.set(key(x), x); }
const all = [...visits.values()];
if (target) writeFileSync(target, `[\n${all.map(x => JSON.stringify(x)).join(',\n')}\n]\n`);

const median = (list) => { const s = list.filter(Number.isFinite).sort((x, y) => x - y), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : NaN; };
const number = (v, width, digits = 0) => (Number.isFinite(v) ? v.toFixed(digits) : '–').padStart(width);
const range = (list, width, digits = 0) => { const s = list.filter(Number.isFinite); return (s.length > 1 ? `[${Math.min(...s).toFixed(digits)}–${Math.max(...s).toFixed(digits)}]` : '').padEnd(width); };
const groups = (list) => {
    const g = new Map();
    for (const x of list) { const k = [x.browser, x.density, x.scene, x.link].join(' '); if (!g.has(k)) g.set(k, []); g.get(k).push(x); }
    return [...g].sort((p, q) => (p[0] < q[0] ? -1 : 1));
};
const nth = n => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
const HEAD = `  ${'contestant'.padEnd(20)}${'M cycles/s'.padStart(12)} ${'[from–to]'.padEnd(14)}${'× wb'.padStart(7)} ${'[from–to]'.padEnd(13)}${'M instr/s'.padStart(12)} ${'[from–to]'.padEnd(14)}${'× wb'.padStart(7)}${'fast'.padStart(8)}${'cycles/frame'.padStart(13)}${'ms/s'.padStart(7)} ${'[from–to]'.padEnd(12)}${'main thr.'.padStart(10)}${'fps'.padStart(9)}${'gap'.padStart(8)}${'startup M'.padStart(12)}${'mJ/s'.padStart(7)}${'MB'.padStart(6)}${'KB gzip'.padStart(8)}`;

const verdicts = [];
for (const [k, list] of groups(all.filter(x => x.mode === 'work'))) {
    const [browser, density, scene] = k.split(' '), none = new Map(list.filter(x => x.id === 'none').map(x => [x.round, x]));
    console.log(`\n${browser}, density ${density}, scene ${scene}, rounds ${new Set(list.map(x => x.round)).size}   (above the page without motion)\n${HEAD}`);
    const rows = [...new Set(list.map(x => x.id))].filter(id => id !== 'none').map((id) => {
        const m = list.filter(x => x.id === id && !x.error), failed = list.filter(x => x.id === id && x.error).length;
        const above = q => new Map(m.map(x => [x.round, none.has(x.round) && x[q] != null ? x[q] - none.get(x.round)[q] : NaN]));
        const once = x => (x?.startup ? x.startup.instructions - x.instructions * x.startup.moving : NaN); // done once: without what the motion cost during the warm-up anyway
        const lowered = m.filter(x => x.level > 0 || x.levels?.some(q => q[1] > 0)).length, fps = median(m.map(x => x.fps));
        return {
            id, fps, cycles: above('cycles'), instructions: above('instructions'), cpu: above('cpu'),
            fast: 100 * median(m.map(x => x.instructionsP / x.instructions)),
            main: median([...above('mainThread').values()]), energy: median([...above('energy').values()]), memory: median([...above('memory').values()]),
            gap: median(m.map(x => x.longestGap)), startup: median(m.map(x => once(x) - (none.get(x.round)?.startup?.instructions ?? NaN))), size: median(m.map(x => x.bytes / 1024)),
            notes: [
                failed && `DID NOT START ${failed}×`,
                lowered && `QUALITY LOWERED ${lowered}×`,
                m.some(x => x.canvases?.some(q => q < x.density)) && 'COARSER CANVAS',
                fps < 57 && (median(m.map(x => x.painted)) >= 57 ? 'skips frames without a visible change' : 'drops frames'),
            ].filter(Boolean),
        };
    });
    const wingbeat = rows.find(x => x.id === 'wingbeat');
    const times = (x, q) => (wingbeat ? [...x[q]].map(([round, v]) => v / wingbeat[q].get(round)) : []);
    for (const x of rows) { x.median = median([...x.cycles.values()]); x.times = times(x, 'cycles'); x.timesInstructions = times(x, 'instructions'); }
    const keepsUp = x => !x.notes.includes('drops frames');
    rows.sort((x, y) => keepsUp(y) - keepsUp(x) || x.median - y.median); // who drops frames does less work, so it cannot win: to the end
    for (const x of rows) {
        const t = x.times.filter(Number.isFinite), close = x.id !== 'wingbeat' && t.length > 1 && Math.min(...t) <= 1 && Math.max(...t) >= 1;
        const [cycles, instructions, cpu] = [x.cycles, x.instructions, x.cpu].map(q => [...q.values()]);
        console.log(`  ${x.id.padEnd(20)}${number(x.median, 12)} ${range(cycles, 14)}${`${close ? '≈' : ''}${number(median(t), 0, 2)}`.padStart(7)} ${range(t, 13, 2)}${number(median(instructions), 12)} ${range(instructions, 14)}${number(median(x.timesInstructions), 7, 2)}${`${number(x.fast, 0)}%`.padStart(8)}${number(x.median / x.fps, 13, 2)}${number(median(cpu), 7)} ${range(cpu, 12)}${number(x.main, 10, 1)}${number(x.fps, 9, 1)}${number(x.gap, 8, 1)}${number(x.startup < 0 ? NaN : x.startup, 12)}${number(x.energy, 7)}${number(x.memory, 6)}${number(x.size, 8)}${x.notes.length ? `  ${x.notes.join(', ')}` : ''}`);
    }
    const still = [...none.values()], of = q => still.map(x => x[q]);
    if (still.length) console.log(`  ${'the page alone'.padEnd(20)}${number(median(of('cycles')), 12)} ${range(of('cycles'), 14)}${' '.repeat(21)}${number(median(of('instructions')), 12)} ${range(of('instructions'), 14)}${' '.repeat(28)}${number(median(of('cpu')), 7)}`);
    const real = rows.filter(x => !x.id.includes('#')), place = real.findIndex(x => x.id === 'wingbeat');
    const byInstructions = [...real].sort((x, y) => keepsUp(y) - keepsUp(x) || median([...x.instructions.values()]) - median([...y.instructions.values()])).findIndex(x => x.id === 'wingbeat');
    const said = place < 0 ? `wingbeat does not take part; cheapest ${real[0]?.id}`
        : place > 0 ? `wingbeat ${nth(place + 1)} of ${real.length}; cheapest ${real[0].id} (wingbeat ${(1 / median(real[0].times)).toFixed(2)}×)`
            : `wingbeat 1st of ${real.length}${real[1] ? `; second ${real[1].id} ${median(real[1].times).toFixed(2)}×` : ''}`;
    verdicts.push(`  ${browser.padEnd(8)} ${density}x ${scene.padEnd(10)} ${said}${place >= 0 && byInstructions !== place ? `, by instructions ${nth(byInstructions + 1)}` : ''}`);
}
for (const [k, list] of groups(all.filter(x => x.mode === 'start'))) {
    const [browser, density, scene, link] = k.split(' ');
    console.log(`\nSTART ${browser}, density ${density}, scene ${scene}, ${link === 'slow' ? 'a link of 10 Mbit/s and 40 ms' : 'an unlimited link'}: ms from entering the page to the first frame of motion that the browser sent to the screen`);
    const rows = [...new Set(list.map(x => x.id))].map((id) => { const m = list.filter(x => x.id === id && !x.error); return { id, start: m.map(x => x.start ?? NaN), size: median(m.map(x => x.bytes / 1024)) }; }).sort((x, y) => median(x.start) - median(y.start));
    console.log(`  ${'contestant'.padEnd(20)}${'motion ms'.padStart(9)} ${'[from–to]'.padEnd(14)}${'KB gzip'.padStart(9)}`);
    for (const x of rows) console.log(`  ${x.id.padEnd(20)}${number(median(x.start), 9)} ${range(x.start, 14)}${number(x.size, 9)}`);
}
if (verdicts.length) console.log(`\nIn short, who uses the fewest CPU cycles (of those that do not drop frames)\n${verdicts.join('\n')}`);
