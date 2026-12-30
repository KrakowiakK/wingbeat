#!/usr/bin/env node
/*
 * Measures the work of the CPU:
 *   node measure.mjs <chrome|firefox> [--scenes a,b] [--who a,b] [--density 1,2] [--rounds 1] [--first-round 0] [--warmup 2] [--measure 6] [--frames 1.5]
 *                    [--out result.json] [--seed 1]
 * or how long it takes from entering the page to the first frame of motion:
 *   node measure.mjs <chrome|firefox> --start [--link slow|fast] …
 * The browser has no window and no graphics card. It is a new one for every round and density, and every visit is a new tab and a new process. In a round
 * everybody starts once per scene, in a random but repeatable order, and among them the same page without motion ("none"). A name with an ending, for example
 * wingbeat#2, is a second measurement of the same contestant: the noise. The raw result goes to the file after every visit, and visits that are already in the
 * file are skipped. summary.mjs subtracts "none".
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { open, sleep, until } from './browser.mjs';
import { CONTESTANTS, fits } from './contestants.mjs';
import { state } from './meter.mjs';
import { SCENES, random } from './scenes.mjs';
import { serve } from './server.mjs';

const args = process.argv.slice(2);
const option = (name, otherwise) => { const i = args.indexOf(`--${name}`); return i < 0 ? otherwise : args.splice(i, 2)[1]; };
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 && !!args.splice(i, 1); };
const scenes = option('scenes', Object.keys(SCENES).join(',')).split(',');
const who = option('who', Object.keys(CONTESTANTS).filter(id => id !== 'none').join(',')).split(',');
const densities = option('density', '1').split(',').map(Number);
const rounds = +option('rounds', '1'), firstRound = +option('first-round', '0');
const warmup = +option('warmup', '2') * 1000, time = +option('measure', '6') * 1000, film = +option('frames', '1.5') * 1000;
const onlyStart = flag('start'), link = option('link', onlyStart ? 'slow' : 'fast'), mode = onlyStart ? 'start' : 'work';
const out = option('out', ''), chance = random(+option('seed', String(Date.now() % 1e6)));
const kind = args.shift() || 'chrome', firefox = kind === 'firefox';
const unknown = [...args, ...scenes.filter(s => !SCENES[s]), ...who.filter(w => !CONTESTANTS[w.split('#')[0]]), ...['chrome', 'firefox'].includes(kind) ? [] : [kind]];
if (unknown.length) { console.error(`Unknown name or option: ${unknown.join(', ')}`); process.exit(2); }

const shuffle = (list) => { const o = [...list]; for (let i = o.length - 1; i > 0; i -= 1) { const k = Math.floor(chance() * (i + 1)); [o[i], o[k]] = [o[k], o[i]]; } return o; };
const server = await serve({ fast: null, slow: { ms: 40, mbit: 10 } });
const results = out && existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : [];
let browser = null, inside = null; // the browser of this round and density, and a function that runs code in its own window; see fresh()

/**
 * A recording. Gives a function that ends it and returns { frames, entered }: the moments (ms) when the browser put a frame together and sent it to the screen,
 * and the moment of entering the page on the same clock (only with --start, only in Chrome).
 * Chrome: the display being painted in the GPU process; Firefox: composites in the Renderer thread.
 */
async function record() {
    if (firefox) {
        await inside('Services.profiler.StartProfiler(2000000, 100, ["nostacksampling"], ["Renderer"])');
        return async () => ({ frames: await inside(`(async()=>{const p=await Services.profiler.getProfileDataAsync(),out=[];const go=(q)=>{for(const t of q.threads)if(t.name==='Renderer'){const s=t.markers.schema;for(const d of t.markers.data)if(/^Composite #/.test(t.stringTable[d[s.name]])&&d[s.startTime]!=null&&d[s.phase]!==3)out.push(q.meta.startTime+d[s.startTime])}for(const c of q.processes||[])go(c)};go(p);await Services.profiler.StopProfiler();return out.sort((x,y)=>x-y)})()`), entered: null });
    }
    const events = [];
    const done = new Promise((r) => {
        browser.listeners.add(function listen(m) {
            if (m.method === 'Tracing.dataCollected') events.push(...m.params.value);
            if (m.method === 'Tracing.tracingComplete') { browser.listeners.delete(listen); r(); }
        });
    });
    await browser.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { recordMode: 'recordAsMuchAsPossible', includedCategories: ['viz', ...(onlyStart ? ['blink.user_timing'] : [])], excludedCategories: ['*'] } });
    return async () => {
        await browser.send('Tracing.end');
        await done;
        // For the start only frames of the page and its workers count (client 0 is the frame of the browser, and in it the loading throbber turns)
        if (onlyStart) return { frames: events.filter(e => e.name === 'Surface::CommitFrame' && !/FrameSinkId\(0,/.test(e.args.SurfaceId)).map(e => e.ts / 1000).sort((x, y) => x - y), entered: events.filter(e => e.name === 'navigationStart' && /localhost/.test(e.args?.data?.documentLoaderURL || '')).at(-1)?.ts / 1000 };
        return { frames: events.filter(e => e.name === 'Display::DrawAndSwap' && (e.ph === 'X' || e.ph === 'B')).map(e => e.ts / 1000).sort((x, y) => x - y) };
    };
}
/** Two composites closer than 10 ms land in the same refresh of the screen (60 Hz), so they count once. */
const refreshes = list => list.reduce((o, x) => (o.length && x - o.at(-1) < 10 ? o : [...o, x]), []);

