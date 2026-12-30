#!/usr/bin/env node
/*
 * Does everybody draw the same picture?
 *   node same-picture.mjs [chrome|firefox] [--density 1,2] [--scenes a,b] [--who a,b] [--moments 0.4,1.3,…] [--save]
 * Stops every contestant at the same moments and compares a screenshot with a still SVG whose poses come from the formula in motion.mjs. The result goes to
 * pictures/same-<browser>.json, and with --save the screenshots go there too.
 *   mean, largest    the difference of a colour component (0..255)
 *   far              the share of pixels that differ by more than 24
 *   beyond edges     how many of them lie further than 1 px from an edge of the drawing: a wrong place, shape or colour, and not another antialiasing
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { open, until } from './browser.mjs';
import { CONTESTANTS, fits } from './contestants.mjs';
import { svg } from './draw/svg.mjs';
import { SCENES } from './scenes.mjs';
import { serve } from './server.mjs';

/** PNG, 8-bit RGB/RGBA without interlacing -> RGB pixels. */
export const png = (b) => {
    let p = 8, w, h, k;
    const idat = [];
    while (p < b.length) {
        const n = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n);
        if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); k = d[9] === 6 ? 4 : 3; }
        if (type === 'IDAT') idat.push(d);
        p += 12 + n;
    }
    const s = inflateSync(Buffer.concat(idat)), row = w * k, o = new Uint8Array(w * h * 3);
    let above = new Uint8Array(row), now = new Uint8Array(row);
    for (let y = 0; y < h; y += 1) {
        const filter = s[y * (row + 1)], q = y * (row + 1) + 1;
        for (let i = 0; i < row; i += 1) {
            const l = i >= k ? now[i - k] : 0, u = above[i], c = i >= k ? above[i - k] : 0;
            let v = 0;
            if (filter === 1) v = l;
            else if (filter === 2) v = u;
            else if (filter === 3) v = (l + u) >> 1;
            else if (filter === 4) { const e = l + u - c, A = Math.abs(e - l), B = Math.abs(e - u), C = Math.abs(e - c); v = A <= B && A <= C ? l : B <= C ? u : c; }
            now[i] = s[q + i] + v;
        }
        for (let x = 0; x < w; x += 1) for (let c = 0; c < 3; c += 1) o[(y * w + x) * 3 + c] = now[x * k + c];
        [above, now] = [now, above];
    }
    return { w, h, o };
};
/** x is the model: the edges of the drawing are looked for in it. */
export const compare = (x, y) => {
    const { w, h } = x;
    if (w !== y.w || h !== y.h) return { error: `${w}x${h} and ${y.w}x${y.h}` };
    let sum = 0, largest = 0, where = null, far = 0, beyond = 0;
    const at = (X, Y) => (Math.max(0, Math.min(h - 1, Y)) * w + Math.max(0, Math.min(w - 1, X))) * 3;
    const apart = (p, i, q, j) => Math.max(Math.abs(p[i] - q[j]), Math.abs(p[i + 1] - q[j + 1]), Math.abs(p[i + 2] - q[j + 2]));
    for (let Y = 0; Y < h; Y += 1) for (let X = 0; X < w; X += 1) {
        const i = (Y * w + X) * 3, d = apart(x.o, i, y.o, i);
        sum += d;
        if (d > largest) { largest = d; where = [X, Y]; }
        if (d <= 24) continue;
        far += 1;
        let edge = 0;
        for (let v = -1; v <= 1; v += 1) for (let u = -1; u <= 1; u += 1) edge = Math.max(edge, apart(x.o, at(X + u, Y + v), x.o, i));
        if (edge < d * .6) beyond += 1;
    }
    return { mean: sum / w / h, largest, where, far: far / w / h, beyond };
};
/** Puts the model of a scene at the moment t on a page and waits until it is on the screen. */
export const showModel = (tab, scene, t) => tab.run(`(document.querySelector('svg').outerHTML=${JSON.stringify(svg(SCENES[scene], { t }))},new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1)))))`);
/** The options that both checks have, and the script's own ones. */
export const options = (...own) => {
    const args = process.argv.slice(2), find = name => (['density', 'scenes', 'who', ...own].includes(name) ? args.indexOf(`--${name}`) : -1);
    const flag = (name) => { const i = find(name); return i >= 0 && !!args.splice(i, 1); };
    const option = (name, otherwise) => { const i = find(name); return i < 0 ? otherwise : args.splice(i, 2)[1]; };
    const all = {
        save: flag('save'), densities: option('density', '1').split(',').map(Number), scenes: option('scenes', Object.keys(SCENES).join(',')).split(','),
        who: option('who', Object.keys(CONTESTANTS).filter(id => id !== 'none').join(',')).split(','), moments: option('moments', '0.4,1.3,2.2,4.1,5.7').split(',').map(Number), shots: +option('shots', '3'),
    };
    const kind = args.shift() || 'chrome', unknown = [...args, ...all.scenes.filter(s => !SCENES[s]), ...all.who.filter(w => !CONTESTANTS[w]), ...['chrome', 'firefox'].includes(kind) ? [] : [kind]];
    if (unknown.length) { console.error(`Unknown name or option: ${unknown.join(', ')}`); process.exit(2); }
    return { ...all, kind };
};
/** Adds the results to a file in pictures/; new ones replace old ones of the same scene, density and contestant. */
export const keep = (name, results) => {
    const path = fileURLToPath(new URL(`pictures/${name}.json`, import.meta.url)), key = x => `${x.scene} ${x.density} ${x.id}`, fresh = new Set(results.map(key));
    mkdirSync(new URL('pictures', import.meta.url), { recursive: true });
    writeFileSync(path, JSON.stringify([...(existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).filter(x => !fresh.has(key(x))) : []), ...results], null, 1));
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const { save, densities, scenes, who, moments, kind } = options('save', 'moments'), server = await serve(), results = [];
    const picture = (name, data) => { if (!save) return; mkdirSync(new URL('pictures', import.meta.url), { recursive: true }); writeFileSync(new URL(`pictures/${kind}-${name}.png`, import.meta.url), data); };
    const nextFrame = 'requestAnimationFrame(()=>requestAnimationFrame(()=>r(1)))';
    for (const density of densities) {
        const browser = await open(kind, { density });
        for (const scene of scenes) {
            const models = [], still = await browser.tab();
            await still.go(server.visit(`none-${scene}.html`).url);
            await until(still, 'document.readyState==="complete"');
            for (const t of moments) { await showModel(still, scene, t); const shot = await still.shot(); models.push(png(shot)); picture(`${scene}-${density}x-${t}-model`, shot); }
            await still.close();
            for (const id of who.filter(w => fits(w, scene))) {
                const tab = await browser.tab(), r = [];
                await tab.go(server.visit(`${id}-${scene}.html`).url);
                const ready = await until(tab, 'window.bench?.first', 20000);
                if (ready) for (const [i, t] of moments.entries()) {
                    // these two paint in a worker, so their picture comes a moment later
                    await tab.run(`(await bench.goTo(${t}),new Promise(r=>setTimeout(()=>${nextFrame},${id === 'wingbeat' || id.startsWith('dotlottie') ? 250 : 60})))`);
                    const shot = await tab.shot();
                    r.push({ t, ...compare(models[i], png(shot)) });
                    picture(`${scene}-${density}x-${t}-${id}`, shot);
                }
                const error = r.find(q => q.error)?.error, most = f => Math.max(...r.map(f)), worst = r.reduce((x, y) => (y.mean > (x?.mean ?? -1) ? y : x), null);
                results.push({ browser: kind, density, scene, id, ready, r, logs: tab.logs.slice(0, 5) });
                console.log(`${kind} ${density}x ${scene.padEnd(9)} ${id.padEnd(20)} ${!ready ? 'DID NOT START' : error || `mean ${most(q => q.mean).toFixed(3)}  largest ${most(q => q.largest)}  far ${(100 * most(q => q.far)).toFixed(3)}%  beyond edges ${most(q => q.beyond)} px (t=${worst.t})`}${tab.logs.length ? `  ! ${tab.logs[0].slice(0, 160)}` : ''}`);
                await tab.close();
            }
        }
        await browser.close();
    }
    keep(`same-${kind}`, results);
    server.stop();
    process.exit(0);
}
