// A disposable browser without a window and without a graphics card: Chrome (CDP) or Firefox (WebDriver BiDi), every page in a new tab.
// Closes only the process that it started itself, by its PID. CHROME=/path and FIREFOX=/path point to other copies.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const sleep = ms => new Promise((r) => { setTimeout(r, ms); });
const PATHS = { chrome: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', firefox: process.env.FIREFOX || '/Applications/Firefox.app/Contents/MacOS/firefox' };
const PREFS = {
    'remote.active-protocols': 1, 'browser.shell.checkDefaultBrowser': false, 'browser.aboutwelcome.enabled': false, 'browser.preonboarding.enabled': false, 'datareporting.policy.dataSubmissionEnabled': false, 'app.update.enabled': false, 'extensions.update.enabled': false,
    'layers.acceleration.disabled': true, 'gfx.webrender.software': true, 'browser.sessionhistory.max_total_viewers': 0, 'browser.tabs.unloadOnLowMemory': false, 'network.dns.localDomains': '', 'dom.ipc.processPrelaunch.enabled': false, 'toolkit.telemetry.enabled': false, 'browser.newtabpage.enabled': false,
    // Fewer things that Firefox does in the background on its own: lists from the network, experiments, checking the connection
    'services.settings.server': 'data:,#remote-settings-dummy/v1', 'browser.search.update': false, 'browser.region.update.enabled': false, 'browser.region.network.url': '', 'app.normandy.enabled': false, 'messaging-system.rsexperimentloader.enabled': false, 'nimbus.rollouts.enabled': false, 'extensions.systemAddon.update.enabled': false, 'extensions.getAddons.cache.enabled': false,
    'browser.safebrowsing.malware.enabled': false, 'browser.safebrowsing.phishing.enabled': false, 'browser.safebrowsing.blockedURIs.enabled': false, 'browser.safebrowsing.downloads.enabled': false, 'network.captive-portal-service.enabled': false, 'network.connectivity-service.enabled': false, 'media.gmp-manager.updateEnabled': false, 'dom.push.connection.enabled': false,
};
const alive = new Map(); // process -> its profile directory
const bury = (child) => {
    const dir = alive.get(child);
    if (!dir) return;
    try { if (child.exitCode === null && execFileSync('ps', ['-o', 'command=', '-p', String(child.pid)]).toString().includes(dir)) child.kill('SIGKILL'); } catch { /* already gone */ }
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temporary directory */ }
    alive.delete(child);
};
process.on('exit', () => { for (const child of [...alive.keys()]) bury(child); });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1));

/** All the processes of this browser: [pid, type]. */
const tree = (root) => {
    const list = execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { maxBuffer: 1 << 26 }).toString().split('\n').map(x => x.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean).map(m => [+m[1], +m[2], m[3]]);
    const out = [[root, 'browser']], queue = [root];
    while (queue.length) {
        const parent = queue.shift();
        for (const [pid, ppid, command] of list) if (ppid === parent) { out.push([pid, command.match(/--type=([\w-]+)/)?.[1] || command.match(/(\w+)$/)?.[1] || '?']); queue.push(pid); }
    }
    return out;
};

/**
 * density belongs to the whole browser (a flag of Chrome, a setting of Firefox) and is not emulated in one tab. The window is always larger than the frame
 * of 1200×800, so that no part of the page falls outside of what the browser really puts together.
 * privileged: Firefox lets scripts into its own window. noThrobber: hides the interface of Firefox.
 */
