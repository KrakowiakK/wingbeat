// lottie-web, the "light" build (without expressions, which the scenes do not use), renderer: svg
import lottie from 'lottie-web/build/player/lottie_light.min.js';

const { json, fps, begun } = window.bench;
const player = lottie.loadAnimation({ container: document.querySelector('.stage'), renderer: 'svg', loop: true, autoplay: true, path: json, rendererSettings: { progressiveLoad: false, hideOnTransparent: true } });
let once = false;
player.addEventListener('enterFrame', () => { if (!once) { once = true; begun(); } });
player.addEventListener('data_failed', () => console.error('lottie: no data'));
window.bench.player = player;
window.bench.goTo = async t => player.goToAndStop((t * fps) % player.totalFrames, true);
