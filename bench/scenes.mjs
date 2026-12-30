// One description of the scenes. The drawings of all contestants are made from it (draw/*.mjs).
//
// scene:    { name, w, h, every, children }     every = after how many seconds the whole scene is back at the start; each motion divides it evenly
// shape:    { ellipse: [cx, cy, rx, ry] } | { rect: [x, y, w, h, r] } | { path: [['M', x, y], ['C', x1, y1, x2, y2, x, y], ['L', x, y], ['Z']] }
//           + fill: '#rrggbb' | gradient, stroke: { colour, width }
// gradient: { linear: [x1, y1, x2, y2] } | { radial: [cx, cy, r] }  + stops: [[0..1, '#rrggbb', opacity], …], in the coordinates of the drawing
// group:    { children: […] }
// motion (on a shape or a group): { every: seconds, phase: how many seconds it is ahead, origin: [x, y], keys: [[percent, { x, y, turn, s, sy, alpha, draw, outline }], …] }
//           A value left out is as in the drawing. Between keyframes always the smoothstep curve x²(3−2x). The first keyframe is 0, the last one 100.
//           draw 0..100: how much of the stroke is visible; outline: a path of the same build that the shape turns into.
export const W = 1200, H = 800;

const withAlpha = stops => stops.map(([at, colour, alpha = 1]) => [at, colour, alpha]);
const linear = (x1, y1, x2, y2, ...stops) => ({ linear: [x1, y1, x2, y2], stops: withAlpha(stops) });
const radial = (cx, cy, r, ...stops) => ({ radial: [cx, cy, r], stops: withAlpha(stops) });
const ellipse = (cx, cy, rx, ry, fill, motion) => ({ ellipse: [cx, cy, rx, ry], fill, ...(motion && { motion }) });
const rect = (x, y, w, h, r, fill, motion) => ({ rect: [x, y, w, h, r], fill, ...(motion && { motion }) });
const path = (d, fill, motion) => ({ path: d, fill, ...(motion && { motion }) });
const group = (motion, ...children) => ({ motion, children });
const swing = (every, origin, a, b, phase = 0) => ({ every, phase, origin, keys: [[0, { turn: a }], [50, { turn: b }], [100, { turn: a }]] });
const beat = (every, origin, s, phase = 0) => ({ every, phase, origin, keys: [[0, {}], [40, { s }], [100, {}]] });

/** Always the same random numbers (mulberry32). */
export const random = (seed) => () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
};
const round = (x, n = 100) => Math.round(x * n) / n;
const roundAll = command => command.map(v => (typeof v === 'number' ? round(v) : v));
const polygon = points => [...points.map(([x, y], i) => [i ? 'L' : 'M', round(x), round(y)]), ['Z']];
/** A smooth closed curve through the points (Catmull–Rom written as Béziers). */
const smooth = (p, closed = true, k = 6) => {
    const n = p.length;
    const at = i => (closed ? p[(i + n) % n] : p[Math.max(0, Math.min(n - 1, i))]);
    const out = [['M', round(p[0][0]), round(p[0][1])]];
    for (let i = 0; i < (closed ? n : n - 1); i += 1) {
        const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        out.push(roundAll(['C', b[0] + (c[0] - a[0]) / k, b[1] + (c[1] - a[1]) / k, c[0] - (d[0] - b[0]) / k, c[1] - (d[1] - b[1]) / k, c[0], c[1]]));
    }
    return closed ? [...out, ['Z']] : out;
};

// ---------- character: one figure, 13 moving parts ----------
const metal = (x, y, w) => linear(x, y, x + w, y, [0, '#5b7fd6'], [.45, '#a9c4ff'], [1, '#4a68b8']);
const arm = (x, side, [a, b], [c, d], every) => group(swing(every, [x, 352], a, b),
    rect(x - 17, 338, 34, 112, 17, metal(x - 17, 338, 34)),
    group(swing(every, [x, 440], c, d),
        rect(x - 14, 428, 28, 104, 14, linear(x - 14, 428, x + 14, 532, [0, '#8fb0ff'], [1, '#3f5aa6'])),
        ellipse(x + side * 2, 540, 23, 23, radial(x - 6, 532, 34, [0, '#ffe2b8'], [1, '#f0944a']))));
