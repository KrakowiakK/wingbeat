// CanvasKit with the Skottie module on a software surface. It paints and sends only the rectangle of changes that Skottie itself reports (seekFrame, flush).
import CanvasKitInit from 'canvaskit-wasm/bin/full/canvaskit.js';

const { json, begun, split = false } = window.bench;
const canvas = document.querySelector('canvas');
const [CK, text] = await Promise.all([CanvasKitInit({ locateFile: () => '/lib/canvaskit.wasm' }), fetch(json).then(r => r.text())]);
if (!split) canvas.getContext('2d', { alpha: false }); // the frame is opaque, so the browser does not have to blend it with the page
const surface = CK.MakeSWCanvasSurface(canvas), c = surface.getCanvas(), animation = CK.MakeManagedAnimation(text);
const [w, h] = [canvas.width, canvas.height], length = animation.duration() * animation.fps(), k = w / animation.size()[0], target = CK.LTRBRect(0, 0, w, h), change = new Float32Array(4);
let first = true;
const draw = (frame) => {
    animation.seekFrame(frame, change);
    let r = [Math.max(0, Math.floor(change[0] * k) - 1), Math.max(0, Math.floor(change[1] * k) - 1), Math.min(w, Math.ceil(change[2] * k) + 1), Math.min(h, Math.ceil(change[3] * k) + 1)];
    if (first) { r = [0, 0, w, h]; first = false; }
    if (r[2] <= r[0] || r[3] <= r[1]) return;
    c.save();
    c.clipRect(r, CK.ClipOp.Intersect, false);
    if (split) c.clear(CK.TRANSPARENT);
    animation.render(c, target);
    c.restore();
    surface.flush(r);
};
let start = 0, id = 0;
const tick = (now) => { start ||= now; draw(((now - start) / 1000 * animation.fps()) % length); if (!id) begun(); id = requestAnimationFrame(tick); };
requestAnimationFrame(tick);
window.bench.player = animation;
window.bench.goTo = async (t) => { while (!id) await new Promise(requestAnimationFrame); cancelAnimationFrame(id); draw((t * animation.fps()) % length); };
