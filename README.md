# Wingbeat

**Smooth SVG animation without a graphics card.** You draw a plain SVG and add `data-motion` and `data-move`. The engine cuts the drawing into bitmaps, a worker blends pixel tiles with a WebAssembly SIMD kernel, and only the parts that changed go to the screen. No dependencies, no build step.

[Website and live demos](https://wingbeat.krakowiak.eu) · [Guide](docs/guide.md) · [Wingbeat UI](docs/ui.md) · [How it works](docs/internals.md) · [Examples](examples/) · [Polski](README.pl.md)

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
- **Shapes that turn into one another:** `shape:#star` in a keyframe, whatever commands the two outlines are made of.
- **Motion led by a number** from your script: `data-lead="volume"` and `lead(svg, { volume: .4 })`, softly or along with a finger. For sliders, gauges and counters.
- **A glass lens** that bends the picture under it, also what moves there. An add-on in a file of its own.
- **Special effects**, all on the CPU: a mesh gradient, water with reflections, northern lights, fog, a rotating globe, a swarm of points, a fluid stirred by the cursor, a lit relief, a snowflake that grows cell by cell.
- **A small API:** `play`, `pause`, `seek`, `lead`, `refresh`, `addMove` and a few more.

The [guide](docs/guide.md) describes every attribute and function, with recipes to paste.

## Wingbeat UI

Seven ready-made controls for a page: a Copy button, a dial, a lens over a photo, a heart, a row of links with a marker that travels, a play button and a slider in the shape of a sound. You write ordinary HTML and add `data-ui`.

![The seven controls: glass over a sea chart, a dial at 68, a heart, a play button, a Copy button under a piece of code, a row of three choices and the wave of a sound](docs/ui.png)

```html
<link rel="stylesheet" href="/wingbeat/ui/ui.css">
<script type="module" src="/wingbeat/ui/ui.js"></script>

<button type="button" data-ui="copy" data-text="npm run build"><span>Copy command</span></button>
```

- **It is separate.** It lies in `dist/ui`, and a page that does not load it downloads nothing more. A page that does downloads the files of the elements it has, and the engine when one of them needs it: [how much](docs/ui.md#what-a-page-downloads).
- **A real control stays underneath**, a `<button>`, an `<input>`, a link, with its value, its name, its focus, its keys and its events. In a form it works as it always did, and a screen reader meets the control and not our picture.
- **Three of them do not use the engine.** We built the marker, the play button and the sound slider both ways and measured. Plain CSS needed less work or less memory, so that is what they are made of. A toggle is not in the set at all: seven lines of CSS do it, and [they are in the documentation](docs/ui.md#what-is-not-in-the-set).

[All seven, with their attributes, events and limits](docs/ui.md). To see them move, run `npm run serve` and open [examples/ui](examples/ui/).

## Installation

Download the source code of the [latest release](https://github.com/KrakowiakK/wingbeat/releases/latest) or clone the repository, copy the [`dist`](dist/) folder to your site, for example as `/wingbeat/`, and add the first two lines of the example above. That is all: every `<svg data-motion>` on the page starts by itself. To look around first, run `npm run serve` in the repository and open the [examples](examples/).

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
| Motions | 70.8 kB |
| … and `data-draw` | 73.5 kB |
| … and `shape:` | 86.7 kB |
| … and `water` | 74.1 kB |
| … and `mesh` | 79.6 kB |
| … and the `lens` | 78.7 kB |
| Everything | 123.0 kB |
| Motions, when every picture has `data-motion="canvas"` | 52.7 kB |
<!-- /numbers:size -->

Measured on `dist` by `npm run numbers`, every file compressed separately with gzip at level 9. Comments are removed, names are not shortened. Wingbeat UI has [a table of its own](docs/ui.md#what-a-page-downloads).

## Benchmarks

Seven scenes, each built with every library's own tools, in Chrome 159 and Firefox 162 without a graphics card, on a MacBook with an M4 Max. Six of them were measured on 2026-12-30 with Wingbeat 0.1.0, the seventh, shape morph, on 2026-12-31 with 0.3.0. The author of Wingbeat ran the test. The scripts, the settings of every library and every single visit are in [`bench/`](bench/).

- **Where it wins.** Six scenes, two browsers and two screen densities make 24 comparisons. Wingbeat did the least work in 20 of them, and in 14 it was first in every one of the five rounds. The gap is widest when the whole picture slides (the next best needed 1.6 to 3.2 times as much) and when lines are drawn (1.6 to 2.3 times).
- **Where it loses.** When almost nothing moves, CSS did about a quarter less work in Chrome. In the crowd in Chrome on a 1× screen PixiJS is a few per cent cheaper, the character in Firefox on a 2× screen is level with CSS. On a 1× screen the character is only 6% ahead of CSS. CSS and Lottie show the first moving frame sooner, CSS takes far less memory (Wingbeat needs the most of all in most scenes, up to 300 MB in Firefox on a 2× screen).
- **Shape morph was added later.** Wingbeat can do it only since 0.3.0, so this scene was measured on another day, all its nine contestants together. Compare its rows only with each other. Wingbeat did the least work in all 4 comparisons, in every one of the five rounds; the cheapest of the others needed 2.1 to 3.3 times as much ([details](bench/README.md#the-scene-morph-measured-on-its-own)).

<!-- numbers:benchmarks -->
**Chrome, 1× screen**

| Scene | Wingbeat | CSS, layers | CSS, one SVG | Lottie, SVG | Lottie, canvas | dotLottie | Skottie | PixiJS, canvas | Rive |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Character | **489** | 562 | 518 | 948 | 652\* | 655\* | 1,004\* | 549 | 668\* |
| Crowd | 652 | 723 | 665 | 1,355 | 1,090 | 713 | 3,771 | **649** | 1,003 |
| Large shapes | **663** | 869 | 872 | 1,473 | 1,266 | 1,139 | 4,027† | 813 | 1,258 |
| Mostly still | 172 | **127** | 129 | 318 | 227\* | 211\* | 278\* | 257\* | 194\* |
| Line drawing | **292** | 948 | 984 | 728 | 632 | 713 | 2,101 | 544 | 679 |
| Parallax | **473** | 1,143 | 1,130 | 1,562 | 1,381 | 846 | 4,031† | 1,024 | 1,410 |
| Shape morph‡ | **270** | 792 | 879 | 798 | 737 | 639 | 2,682 | 629 | 752 |

Million CPU cycles per second above the same page standing still, median of five rounds. Less is better, the least is in bold. \* with the still background taken out by hand. † fewer than 57 frames per second reached the screen. ‡ added later: measured on 2026-12-31 with Wingbeat 0.3.0, all the contestants together. The other scenes are from 2026-12-30, with Wingbeat 0.1.0.

<details><summary>The other three tables: Chrome on a 2× screen, Firefox on 1× and 2×</summary>

**Chrome, 2× screen**

| Scene | Wingbeat | CSS, layers | CSS, one SVG | Lottie, SVG | Lottie, canvas | dotLottie | Skottie | PixiJS, canvas | Rive |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Character | **563** | 824 | 885 | 1,463 | 998\* | 971\* | 3,491\* | 1,032\* | 971\* |
| Crowd | **1,263** | 1,714 | 1,794 | 3,486 | 3,231 | 2,054 | 4,067† | 1,611 | 3,082 |
| Large shapes | **1,461** | 3,183 | 4,442 | 5,002 | 4,314† | 3,751 | 4,025† | 2,816 | 4,322† |
| Mostly still | 181 | **140** | 226 | 358 | 284\* | 176\* | 295\* | 243\* | 313\* |
| Line drawing | **525** | 1,861 | 1,874 | 1,476 | 1,991 | 1,919 | 4,079† | 821 | 2,022 |
| Parallax | **846** | 3,995† | 4,032 | 5,139 | 4,302† | 2,706 | 4,024† | 3,784 | 4,315† |
| Shape morph‡ | **600** | 2,075 | 2,132 | 2,129 | 2,447 | 2,078 | 4,015† | 1,969 | 2,519 |

**Firefox, 1× screen**

| Scene | Wingbeat | CSS, layers | CSS, one SVG | Lottie, SVG | Lottie, canvas | dotLottie | Skottie | PixiJS, canvas | Rive |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Character | **496** | 605 | 526 | 1,226 | 866\* | 638\* | 1,345\* | 817\* | 782\* |
| Crowd | **884** | 1,146 | 1,086 | 2,019 | 1,120 | 1,048 | 4,098† | 1,006 | 1,038 |
| Large shapes | **972** | 1,085 | 4,296† | 2,053† | 1,119 | 1,334 | 4,046† | 1,046 | 1,090 |
| Mostly still | **155** | 172 | 337 | 1,270 | 393\* | 176\* | 395\* | 523\* | 554\* |
| Line drawing | **363** | 1,626 | 1,502† | 1,468 | 971 | 1,096 | 3,579† | 829 | 939 |
| Parallax | **598** | 985 | 3,170 | 2,101 | 1,163 | 1,212 | 4,072† | 1,026 | 1,186 |
| Shape morph‡ | **423** | 953 | 872 | 1,406 | 892 | 1,026 | 3,921† | 936 | 979 |

**Firefox, 2× screen**

| Scene | Wingbeat | CSS, layers | CSS, one SVG | Lottie, SVG | Lottie, canvas | dotLottie | Skottie | PixiJS, canvas | Rive |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Character | 984 | **981** | 1,020 | 3,011 | 1,649\* | 1,067\* | 4,595\* | 1,416 | 1,549\* |
| Crowd | **1,159** | 2,102 | 1,446 | 4,431 | 3,216 | 3,250 | 4,044† | 1,865 | 3,068 |
| Large shapes | **1,392** | 2,820 | 4,128† | 4,784 | 3,979 | 4,229† | 3,985† | 2,714 | 3,957 |
| Mostly still | **210** | 217 | 570 | 1,975 | 857\* | 278\* | 1,360\* | 1,187\* | 1,181\* |
| Line drawing | **888** | 3,628 | 3,134 | 2,684 | 1,778 | 3,116 | 4,141† | 1,410 | 1,815 |
| Parallax | **1,033** | 2,149 | 4,113† | 5,121 | 3,941 | 4,190 | 4,019† | 3,191 | 3,973 |
| Shape morph‡ | **842** | 2,053 | 1,812 | 3,252 | 2,041 | 3,490 | 4,031† | 2,394 | 2,181 |

</details>

| Character, 1× screen, Chrome | Download, gzip | First moving frame | Memory | Main thread |
|---|---:|---:|---:|---:|
| Wingbeat 0.1.0 | 69 kB | 182 ms | 38 MB | 4 ms/s |
| CSS on HTML layers | 3 kB | 55 ms | 4 MB | 4 ms/s |
| CSS inside one SVG | 2 kB | 52 ms | 0 MB | 3 ms/s |
| Lottie, SVG 5.13.0 | 51 kB | 145 ms | 32 MB | 50 ms/s |
| Lottie, canvas 5.13.0 | 59 kB | 155 ms | 16 MB | 156 ms/s |
| dotLottie 0.86.0 | 533 kB | 554 ms | 25 MB | 9 ms/s |
| Skottie 0.42.0 | 3,332 kB | 2,934 ms | 35 MB | 286 ms/s |
| PixiJS, canvas 8.24.0 | 187 kB | 315 ms | 33 MB | 189 ms/s |
| Rive 2.61.0 | 1,076 kB | 1,010 ms | 33 MB | 155 ms/s |
<!-- /numbers:benchmarks -->

What to keep in mind: the browsers ran without a window, on one fast Mac that also did other work that night. PixiJS ran its canvas renderer, which its authors treat as a fallback; its main one needs a graphics card. Our test page also made PixiJS do some needless work in the crowd scene: there it is 3 to 5% cheaper than the tables show ([details](bench/README.md#the-race-of-2026-12-30)). Wingbeat skips movements smaller than 0.1 pixel, the others do not. Memory varies by 20 to 40 MB between visits.

## Browsers

The engine needs `OffscreenCanvas`, module workers, `import.meta.resolve` and WebAssembly SIMD. All of them are there since Chrome and Edge 105, Firefox 114 and Safari 16.4, but only current versions have been tested. Where one of them is missing, it paints on the main thread or on an ordinary canvas, and without JS the SVG stays.

The test suite runs in Chrome, Firefox and Playwright's WebKit. **It has not been checked yet** in Safari on a Mac or an iPhone, or on a really weak laptop or phone. The other [limitations](docs/guide.md#limitations) are listed in the guide. The most important ones: it ignores `<animate>`, `shape:` changes single shapes only, not texts or groups, and the special effects need a background that covers the whole picture.

## Development

```bash
npm test               # the tests that run in Node, no dependencies to install
npm run test:chrome    # the same engine in headless Chrome without a graphics card; also :firefox, :webkit
npm run build          # src -> dist
npm run serve          # http://localhost:8080/examples/
```

What changed in each version is in the [changelog](CHANGELOG.md). To help, see [CONTRIBUTING.md](CONTRIBUTING.md). The code is readable without a map: [`src/motion.js`](src/motion.js) divides the picture, [`src/painter.js`](src/painter.js) keeps the time, [`src/pixels.js`](src/pixels.js) blends the pixels, [`kernel/kernel.c`](kernel/kernel.c) is the kernel.

## Licence

[MIT](LICENSE) © 2026 [Kris Krakowiak](https://krakowiak.eu). The typeface used by the tests, a small part of Rubik, has [a licence of its own](tests/fonts-LICENSE.txt).
