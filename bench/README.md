# The race

The same scenes, drawn by Wingbeat and by other animation libraries, each with its own means, in a browser that computes everything on the CPU. The scripts in this folder build the pages, measure them and print the tables, so you can repeat the race and check the numbers we publish.

The questions: how much CPU work the motion itself costs, how much of it lands on the main thread, how many frames really reach the screen, how much has to be downloaded, and how soon the first frame of motion shows up.

Why without a graphics card: this is the case Wingbeat is written for. With a card the order would be different, and most of these libraries were made for that case. The race says nothing about it.

- [Running it](#running-it)
- [Scenes](#scenes)
- [Contestants and settings](#contestants-and-settings)
- [Does everybody draw the same picture](#does-everybody-draw-the-same-picture)
- [What is measured and how](#what-is-measured-and-how)
- [Noise](#noise)
- [The race of 2026-12-30](#the-race-of-2026-12-30)
- [The scene morph, measured on its own](#the-scene-morph-measured-on-its-own)
- [Reading the results](#reading-the-results)

## Running it

You need a Mac (the meter asks the macOS kernel), Node 22 or newer, the command line tools of Xcode (`cc`), Chrome and Firefox. The libraries and esbuild are the only dependencies in this repository, and they stay in this folder.

```bash
cd bench
npm install                    # about 160 MB
npm run summary                # the tables of the published race, from results/; needs no npm install
```

**A short run**, under a minute: one scene, two contestants, Chrome.

```bash
./series.sh --rounds 1 --browsers chrome --density 1 --scenes character --start "" --who wingbeat,css
```

All the contestants in that scene take about 3 minutes (leave out `--who`: a part with other contestants is a part of its own), and one round of everything about an hour (`./series.sh --rounds 1`).

**The full run**, about 5 hours: all scenes and contestants, density 1 and 2, Chrome and Firefox, 5 rounds, and the time to the first frame in two scenes (`character`, `still`) at density 1.

```bash
./series.sh                    # interrupted, it goes on after the same command
./series.sh --plan             # the list of the parts and what is already there
./series.sh --part 1/4         # only every fourth part; --limit 10: at most that many parts
./series.sh --table            # the table of what is already there
```

**One scene alone**, all its contestants, 5 rounds: 200 visits, about 45 minutes. `morph` was measured this way.

```bash
./series.sh --scenes morph --start "" --to results/latest-morph
```

The result is `results/latest/race.json` (every visit separately) and `results/latest/race.txt` (the median, the smallest and the largest of the rounds). The pages are built once, at the beginning, so the whole series runs on one version of the engine; `results/latest/public/engine.txt` says which. For a new version use `--fresh` or `--to another/directory`.

Leave the computer alone during the run. The browsers have no windows, get disposable profiles, and are closed by the scripts.

Single pieces:

```bash
node build.mjs                                     # scenes.mjs + node_modules + ../dist -> public/, about a second
node same-picture.mjs chrome --density 1,2         # does everybody draw the same; --save keeps the screenshots in pictures/
node in-motion.mjs chrome --density 2 --scenes character --who wingbeat,css    # and while it moves; under a minute per contestant and scene
node measure.mjs chrome --scenes character --who 'wingbeat,wingbeat#2,css' --out result.json    # CPU work
node measure.mjs chrome --start --scenes character --out start.json            # time to the first frame of motion, a link of 10 Mbit/s and 40 ms
node summary.mjs result.json                       # the table
node check-meter.mjs chrome                        # the meter against ps and the system's top
node over-time.mjs firefox --density 2 --pages wingbeat-character,css-character    # the work every half a second: is the warm-up long enough
```

- `node build.mjs` has to come before the other single pieces. `series.sh` does it by itself.
- A name with an ending, such as `wingbeat#2`, is a second measurement of the same contestant. The difference between the two is noise.
- `measure.mjs` skips the visits that are already in the file.
- `WINGBEAT=/path/to/dist` takes another copy of the engine, `BENCH_PAGES=/path` another place for the pages (for the build and for the server). The build makes that directory anew, so it has to be empty or come from an earlier build.
- `CHROME=/path` and `FIREFOX=/path` point to other copies of the browsers.
- `MOMENTS=1` saves the moments of all frames.

| File | What it does |
|---|---|
| `scenes.mjs`, `motion.mjs` | the scenes, described once, and the formula of the motion |
| `contestants.mjs` | who starts and in which scenes |
| `draw/` | scene → SVG, HTML with CSS, Lottie, `.riv`, parts for PixiJS |
| `entries/` | the script of each library: how it is started |
| `build.mjs`, `server.mjs`, `browser.mjs` | the pages, the server with a simulated slow link, the browsers without a window |
| `measure.mjs`, `meter.mjs`, `meter.c` | the measurement; the meter is compiled by itself |
| `check-meter.mjs`, `over-time.mjs` | the checks of the measurement |
| `summary.mjs`, `series.sh` | the tables; the whole race in parts |
| `same-picture.mjs`, `in-motion.mjs` | the checks of the picture |

## Scenes

1200×800, an opaque gradient background, density 1 and 2. All the drawings are made from one description, so nobody gets a hand-tuned version.

| Scene | What is in it | What it checks |
|---|---|---|
| `character` | a figure with 13 moving parts, groups in groups | a typical illustration |
| `crowd` | 150 small elements, each of them slides and turns | many small changes |
| `large` | three large, slow surfaces with gradients | many pixels |
| `still` | 460 shapes that stand still and one small motion | whether you pay for what does not move |
| `line` | eight strokes that draw themselves (trim path) | strokes |
| `morph` | five outlines change into others with the same commands | changing outlines. **Wingbeat takes part only since 0.3.0**, so this scene has [a measurement of its own](#the-scene-morph-measured-on-its-own) |
| `parallax` | five full, rich layers slide at different speeds | almost the whole frame changes all the time |

Between keyframes the motion is always x²(3−2x), which is exactly `cubic-bezier(1/3, 0, 2/3, 1)`. Lottie gets this curve as the handles of its keyframes, CSS as `animation-timing-function`, Rive as its interpolator, Wingbeat has it built in, and PixiJS computes the formula. Where a phase shift cuts a step in two, the part is still a cubic curve, so Lottie and Rive have it exactly too.

## Contestants and settings

Common to all: every page announces its own files with `preload` or `modulepreload`, also the pieces a library's script is divided into; the same server; scripts bundled with esbuild (`--minify --splitting`). All the versions are pinned in `package.json`, also those of the packages that PixiJS brings with it (`overrides`).

| Contestant | Settings | Source |
|---|---|---|
| `wingbeat` | `data-motion` and `data-move` on the plain SVG, in `morph` with `shape:` and the other outlines in `<defs>`, the files of `dist` without a bundler, `modulepreload` for `motion.js` and `painter.js` | [guide](../docs/guide.md) |
| `dotlottie` | `DotLottieWorker` from the main package (ThorVG on the CPU, not `/webgl` or `/webgpu`), WASM with SIMD through `isWasmSimdSupported()`, `useFrameInterpolation: true` (otherwise it shows only the whole frames of the file), `devicePixelRatio` given outright, because by default it draws at 75% of the extra density | README and `dist/index.d.ts` of the package, [performance](https://docs.lottiefiles.com/en/runtimes/distributions/js/v0.x/advanced/performance) |
| `lottie-svg`, `lottie-canvas` | lottie-web, the builds `lottie_light` and `lottie_light_canvas`, subframes and quality as by default; canvas with `clearCanvas: false`, because the background covers the whole frame | README, [Renderer Settings](https://github.com/airbnb/lottie-web/wiki/Renderer-Settings) |
| `skottie` | CanvasKit `bin/full` (the only build with Skottie; the npm package is compiled without SIMD), `MakeSWCanvasSurface`, `MakeManagedAnimation`; `seekFrame` returns the rectangle of changes, and only that is painted and sent; the context has `{alpha: false}` | README and `types/index.d.ts` of the package |
| `pixi` | PixiJS 8 with `preference: ['canvas']`, ready-made textures from SVG in the `resolution` of the screen, still neighbours in one texture, no event handling, `clearBeforeRender: false`; strokes and changing outlines as `Graphics` | `skills/pixijs/references` in the package: `core-concepts/renderers.md`, `assets/svg.md`, `performance.md` |
| `css` | HTML: every moving part is a `div` of its real size with SVG images inside, `@keyframes` only on `transform` and `opacity`, `will-change`; strokes and outlines in small SVGs (`stroke-dasharray`, `d`) | the advice of web.dev and MDN |
| `css-svg` | the same without HTML layers: one plain SVG with `@keyframes` on its elements. It runs next to `css`, because sometimes one and sometimes the other is cheaper | as above |
| `rive` | `@rive-app/canvas-advanced`, a real `.riv` file and the loop from the documentation of the low-level API (`beginFrame`, `align`, `LinearAnimationInstance`) | README and `rive_advanced.mjs.d.ts` of the package, [the .riv format](https://rive.app/docs/runtimes/advanced-topic/format) |

**Rive without its editor.** `draw/riv.mjs` writes the scene straight into the public `.riv` format, with the numbers of types and fields from the open code of `rive-runtime`. It is not a file from the editor, and the editor could arrange it a little differently. The handles of vertices are polar in Rive (an angle and a length), so in `morph` every step has 8 additional keyframes: the outline then takes the same way as in the other libraries.

**The ending `-split`** (`character`, `still`): the scene divided by hand, the way somebody who knows canvas libraries would do it. The still background is a plain SVG of the page, and the library gets a transparent canvas as large as the motion alone. Wingbeat always gets the whole drawing and divides it by itself. In the other scenes the motion takes the whole frame, so there is nothing to divide.

**Other settings we tried.** One visit each in Chrome, in `crowd`, `character` and `parallax`, so this is only a rough picture:

- dotLottie with the scene in a single Lottie layer, or on the main thread instead of a worker: the same work, within 1% of the instructions.
- `lottie-canvas` on an opaque context of its own with `clearCanvas: true`: 1–3% fewer instructions.
- Skottie on an opaque surface from `MakeRasterDirectSurface`: 4% more instructions in `character`, but 9% fewer in `crowd`, and where it cannot keep up it showed 34 frames instead of 28 (`parallax`). So the setting that raced is not the best one for Skottie in every scene. It would be last in these scenes with either.
- Rive with its drawing alone, the keyframes computed by our script: the same work, within 4%.

If you know a better setting for any of them, please send it: a pull request with a change in `entries/` or `build.mjs` and the table before and after.

## Does everybody draw the same picture

`same-picture.mjs` stops everybody at the same moments (0.4, 1.3, 2.2, 4.1 and 5.7 s) and compares the screenshot, pixel by pixel, with a still SVG whose poses come from the formula and not from any contestant. `mean` and `largest` are the difference of a colour component on the scale of 0–255, `far` is the share of pixels that differ by more than 24, and `beyond edges` says how many of those lie further than 1 px from an edge of the drawing. The last number reveals a wrong place, shape or colour, and not another antialiasing.

The result of 2026-12-30, the worst moment of every contestant:

| | Chrome, 1 | Chrome, 2 | Firefox, 1 | Firefox, 2 |
|---|---:|---:|---:|---:|
| Largest `mean`, dotLottie | 1.3 | 1.3 | 1.4 | 1.4 |
| Largest `mean`, everybody else | 0.8 | 0.7 | 0.6 | 0.5 |
| `beyond edges` in `line`: `wingbeat` | 70 px | 360 px | 70 px | 360 px |
| `beyond edges` in `line`: `lottie-canvas` | 73 px | 377 px | 0 | 0 |
| `beyond edges` elsewhere, at most | 2 px | 1 px | 2 px | 0 |

The pixels in `line` are one dot, 12 px across, and in Firefox only Wingbeat gets it wrong. At 2.2 s the eighth stroke has only just begun (0.03% of its length), so all there is to see is its round end. Wingbeat paints it too pale, and `lottie-canvas` in Chrome does not paint it yet.

That check stops the motion, and Wingbeat then paints everything exactly, although in motion it skips shifts below 0.1 px. So there is also `in-motion.mjs`: a screenshot taken in motion, the moment that fits it best, and the same measure. In Chrome at density 2 the mean difference of Wingbeat in motion is 0.30 in `character`, 0.45 in `crowd` and 0.51 in `parallax`, with nothing beyond the edges: the same as when it stands still, within 0.1. In Firefox it is 0.27 in `crowd` (1 pixel beyond the edges) and 0.08 in `parallax`. Skottie, which does not keep up in `parallax` at density 2, shows a wrong picture there: 5.3, and about 159,000 pixels beyond the edges. A lowered quality would show in the measurement too: `measure.mjs` saves the density of every canvas and Wingbeat's [quality level](../docs/internals.md#quality-levels), and the table then says `QUALITY LOWERED` or `COARSER CANVAS`. Level 0 is the ordinary state without a graphics card: full density up to 2, and 60 frames.

Wingbeat in `morph` was checked on 2026-12-31, with the code of 0.3.0, at both densities, stopped and in motion. Its largest `mean` is 0.32 in Chrome and 0.03 in Firefox, and nothing lies beyond the edges. The other eight were checked again next to it, and they stay within the table above.

## What is measured and how

- **The browser** has no window, no graphics card and a disposable profile. Chrome: `--headless=new --disable-gpu`. Firefox: `--headless` with software WebRender. The script asks the browser what really composes the image and refuses to go on if it is a card.
- **Density 2 is real**: the whole browser starts with `--force-device-scale-factor=2` or `layout.css.devPixelsPerPx=2`, in a window larger than the frame. A density emulated in one tab (`setDeviceMetricsOverride`) is not good enough: the browser went on composing 1200×800, so CSS paid as at density 1, and every canvas as at density 2 plus the scaling down. The difference was threefold.
- **The start of the browser** is left out. Exactly 30 s after its start Firefox does the housekeeping it has put off (about 10 billion instructions), so there the measurement begins after 42 s, and in Chrome after 12 s. During that time three visits warm up the browser and the recorder, and nobody counts them. They are always `wingbeat`, `none` and `css`; every counted visit still gets an empty cache and a page process of its own.
- **A visit** is a new tab with a host of its own (`v….localhost`), so always an empty cache and a new process of the page. 2 s of warm-up, 6 s of measurement, then 1.5 s of recording the frames. After the first 2 s the work is steady, apart from what the motion itself changes: `over-time.mjs` shows it every half a second.
- **The order**: in every round everybody starts once per scene, in a random order, together with `none`, which is the same scene without motion and without scripts. `summary.mjs` subtracts the `none` of the same round, scene, density and browser. The random numbers are always the same, so a full run has the same order as ours.
- **CPU work**: all the processes of the browser, from `proc_pid_rusage` (cycles, instructions, energy, memory), and the time of every thread. The order in the table is decided by **cycles**. Instructions are much more even between repetitions, but they flatter Wingbeat: in the published race it did 1.4 instructions per cycle (the median), `css` 3.3, `pixi` 3.2, `dotlottie` 6.3 and `skottie` 7.3. That is why the table has both. Cycles depend on the core: work that the system put on the efficiency cores (the column `fast` below 100%) takes more of them. Milliseconds and mJ jump the most.
- **The meter** agrees with `ps` to 4 ms of CPU time per second, and with the instructions and cycles of the system's `top` usually to 1–5%. Twice, for `pixi`, the difference to `top` was 10–17%, because the two do not start and end at the same moment. `check-meter.mjs` repeats the comparison.
- **The main thread**: the CPU time of the thread of the page (`CrRendererMain` in Chrome, `MainThread` of the `tab` process in Firefox), in ms per second.
- **Frames on the screen**, not calls of `requestAnimationFrame`. Chrome: the event `Display::DrawAndSwap` from a recording of the category `viz`; Firefox: the markers `Composite #N` of the Renderer thread. A page that stands still gives 0. Two composites closer than 10 ms are one refresh of the screen and count once (Chrome sometimes does that with CSS animations). The recording comes after the measurement of the CPU, so it does not burden it.
- **Startup**, an estimate: all the instructions from entering the page to the beginning of the measurement, minus the steady cost of the motion for the time it was already moving. What is left is compiling and preparing images, which the continuous work does not show. Whose cost is not steady from the first frame gets a wrong number, by up to a few thousand million instructions: `lottie-svg` in Firefox at density 2 came out at −3245 in `character`. The table prints a dash for a number below zero, but the others can be off by as much.
- **Download**: the sum of what the page really downloaded, gzip level 6, together with the HTML of the page and the drawing in it. 1 KB is 1024 B here.
- **Start** (`--start`, separate visits, a link of 10 Mbit/s and 40 ms, only `character` and `still` at density 1): from entering the page to the first frame of motion that the browser sent to the screen, taken from the recording and not from what the page says.

The columns of the table, all of them medians of the rounds and, apart from `fast`, `fps`, `gap` and `KB gzip`, above the page without motion:

| Column | What it is |
|---|---|
| `M cycles/s`, `M instr/s` | millions of cycles and instructions per second, all processes; `[from–to]` is the smallest and the largest round |
| `× wb` | how many times more than Wingbeat in the same round; `≈`: the range contains 1 |
| `fast` | which part of the instructions ran on the performance cores |
| `cycles/frame` | millions of cycles for one frame on the screen |
| `ms/s`, `main thr.` | CPU time per second: all threads, and the main thread of the page |
| `fps`, `gap` | frames per second on the screen, and the longest gap between two of them in ms |
| `startup M` | the startup in millions of instructions |
| `mJ/s`, `MB`, `KB gzip` | energy according to the kernel, memory, download |

## Noise

The same contestant measured twice in a row (`wingbeat` and `wingbeat#2`, density 2, five scenes, both browsers, a load of 6–12):

- instructions differed by 0–4%, usually by less than 1%,
- cycles by 0–7%, but once by 72%: a third of the work of one visit had gone to the efficiency cores. Hence the median of 5 rounds and the column `fast`,
- milliseconds and mJ by 0–40%, once more than twofold. Read them only together with the cycles.

In the published race, half of the rows have less than 12% of the median between the smallest and the largest number of cycles, and one row in ten has more than 57%. For instructions it is 1.5% and 20%. The light scenes are the worst: in `still` one contestant can differ threefold between rounds. The table gives the whole range, and it puts `≈` where the range of "× wb" contains 1: there is no difference to announce there.

The rows of Wingbeat are much less even than most: the median distance between their smallest and largest number of cycles is 39% of the median, against 11.5% for all rows. Only some of the `-split` ones are worse. It is light work that the system often moves to the efficiency cores (Wingbeat's median of `fast` is 44%). Every "× wb" is divided by such a number, so read it with its range.

Memory jumps between visits by about 50 MB in Firefox and by 20–40 MB in Chrome.

## The race of 2026-12-30

| | |
|---|---|
| Computer | Apple M4 Max (12 performance and 4 efficiency cores), 128 GB, macOS 27.2.1 |
| Browsers | Chrome 159.0.8154.113, Firefox 162.0.2, both without a window |
| Node | 26.15.1 |
| Libraries | dotlottie-web 0.86.0, lottie-web 5.13.0, canvaskit-wasm 0.42.0, PixiJS 8.24.0, Rive canvas-advanced 2.61.0 |
| Wingbeat | 0.1.0, the code of `dist` at commit `c6bd48d` |
| Size | 1860 visits, 5 rounds, 5 hours, one night |
| Load of the computer | 5–33, half of the time above 11 |

`npm run summary` prints all the tables, those of `morph` from [the later measurement](#the-scene-morph-measured-on-its-own). In the race of 2026-12-30 Wingbeat used the fewest cycles in 20 of the 24 tables it is in (six scenes, two browsers, two densities). In 14 of those 20 it was first in all five rounds; in the other six at least one contestant was cheaper in at least one round. Where it does not win:

- In `still` in Chrome `css` needs about a quarter less. `css-svg` does too at density 1, and at density 2 `dotlottie-split` is level with Wingbeat. One small motion is what the browser does well by itself.
- In `crowd` in Chrome at density 1 `pixi` is the cheapest, by a few per cent. The table shows it level with `wingbeat` and `css-svg` (649, 652 and 665 M cycles/s), but it charges `pixi` for work that was ours: see below.
- In `character` in Firefox at density 2 `css`, `css-svg`, `dotlottie-split` and `wingbeat` cost the same.
- `css`, `css-svg` and lottie-web show the first frame of motion sooner (measured in two scenes, at density 1) and download less, apart from `lottie-canvas` in `crowd`, which downloads 2 KB more.
- Wingbeat takes the most memory of all in 10 of the 24 tables: up to about 300 MB above the still page in Firefox at density 2, and up to 167 MB in Chrome at density 2. Its startup is among the most expensive ones nearly everywhere.
- In `morph` it did not take part: 0.1.0 could not turn one shape into another. The other eight ran without it, and their visits are still in the file.

**A mistake of ours that cost PixiJS.** The page of `pixi` gets its poses from our script, and in the race that script worked out the keyframes of every element again in every frame. We found it after the race. Here it does that once. In `crowd`, with 150 moving elements, the old page did 13% more instructions than this one in Chrome and 7% more in Firefox (5% and 2% at density 2). In cycles it was 3–5% in Chrome at density 1, from 11 visits of each; the other cases have too few visits to say. The other scenes have at most 13 moving elements, so there it is next to nothing. The published tables are left as they were measured, so the rows of `pixi` in `crowd` are too high by that much. The visits of the comparison are in `results/2026-12-30-pixi.json`, with the old page as `pixi-raced`; compare them only with each other, because the load was different.

Every line of `results/2026-12-30.json` is one visit, with `none` not subtracted:

| Field | What it is |
|---|---|
| `mode`, `link` | `work` or `start`; `fast` is an unlimited link, `slow` the one of 10 Mbit/s and 40 ms |
| `at`, `load` | when the visit began (ms since 1970) and the load of the computer |
| `cycles`, `instructions`, `instructionsP` | millions per second; `P`: on the performance cores |
| `cpu`, `mainThread`, `energy`, `memory` | ms per second, ms per second, mJ per second, MB |
| `startup` | `instructions`: millions, everything from entering the page to the measurement; `moving`: for how many seconds of that the motion was already running. The table shows `startup.instructions - instructions × startup.moving`, minus `startup.instructions` of `none` |
| `fps`, `longestGap` | frames per second on the screen, and the longest gap in ms |
| `painted` | only Wingbeat: how many frames per second its painter computed. Below 57 `fps` the table says `skips frames without a visible change` when `painted` is at least 57, and `drops frames` otherwise |
| `canvases` | for every canvas of the page, its pixels per CSS pixel; less than the density is a `COARSER CANVAS` |
| `level` | only Wingbeat: its quality level, 0 when nothing is lowered |
| `bytes` | downloaded |
| `processes` | for every type of process: instructions (millions per second), CPU time (ms per second), memory (MB) |
| `start` | only `mode: start`: ms to the first frame of motion |

The file is a shortened copy of the raw output, with the fields renamed. Left out are the time of every thread, the list of downloaded files, the messages of the console and the first frame according to the page. A new result of `measure.mjs` has them (`threads`, `files`, `logs`, `first`).

Two more differences from what you will build today, both small. The engine was the development copy: the same code, but with other texts of messages, with comments in `motion.css`, which makes 1 KB more, and with an import of `motion.css` in `motion.js`, which the page mapped to an empty module. And the libraries were bundled together with a few settings that did not race, so their scripts were divided a little differently: dotLottie downloaded 11 KB more than it does now, the others less than 1 KB.

## The scene morph, measured on its own

Wingbeat learned to turn one shape into another in 0.3.0, after the race. So `morph` was measured again on 2026-12-31, with all its nine contestants together, in the same rounds, with the pages that the scripts in this folder build. **The other six scenes are from 2026-12-30, with Wingbeat 0.1.0.** Compare the numbers of `morph` only with each other: it was another day, another load and another version of the engine, and the rows that `morph` had on 2026-12-30 are not a part of any table here.

| | |
|---|---|
| Computer, browsers, Node, libraries | the same versions as on 2026-12-30 |
| Wingbeat | 0.3.0, the code of `dist` at commit `a37117b` |
| Size | 200 visits, 5 rounds, about 40 minutes, in [`results/2026-12-31-morph.json`](results/2026-12-31-morph.json) |
| Load of the computer | 7–20, half of the time above 11 |

Millions of cycles per second above the page without motion, the median and the range of the rounds:

| | `wingbeat` | The cheapest of the others | Its `× wb` | `fps` of `wingbeat` | Memory of `wingbeat` |
|---|---:|---:|---:|---:|---:|
| Chrome, density 1 | 270 [210–442] | `pixi` 629 [611–677] | 2.26 [1.52–2.99] | 60 | 43 MB |
| Chrome, density 2 | 600 [502–653] | `pixi` 1,969 [1,943–2,052] | 3.39 [2.99–3.87] | 59.9 | 120 MB |
| Firefox, density 1 | 423 [283–670] | `css-svg` 872 [723–1,305] | 2.15 [1.30–3.09] | 59.4 | 95 MB |
| Firefox, density 2 | 842 [652–1,245] | `css-svg` 1,812 [1,740–2,085] | 2.19 [1.42–3.20] | 60 | 268 MB |

Wingbeat used the fewest cycles in all 4 tables, and it was first in all five rounds of each. It took the most memory of all in one of them (Firefox, density 2), and its page downloads 86 KB.

What the scene does not show: every outline has the same commands as the one it turns into, so all the contestants, Wingbeat among them, move the points one by one. How Wingbeat pairs outlines that do not match is not a part of the race, because the other libraries leave that to the author.

`results/2026-12-30.json` still has the visits of `morph` without Wingbeat. `npm run summary` reads both files, and a later visit takes the place of an earlier one with the same scene, contestant, browser, density and round.

## Reading the results

- **The author of Wingbeat ran the race.** He chose the scenes, wrote the pages of the other libraries from their documentation, and went on improving the engine between the trial runs and the race. Take it as a claim to check, and not as an independent test.
- **One fast Mac.** A weak laptop has fewer cores, less cache and another ratio between them. We have not measured there.
- **Other work ran on the same Mac during the night.** Above a load of about 4 our own rule is to trust the instructions and not the milliseconds, and the load was above 4 all the time. The rounds are interleaved and everybody runs next to everybody else, so it should not favour anyone, but it widens the ranges.
- **Wingbeat skips work that nobody would see.** It does not repaint a part that has moved by less than 0.1 px, and does not send a frame in which nothing visible has changed. The other libraries draw every frame. Fewer frames in a slow scene therefore do not have to mean stutter; the table says `skips frames without a visible change` when the painter counted 60 frames but some of them changed nothing.
- **Who does not keep up looks cheaper.** Fewer frames are less work, so the table writes `drops frames` and puts such a contestant at the end. Compare at most the cycles per frame there. In the race of 2026-12-30 Skottie dropped frames in 19 of its 28 tables. `css-svg` did in four, all in Firefox (11–12 frames in `large` and `parallax` at density 2), `lottie-canvas` and `rive` in three each, in Chrome at density 2, and `css`, `dotlottie` and `lottie-svg` in one each.
- **PixiJS runs its fallback renderer.** Its documentation calls the canvas renderer a last resort; the main one needs a graphics card and by design does not start here. The race says nothing about PixiJS in its usual conditions.
- **The start is the first frame of motion, not the first picture.** `wingbeat`, `css` and `css-svg` have a finished drawing in the HTML that shows up at once; the canvases are empty until the start.
- **Without a window.** The order of the contestants and the work of the CPU carry over to an ordinary window. How smooth it feels does not.
- **"Above the page without motion."** The still page is a plain SVG, so the memory of those who draw on a canvas contains the canvas itself. A small number below zero is noise.
- **The main thread** is given for the ordinary setting from the documentation. Skottie, PixiJS and Rive can be moved to a worker with your own code: they would disappear from the main thread, but not from the CPU.
- **Rotated ready-made bitmaps** are a touch softer than a drawing made again in every frame. That is `wingbeat` and `pixi`, and in Chrome also `css` and `css-svg`. In `crowd` in Chrome the share of pixels that differ from the model by more than 24 is 0.29% for `wingbeat` and 0.79% for `pixi` and `css` at density 1, and 0.38–0.39% for all three at density 2. For `lottie-canvas` it is 0.12% and 0.07%, for `rive` 0.06% and 0.03%.
- **The sizes of Rive and Skottie are the full builds.** Rive also has a slimmer one (`canvas-advanced-lite`), which is not here: it would download and start faster, and paint the same.
- **The measurement is shorter than the period of some scenes** (12 and 24 s), but everybody begins from zero and gets the same part of the motion.
- **The page of Wingbeat imports `motion.js` directly and announces its two main files.** With `wingbeat.js`, as in the main README, two small files more are downloaded (0.8 KB). The list of `modulepreload` from the [guide](../docs/guide.md) starts within a few milliseconds of what the race shows; the short example of the main README, which has no `modulepreload`, starts about 35 ms later (8 visits each, Chrome, `character`).
