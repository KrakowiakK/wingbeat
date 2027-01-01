// Disposable browsers for the tests. No dependencies, Node 22+:
//   chrome      without a graphics card (CDP)
//   chrome-gpu  the same Chrome with a card: checks the route through WebGL
//   firefox     WebDriver BiDi
//   webkit      Safari's engine from Playwright, if it is installed globally or pointed to by PLAYWRIGHT=path
// COVER=directory: both Chromes save there which parts of the scripts they ran; cover.mjs puts the result together.
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const mac = process.platform === 'darwin';
export const PATHS = {
    chrome: process.env.CHROME || (mac ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome'),
    firefox: process.env.FIREFOX || (mac ? '/Applications/Firefox.app/Contents/MacOS/firefox' : '/usr/bin/firefox'),
};
PATHS['chrome-gpu'] = PATHS.chrome;
const playwright = () => {
    const here = createRequire(import.meta.url);
    let npm = '';
    try { npm = execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* no npm */ }
    for (const path of [process.env.PLAYWRIGHT, `${npm}/playwright`, `${npm}/playwright-core`]) {
        try { const { webkit } = here(path); if (existsSync(webkit.executablePath())) return webkit; } catch { /* not there */ }
    }
    return null;
};
export const available = () => [...Object.keys(PATHS).filter(k => existsSync(PATHS[k]) && (k !== 'chrome-gpu' || mac)), ...(playwright() ? ['webkit'] : [])];
export const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
// Browsers still alive: process -> its directory. A test interrupted by a signal or an exception closes them itself; Playwright cleans up its WebKit
// the same way.
const alive = new Map();
const bury = (child) => { child.kill('SIGKILL'); try { rmSync(alive.get(child), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temporary directory */ } alive.delete(child); };
process.on('exit', () => { for (const child of [...alive.keys()]) bury(child); });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1));

/**
 * A script taken from V8's compilation cache counts only function calls, without the branches inside: a page loaded for the second time would look
 * fully covered.
 */
const NOCACHE = '--js-flags=--no-compilation-cache';
/**
 * Outside a Mac Chrome may smooth small text with coloured edges (LCD, ClearType), but only as long as it stands still: on a moving layer it smooths
 * in grey, and so does the engine. The reference has to be grey too, otherwise the tests would compare the colour of the edges instead of the
 * letters. createImageBitmap does not know this switch, so a small still text in the background of a picture keeps its colours, as on a real page.
 */
const GREY = '--disable-lcd-text';
/**
 * V8 counters on the page and in its workers. They are lost with the worker and when moving to another page, so we collect them every 100 ms and
 * before every move; each read resets them in the browser, and here they add up. A worker waits for its counters to be switched on before it starts.
 */
