// Who starts. "-split": the same scene divided by hand. The still background is a plain SVG of the page, and the library gets a transparent canvas
// as large as the motion alone.
export const CONTESTANTS = {
    none: 'the same page without motion (a plain SVG, no scripts)',
    wingbeat: 'Wingbeat',
    dotlottie: 'dotLottie in a worker, ThorVG on the CPU, SIMD',
    'lottie-canvas': 'lottie-web, canvas',
    'lottie-svg': 'lottie-web, SVG',
    skottie: 'CanvasKit/Skottie, software surface',
    pixi: 'PixiJS, canvas renderer, ready-made textures',
    css: 'HTML with images, CSS animation of transform on layers',
    'css-svg': 'the same as one SVG with CSS animation inside',
    rive: 'Rive (canvas-advanced) with a .riv file made from the scene, without the editor',
    'dotlottie-split': 'dotLottie on a transparent canvas as large as the motion, the background in the SVG of the page',
    'lottie-canvas-split': 'lottie-web canvas, divided the same way',
    'skottie-split': 'Skottie, divided the same way',
    'pixi-split': 'PixiJS, divided the same way',
    'rive-split': 'Rive, divided the same way',
};
/** Wingbeat does not morph shapes, so it is missing from that scene. Dividing makes sense only where the motion takes a part of the frame. */
export const fits = (id, scene) => !(id === 'wingbeat' && scene === 'morph') && (!id.endsWith('-split') || ['character', 'still'].includes(scene));
