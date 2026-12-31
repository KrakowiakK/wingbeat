// The dial in a browser: node tests/ui/dial.test.mjs [browser] [part of a name]. The tools are described in kit.mjs.
import { tests } from './kit.mjs';

const DIAL = '<div data-ui="dial"><input type="range" min="0" max="100" value="20" aria-label="Volume"></div>';
const red = (r, g, b) => r > 140 && g < 90 && b < 90; // the accent of a light page
tests({
    async 'the arc follows the value and stops with it'(t) {
        await t.open(DIAL); await t.ready();
        const small = (await t.shot('', { of: '.wing-own' })).count(red);
        const frames = await t.film('dial-drag', async () => t.drag(await t.at('input', .22), await t.at('input', .8), 600), { of: '[data-ui]' });
        const ink = frames.map(f => f.count(red));
        if (ink.at(-1) < 2.5 * small) t.fail(`${small} red pixels at 20, ${ink.at(-1)} at ${await t.run("document.querySelector('input').value")}`);
        if (t.kind === 'chrome' && new Set(ink).size < 15) t.fail(`only ${new Set(ink).size} different frames`);
        await t.rests();
    },
    async 'a dark theme set on <html> reaches a scene that is already there'(t) {
        await t.open(DIAL.replace('20', '90')); await t.ready();
        const light = await t.shot('', { of: '.wing-own' });
        await t.run("(document.documentElement.style.colorScheme='dark',1)");
        await t.until('the light accent of a dark page', async () => (await t.shot('', { of: '.wing-own' })).count((r, g, b) => r > 230 && g > 110 && g < 160 && b > 80 && b < 130) > 300);
        if (!light.count(red)) t.fail('no accent before');
    },
});