async function counters(send, on) {
    const seen = new Map(); // the script's address, the function and the shape of its ranges -> how many times each range ran
    const threads = new Map(); // session (undefined is the page) -> a promise that the thread is gone
    const watch = (session) => {
        let bye;
        threads.set(session, Object.assign(new Promise((r) => { bye = r; }), { bye }));
        const all = [['Profiler.enable'], ['Profiler.startPreciseCoverage', { callCount: true, detailed: true }], ['Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }], ...(session ? [['Runtime.runIfWaitingForDebugger']] : [])];
        return Promise.all(all.map(([method, params]) => Promise.race([threads.get(session), send(method, params, session).catch(() => {})])));
    };
    const take = () => Promise.all([...threads].map(async ([session, gone]) => {
        const read = await Promise.race([gone, send('Profiler.takePreciseCoverage', {}, session).catch(() => {})]);
        for (const { url, functions } of read?.result || []) if (url.includes('.js')) for (const { functionName, isBlockCoverage, ranges } of functions) {
            const key = JSON.stringify([url, functionName, isBlockCoverage, ranges.map(r => [r.startOffset, r.endOffset, +(r.count > 0)])]);
            const sums = seen.get(key) || seen.set(key, ranges.map(() => 0)).get(key);
            ranges.forEach((r, i) => { sums[i] += r.count; });
        }
    }));
    on['Target.attachedToTarget'] = ({ sessionId }) => watch(sessionId);
    on['Target.detachedFromTarget'] = ({ sessionId }) => { threads.get(sessionId)?.bye(); threads.delete(sessionId); };
    await watch();
    let going = true;
    const loop = (async () => { while (going) { await take(); await sleep(100); } })();
    /** The last read, saved in the file layout of NODE_V8_COVERAGE. */
    const save = async (file) => {
        going = false;
        await loop; await take();
        const scripts = {};
        for (const [key, sums] of seen) { const [url, functionName, isBlockCoverage, ranges] = JSON.parse(key); (scripts[url] ||= []).push({ functionName, isBlockCoverage, ranges: ranges.map(([startOffset, endOffset], i) => ({ startOffset, endOffset, count: sums[i] })) }); }
        mkdirSync(process.env.COVER, { recursive: true });
        writeFileSync(join(process.env.COVER, file), JSON.stringify({ result: Object.entries(scripts).map(([url, functions]) => ({ url, functions })) }));
    };
    return { take, save };
}

/** Keys by their names in KeyboardEvent.key: the code of the key for Chrome and the sign that stands for it in WebDriver (Firefox). */
const KEYS = {
    Tab: [9, '\uE004'], Enter: [13, '\uE007', '\r'], Escape: [27, '\uE00C'], ' ': [32, ' ', ' '], PageUp: [33, '\uE00E'], PageDown: [34, '\uE00F'], End: [35, '\uE010'], Home: [36, '\uE011'],
    ArrowLeft: [37, '\uE012'], ArrowUp: [38, '\uE013'], ArrowRight: [39, '\uE014'], ArrowDown: [40, '\uE015'],
};
/**
 * A film out of screenshots, for browsers that do not hand over their frames: fewer than were shown, a few to sixty a second. A screenshot of
 * Firefox now and then waits 10 s for something, and the canvases painted by workers are then missing from it, though not from the screen: it is
 * left out. It happens far less often with 60 pictures a second than with one after the other, which made 500. There is always at least one frame, if
 * need be the one after the work.
 */
const shots = shot => async (work) => {
    const [frames, times] = [[], []];
    let going = true;
    const done = work().finally(() => { going = false; });
    while (going || !frames.length) { const began = Date.now(); const frame = await shot(); if (Date.now() - began < 8000) { times.push(began); frames.push(frame); } await sleep(Math.max(0, began + 16 - Date.now())); }
    await done;
    return Object.assign(frames, { times });
};

async function openWebkit(width, height, dpr) {
    const browser = await playwright().launch();
    const logs = [];
    const scripts = [];
    let page = null;
    const view = async (w, h, d, javaScriptEnabled = true) => { // the density of the screen is set when the tab is opened
        await page?.context().close();
        page = await (await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: d, javaScriptEnabled })).newPage();
        for (const content of scripts) await page.addInitScript({ content });
        page.on('console', m => logs.push(m.text()));
        page.on('pageerror', e => logs.push(`EXCEPTION ${e.message}`));
    };
    await view(width, height, dpr);
    return {
        kind: 'webkit', logs, view,
        close: () => browser.close(),
        before: async (source) => { scripts.push(source); await page.addInitScript({ content: source }); },
        scripts: on => view(width, height, dpr, on),
        calm: on => page.emulateMedia({ reducedMotion: on ? 'reduce' : 'no-preference' }),
        print: on => page.emulateMedia({ media: on ? 'print' : null }),
        go: to => page.goto(to),
        run: code => page.evaluate(`(async()=>(${code}))()`),
        shot: async () => (await page.screenshot()).toString('base64'),
        film: work => shots(async () => (await page.screenshot()).toString('base64'))(work),
        media: ({ dark = false, forced = false, calm = false }) => page.emulateMedia({ colorScheme: dark ? 'dark' : 'light', forcedColors: forced ? 'active' : 'none', reducedMotion: calm ? 'reduce' : 'no-preference' }),
        pointer: async (type, x, y, finger = false) => { if (finger) throw new Error('a finger only in Chrome and Firefox'); await page.mouse.move(x, y); if (type !== 'move') await page.mouse[type](); },
        key: name => page.keyboard.press({ ' ': 'Space', Tab: mac ? 'Alt+Tab' : 'Tab' }[name] ?? name), // on a Mac Tab alone goes only to text fields
    };
}

/**
 * dpr: the density of the screen. view() can change it later, but Chrome chooses at the start whether to fit letters to the pixels (on a dense
 * screen it does not), and with a density changed later it does so in an SVG image and not on the page. So a test that compares text on a dense
 * screen opens a browser of its own.
 * real: the browser itself believes in the density, as on a computer with such a screen, and lays boxes on whole pixels of the screen. With a density
 * that only a test has set it lays them on whole CSS px. For pixel tests at 2 and 3 in Chrome and Firefox; the WebKit of Playwright knows only the
 * second way. view() with the same density, or without one, keeps it.
 * colour: Chrome may smooth letters in colour, if the system says so, see GREY.
 * prefs: additional Firefox settings (lines of the user.js file).
 */
