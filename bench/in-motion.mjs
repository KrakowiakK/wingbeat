#!/usr/bin/env node
/*
 * Is the picture exact also WHILE it moves?
 *   node in-motion.mjs [chrome|firefox] [--density 1,2] [--scenes a,b] [--who a,b] [--shots 3]
 * same-picture.mjs stops a contestant, and then everybody can finish painting properly (Wingbeat does so on purpose). Here the screenshot is taken in motion.
 * Then the script looks for the moment that fits it best and counts what still differs from the model. The result goes to pictures/in-motion-<browser>.json.
 *   pace    how far these moments drift from the clock of the page between the screenshots; a large number means that somebody plays slower or faster
 */
import { open, sleep, until } from './browser.mjs';
import { fits } from './contestants.mjs';
import { compare, keep, options, png, showModel } from './same-picture.mjs';
import { serve } from './server.mjs';

const { densities, scenes, who, shots, kind } = options('shots'), server = await serve(), results = [];
for (const density of densities) {
    const browser = await open(kind, { density }), model = await browser.tab();
    await model.go(server.visit('none-character.html').url);
    await until(model, 'document.readyState==="complete"');
    for (const scene of scenes) for (const id of who.filter(w => fits(w, scene))) {
        const tab = await browser.tab(), pictures = [], r = [];
        await tab.go(server.visit(`${id}-${scene}.html`).url);
        if (!await until(tab, 'window.bench?.first', 20000)) { console.log(kind, density, scene, id, 'DID NOT START'); await tab.close(); continue; }
        await sleep(2500);
        for (let i = 0; i < shots; i += 1) { const t = await tab.run('(performance.now()-bench.first)/1000'); pictures.push([t, png(await tab.shot())]); await sleep(900); }
        await tab.close();
        for (const [t0, picture] of pictures) {
            const known = new Map();
            const differs = async (t) => {
                const q = Math.round(t * 1e4) / 1e4;
                if (!known.has(q)) { await showModel(model, scene, q); known.set(q, compare(png(await model.shot()), picture)); }
                return known.get(q).mean;
            };
            // first every 50 ms in a wide window, then the golden section
            let best = [Infinity, 0];
            for (let t = t0 - .15; t <= t0 + .45; t += .05) { const v = await differs(t); if (v < best[0]) best = [v, t]; }
            const G = .618;
            let [l, p] = [best[1] - .05, best[1] + .05], x = p - G * (p - l), y = l + G * (p - l), fx = await differs(x), fy = await differs(y);
            for (let i = 0; i < 9; i += 1) {
                if (fx < fy) { p = y; y = x; fy = fx; x = p - G * (p - l); fx = await differs(x); } else { l = x; x = y; fx = fy; y = l + G * (p - l); fy = await differs(y); }
            }
            const [t, w] = [...known].reduce((u, v) => (v[1].mean < u[1].mean ? v : u));
            r.push({ t0, t, ...w });
        }
        const most = f => Math.max(...r.map(f)), drift = r.map(q => q.t - q.t0);
        results.push({ browser: kind, density, scene, id, r });
        console.log(`${kind} ${density}x ${scene.padEnd(9)} ${id.padEnd(20)} in motion: mean ${most(q => q.mean).toFixed(3)}  largest ${most(q => q.largest)}  far ${(100 * most(q => q.far)).toFixed(3)}%  beyond edges ${most(q => q.beyond)} px  pace ${r.length > 1 ? `±${(1000 * (Math.max(...drift) - Math.min(...drift))).toFixed(0)} ms` : '–'}`);
    }
    await browser.close();
}
keep(`in-motion-${kind}`, results);
server.stop();
process.exit(0);
