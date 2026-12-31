// The pictures of the tests: what is written can be read back, and a contact sheet takes sizes and zooms of any kind: node tests/png.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { decode, encode, sheet } from './png.mjs';

/** A picture in which every pixel has a colour of its own. */
const picture = (w, h, more = {}) => ({ w, h, px: Uint8Array.from({ length: w * h * 3 }, (_, i) => [i / 3 % w * 9, Math.floor(i / 3 / w) * 9, 200][i % 3]), ...more });
const at = ({ w, px }, x, y) => [...px.subarray((y * w + x) * 3, (y * w + x) * 3 + 3)];

test('a picture written and read back is the same', () => {
    const [was, now] = [picture(17, 9), decode(encode(picture(17, 9)).toString('base64'))];
    assert.deepEqual([now.w, now.h, [...now.px]], [was.w, was.h, [...was.px]]);
});

test('a contact sheet: every picture starts in its place and ends at its last pixel, also when size times zoom is not a whole number', () => {
    for (const zoom of [1, 2, 1.5, .5, .37, 2.6]) {
        const list = [picture(21, 13, { ms: 0 }), picture(15, 11, { ms: 16.7 }), picture(20, 7)];
        const all = sheet(list, { zoom, wide: 3 * (Math.round(21 * zoom) + 6), gap: 6 });
        assert.equal(all.px.length, all.w * all.h * 3);
        assert.ok(Number.isInteger(all.w) && Number.isInteger(all.h), `${all.w} x ${all.h}`);
        list.forEach((p, i) => {
            const [x, w, h] = [6 + i * (Math.round(21 * zoom) + 6), ...[p.w, p.h].map(v => Math.round(v * zoom))];
            assert.deepEqual(at(all, x, 6), at(p, 0, 0), `zoom ${zoom}, picture ${i}, its first pixel`);
            const last = at(all, x + w - 1, 6 + h - 1).map((v, k) => Math.abs(v - at(p, p.w - 1, p.h - 1)[k]));
            assert.ok(Math.max(...last) <= 9 * Math.ceil(1 / zoom), `zoom ${zoom}, picture ${i}, its last pixel: ${last}`);
            assert.deepEqual(at(all, x + w, 6), [128, 128, 128], `zoom ${zoom}, picture ${i}: beside it the ground`);
        });
    }
});
