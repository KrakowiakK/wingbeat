// The pill in a browser: node tests/ui/pill.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const PILL = '<nav data-ui="pill" aria-label="Main"><a href="#a" aria-current="page"><span>Home</span></a><a href="#b"><span>Search</span></a></nav>';
tests({
    async 'the links work, without the engine'(t) {
        await t.open(PILL);
        await t.click('a:last-child');
        if (await t.run('location.hash') !== '#b') t.fail('the link leads nowhere');
        if (await t.loaded()) t.fail('it asked for the engine');
    },
});
