// dotLottie in a worker. The renderer on the CPU is the default of the main package (@lottiefiles/dotlottie-web), not /webgl or /webgpu.
import { DotLottieWorker, isWasmSimdSupported } from '@lottiefiles/dotlottie-web';

DotLottieWorker.setWasmUrl(isWasmSimdSupported() ? '/lib/dotlottie-player.simd.wasm' : '/lib/dotlottie-player.wasm');
const { json, fps, begun } = window.bench;
const player = new DotLottieWorker({ canvas: document.querySelector('canvas'), src: json, autoplay: true, loop: true, useFrameInterpolation: true, renderConfig: { devicePixelRatio, autoResize: false } });
let once = false;
player.addEventListener('frame', () => { if (!once) { once = true; begun(); } });
player.addEventListener('loadError', e => console.error('dotlottie', e.error));
player.addEventListener('renderError', e => console.error('dotlottie', e.error));
window.bench.player = player;
window.bench.goTo = async (t) => { await player.pause(); await player.setFrame((t * fps) % player.totalFrames); };