/** Work between two states of the processes, per second. */
function compare(w, processes, before, a, b, warmed) {
    const seconds = (b.t - a.t) / 1e9, sum = { instructions: 0, instructionsP: 0, cycles: 0, ns: 0, nj: 0 }, byType = {}, threads = {};
    let mainThread = 0, memory = 0;
    // The work from entering the page to the beginning of the measurement: download, compilation, preparing images and the warm-up. A process that was not there before counts from zero.
    w.startup = { seconds: (a.t - before.t) / 1e9, moving: w.id === 'none' ? 0 : warmed / 1000, instructions: 0, cpu: 0 };
    for (const [pid, type] of processes) {
        const [x, y, x0] = [a.p.get(pid), b.p.get(pid), before.p.get(pid)];
        if (!x || !y) continue;
        w.startup.instructions += (x.instructions - (x0?.instructions || 0)) / 1e6;
        w.startup.cpu += (x.ns - (x0?.ns || 0)) / 1e6;
        for (const q of Object.keys(sum)) sum[q] += (y[q] - x[q]) / 1e6 / seconds;
        memory += y.mb;
        const o = byType[type] ||= [0, 0, 0];
        o[0] += (y.instructions - x.instructions) / 1e6 / seconds;
        o[1] += (y.ns - x.ns) / 1e6 / seconds;
        o[2] += y.mb;
        const was = new Map(x.threads.map(q => [q[0], q[2]]));
        for (const [id, name, ns] of y.threads) {
            const d = (ns - (was.get(id) || 0)) / 1e6 / seconds, key = `${type}/${name || '?'}`;
            if (d > .05) threads[key] = (threads[key] || 0) + d;
            if (/CrRendererMain/.test(name) || (firefox && type === 'tab' && name === 'MainThread')) mainThread = Math.max(mainThread, d);
        }
    }
    // millions per second; ms of CPU time per second; mJ per second; MB
    Object.assign(w, { seconds, instructions: sum.instructions, instructionsP: sum.instructionsP, cycles: sum.cycles, cpu: sum.ns, energy: sum.nj, memory, mainThread, processes: byType, threads });
}

async function visit(name, scene, { warm = warmup, work = time, recorded = film } = {}) {
    const [id] = name.split('#'), v = server.visit(`${id}-${scene}.html`, link), tab = await browser.tab();
    const w = { browser: kind, id: name, scene, density: browser.density, link, mode, at: Date.now() };
    const downloaded = () => { w.files = v.downloaded(); w.bytes = w.files.reduce((n, f) => n + f[1], 0); };
    const before = !onlyStart && state(browser.processes()), recording = onlyStart && await record();
    await tab.go(v.url);
    if (id === 'none') { await until(tab, 'document.readyState==="complete"'); await sleep(300); } else if (!await until(tab, 'window.bench?.first', 30000)) {
        w.error = `did not start: ${tab.logs.join(' | ')}`;
        if (recording) await recording();
        await tab.close();
        return w;
    }
    const began = performance.now();
    w.first = await tab.run('window.bench?.first ?? null');
    if (onlyStart) {
        // The first frame of motion: the beginning of the first run of seven refreshes without a gap longer than 45 ms. It is a moment from the screen, not what the page says (first).
        await sleep(400);
        const { frames, entered } = await recording(), t = refreshes(frames);
        const i = t.findIndex((x, j) => j + 6 < t.length && t.slice(j + 1, j + 7).every((y, q) => y - t[j + q] < 45));
        const from = firefox ? await tab.run('performance.timeOrigin') : entered;
        if (process.env.MOMENTS) w.moments = t.map(x => Math.round(x - from));
        w.start = i < 0 ? null : t[i] - from;
        downloaded();
        w.logs = tab.logs.slice(0, 3);
        await tab.close();
        return w;
    }
    downloaded();
    if (work) {
        await sleep(warm);
        const processes = browser.processes(), a = state(processes), warmed = performance.now() - began;
        await sleep(work);
        compare(w, processes, before, a, state(processes), warmed);
    }
    // Wingbeat does not send a frame in which everything has moved by less than 0.1 px. painted: how many frames it computed, that is whether it really keeps up.
    const counter = 'bench.player.stats().then(s=>[s.drawn,performance.now()])';
    if (recorded) {
        const d0 = id === 'wingbeat' && await tab.run(counter), stop = await record();
        await sleep(recorded);
        if (d0) { const d1 = await tab.run(counter); w.painted = (d1[0] - d0[0]) / (d1[1] - d0[1]) * 1000; }
        const { frames } = await stop();
        // The rate comes from the moments of the frames and not from the time asked for, because the first recording in Chrome can take 10 s longer.
        const t = refreshes(frames), length = t.at(-1) - t[0], gaps = t.slice(1).map((x, i) => x - t[i]);
        w.fps = length > .7 * recorded ? (t.length - 1) / length * 1000 : t.length / (recorded / 1000);
        if (process.env.MOMENTS) w.moments = frames.map(x => +(x - frames[0]).toFixed(2));
        if (gaps.length) w.longestGap = Math.max(...gaps);
    }
    // Whether anybody has lowered the quality: how many pixels of a canvas there are per CSS pixel, and in Wingbeat also the quality level and all its changes (0 is no graphics card, from 1 up the quality falls)
    w.canvases = await tab.run('[...document.querySelectorAll("canvas")].map(c=>+(c.width/(c.getBoundingClientRect().width||1)).toFixed(2))');
    if (id === 'wingbeat') { w.level = await tab.run('bench.player.stats().then(s=>s.level)'); w.levels = await tab.run('bench.levels'); }
    w.logs = tab.logs.slice(0, 3);
    await tab.close();
    return w;
}