const leg = (x, a, b) => group(swing(3, [x, 520], a, b),
    rect(x - 19, 508, 38, 116, 16, linear(x - 19, 508, x + 19, 624, [0, '#7d9df0'], [1, '#33498c'])),
    rect(x - 34, 606, 68, 30, 15, linear(x, 606, x, 636, [0, '#ffb35c'], [1, '#d8632f'])));
const eye = x => ellipse(x, 220, 17, 22, radial(x, 214, 24, [0, '#d5fbff'], [1, '#4fd0f2']));
const character = { name: 'character', w: W, h: H, every: 6, children: [
    rect(0, 0, W, H, 0, linear(0, 0, 300, H, [0, '#18224a'], [.6, '#35478f'], [1, '#6a5aa8'])),
    ellipse(600, 760, 520, 120, radial(600, 760, 520, [0, '#8f86d8', .55], [1, '#8f86d8', 0])),
    ellipse(600, 652, 150, 20, radial(600, 652, 150, [0, '#0b1030', .7], [1, '#0b1030', 0]), { every: 3, phase: 0, origin: [600, 652], keys: [[0, {}], [50, { s: .8 }], [100, {}]] }),
    group({ every: 3, phase: 0, origin: [600, 450], keys: [[0, {}], [50, { y: -22 }], [100, {}]] },
        leg(560, 5, -5), leg(640, -5, 5),
        arm(478, -1, [10, 28], [8, -26], 3),
        arm(722, 1, [-118, -146], [-16, -58], 2),
        rect(492, 320, 216, 214, 56, linear(492, 320, 708, 534, [0, '#dfe8ff'], [.5, '#9db8f7'], [1, '#5a78cc'])),
        rect(532, 372, 136, 104, 26, linear(532, 372, 532, 476, [0, '#141c40'], [1, '#2b3a7c'])),
        path([['M', 600, 462], ['C', 560, 436, 548, 416, 556, 400], ['C', 564, 384, 590, 384, 600, 406], ['C', 610, 384, 636, 384, 644, 400], ['C', 652, 416, 640, 436, 600, 462], ['Z']], linear(560, 390, 640, 462, [0, '#ff8d9e'], [1, '#e2335c']), beat(1.5, [600, 424], 1.16)),
        group(swing(6, [600, 322], -7, 7),
            group(swing(2, [600, 142], -9, 9),
                rect(594, 92, 12, 58, 6, '#8fa8ea'),
                ellipse(600, 82, 34, 34, radial(600, 82, 34, [0, '#ffe27a', .8], [1, '#ffe27a', 0]), { every: 1.5, phase: 0, origin: [600, 82], keys: [[0, { alpha: .25 }], [50, { alpha: 1, s: 1.25 }], [100, { alpha: .25 }]] }),
                ellipse(600, 82, 15, 15, radial(595, 77, 20, [0, '#fff6cf'], [1, '#ffb52e']))),
            rect(574, 300, 52, 34, 10, '#4a62b0'),
            rect(464, 140, 272, 176, 64, linear(464, 140, 736, 316, [0, '#f2f6ff'], [.55, '#b6caff'], [1, '#6f8ce0'])),
            rect(496, 176, 208, 104, 44, linear(496, 176, 496, 280, [0, '#10183a'], [1, '#253474'])),
            group({ every: 3, phase: 0, origin: [600, 220], keys: [[0, {}], [70, {}], [73, { sy: .06 }], [78, {}], [100, {}]] }, eye(556), eye(644)),
            { path: [['M', 574, 252], ['C', 586, 266, 614, 266, 626, 252]], stroke: { colour: '#7fe3f7', width: 6 } })),
] };

