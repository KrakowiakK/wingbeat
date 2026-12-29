# Wingbeat

**Smooth SVG animation without a graphics card.** You draw a plain SVG and add `data-motion` and `data-move`. The engine cuts the drawing into bitmaps, a worker blends pixel tiles with a WebAssembly SIMD kernel, and only the parts that changed go to the screen. No dependencies, no build step.

[Website and live demos](https://wingbeat.krakowiak.eu) · [Guide](docs/guide.md) · [How it works](docs/internals.md) · [Examples](examples/) · [Polski](README.pl.md)

![A boat with a waving flag on a moonlit sea: one of the examples](docs/preview.png)

```html
<link rel="stylesheet" href="/wingbeat/motion.css">
<script type="module" src="/wingbeat/wingbeat.js"></script>

<svg data-motion viewBox="0 0 400 300">
    <rect width="400" height="300" fill="#0c1530"/>
    <circle cx="300" cy="80" r="34" fill="#f3d9ae"/>
    <g data-move="float" data-by="9">
        <path data-move="sway" data-origin="200 215" d="M150 200h100l-18 26h-64zM196 201v-66l44 60z" fill="#d9634c"/>
    </g>
    <rect data-move="water" y="220" width="400" height="80" fill="#0a1a30"/>
</svg>
```

## Why

When something moves in an SVG, the browser draws that area again in every frame, with everything that lies in it: other shapes, gradients, filters. With a graphics card this often goes unnoticed. Without one (a virtual machine, a remote desktop, a blocked driver, an old laptop) a page with a lot of motion can stutter. Wingbeat is written for that case first:

- **It works outside the main thread**, so the scripts of the page do not stop the motion.
- **It paints only what changed**, and sleeps when nothing changes, when the picture is off screen and when the tab is hidden.
- **The SVG stays in the page.** Without JS, in print and after an error it is an ordinary still picture. Screen readers read its text, and clicks and focus work.
- **It respects `prefers-reduced-motion`**: the picture stands still on the frame you choose.
- **It adapts**: when the hardware cannot keep up, it lowers the density and the frame rate step by step, and returns when it can.

**When plain CSS is enough.** If one small thing moves, or all your visitors have a graphics card, a CSS animation of `transform` needs no download and can be just as cheap. Wingbeat is meant for pictures in which a lot moves, or large areas do, and it has its own price: [the download](#size) and [memory for the bitmaps](docs/internals.md#memory).

## What it can do

- **Motions:** `float`, `sway`, `spin`, `pulse`, `glow`, `blink`, `orbit`, `path`, `follow` (looks at the cursor), `wave`, `particles`, `burst`, `frames`.
- **Your own keyframes** in a loop, on a signal, or led by scrolling: `data-keys="0 y:40 alpha:0 back; 100"`.
- **Lines that draw themselves**, texts that enter letter by letter, entrances when a picture comes on screen, states.
- **Special effects**, all on the CPU: a mesh gradient, water with reflections, northern lights, fog, a rotating globe, a swarm of points, a fluid stirred by the cursor, a lit relief.
- **A small API:** `play`, `pause`, `seek`, `refresh`, `addMove` and a few more.

The [guide](docs/guide.md) describes every attribute and function, with recipes to paste.

## Installation

[Download the repository](https://github.com/KrakowiakK/wingbeat/archive/refs/heads/main.zip) or clone it, copy the [`dist`](dist/) folder to your site, for example as `/wingbeat/`, and add the first two lines of the example above. That is all: every `<svg data-motion>` on the page starts by itself. To look around first, run `npm run serve` in the repository and open the [examples](examples/).

- Keep the files together and serve them from the same domain as the page. A browser does not start a worker from another domain, so from a CDN everything is painted on the main thread.
- The `<link>` is optional: `wingbeat.js` brings the same styles. With it, a picture with an entrance does not flash before the script arrives.
- With a bundler or a framework, serve the folder as static files instead of bundling it: [how to do it](docs/guide.md#using-with-bundlers-and-frameworks).
- With a Content-Security-Policy you need `'wasm-unsafe-eval'` and a few more entries: [the list](docs/guide.md#content-security-policy).

To control the motion from a script:

```js
import { play, pause } from '/wingbeat/wingbeat.js';

const svg = document.querySelector('svg[data-motion]');
svg.addEventListener('click', () => play(svg, 'hop')); // starts the elements with data-cue="hop"
document.querySelector('#stop').addEventListener('click', () => pause());
```

## Size

Each effect is loaded only when a picture uses it.

<!-- numbers:size -->
| What the pictures on the page use | Download, gzip |
|---|---:|
| Motions | 65.2 kB |
| … and `data-draw` | 67.8 kB |
| … and `water` | 68.6 kB |
| … and `mesh` | 74.3 kB |
| Everything | 96.6 kB |
| Motions, when every picture has `data-motion="canvas"` | 46.9 kB |
<!-- /numbers:size -->

Measured on `dist` by `npm run numbers`, every file compressed separately with gzip at level 9. Comments are removed, names are not shortened.

## Benchmarks

<!-- numbers:benchmarks -->
> Not measured yet in the final setup. The table will appear here when the results are in `docs/benchmarks.json`.
<!-- /numbers:benchmarks -->

## Browsers

The engine needs `OffscreenCanvas`, module workers, `import.meta.resolve` and WebAssembly SIMD. All of them are there since Chrome and Edge 105, Firefox 114 and Safari 16.4, but only current versions have been tested. Where one of them is missing, it paints on the main thread or on an ordinary canvas, and without JS the SVG stays.

The test suite runs in Chrome, Firefox and Playwright's WebKit. **It has not been checked yet** in Safari on a Mac or an iPhone, or on a really weak laptop or phone. The other [limitations](docs/guide.md#limitations) are listed in the guide. The most important ones: it does not morph shapes, it ignores `<animate>`, and the special effects need a background that covers the whole picture.

## Development

```bash
npm test               # the tests that run in Node, no dependencies to install
npm run test:chrome    # the same engine in headless Chrome without a graphics card; also :firefox, :webkit
npm run build          # src -> dist
npm run serve          # http://localhost:8080/examples/
```

See [CONTRIBUTING.md](CONTRIBUTING.md). The code is readable without a map: [`src/motion.js`](src/motion.js) divides the picture, [`src/painter.js`](src/painter.js) keeps the time, [`src/pixels.js`](src/pixels.js) blends the pixels, [`kernel/kernel.c`](kernel/kernel.c) is the kernel.

## Licence

[MIT](LICENSE) © 2026 [Kris Krakowiak](https://krakowiak.eu). The typeface used by the tests, a small part of Rubik, has [a licence of its own](tests/fonts-LICENSE.txt).