export async function open(kind, { width = 1000, height = 700, dpr = 1, real = false, colour = false, prefs = '' } = {}) {
    if (kind === 'webkit') return openWebkit(width, height, dpr);
    const dir = mkdtempSync(join(tmpdir(), 'motion-test-'));
    const chrome = kind.startsWith('chrome');
    if (!chrome) writeFileSync(join(dir, 'user.js'), 'user_pref("remote.active-protocols", 1);user_pref("datareporting.policy.dataSubmissionEnabled", false);user_pref("browser.shell.checkDefaultBrowser", false);' + (real ? `user_pref("layout.css.devPixelsPerPx", "${dpr}");` : '') + prefs);
    const child = spawn(PATHS[kind], chrome
        ? ['--headless=new', ...(colour ? [] : [GREY]), ...(dpr === 1 ? [] : [`--force-device-scale-factor=${dpr}`]), ...(kind === 'chrome' ? ['--disable-gpu'] : []), ...(process.env.COVER ? [NOCACHE] : []), '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--hide-scrollbars', 'about:blank']
        : ['--headless', '--no-remote', '--profile', dir, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
    alive.set(child, dir);
    const base = await new Promise((done, bad) => {
        let text = '';
        child.stderr.on('data', (d) => { text += d; const m = text.match(/ws:\/\/([\d.:]+)/); if (m) done(m[1]); });
        setTimeout(() => { bad(new Error(`${kind} does not answer`)); if (!text.includes('ws://')) bury(child); }, 25000).unref();
    });
    const url = chrome ? (await (await fetch(`http://${base}/json`)).json()).find(t => t.type === 'page').webSocketDebuggerUrl : `ws://${base}/session`;
    const ws = new WebSocket(url);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0;
    const waiting = new Map();
    const logs = [];
    let frame = null;
    let held = false; // a button of the mouse
    const own = d => real && (d === undefined || d === dpr); // the density stays as the browser has it
    const on = {};
    ws.onmessage = ({ data }) => {
        const m = JSON.parse(data);
        if (m.id != null) { const [ok, bad] = waiting.get(m.id); waiting.delete(m.id); (m.error ? bad(new Error(JSON.stringify(m.error) + (m.message || ''))) : ok(m.result)); return; }
        if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.args.map(a => a.value ?? a.description).join(' '));
        if (m.method === 'Runtime.exceptionThrown') logs.push(`EXCEPTION ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
        if (m.method === 'Page.screencastFrame') frame?.(m.params);
        on[m.method]?.(m.params);
        if (m.method === 'log.entryAdded') logs.push(`${m.params.type === 'javascript' ? 'EXCEPTION ' : ''}${m.params.text}`);
    };
    /** Commands of the browser: CDP in Chrome, WebDriver BiDi in Firefox. */
    const send = (method, params = {}, sessionId = undefined) => new Promise((ok, bad) => { id += 1; waiting.set(id, [ok, bad]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
    let cover = null;
    const close = async () => {
        await cover?.save(`${kind}-${process.pid}-${child.pid}.json`);
        const gone = new Promise((r) => { child.once('exit', r); });
        ws.close(); child.kill();
        await Promise.race([gone, sleep(4000)]);
        bury(child);
    };
    if (chrome) {
        await send('Page.enable'); await send('Runtime.enable');
        if (process.env.COVER) cover = await counters(send, on);
        const view = (w, h, d) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: own(d) ? 0 : d, mobile: false });
        await view(width, height, dpr);
        return {
            kind, logs, close, view, send, pid: child.pid,
            before: (source) => send('Page.addScriptToEvaluateOnNewDocument', { source }),
            scripts: (on) => send('Emulation.setScriptExecutionDisabled', { value: !on }),
            /** What a screen reader will read. */
            read: async () => (await send('Accessibility.getFullAXTree')).nodes.filter(n => !n.ignored && n.role?.value === 'StaticText').map(n => n.name.value),
            calm: (on) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] }),
            print: (on) => send('Emulation.setEmulatedMedia', { media: on ? 'print' : '' }),
            crash: () => send('Browser.crashGpuProcess'),
            /** All the frames the browser showed in the meantime. On a busy computer Chrome hands them over in a different order than it showed them. */
            film: async (work) => {
                const frames = []; // the result has their times too, in ms, as Date.now() gives them
                frame = ({ data, sessionId, metadata }) => { frames.push([metadata.timestamp, data]); send('Page.screencastFrameAck', { sessionId }); };
                await send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
                await work();
                await send('Page.stopScreencast');
                frames.sort(([a], [z]) => a - z);
                return Object.assign(frames.map(([, data]) => data), { times: frames.map(([at]) => at * 1000) });
            },
            /** What the page learns about the system. Every call sets all of it. */
            media: ({ dark = false, forced = false, calm = false }) => send('Emulation.setEmulatedMedia', { features: [['prefers-color-scheme', dark ? 'dark' : 'light'], ['forced-colors', forced ? 'active' : 'none'], ['prefers-reduced-motion', calm ? 'reduce' : 'no-preference']].map(([name, value]) => ({ name, value })) }),
            /** Real input, as if from a hand: type is down, move or up. */
            pointer: (type, x, y, finger = false) => {
                if (finger) return send('Input.dispatchTouchEvent', { type: { down: 'touchStart', move: 'touchMove', up: 'touchEnd' }[type], touchPoints: type === 'up' ? [] : [{ x, y }] });
                if (type !== 'move') held = type === 'down';
                return send('Input.dispatchMouseEvent', { type: { down: 'mousePressed', move: 'mouseMoved', up: 'mouseReleased' }[type], x, y, button: type === 'move' && !held ? 'none' : 'left', buttons: held ? 1 : 0, clickCount: type === 'move' ? 0 : 1 });
            },
            key: async (name) => {
                const [windowsVirtualKeyCode, , text] = KEYS[name];
                for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: name, code: name === ' ' ? 'Space' : name, windowsVirtualKeyCode, ...(type === 'keyDown' && text ? { text } : {}) });
            },
            go: async (to) => {
                await cover?.take();
                await send('Page.navigate', { url: to });
                // A fixed pause is not enough on a busy computer: first the whole document has to be there.
                for (const end = Date.now() + 15000; Date.now() < end; await sleep(20)) {
                    const { result } = await send('Runtime.evaluate', { expression: 'document.readyState' }).catch(() => ({}));
                    if (result && result.value !== 'loading') break;
                }
                await sleep(350);
            },
            run: async (code) => { const r = await send('Runtime.evaluate', { expression: `(async()=>(${code}))()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; },
            shot: async () => (await send('Page.captureScreenshot')).data,
        };
    }
    await send('session.new', { capabilities: {} });
    await send('session.subscribe', { events: ['log.entryAdded'] });
    const { context } = (await send('browsingContext.getTree')).contexts[0];
    const view = (w, h, d) => send('browsingContext.setViewport', { context, viewport: { width: w, height: h }, devicePixelRatio: own(d) ? null : d });
    await view(width, height, dpr);
    const act = (type, id, actions, parameters) => send('input.performActions', { context, actions: [{ type, id, actions, ...(parameters && { parameters }) }] });
    // Firefox sometimes deadlocks on a screenshot with a worker: it stands still for an even 10 s and returns an empty canvas. The next picture
    // is fine.
    const shot = async () => {
        for (let i = 0; ; i += 1) {
            const began = Date.now();
            const { data } = await send('browsingContext.captureScreenshot', { context });
            if (Date.now() - began < 9500 || i === 2) return data;
        }
    };
    return {
        kind, logs, close, view, send, pid: child.pid, shot,
        film: shots(shot),
        pointer: (type, x, y, finger = false) => act('pointer', finger ? 'finger' : 'mouse', [{ type: 'pointerMove', x: Math.round(x), y: Math.round(y) }, ...(type === 'move' ? [] : [{ type: type === 'down' ? 'pointerDown' : 'pointerUp', button: 0 }])], { pointerType: finger ? 'touch' : 'mouse' }),
        key: name => act('key', 'keys', [{ type: 'keyDown', value: KEYS[name][1] }, { type: 'keyUp', value: KEYS[name][1] }]),
        before: (source) => send('script.addPreloadScript', { functionDeclaration: `()=>{${source}}` }),
        go: async (to) => { await send('browsingContext.navigate', { context, url: to, wait: 'complete' }); },
        run: async (code) => { const r = await send('script.evaluate', { expression: `(async()=>JSON.stringify(await (${code})))()`, target: { context }, awaitPromise: true }); if (r.type === 'exception') throw new Error(r.exceptionDetails.text); return r.result.value === undefined ? undefined : JSON.parse(r.result.value); },
    };
}