// ---------- crowd: 150 small elements, six shapes, each of them slides and turns ----------
const COLOURS = ['#ff7a6b', '#ffc857', '#5fd3bc', '#6aa8ff', '#c58bff', '#ff9fd0', '#f4f1de', '#8be36b'];
const small = [
    (x, y, r, fill) => path(polygon(Array.from({ length: 10 }, (_, i) => { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? r * .45 : r; return [x + q * Math.cos(a), y + q * Math.sin(a)]; })), fill),
    (x, y, r, fill) => rect(round(x - r * .8), round(y - r * .8), round(r * 1.6), round(r * 1.6), round(r * .4), fill),
    (x, y, r, fill) => path(polygon([0, 1, 2].map(i => [x + r * Math.cos(i * 2 * Math.PI / 3 - Math.PI / 2), y + r * Math.sin(i * 2 * Math.PI / 3 - Math.PI / 2)])), fill),
    (x, y, r, fill) => path([['M', x, y - r], ['C', x + r, y - r * .5, x + r * .8, y + r * .6, x, y + r], ['C', x - r * .8, y + r * .6, x - r, y - r * .5, x, y - r], ['Z']].map(roundAll), fill),
    (x, y, r, fill) => ellipse(x, y, r, round(r * .55), fill),
    (x, y, r, fill) => path(polygon([[-.3, -1], [.3, -1], [.3, -.3], [1, -.3], [1, .3], [.3, .3], [.3, 1], [-.3, 1], [-.3, .3], [-1, .3], [-1, -.3], [-.3, -.3]].map(([a, b]) => [x + a * r, y + b * r])), fill),
];
const crowd = { name: 'crowd', w: W, h: H, every: 12, children: [
    rect(0, 0, W, H, 0, linear(0, 0, W, H, [0, '#132033'], [.5, '#1d3a52'], [1, '#2a5a5c'])),
    ...(() => {
        const r = random(9);
        return Array.from({ length: 150 }, (_, i) => {
            const [x, y, size] = [Math.round(60 + r() * 1080), Math.round(60 + r() * 680), Math.round(14 + r() * 12)];
            const [b, c] = [COLOURS[i % 8], COLOURS[(i + 3) % 8]];
            const fill = i % 3 ? b : linear(x - size, y - size, x + size, y + size, [0, b], [1, c]);
            const jump = (d) => { const a = r() * 2 * Math.PI; return { x: Math.round(Math.cos(a) * d), y: Math.round(Math.sin(a) * d) }; };
            const [k1, k2, way] = [30 + Math.round(r() * 8), 62 + Math.round(r() * 10), r() < .5 ? 1 : -1];
            const turn = Math.round(80 + r() * 200) * way;
            const shape = small[i % 6](x, y, size, fill);
            shape.motion = { every: i % 2 ? 12 : 6, phase: round(r() * 12, 10), origin: [x, y], keys: [[0, {}], [k1, { ...jump(70 + r() * 90), turn }], [k2, { ...jump(60 + r() * 90), turn: -Math.round(turn * .4) }], [100, {}]] };
            return shape;
        });
    })(),
] };

// ---------- large: three huge elements with a soft edge travel across the whole frame ----------
const blob = (cx, cy, r, a, b, keys, phase) => ellipse(cx, cy, r, r, radial(cx, cy, r, [0, a, .95], [.45, b, .9], [.72, b, .55], [1, b, 0]), { every: 24, phase, origin: [cx, cy], keys });
const large = { name: 'large', w: W, h: H, every: 24, children: [
    rect(0, 0, W, H, 0, linear(0, 0, 0, H, [0, '#0d1230'], [1, '#3a1d4f'])),
    blob(200, 300, 300, '#ffd27a', '#ff6f61', [[0, {}], [50, { x: 820, y: 180, turn: 40 }], [100, {}]], 2),
    blob(1000, 260, 310, '#8ef0ff', '#3d7bff', [[0, {}], [50, { x: -800, y: 260, s: 1.12 }], [100, {}]], 5),
    blob(600, 620, 290, '#f3b7ff', '#8a4bff', [[0, { x: -420 }], [50, { x: 420, y: -380 }], [100, { x: -420 }]], 8),
] };

