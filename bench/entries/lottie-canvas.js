// lottie-web, the "light" build (without expressions, which the scenes do not use), renderer: canvas
import lottie from 'lottie-web/build/player/lottie_light_canvas.min.js';

const { json, fps, begun, split = false } = window.bench; // split: the canvas is transparent and lies over the drawing of the page, so it has to be cleared
const player = lottie.loadAnimation({ container: document.querySelector('.stage'), renderer: 'canvas', loop: true, autoplay: true, path: json, rendererSettings: { clearCanvas: split } });
let once = false;
player.addEventListener('enterFrame', () => { if (!once) { once = true; begun(); } });
player.addEventListener('data_failed', () => console.error('lottie: no data'));
window.bench.player = player;
window.bench.goTo = async t => player.goToAndStop((t * fps) % player.totalFrames, true);
