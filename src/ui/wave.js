/*
 * Wave: a slider in the shape of a sound. The control is an <input type="range">; data-peaks holds the heights of the bars. Made with HTML and CSS,
 * without the engine, because that was measured to be cheaper.
 *
 *   <div data-ui="wave" data-peaks="12 30 55 80 60 42 33 70 95"><input type="range" min="0" max="214" value="83" aria-label="Position in the song"></div>
 *
 * Not finished: for now the native slider.
 */
/** The interface of an element is described at the top of ui.js. */
export default () => ({
    update() {},
    release() {},
});
