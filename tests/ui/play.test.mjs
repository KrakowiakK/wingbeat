// Play and pause in a browser: node tests/ui/play.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const PLAY = '<button type="button" data-ui="play" aria-pressed="false" aria-label="Play"></button>';
tests({
    async 'the button has its size before the script, without the engine'(t) {
        await t.open(PLAY);
        const size = await t.run("(()=>{const r=document.querySelector('button').getBoundingClientRect();return [r.width,r.height].join()})()");
        if (size !== '44,44') t.fail(size);
        if (await t.loaded()) t.fail('it asked for the engine');
    },
});
