// The waveform in a browser: node tests/ui/wave.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const WAVE = '<div data-ui="wave" data-peaks="12 30 55 80 60 42 33 70 95"><input type="range" min="0" max="100" value="20" aria-label="Position in the song"></div>';
tests({
    async 'the slider moves under the mouse, without the engine'(t) {
        await t.open(WAVE);
        await t.drag(t.at('input', .2), t.at('input', .8), 200);
        const value = Number(await t.run("document.querySelector('input').value"));
        if (Math.abs(value - 80) > 3) t.fail(`the value is ${value}`);
        if (await t.loaded()) t.fail('it asked for the engine');
    },
});
