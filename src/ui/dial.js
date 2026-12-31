/*
 * Dial: a ring with ticks, a mark that reads the value, and digits that roll. The control in the box is an <input type="range">, which can be turned,
 * or a <meter> or <progress>, which only show.
 *
 *   <div data-ui="dial"><input type="range" min="0" max="100" value="68" aria-label="Volume"></div>
 *
 * Not finished: for now an arc led by the value, above the native control.
 */
const PICTURE = '<div class="wing-own" aria-hidden="true"><svg data-motion viewBox="0 0 160 160" fill="none" stroke-width="8" stroke-linecap="round"><path d="M52 127A56 56 0 1 1 108 127" stroke="var(--ui-line)"/><path data-move="keys" data-lead="value" data-draw d="M52 127A56 56 0 1 1 108 127" stroke="var(--ui-accent)"/></svg></div>';

/** The interface of an element is described at the top of ui.js. */
export default (box, options, { signal, engine }) => {
    const control = box.querySelector('input, meter, progress');
    let [asked, wing, svg] = [false]; // the engine and our picture, once they are there
    const show = (time) => {
        const from = control.min || 0, to = control.max || 100; // an <input> without them says '', and a <progress> has no min at all
        wing?.lead(svg, { value: (control.value - from) / (to - from) }, { time });
    };
    control.addEventListener('input', () => show(0), { signal });
    return {
        update: () => show(),
        release() {},
        async near(on) {
            if (!on || asked) return;
            asked = true;
            const come = await engine();
            if (signal.aborted) return; // the box has left the page in the meantime
            box.insertAdjacentHTML('beforeend', PICTURE);
            [wing, svg] = [come, box.lastElementChild.firstElementChild];
            show(0); // before scan(), so the first frame already has it
            wing.scan();
        },
        colours: () => wing?.refresh(svg),
    };
};
