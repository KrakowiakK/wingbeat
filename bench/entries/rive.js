// Rive with a real .riv file (draw/riv.mjs) and the loop from the documentation of the low-level API: their runtime computes the keyframes and the poses,
// Canvas 2D paints.
import RiveCanvas from '@rive-app/canvas-advanced';

const { riv, begun, split = false } = window.bench, canvas = document.querySelector('canvas');
const [rive, bytes] = await Promise.all([RiveCanvas({ locateFile: () => '/lib/rive.wasm' }), fetch(riv).then(r => r.arrayBuffer())]);
const file = await rive.load(new Uint8Array(bytes), undefined, false), artboard = file.defaultArtboard();
const animation = new rive.LinearAnimationInstance(artboard.animationByIndex(0), artboard);
const renderer = rive.makeRenderer(canvas), frame = { minX: 0, minY: 0, maxX: canvas.width, maxY: canvas.height };
const draw = (dt) => {
    animation.apply(1);
    artboard.advance(dt);
    renderer.beginFrame(split); // clears only a transparent canvas
    renderer.save();
    renderer.align(rive.Fit.fill, rive.Alignment.center, frame, artboard.bounds);
    artboard.draw(renderer);
    renderer.restore();
};
const length = artboard.animationByIndex(0).duration / artboard.animationByIndex(0).fps;
let last = 0, id = 0;
const tick = (now) => { const dt = last ? (now - last) / 1000 : 0; last = now; animation.advance(dt); draw(dt); if (!id) begun(); id = rive.requestAnimationFrame(tick); };
rive.requestAnimationFrame(tick);
window.bench.player = { rive, artboard, animation };
window.bench.goTo = async (t) => { while (!id) await new Promise(requestAnimationFrame); rive.cancelAnimationFrame(id); animation.time = t % length; draw(0); rive.resolveAnimationFrame(); };
