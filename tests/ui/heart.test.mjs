// The heart in a browser: node tests/ui/heart.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const HEART = '<label data-ui="heart"><input type="checkbox" name="like" aria-label="Like"></label>';
tests({
    async 'the checkbox works, and nothing of the engine comes for it alone'(t) {
        await t.open(HEART);
        await t.click('input');
        if (!await t.run("document.querySelector('input').checked")) t.fail('it is not checked');
        if (await t.loaded()) t.fail('it asked for the engine');
    },
});
