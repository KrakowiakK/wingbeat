// PixiJS with its renderer for an ordinary canvas. Still shapes next to each other are one texture, every moving part is a container with sprites.
import { Application, Assets, Container, FillGradient, Graphics, Sprite } from 'pixi.js';
import { poser } from '../motion.mjs';
import { cutter } from './cut.mjs';

const { data, begun, split = false, size: [width, height] = [1200, 800] } = window.bench;
const app = new Application();
const [scene] = await Promise.all([
    fetch(data).then(r => r.json()),
    app.init({ canvas: document.querySelector('canvas'), width, height, resolution: devicePixelRatio, autoDensity: true, preference: ['canvas'], antialias: true, clearBeforeRender: split, backgroundAlpha: split ? 0 : 1, eventMode: 'none', eventFeatures: { move: false, globalMove: false, click: false, wheel: false }, autoStart: false, sharedTicker: false }),
]);
if (app.renderer.name !== 'canvas') console.error('pixi: this is not the canvas renderer but', app.renderer.name);
app.stage.interactiveChildren = false;
app.stage.eventMode = 'none';
const moving = [];
const paint = (w) => {
    if (typeof w === 'string') return w;
    const g = w.linear ? new FillGradient({ type: 'linear', start: { x: w.linear[0], y: w.linear[1] }, end: { x: w.linear[2], y: w.linear[3] }, textureSpace: 'global' })
        : new FillGradient({ type: 'radial', center: { x: w.radial[0], y: w.radial[1] }, innerRadius: 0, outerCenter: { x: w.radial[0], y: w.radial[1] }, outerRadius: w.radial[2], textureSpace: 'global' });
    for (const [at, colour] of w.stops) g.addColorStop(at, colour);
    return g;
};
const load = async ({ svg, x, y }) => Object.assign(new Sprite(await Assets.load({ src: `data:image/svg+xml,${encodeURIComponent(svg)}`, data: { resolution: devicePixelRatio } })), { x, y });
const build = async (list, parent) => {
    for (const c of await Promise.all(list.map(async d => (d.image ? load(d.image) : d)))) {
        if (c instanceof Sprite) { parent.addChild(c); continue; }
        if (c.element) { // a stroke and a changing outline have no ready texture: drawn again in every frame
            const g = parent.addChild(new Graphics()), e = c.element, fill = e.fill && paint(e.fill), cut = e.stroke && cutter(e.path), pose = poser(c.motion);
            moving.push((t) => {
                const q = pose(t);
                g.clear();
                if (e.stroke) { if (q.draw > 0) { cut(g, q.draw / 100); g.stroke({ color: e.stroke.colour, width: e.stroke.width, cap: 'round', join: 'round' }); } return; }
                for (const [k, ...v] of q.outline) if (k === 'M') g.moveTo(...v); else if (k === 'C') g.bezierCurveTo(...v); else if (k === 'L') g.lineTo(...v); else g.closePath();
                g.fill(fill);
            });
            continue;
        }
        const k = parent.addChild(new Container()), [ox, oy] = c.motion.origin, pose = poser(c.motion);
        k.pivot.set(ox, oy);
        moving.push((t) => {
            const q = pose(t), s = q.s ?? 1;
            k.position.set(ox + (q.x || 0), oy + (q.y || 0));
            k.angle = q.turn || 0;
            k.scale.set(s * (q.sx ?? 1), s * (q.sy ?? 1));
            if (q.alpha !== undefined) k.alpha = q.alpha;
        });
        await build(c.children, k);
    }
};
await build(scene, app.stage);
const place = (t) => { for (const move of moving) move(t); };
let start = 0, once = false;
app.ticker.add(() => { const now = performance.now(); start ||= now; place((now - start) / 1000); if (!once) { once = true; begun(); } }); // app.render() runs in the same tick, right after this
app.start();
window.bench.player = app;
window.bench.goTo = async (t) => { app.ticker.stop(); place(t); app.render(); };