export async function open(kind, { density = 1, privileged = false, noThrobber = false } = {}) {
    const firefox = kind === 'firefox', dir = mkdtempSync(join(tmpdir(), 'bench-'));
    if (firefox) writeFileSync(join(dir, 'user.js'), Object.entries({ ...PREFS, 'layout.css.devPixelsPerPx': String(density), ...(noThrobber && { 'toolkit.legacyUserProfileCustomizations.stylesheets': true }) }).map(([k, v]) => `user_pref("${k}", ${JSON.stringify(v)});`).join('\n'));
    // The loading throbber on the tab of Firefox is an animation on the screen too; it disappears when the start is measured
    if (firefox && noThrobber) { mkdirSync(join(dir, 'chrome')); writeFileSync(join(dir, 'chrome', 'userChrome.css'), '#navigator-toolbox,#sidebar-main,#statuspanel{display:none!important}'); }
    const child = spawn(PATHS[kind], firefox
        ? ['--headless', '--no-remote', '--profile', dir, '--remote-debugging-port=0', ...(privileged ? ['--remote-allow-system-access'] : []), 'about:blank']
        : ['--headless=new', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--window-size=1400,1000', `--force-device-scale-factor=${density}`, '--disable-features=BackForwardCache,Translate,OptimizationHints', '--disable-background-networking', '--disable-component-update', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, MOZ_HEADLESS_WIDTH: String(1400 * density), MOZ_HEADLESS_HEIGHT: String(1000 * density), ...(privileged && { MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' }) } });
    alive.set(child, dir);
    const base = await new Promise((ok, bad) => {
        let text = '';
        child.stderr.on('data', (x) => { text += x; const m = text.match(firefox ? /ws:\/\/[\d.:]+/ : /ws:\/\/\S+/); if (m) ok(m[0]); });
        child.once('error', bad);
        child.once('exit', () => bad(new Error(`${kind} has closed`)));
        setTimeout(() => bad(new Error(`${kind} does not answer`)), 60000).unref();
    });
    const ws = new WebSocket(firefox ? `${base}/session` : base);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0;
    const waiting = new Map(), listeners = new Set();
    ws.onmessage = ({ data }) => {
        const m = JSON.parse(data);
        if (m.id == null) { for (const listen of listeners) listen(m); return; }
        const [ok, bad] = waiting.get(m.id);
        waiting.delete(m.id);
        if (m.error) bad(new Error(JSON.stringify(m.error) + (m.message || ''))); else ok(m.result);
    };
    const send = (method, params = {}, sessionId = undefined) => new Promise((ok, bad) => { id += 1; waiting.set(id, [ok, bad]); ws.send(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) })); });
    if (firefox) { await send('session.new', { capabilities: {} }); await send('session.subscribe', { events: ['log.entryAdded'] }); }

    const firefoxTab = async (width, height) => {
        const logs = [], { context } = await send('browsingContext.create', { type: 'tab' });
        await send('browsingContext.setViewport', { context, viewport: { width, height } });
        await send('browsingContext.activate', { context });
        const listen = (m) => { if (m.method === 'log.entryAdded' && m.params.source?.context === context && m.params.level !== 'info' && m.params.level !== 'debug') logs.push(`${m.params.level}: ${m.params.text}`); };
        listeners.add(listen);
        return {
            logs,
            go: url => send('browsingContext.navigate', { context, url, wait: 'none' }),
            run: async (code) => { const r = await send('script.evaluate', { expression: `(async()=>JSON.stringify(await (${code})))()`, target: { context }, awaitPromise: true }); if (r.type === 'exception') throw new Error(r.exceptionDetails.text); return r.result.value === undefined ? undefined : JSON.parse(r.result.value); },
            // Firefox sometimes deadlocks on a screenshot with a worker for exactly 10 s and returns an empty canvas: then once more
            shot: async () => { for (let i = 0; ; i += 1) { const began = Date.now(), { data } = await send('browsingContext.captureScreenshot', { context }); if (Date.now() - began < 9500 || i === 2) return Buffer.from(data, 'base64'); } },
            close: async () => { listeners.delete(listen); await send('browsingContext.close', { context }); },
        };
    };
    const chromeTab = async (width, height) => {
        const logs = [], { targetId } = await send('Target.createTarget', { url: 'about:blank' }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
        const ask = (method, params) => send(method, params, sessionId);
        const listen = (m) => {
            if (m.sessionId !== sessionId) return;
            if (m.method === 'Runtime.exceptionThrown') logs.push(`exception: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
            if (m.method === 'Log.entryAdded' && m.params.entry.level !== 'verbose') logs.push(`${m.params.entry.level}: ${m.params.entry.text} ${m.params.entry.url || ''}`);
            if (m.method === 'Runtime.consoleAPICalled' && /error|warn/.test(m.params.type)) logs.push(`${m.params.type}: ${m.params.args.map(a => a.value ?? a.description).join(' ')}`);
        };
        listeners.add(listen);
        await ask('Page.enable'); await ask('Runtime.enable'); await ask('Log.enable');
        await ask('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 0, mobile: false });
        return {
            logs, ask,
            go: url => ask('Page.navigate', { url }),
            run: async (code) => { const r = await ask('Runtime.evaluate', { expression: `(async()=>(${code}))()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
            shot: async () => Buffer.from((await ask('Page.captureScreenshot')).data, 'base64'),
            close: async () => { listeners.delete(listen); await send('Target.closeTarget', { targetId }); },
        };
    };
    const close = async () => {
        const gone = new Promise((r) => { child.once('exit', r); });
        try { if (!firefox) await Promise.race([send('Browser.close'), sleep(1500)]); } catch { /* closed before the answer */ }
        ws.close();
        child.kill();
        await Promise.race([gone, sleep(4000)]);
        bury(child);
    };
    return { kind, density, send, listeners, close, tab: (width = 1200, height = 800) => (firefox ? firefoxTab : chromeTab)(width, height), processes: () => tree(child.pid) };
}

/** Waits until the condition (code) is true; says whether it came true. */
export const until = async (tab, code, ms = 15000) => {
    for (const began = Date.now(); ;) {
        try { if (await tab.run(code)) return true; } catch { /* the page is reloading */ }
        if (Date.now() - began > ms) return false;
        await sleep(50);
    }
};