// ---------- still: a rich drawing that stands still, only one small lantern moves ----------
const still = { name: 'still', w: W, h: H, every: 3, children: (() => {
    const r = random(5);
    const n = [rect(0, 0, W, H, 0, linear(0, 0, 0, H, [0, '#27356e'], [.45, '#c96f8c'], [.75, '#ffc48a'], [1, '#ffe3b0']))];
    for (let i = 0; i < 60; i += 1) n.push(ellipse(Math.round(r() * W), Math.round(r() * 260), ...Array(2).fill(round(1 + r() * 1.6, 10)), '#fff3d6'));
    n.push(ellipse(860, 330, 190, 190, radial(860, 330, 190, [0, '#fff1b8', .9], [1, '#fff1b8', 0])), ellipse(860, 330, 62, 62, radial(845, 315, 80, [0, '#fffbe0'], [1, '#ffd56b'])));
    for (let i = 0; i < 6; i += 1) {
        const [x, y, s] = [100 + i * 190, 120 + (i % 3) * 60, 34 + (i % 2) * 14];
        for (const [dx, q] of [[-s, .7], [0, 1], [s, .8], [s * 1.8, .5]]) n.push(ellipse(x + dx, y, s * q * 1.3, s * q * .6, linear(0, y - s, 0, y + s, [0, '#ffffff', .85], [1, '#ffd9cf', .35])));
    }
    for (const [y, a, b, k] of [[470, '#6b5a94', '#40386e', 7], [560, '#4b5a86', '#2c365f', 8], [640, '#3d6b62', '#1f3f41', 9]]) {
        n.push(path([...smooth([[-40, y + 40], ...Array.from({ length: k }, (_, i) => [i * W / (k - 1), y - 70 * r() + (i % 2) * 45]), [W + 40, y + 30]], false), ['L', W + 40, H + 20], ['L', -40, H + 20], ['Z']], linear(0, y - 80, 0, H, [0, a], [1, b])));
    }
    for (let i = 0; i < 46; i += 1) {
        const x = Math.round(20 + r() * 1160), y = Math.round(650 + r() * 90), s = Math.round(26 + r() * 34);
        n.push(rect(x - 3, y, 6, Math.round(s * .5), 0, '#3a2a28'));
        for (let j = 0; j < 3; j += 1) n.push(path(polygon([[x, y - s * 1.5 + j * s * .42], [x + s * (.36 + j * .13), y - s * .7 + j * s * .36], [x - s * (.36 + j * .13), y - s * .7 + j * s * .36]]), ['#2f6b57', '#2a5f50', '#245246'][j]));
    }
    n.push(rect(180, 560, 190, 130, 6, linear(180, 560, 370, 690, [0, '#f3d3ae'], [1, '#c98f6a'])), path(polygon([[160, 566], [275, 480], [390, 566]]), linear(160, 480, 390, 566, [0, '#a8433f'], [1, '#6f2436'])));
    for (const x of [200, 258, 316]) n.push(rect(x, 592, 34, 38, 4, radial(x + 17, 611, 30, [0, '#fff3a8'], [1, '#ffb84d'])));
    for (let i = 0; i < 90; i += 1) { const x = Math.round(r() * W), y = Math.round(745 + r() * 48); n.push(ellipse(x, y, 5, 5, COLOURS[i % 8]), ellipse(x, y, 2, 2, '#fff7d0')); }
    n.push(rect(596, 520, 8, 150, 3, '#2a2440'), rect(596, 520, 62, 6, 3, '#2a2440'));
    n.push(group(swing(3, [650, 526], -14, 14), rect(649, 526, 2, 22, 0, '#2a2440'), rect(636, 546, 28, 34, 8, radial(650, 563, 26, [0, '#fffbd0'], [1, '#ff9d3c']))));
    return n;
})() };

// ---------- line: eight curves that draw themselves ----------
const line = { name: 'line', w: W, h: H, every: 6, children: [
    rect(0, 0, W, H, 0, linear(0, 0, W, 0, [0, '#fffaf0'], [1, '#ffe9d6'])),
    ...(() => {
        const r = random(21);
        return Array.from({ length: 8 }, (_, i) => {
            const y = 90 + i * 88;
            const p = Array.from({ length: 7 }, (_, k) => [70 + k * 176, Math.round(y + (k % 2 ? -1 : 1) * (18 + r() * 44))]);
            return {
                path: smooth(i % 2 ? p.reverse() : p, false),
                stroke: { colour: ['#e2574c', '#2a6f6b', '#24346b', '#d98a1f', '#7a4fb5', '#2f8f4e', '#c23b78', '#1f7fb0'][i], width: 6 + (i % 4) * 2 },
                motion: { every: 6, phase: round(i * .55), origin: [600, y], keys: [[0, { draw: 0 }], [80, { draw: 100 }], [100, { draw: 100 }]] },
            };
        });
    })(),
] };

