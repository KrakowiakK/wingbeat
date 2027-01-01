# How Wingbeat works

What happens inside, what it costs, and how to change it. How to use the engine: [guide.md](guide.md).

- [From an SVG to the screen](#from-an-svg-to-the-screen)
- [Memory](#memory)
- [Quality levels](#quality-levels)
- [Fallbacks](#fallbacks)
- [Download size](#download-size)
- [Measuring your own page](#measuring-your-own-page)
- [Changing the engine](#changing-the-engine) and [an effect of your own](#an-effect-of-your-own)
- [Wingbeat UI inside](#wingbeat-ui-inside) and [an element of your own](#an-element-of-your-own)

## From an SVG to the screen

When a shape moves in an SVG, the browser draws the area it touches from scratch, every frame: every shape that lies there, with its gradients and filters. On a CPU that adds up quickly. The engine treats the SVG as a master copy:

1. **It divides the picture** into a still background and moving pieces, and draws each of them once, to a bitmap, at the final resolution. Filters and gradients are free after that.
2. **It paints only what has changed enough to be seen**, in tiles of 64×16 px, to an opaque canvas, with a kernel in WebAssembly SIMD.
3. **It sleeps when nothing changes:** in the pauses of `path`, `blink` and `frames`, during stops in keyframes, after a `cue`, beside a snowflake that has finished growing. A signal, a state, a number from `lead()`, the cursor and scrolling wake it up. A gaze needs almost 2 s to reach its target, so in a scene that otherwise stands still `data-glance` keeps the painter awake for 60–70% of the time instead of 5%: use it where something moves all the time anyway.
4. **It paints in workers**, four at most, so the scripts of the page do not stop it. It builds scenes on the main thread, before anybody reaches them, in portions of about 8 ms, so the page can answer in the meantime, also on an old computer. If you change a picture while it is being built, call `refresh(svg)`, as after any other change.
5. **It stands still when nobody sees the page** (a hidden tab, a page put away after a click on "back"). After the return the motion goes on from the same moment, and a pause stays a pause.

**A number from the page** goes to the painter in a message and shows in its next frame, also after a sleep, and one frame per tick is painted however many numbers come. Measured with `time: 0` from the frames that reach the screen, against an HTML element moved in the same `pointermove`: in Firefox level with it, in Chrome one frame behind, and two in a scene that takes a large part of the frame to paint. Chrome gives `pointermove` to the page when the painters have already begun that frame; on `pointerrawupdate` the light scenes are level with the element. Painting straight away, before the tick, was tried: in Chrome it helps only heavy scenes, and in Firefox the picture runs a frame ahead of the page around it.

**A number under a hand** (`time` below 0.05 s) has a target that moves. The events of a hand and the frames of a screen have beats of their own, and a target that stands between two events makes a small step and then a big one. So it goes on with the speed of the hand, to where the hand will be when the picture is seen. The speed is a mean in which older events count less, because events come in whole pixels and a little late. It reaches back some 17 ms, a little further than to the event before: a slow finger goes now 2 px and now 3, and a guess from the last step alone would make it 1 and 4. It is a guess, so it goes no further beyond the last event than to where the next one is due, 8 to 17 ms. Less would not do: where a phone gives one event for every picture, it comes now just before the picture and now just after it, and then one picture would stand and the next one jump. Without news the target goes back to the last event, in 25 to 43 ms. After a pause of more than 50 ms the speed is forgotten. In Chrome and Firefox the number stays as far behind the hand as 20 ms and in Safari as 15, about a frame at 60 Hz: aiming further makes the steps less even. A hand that stops dead is overtaken for a frame or two, at 1000 px/s by up to 8 px, or 15 when there are only 60 events a second.

**A number that goes softly** is a spring that does not swing (`spring` in `painter.js`), counted from a formula and not step by step: the same motion at 20 and at 144 frames, and after the computer has stalled it goes on from where it was. A new target on the way keeps the speed, so a number turned back may go on a little before it turns, but it never passes the furthest target there has been. That is why there are two rates when the new time is longer: the way is covered at the new one, and the speed is still lost at the old one. The same happens when the number has to stop sooner than it can at one rate: it loses its speed just fast enough to end on the target, so it never passes one that lies ahead of it either. When nobody sees the way (the clock stands still, the scene is stopped with `seek` or off screen, the tab is hidden), the number lands on its target. `lead()` lets through only what can be counted, and a frame counts only the numbers that lead something in the picture. The page keeps the newest numbers and the painter the way there: a scene built later starts from them, and one handed over to another painter goes on.

**In Safari the page beats the time.** The frames of a worker come there from a timer that knows nothing of the screen. A painter that is at work says so twice a second, and then the page sends it a message in every frame of its own (`conduct` in `motion.js`, `strike` in `painter.js`). The painter follows as long as these come evenly and its pictures leave 2 ms of the time between two of them free, 13 ms of 16.7 at most. With longer ones the next beat is already waiting, and Safari, which shows a picture only when the worker has nothing to do, would hardly show any. Whatever is painted between two beats is seen at the second one. So for a second after a signal or a number the picture is not painted at once, but so that it is ready 7 ms before the next beat: by then the hand has told where it went in the meantime. At rest there are no messages and no frames.

Two routes lead to the screen. When the first element of the picture covers the whole frame, the pixel painter (`pixels.js`) composes an opaque image by itself. Otherwise the pieces are pasted on an ordinary transparent canvas with the methods of the browser: the motions are the same, but the special effects need the pixel painter.

The engine does not need a graphics card, but it uses one when it is there. The pixel painter still computes everything on the CPU; in Chrome with a card it hands the finished image over as a WebGL texture, because the ordinary way (`putImageData`) is slow there on a large canvas. In Firefox with a card WebGL also pastes the pieces of some pictures without a background, see [Fallbacks](#fallbacks).

The SVG stays in the page, transparent, under the image. It keeps its place in the layout, receives clicks and focus, and screen readers read its text. Without JS, in print and after an error it is simply visible.

## Memory

A scene usually takes 9–21 bytes per pixel, and up to 30 when it has water, blending, large lines or, on an ordinary screen, many rotated parts. `data-draw` takes another 10 for each non-empty pixel of its element. A changing shape (`shape:`) takes 1–3 more for each pixel of the frame that holds all its outlines, 4 more still when it is not of one colour, and the largest one in a scene 4 on top of that. All finished scenes together may take 320 MB, more on a 5K screen, and 100 MB when the browser reports less than 8 GB of memory or, where it does not say, at most 4 processor cores. Above that, those furthest from the screen give their memory back and are built again on return. One scene may take 1 GB (`alloc` in `pixels.js`), more than a whole 8K screen needs: a larger one, usually a mistake in a number, gets an ordinary canvas and plain shapes instead of its effects. A worker that has had no picture for five seconds goes, because one with nothing to paint does not clean up its memory; the next picture gets another. A picture that has left the page is let go by itself: one observer of the whole document looks for those, and for moved ones, at most every 200 ms, and a change of the page costs 0.1 to 0.2 microseconds more with it. The canvas of a scene further than 0.6 of the window away also sleeps, as a thumbnail, but it falls asleep only after 2 s without scrolling, because doing it during a scroll would cost a frame.

## Quality levels

When the hardware cannot keep up for about 1.5 s, the engine goes one level down, and after a quiet while it tries to return, waiting longer each time. Full density returns only when nobody scrolls, because it rebuilds the scenes.

| Level | What changes |
|---|---|
| −1 | full quality, as many frames as the screen has |
| 0 | no graphics card: 60 frames and density 2 at most, the class `fx-slow` on `<html>`, `ground()` works |
| 1 | ordinary pixel density (skipped when the screen is not dense) |
| 2 | effects are computed every second frame, the rest still at 60 |
| 3, 4 | 30 and 20 frames |
| 5 | the image stands still, the class `fx-still`; `cue` motions are at their end, `scroll` is where the page is |

**On a screen faster than 60 Hz** a scene whose pictures take more than 2.5 ms is painted only some 60 times a second, to save the battery. What answers a person is over before that counts, so for a second after a signal or a number from `lead()` the limit is 60% of the time between two frames. Without a card, on level 0, 60 frames are the most, but for that second pictures lighter than 2.5 ms get every frame there too. All this was tried only with a simulated clock, not on a real screen of 120 Hz.

In full quality the image has the density of the screen, but 2.5 at most: as much as a dense laptop shows with the page enlarged to 125%. On even denser screens (phones) it stays at 2. A small picture, up to 50,000 page pixels (a square of 223: an icon, a button, a dial), goes up to 3 on them too, on level 0 as well: it lies among the sharp text of the page, and at 2 an icon that wakes up would change its look. The limit is an area, because the cost is one: such a picture at 3 has fewer pixels than half the window of a phone at 2. Whenever most of the pixels are denser than 2 and the painter cannot keep up, it first goes down to 2 without a change of level. On level 1 and below a small picture with `<text>` keeps 2, because digits at 1 are soft beside those of the page.

- The event `motion:slow` announces a change (`detail` = the level). To preview level 0, add `?fx=slow` to the address.
- A page that stutters while scrolling also goes to level 0, and in Firefox with a card so does one that has fewer than 40 frames 2.5 s after it was opened: painting takes almost no CPU time there, so a busy card shows only in the frames of the page.
- The second time it stays there until the end of the visit: `sessionStorage`, the key `motion-floor`. This is a technical entry; mention it in your cookie policy if you list such things.

An even 30 frames do not always mean weak hardware: battery saving, a remote desktop and a 24–34 Hz screen limit a page this way. The engine settles it in quiet: the painters stop for a moment (0.2 s, a few frames on weak hardware, up to half a second on a very busy computer) and the page measures the screen alone. When the intervals stay even and long, it is a limit: the level from before returns, and nothing is left in `motion-floor`. When they are short, it is an overload and nothing changes. Going down never waits for this answer, and the question comes back ever more rarely, every 2 minutes at most, so the end of a limit comes to light too. It asks for the first time only after going down, because in full mode heavy glass (`backdrop-filter`) can also give an even 30 frames: switch it off under `.fx-slow`.

## Fallbacks

- **Without a worker** (files from another domain, a CSP, an old browser) a scene is painted on the main thread: it looks the same, but stands still while the page computes, and on weak hardware also while it scrolls.
- **Without WebAssembly SIMD** an ordinary canvas without the effects remains.
- **Without JS**, a still SVG.
- **After an error in a kernel** the scene is built once more on a freshly compiled one, and its last frame stays on the screen in the meantime: Safari can miscompile a kernel that has been running for a while. After a second such error, or an error elsewhere in the painting, that scene is left as a plain SVG and the others go on.
- **In Firefox with a card** WebGL pastes the pieces of a scene without a background (`createGlue` in `painter.js`), because an ordinary canvas in a worker is painted by the CPU there. These stay on an ordinary canvas: a small scene (up to 60 thousand pixels, an icon for example: every WebGL costs a constant 0.4% of the CPU or so there, and with many icons it came out dearer than painting); one with a window (`clip-path`, `mask`, `opacity` of a group whose parts overlap), `wave`, `data-draw`, `shape:` or a `mix-blend-mode` other than `plus-lighter` and `screen`; and one whose bitmaps do not fit into the card's texture: with `privacy.resistFingerprinting` that is only 2048×2048 px, so the CPU still paints large scenes there.

## Download size

<!-- numbers:files -->
| File | Bytes | gzip −9 |
|---|---:|---:|
| `draw.js` | 5,667 | 2,618 |
| `effects.js` | 6,742 | 3,570 |
| `fields.js` | 12,122 | 5,174 |
| `fluid.js` | 5,827 | 2,739 |
| `globe.js` | 5,533 | 2,763 |
| `meter.js` | 1,781 | 922 |
| `morph.js` | 28,277 | 13,154 |
| `motion.css` | 888 | 398 |
| `motion.js` | 105,665 | 38,355 |
| `painter.js` | 33,699 | 13,582 |
| `pixels.js` | 43,863 | 18,164 |
| `relief.js` | 10,805 | 5,158 |
| `shape.js` | 5,669 | 2,719 |
| `snowflake.js` | 11,489 | 6,045 |
| `style.js` | 1,126 | 527 |
| `swarm.js` | 12,606 | 4,947 |
| `ui/copy-scene.js` | 5,577 | 2,569 |
| `ui/copy.js` | 5,674 | 2,673 |
| `ui/dial-move.js` | 3,741 | 1,706 |
| `ui/dial.js` | 8,688 | 3,891 |
| `ui/heart.js` | 3,359 | 1,718 |
| `ui/icon.js` | 3,882 | 1,752 |
| `ui/lens-box.js` | 8,339 | 3,710 |
| `ui/lens-paint.js` | 16,542 | 7,316 |
| `ui/lens.js` | 856 | 516 |
| `ui/pill.js` | 5,309 | 2,463 |
| `ui/play.js` | 2,488 | 1,187 |
| `ui/ui.css` | 20,233 | 4,750 |
| `ui/ui.js` | 6,695 | 2,877 |
| `ui/wave.js` | 6,889 | 3,033 |
| `water.js` | 6,951 | 3,307 |
| `wingbeat.js` | 247 | 208 |

Measured on `dist` by `npm run numbers`, each file compressed separately. `motion.css` holds the same styles as `style.js`, for a `<link>` in the page.
<!-- /numbers:files -->

`draw.js`, `shape.js` with `morph.js`, and the effects are loaded only when a picture on the page uses them, each file once per page; `meter.js` only after a call of `stats(svg)`. `ui/` holds the add-ons, the glass lens and Wingbeat UI: a page loads them itself. What each element of Wingbeat UI downloads: [ui.md](ui.md#what-a-page-downloads).

## Measuring your own page

- `console.table(await stats(svg))` tells what costs how much in one scene. Milliseconds depend on how busy the computer is, the tiles do not: compare a new scene with a finished one, measured at the same moment.
- Judge smoothness in a real window, scrolled by hand. A headless window, jumps with `scrollTo`, a small window at density 1 and a busy computer showed us "60 frames", or stutter, that a person did not see.
- To see the page as it looks without a graphics card, start Chrome with `--disable-gpu`. `?fx=slow` switches on only the lighter mode, not the slower compositing.

## Changing the engine

`motion.js` divides the SVG and runs the queue, `painter.js` takes care of the clock and the motions, `pixels.js` blends pixels. `extras` in `painter.js` chooses the additional files:

- `fields.js` prepares a grid and enlarges fields. `effects.js` (keyframes of `aurora`, `fog` and `mesh`), `swarm.js`, `fluid.js` and `snowflake.js` use it.
- `water.js`, `globe.js`, `relief.js`, `draw.js` (the `data-draw` attribute) and `morph.js` (`shape:` in `data-keys`) stand alone.

For the page itself there are two: `shape.js` reads the outlines for `morph.js` and prepares the paint, and `meter.js`, which the painter loads too, counts for `stats(svg)`.

Add a new file to `modules` in `motion.js` and to `families` in `painter.js` (or to `files` there, when it is not an effect), after the files it depends on. A worker has no import map, so the main thread resolves the addresses through `urlOf`, both in advance (`warm`) and when a scene is built. The files of a scene are downloaded in parallel. `wingbeat.js` names `painter.js` only so that it comes together with `motion.js`. It cannot do the same for `pixels.js`: a static import would download it also where no picture needs it, and the code of a module runs only after all its static imports have arrived. A page that wants it sooner uses [hints](guide.md#a-faster-first-frame). The painter calls `createEffects` in the order of the list and adds the blocks in the order of the picture.

### An effect of your own

`addEffect` registers an effect that lives in files of its own, next to the engine or anywhere else on the same server. `src/ui/lens.js` (for the page) and `src/ui/lens-paint.js` (for the painter) are the example to copy.

```js
import { addEffect } from '/wingbeat/wingbeat.js';

addEffect('ripple', {
    file: new URL('./ripple-paint.js', import.meta.url).href,
    knows: 'by size colors* mode*',
    read: el => ({ mode: el.dataset.mode || 'soft', spare: 10 }),
});
```

- **`file`** is the whole address of the painter's part. It goes through the import map of the page, and the painter imports it in the worker (or on the main thread, when there is no worker) only when a picture uses the effect. It may import nothing itself, because a worker has no import map.
- **`knows`**: its attributes, separated by spaces; with an asterisk any text, without it a number. Numbers and `data-colors` reach the painter by themselves.
- **`read(element, piece)`** gives whatever else should go there, as plain data. One name means something to the engine: `spare` says how far beyond its frame the effect paints or reads, because the canvas has to be that large. An error thrown here becomes a hint in the console.
- The painter's part exports `createEffects(the)`, which returns `{ ripple(piece, node, layer) { return [block]; } }`. A block has a `box`, `mark(time, step)` that marks the tiles to repaint, and `draw()` that paints them; `refresh()` may prepare something in between. `the` holds the memory, the kernels and the helpers from `pixels.js`.
- **To read the picture below**, set `ripple.reads = true` on the function. The effect then gets a layer of its own, and with it a copy of the image: `layer.under` is the finished image of everything beneath, and it never sees itself. What has changed there is in `layer.stirred`. `block.reads(from, to)` says which rows of the picture below it needs for rows `from` to `to`, because the rest may not be painted yet when only a part of the picture is on the screen. `fx: false` on a block means: in every frame, also on weak hardware.
- **A kernel** goes to `KERNEL` and `ROOM`. It has no fixed place in memory: `addon` in `kernel/build.sh` compiles it as position-independent code, and `pixels.js` gives it `ROOM` bytes for its constants and its stack. An effect without a kernel exports only `createEffects`.
- It may register when pictures are already there: those that use it are built again.
- **The name** may not belong to the engine (`float`, `globe`, `draw` and so on). The same name with the same `file` twice is one registration, so two scripts of a page may ask for the same add-on. With another file it is refused, with one line in the console, and the first one stays.
- **When it fails**, only the pictures that use it suffer. When its file does not come, such a picture stays a plain SVG. When it throws while the scene is being built, the picture goes to an ordinary canvas: the effect is its plain shape, and the rest moves. The other pictures keep their effects.

`kernel/build.sh` compiles `kernel.c` once. The linker picks the functions of each kernel, and `embed.py` checks where the stack ends and writes the result into the JS files. All the kernels of a scene see the same memory. The first 72 KiB hold the shared parameters of the image, the sine table, and the separate data and stacks of the kernels. JS allocates buffers from byte 73728 on: a new kernel takes its place there and moves that limit, `top` in `pixels.js` and `FREE` in `tests/kernel.test.mjs`. Only `pixels.js` sets the image and the clip (`target`, `clip`) and exposes the shared functions, among them `merge`, `both`, `settle` and `premultiply`.

Which point of one outline goes where in another one is settled in `morph.js` when a scene is built (`match`). The fill and the stroke of an element share the outcome, so they never part. Outlines with the same commands go point by point, unless one of them would lose most of its area on the way (`collapses`) and the points have a shorter way to go. In the others subpaths are paired by place, size and direction, both outlines of a pair are walked along at once in the cheapest way, as two recordings of one word are compared, and then both are cut at the ends of the curves of either one. So the way between them is linear in every number, and both ends stay exact. When both outlines have the same lines of symmetry, only a half, a quarter or an eighth of the way is looked for, and the rest is its mirror image.

A changing shape is an ordinary sprite, only its bitmap holds paint alone: `morph.js` multiplies it by the coverage of the present outline. Curves become straight pieces no further than 0.02 px away, every piece leaves in its rows the change of the covered area, and the running sum along a row is the coverage of its pixels, exactly. Only blocks of 8 pixels crossed by the outline hold anything, so the inside of a large shape costs a few instructions per row. Then only the blocks in which something changed are written, the kernel marks their tiles by itself, and the sprite gets new row segments. In Safari every scene compiles this kernel anew (`ALONE`): several scenes that ran it from one compiled module, rebuilt again and again, killed the page. A stroke is an outline too, with every bit of it wound the same way. Pixels where two edges cross are the only ones that may be further from the truth than a few levels of 255: `tests/shapes.mjs` counts coverage from the definition.

`npm run build` writes `dist`: `tools/slim.mjs` removes comments, unneeded spaces, and the line ends, semicolons and brackets that mean nothing, and keeps every name. It is deliberately not a minifier, and a test compares the programs before and after with a parser. Do not divide anything right after `}` or at the start of a line, and use ASCII letters in names: the script would not be certain what it sees, so it would refuse the file.

```bash
npm test                                                   # everything that runs in Node
npm run test:chrome                                        # also :firefox and :webkit
node tests/browser.test.mjs [chrome|chrome-gpu|firefox|webkit] [part of a test name]
node tests/run.mjs chrome ui/                              # the add-on, all its files; one: node tests/ui/dial.test.mjs chrome [part of a name]
node tests/painter.test.mjs [part of a test name] [seed] [rounds]   # the painter in Node, random scenes; '' = all tests
node tests/kernel.test.mjs [seed] [start of a name] [strict]        # the kernel alone; strict = without relaxed instructions, as in Safari
node tests/pace.test.mjs                                   # the rhythm on 24–240 Hz screens, changes of level, frame limits
node tests/cover.mjs [directory] [file]                    # coverage in Node and Chrome; '' = the list of gaps
kernel/build.sh                                            # after a change in kernel.c or in how functions are divided between files
```

`MOTION=directory` checks another copy of the engine (a full path, in all the tests), for example `dist`. `SHOTS=directory` saves the images that differ.

- **A new attribute:** an entry at the motion in `KNOWS` (`motion.js`), with an asterisk when it is not a number. **A new keyframe value:** one line in `REST` (`painter.js`).
- A kernel function respects `CL, CT, CR, CB` and gives the same image however the screen is cut. Pass vector constants through `hold()` before a loop.
- A scene is built on the main thread, with breaks for the page. The cutting of the picture (`dissect`) can stop before every element, and it does when 8 ms have passed; still elements are copied whole, with everything inside them. In a break the page may show a frame, or change, hide or remove the picture, so leave nothing temporary in its elements at a `yield`, and after waiting for anything call `check()`: it breaks the build off when the scene is gone or the page has changed it. Once the old painter has given the scene away (`drop`), only `alive()` may be called: from there the build has to go to the end. Never wait for a download inside a build: `need()` breaks it off, and `fetch()` brings the scene back to the queue when the files are here.
- Do not mix 32-bit numbers in a vector freely (`shuffle` 1,2,0,3): V8 makes 8 cycles out of it. The compiler does not vectorise by itself.
- On ARM V8 calls a C function for `i64.ctz`: count zeros from the top (`clz`). It knows a zip only with two different vectors.
- The browser that knows them gets the "relaxed" instructions (`kernel` in `pixels.js`). Arguments have to stay in range, then the image is the same to the bit.
- Measure CPU instructions in real frames, the old and the new version in turns. Milliseconds on a busy computer jump by 20%.
- Tried and rejected: a map of covered tiles under every changing shape (it pays only above an effect), copying short rows of pixels by hand and leaving out the background under the lowest opaque sprite (330 B, and no gain above the noise in thirteen scenes in Chrome, Firefox and WebKit), `swizzle` for small rotations, a loop without branches for every sprite, a canvas cut into strips, smoothing of timestamps.

## Wingbeat UI inside

How to use it: [ui.md](ui.md). `src/ui/ui.js` is the frame: it finds the boxes with `data-ui` and looks after them. Every element is a file of its own that knows nothing about the others. The add-on uses only the public functions of `wingbeat.js`, and the engine does not know that there is an add-on; `tests/package.test.mjs` checks both.

- **Finding.** First every `[data-ui]` on the page, then a `MutationObserver` on the whole document. A box that has left the page is released, a box moved within it keeps its element, and a box is made again when one of the nodes its element holds has gone (ours, the native control, the picture of a lens) or when a control has come into it. Of the attributes only `data-ui` and the class `is-ui` are watched; the others are what `update()` and `mount()` are for. Nothing inside `.wing-own` is taken for an element. A script that undoes this every time gets its box back.
- **One owner.** The first copy of `ui.js` leaves its functions on the document under `Symbol.for('wingbeat ui')`; every other copy only hands on to it.
- **One file per element,** listed in `FILES` as whole `import()` addresses, so that bundlers and import maps see them. Each is asked for once: Safari gives the second of two `import()` of one file before that file has run. After a failure it is asked for again, by the next box that needs it, when five seconds have passed.
- **Near the screen.** One `IntersectionObserver` with a margin of half a window calls `near(true)` and `near(false)`. An element that needs the engine asks for it there and not sooner.
- **Colours.** `look(box)` is one text with everything that decides about them: the media queries, `color-scheme` and the `--ui-*` colours of the box. When an attribute of `<html>` or `<body>` or one of the media queries changes, the texts are compared before the next frame, and only the boxes that really look different get `colours()`. A scene holds bitmaps, so it has to be made again; what is drawn by CSS needs nothing.
- **Mistakes.** An error in an element, also in a promise it gives, is one warning for its box. What it has put into the box until then is taken out again, and the native control works on without the picture. A box that could not be made is tried again when something is put into it: perhaps its control comes later.
- **Announcements.** `say(text)` writes into one `role="status"` for the page. The region lies in the modal dialog that was opened last, because everything outside that is silent. It has to be empty for a quarter of a second before a text comes, or a screen reader may miss it. New words of a box replace its older ones that nobody has heard yet; words of different boxes come one after another, 0.6 s apart. After 4 s the text goes, so that the same one can be said again.

**When a scene is awake.** The dial and the lens build theirs when the box comes near the screen, and keep it. The small icons, `copy` and `heart`, share `icon.js`: at rest they are plain SVGs, because fifty of them on a page would be fifty canvases.

- An icon wakes when the pointer has rested on it for 0.1 s, and at once when it is pressed or focused. The scene is built out of sight, gets the state the control has at that moment, and then the plain SVG and the scene change places in one frame. Six seconds after its last use it is taken down.
- **At most four are awake,** those being built too. A new one takes the place of the one idle for longest before its own work begins. Idle means: not in the middle of a state, neither the pointer nor the focus on it, not pressed in the last second and a half, and 0.6 s after the end of a state, for the way back. The heart is in the middle of a state for 0.9 s from every click and every change, so nobody takes its scene in the middle of a beat. When none is idle, the new one stays a plain SVG and moves with CSS.
- **A scene is handed over.** One that nobody needs at the moment goes, with its canvas, to the next icon that has the same picture, the same colours and the same size. A mouse going slowly down a list builds one scene and not one for every button, and that matters: a scene that was built leaves about 2 MB behind until the browser cleans up. It is why the plain SVG has to say the whole state: two that are the same stand for scenes that show the same.

### An element of your own

The file exports one function. It gets the box and gives back an object:

```js
// src/ui/level.js, for <div data-ui="level"><meter max="100" value="40" aria-label="Battery">40%</meter></div>
export default (box, options, { signal, engine }) => {
    const meter = box.querySelector('meter');
    if (!meter) throw new Error('data-ui="level" needs a <meter>');
    box.insertAdjacentHTML('beforeend', '<div class="wing-own" aria-hidden="true"></div>');
    const own = box.lastElementChild;
    let [core, svg] = [];
    const show = (time) => { core?.lead(svg, { level: (meter.value - meter.min) / (meter.max - meter.min) }, { time }); };
    const watch = new MutationObserver(() => { show(.4); }); // a <meter> writes its value into the attribute
    watch.observe(meter, { attributes: true });
    return {
        update() { show(.4); },
        release() { watch.disconnect(); },
        async near(on) {
            if (!on || svg) return;
            core = await engine();
            if (signal.aborted || svg) return; // the box has left the page in the meantime, or was asked twice
            own.innerHTML = `<svg data-motion viewBox="0 0 100 10"><rect width="100" height="10" fill="var(--ui-line)"/>
                <path data-move="keys" data-lead="level" data-keys="0 x:-100; 100" d="M0 0H100V10H0z" fill="var(--ui-accent)"/></svg>`;
            svg = own.firstElementChild;
            show(0); // before scan(), so that the first frame already has it
            core.scan();
        },
        colours() { core?.refresh(svg); },
    };
};
```

```css
/* src/ui/level.css: the <meter> shows until the scene does, and on paper. It has the proportions of the viewBox. */
[data-ui="level"] { inline-size: 200px }
[data-ui="level"] > meter { display: block; inline-size: 100%; block-size: 20px }
[data-ui="level"] > .wing-own { position: absolute; inset: 0 }
[data-ui="level"] > .wing-own > svg { inline-size: 100%; block-size: 100% }
[data-ui="level"] > .wing-own > svg:not(.is-motion) { opacity: 0 }
@media screen { [data-ui="level"]:has(.is-motion) > meter { opacity: 0 } }
@media print { [data-ui="level"] > .wing-own { display: none } }
```

| It gets | |
|---|---|
| `box` | the author's element; the native control is the box itself or lies in it |
| `options` | what the page gave to `mount()`; `{}` when the box was found by itself |
| `signal` | an `AbortSignal` for `addEventListener` and for everything that waits: it ends with the element |
| `find(selector)` | what a selector in an attribute leads to: first where the box lies, then in the whole page; `null` when there is nothing |
| `numbers(name, example, fits)` | the numbers in `data-name`, parted by anything; `undefined`, with a warning, when there are fewer than in the example or one does not fit |
| `warn(why)` | one warning in the console for this box, however often it is called. Errors in the methods below come to it by themselves; the listeners of the element have to call it |
| `say(text)` | one announcement for screen readers |
| `engine()` | a promise of the engine, downloaded once for the page |
| `once(name, load)` | the same for a file of your own |
| `calm()` | whether nothing may move now: reduced motion, the stop button of the page, a computer that cannot keep up |
| `look(box)` | the text about its colours, see above |

| It gives | When it is called |
|---|---|
| `update()` | the page has changed something that the browser does not announce, or a form was reset: show what is true now. Not at the start |
| `release()` | the box has left the page, or is about to be made again: stop the timers and the observers |
| `near(on)` | the box has come near the screen, or has gone far away |
| `colours()` | its `--ui-*` colours are different now |
| `calm(on)` | the answer of `calm()` has changed. Scenes stop by themselves, so only a motion in CSS or in a script needs it |

The first two are needed, the others are there for those who need them. A few rules:

- **The native control stays** and keeps its value, name, focus and events. The author's nodes are never moved, wrapped or emptied, because a framework may be holding them. Everything of yours goes into one node at the end of the box, with the class `wing-own` and `aria-hidden="true"`. Add it at once and not later: that is how the frame notices when a patch has thrown it out. It also removes the node.
- **The right state comes from HTML and CSS.** The scene only shows how it gets there. Try it without the engine, with reduced motion, in forced colours, in print and from right to left.
- **After every `await`** ask `signal.aborted`.
- **An `<input type="range">` without `min` and `max`** gives `''` for them, not 0 and 100.
- **An icon** that moves only when somebody uses it takes `icon()` from `icon.js` instead of a scene of its own; how, is written at the top of that file. The smallest elements to copy are `play.js`, without the engine, and `heart.js`, with it.

Where a new element has to be named, besides its `.js` and `.css` in `src/ui`:

- a line in `FILES` in `src/ui/ui.js`; its events, if it has any, in `src/ui/ui.d.ts`,
- `examples/ui/<name>.html` and a line in `examples/ui/index.html`,
- `tests/ui/<name>.test.mjs`; `tests/ui/kit.mjs` gives a browser, a hand and a film as a contact sheet,
- the names of the elements and a size limit for every file (`ADDON`) in `tests/package.test.mjs`,
- a section in `docs/ui.md`, and a line with what it downloads in `elements` in `tools/numbers.mjs`.