/**
 * A new browser, and visits for its own start that nobody counts. Exactly 30 s after its start Firefox takes up the housekeeping it has put off (about 10 billion
 * instructions in a few seconds, as much as 15-20 s of a light scene), and Chrome finishes its own after a few seconds. Whoever met that moment would come out
 * several times worse, so the measurement begins only after it.
 */
const CALM = firefox ? 42000 : 12000;
async function fresh(density) {
    const began = performance.now();
    browser = await open(kind, { density, privileged: firefox, noThrobber: onlyStart });
    if (firefox) {
        const { contexts } = await browser.send('browsingContext.getTree', { 'moz:scope': 'chrome' });
        inside = async (code) => {
            const r = await browser.send('script.evaluate', { expression: `(async()=>JSON.stringify(await (${code})))()`, target: { context: contexts[0].context }, awaitPromise: true });
            if (r.type === 'exception') throw new Error(r.exceptionDetails.text);
            return r.result.value && JSON.parse(r.result.value);
        };
    }
    const chrome = ({ gpu: { featureStatus: f } }) => `compositing ${f.gpu_compositing}, canvas ${f['2d_canvas']}, rasterization ${f.rasterization}, WebGL ${f.webgl}`;
    const composes = firefox ? await inside('windowUtils.layerManagerType') : chrome(await browser.send('SystemInfo.getInfo'));
    if (!/disabled_software|WebRender \(Software/.test(composes)) throw new Error(`the graphics card composes the image: ${composes}`);
    console.log(`${kind}, density ${density}: ${composes}; load of the computer ${loadavg().map(x => x.toFixed(1)).join(' ')}`);
    await sleep(2500);
    for (const [id, scene] of [['wingbeat', 'character'], ['none', 'character'], ['css', 'crowd']]) await visit(id, scene, { warm: 1000, work: 1000, recorded: id === 'wingbeat' ? 500 : 0 });
    await sleep(Math.max(0, CALM - (performance.now() - began)));
}

const line = (w) => {
    const number = (v, n, digits = 0) => (v ?? 0).toFixed(digits).padStart(n), size = `${number(w.bytes / 1024, 5)} KB`;
    const said = w.error ? ` ${w.error}`
        : onlyStart ? ` motion ${(w.start ?? NaN).toFixed(0).padStart(5)} ms  the page says ${number(w.first, 5)} ms  ${size}`
            : ` ${number(w.cycles, 6)} M cycles/s ${number(w.instructions, 6)} M instr/s ${number(w.cpu, 5)} ms/s  main ${number(w.mainThread, 4)}  ${number(w.memory, 5)} MB  ${number(w.fps, 5, 1)} fps  startup ${number(w.startup?.instructions, 6)} M  ${size}`;
    const lowered = w.level > 0 || w.canvases?.some(q => q < w.density) ? `  QUALITY LOWERED: level ${w.level ?? '–'}, density ${w.canvases}` : '';
    return `${kind} ${w.density}x ${w.scene.padEnd(9)} ${w.id.padEnd(20)}${said}${lowered}${w.logs?.length ? `  ! ${w.logs[0].slice(0, 120)}` : ''}`;
};
const known = (round, density, scene, id) => results.some(x => x.round === round && x.density === density && x.scene === scene && x.id === id && x.browser === kind && x.link === link && x.mode === mode && !x.error);
for (let round = firstRound; round < firstRound + rounds; round += 1) for (const density of densities) {
    const everybody = [...(onlyStart ? [] : ['none']), ...who.filter(id => id !== 'none')];
    const list = scenes.flatMap(scene => shuffle(everybody.filter(id => fits(id.split('#')[0], scene))).map(id => [scene, id])).filter(([scene, id]) => !known(round, density, scene, id));
    if (!list.length) continue;
    await fresh(density);
    for (const [scene, id] of list) {
        let w = await visit(id, scene);
        if (w.error) w = { ...await visit(id, scene), retried: w.error };
        w.round = round;
        w.load = loadavg()[0];
        results.push(w);
        if (out) writeFileSync(out, JSON.stringify(results));
        console.log(line(w));
    }
    await browser.close();
}
server.stop();
process.exit(0);