// ---------- morph: five shapes smoothly change their outline ----------
const morph = { name: 'morph', w: W, h: H, every: 6, children: [
    rect(0, 0, W, H, 0, linear(0, 0, W, H, [0, '#fdf6e3'], [1, '#cfe3ff'])),
    ...(() => {
        const r = random(33);
        return [[230, 230, 150], [600, 210, 130], [970, 250, 160], [380, 570, 165], [830, 580, 170]].map(([x, y, size], i) => {
            const outline = f => smooth(Array.from({ length: 8 }, (_, k) => { const a = k * Math.PI / 4, q = size * f(k); return [x + q * Math.cos(a), y + q * Math.sin(a)]; }));
            const [a, b, c] = [outline(k => (k % 2 ? .62 : 1)), outline(k => (k % 2 ? 1 : .7)), outline(() => .6 + r() * .4)];
            return {
                path: a,
                fill: linear(x - size, y - size, x + size, y + size, [0, COLOURS[i]], [1, COLOURS[i + 3]]),
                motion: { every: i % 2 ? 6 : 3, phase: round(i * .7), origin: [x, y], keys: [[0, { outline: a }], [35, { outline: b }], [70, { outline: c }], [100, { outline: a }]] },
            };
        });
    })(),
] };

// ---------- parallax: full, rich layers slide at different speeds, so almost the whole frame changes all the time ----------
const parallax = { name: 'parallax', w: W, h: H, every: 12, children: (() => {
    const r = random(12);
    const slide = (x, y = 0) => ({ every: 12, phase: 0, origin: [600, 400], keys: [[0, { x: -x, y: -y }], [50, { x, y }], [100, { x: -x, y: -y }]] });
    const hills = (y, k, height, a, b) => path([...smooth([[-240, y], ...Array.from({ length: k }, (_, i) => [-200 + i * 1600 / (k - 1), y - height * r() + (i % 2) * height * .6]), [1440, y]], false), ['L', 1440, H + 60], ['L', -240, H + 60], ['Z']], linear(0, y - height, 0, H, [0, a], [1, b]));
    const tree = (x, y, s, fill) => path(polygon([[x, y - s * 2], [x + s * .5, y - s], [x + s * .28, y - s], [x + s * .7, y], [x - s * .7, y], [x - s * .28, y - s], [x - s * .5, y - s]]), fill);
    const cloud = (x, y, s) => [[-s, .7], [0, 1], [s, .8]].map(([dx, q]) => ellipse(round(x + dx), y, round(s * q * 1.3), round(s * q * .6), linear(0, y - s, 0, y + s, [0, '#ffffff', .9], [1, '#e8d3ff', .45])));
    const row = (n, f) => Array.from({ length: n }, (_, i) => f(Math.round(-210 + (i + r()) * 1620 / n), i));
    return [
        rect(0, 0, W, H, 0, linear(0, 0, 0, H, [0, '#2b3f8c'], [.5, '#e58aa0'], [1, '#ffd9a0'])),
        ellipse(820, 300, 90, 90, radial(800, 280, 110, [0, '#fffbe0'], [1, '#ffcf6b'])),
        group(slide(30), ...row(6, (x, i) => cloud(x, 110 + (i % 3) * 60, 40 + (i % 2) * 16)).flat()),
        group(slide(55), hills(420, 8, 170, '#7a66a8', '#4a3f7a')),
        group(slide(90), hills(520, 9, 120, '#54629a', '#2f3b6c'), ...row(26, (x, i) => tree(x, 560 + (i % 4) * 14, 26 + Math.round(r() * 12), ['#3d5488', '#364a7a'][i % 2]))),
        group(slide(130), hills(630, 9, 80, '#3f7a6b', '#1f4a45'), ...row(30, (x, i) => tree(x, 670 + (i % 3) * 18, 34 + Math.round(r() * 18), ['#2f6b57', '#28594d', '#245246'][i % 3]))),
        group(slide(170, 6), hills(740, 7, 40, '#2a4a3a', '#152a26'), ...row(60, (x, i) => ellipse(x, 748 + (i % 4) * 9, 7, 7, COLOURS[i % 8]))),
    ];
})() };

export const SCENES = { character, crowd, large, still, line, morph, parallax };
