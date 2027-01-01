# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). Before 1.0 a minor version may change attributes and functions.

## [Unreleased]

## [0.4.0] - 2027-01-01

### Added

- Wingbeat UI, an add-on with seven controls for a page: a Copy button, a dial, a lens over a photo, a heart, a row of links, tabs or radio buttons with a marker that travels, a play button and a slider in the shape of a sound. You write an ordinary `<button>`, `<input>` or `<nav>` and add `data-ui`. The control keeps its value, name, focus, keys and events, and without JavaScript the browser's own shows (only the Copy button hides). The elements follow light and dark, take their colours from `--ui-*`, and know reduced motion, forced colours and pages from right to left. A page without the add-on downloads nothing more. Everything about it: `docs/ui.md`, the live pages: `examples/ui/`.
- New names in `package.json`: `wingbeat/ui` (with types), `wingbeat/ui.css` and `wingbeat/ui/lens.js`.
- `data-move="lens"`: a round, pill-shaped or rounded piece of clear or frosted glass that bends the picture under it, also what moves there. Any motion can carry it, also one led by a number, so by the cursor or a finger. It comes in a file of its own, `ui/lens.js`. An example: `examples/lens.html`.
- `addEffect()`: a special effect in a file of its own, with its own kernel, also registered after the engine has started.
- `data-lead="name"` and `lead(svg, { name: .4 })`: a number set by a script leads a motion instead of time, stopped at its ends or going round with `loop`. It goes softly, keeps its speed when the number changes on the way, and never passes a target that lies ahead of it. Under a finger (`time` below 0.05 s) it goes on with the speed of the hand, to where the hand will be when the picture is seen. For sliders, gauges, counters and progress.

### Changed

- Small pictures (up to 50,000 page pixels, a square of 223) are as sharp as the screen up to density 3, so on a phone an icon no longer gets softer at the moment it starts to move. On weak hardware a small picture with text stays at density 2 when the others go down to 1.
- A scene takes the place of the plain SVG about 30 ms sooner (a small icon, from `scan()`: 33 ms instead of 66), because the painter itself says when its first picture is on the screen.
- `seek` goes straight to the painter. It no longer takes four frames of the page and a measurement of the layout with every call.
- An effect behind a `clip-path` or a mask looks as it does without the window. Until now `water`, `fog`, `aurora` and `mesh` were laid out on the part inside the window alone, so there the pattern changes. The canvas is as large as the whole effect now, also behind a small window.
- The engine is 2.2 kB larger to download (gzip). What only `stats(svg)` needs comes in a file of its own, `meter.js`.

### Fixed

- `data-move="constructor"`, `"toString"` and the like stopped the whole engine. Now they are unknown motions like any other: one warning, and the picture goes on. A signal may have such a name too: until now its motion was at the end before the signal came.
- Text on a page that asks for thinner letters (`-webkit-font-smoothing: antialiased`) no longer becomes bolder in a scene.
- A picture taken off the page (`remove()`) is let go by itself, also a hidden one. Until now the engine held it until the next `scan()`. When the same element comes back, its scene starts again, also without a call, and a picture stopped with `seek` stands where it stood.
- A picture moved to another place on the page takes its layers along. When a page writes its content again and keeps only the SVG, the layers come back. Before that an empty place could stay.
- A picture stopped with `seek(svg)` stands at the same moment also after its worker has failed.
- `seek()` with `NaN` or `Infinity` stopped the clock of a picture for good. Now it changes nothing and says so in the console. A text such as `'4.2'`, from an input, counts as the number.
- Extreme numbers in `data-delay`, `data-every`, `data-each`, `data-gust` and `data-still` no longer stop a picture or keep it from sleeping.
- A `refresh()` just after the start could show the new background with the old picture on it for a moment, and one of an SVG with an `opacity` or a `transition` of its own hid the moving parts until the picture was ready.
- When a second worker could not load its files, for example while a phone changed its network, the page lost all of them until it was loaded again. Now they are tried again after 5 seconds, then after 10, 20 and so on. A browser that gives one worker and refuses the second goes on with the first.
- In Firefox with a graphics card a picture that had to wait for the card was sometimes painted only when something else moved.
- `stats()` said 0 MB for ordinary canvases (pictures without an opaque background). It counts them now, and the smallest ones too.
- On a slow computer an empty place could show for a moment where a scene without a background took over from its SVG.
- A `mask` limits the canvas as a `clip-path` does. Before that a long reel behind a small soft window took a canvas as long as the reel.
- A `clip-path` whose shapes get their size from a CSS rule (`clipPath > rect`) cut off too much.
- The tip of a sharp corner of a thick stroke was cut off in motion.
- In Safari a marker inside a mask was missing.
- On a page written from right to left (`dir="rtl"`) moving text disappeared from the picture or landed in a wrong place.
- `data-draw`: a pen wider than its guide, for example one that colours a shape in, drew too early, because the pixels past the end of the guide counted as if they were further along it. The strokes now keep the time of the pen.
- `data-draw="#id"`, `data-along` and `data-around` with a guide that lies in another `<svg>` of the page: the size at which that one is shown no longer matters. A guide in a hidden `<svg width="0" height="0">` put everything in one point.
- After a rest the first picture already shows the motion. Until now it could go back a little first, and in Chrome it often showed nothing new, so everything began a frame late.
- A signal called back on its way (`back: true`), or called again while it goes back, turned round in one frame. Now it first loses its speed, and the turn takes 0.06 s.
- Safari: a few times a second a picture was never shown and the next one went twice as far, because the frames of a worker come there from a timer. Now the page beats the time, and every frame of the screen gets a new picture. Only pictures that take nearly a whole frame to paint are left to the timer.
- On a screen of 120 Hz a motion that answers a person (a signal, `lead()`) is painted in every frame, also when one picture takes more than 2.5 ms. Only motion that goes on for ever still saves the battery.
- Memory: a scene without an opaque background no longer keeps a second copy of its pieces and the empty room between them (20 dials on a dense screen: 61 MB of bitmaps instead of 112), the bitmap of the moving parts is only as wide as they are, `data-draw` puts its tables away once they are used, and a worker that has had no picture for five seconds goes.

### Known

- Chrome, a page with many scenes: after about five such pages opened one after another in the same tab, the browser can refuse the memory for the next scenes, and it says so in the console. Those pictures stay whole and stand still until the page is loaded again. 0.3.0 does the same. Most likely the pages kept for the Back button still hold their memory; loading one page again and again never showed it.

## [0.3.0] - 2026-12-31

### Added

- `data-move="snowflake"`: a snow crystal that freezes out of vapour cell by cell, in four kinds (`data-kind`), with exact symmetry and a soft glow. It grows once, stays, and then its scene sleeps. An example: `examples/snowflake.html`.
- `shape:#id` in `data-keys`: one shape turns into another, in a loop, on a signal, led by scrolling or during a flight. Outlines with the same commands go point by point as long as they do not collapse on the way, and the engine pairs the others by itself. Examples: `examples/shapes.html`.
- `bench/`: Wingbeat starts in the scene `morph`, measured apart from the other scenes with 0.3.0.

### Changed

- On an ordinary canvas an invisible element with `data-draw` no longer changes its bitmap.
- The engine is 1 kB larger to download (gzip). The two new features come in files of their own, only with pictures that use them.

### Fixed

- `data-behind`: when an orbit from outside passed behind something in the middle of a group with `opacity`, a mask or a soft clip, the things in that group showed through one another, in the pixel painter only in the strips of the picture around the orbiting element. The group now looks as in the plain SVG all the time.
- `style="display:none"` on what lies directly in a `particles` or `burst` group works as on the group itself. Until now nothing was drawn, and the console did not say why.
- `data-draw` and `path`: an arc of an enormous circle (a radius of 100 million, almost a straight line) was left out.

## [0.2.0] - 2026-12-31

### Added

- `data-href` on an `<image>`: the photo waits for the engine instead of competing with what the first screen needs, because `loading="lazy"` does not work inside an SVG. The nearest scenes ask for theirs first. Without JS such a photo does not show.
- The guide says how to announce the largest photo of the first screen with `preload`.
- `bench/`: the race against other libraries, with its scripts and every visit. The race measured 0.1.0.

### Changed

- A scene is built in portions of about 8 ms, with breaks for the page between them, so a slow computer can answer a tap or show a frame while scenes are being built. The picture may be changed, resized or hidden in the meantime: the engine then starts its scene again. A change is reported with `refresh(svg)`, as always.
- While cutting a picture the engine remembers the transform and the frame of every element instead of asking the browser again, and it copies a group that holds many moving pieces once.
- The start of the engine no longer makes the browser lay out all the distant sections with `content-visibility: auto` at once.
- The engine does not download the photos and typefaces of a picture hidden with `display: none` until it shows. A photo with an ordinary `href` is still downloaded by the browser itself; with `data-href` it is not.
- The engine is 1.4 kB larger to download (gzip).

### Fixed

- Letters no longer come out bolder than on the page where Chrome smooths text in colour (LCD), as on many Linux systems: a 16 px text had about a third too much ink. What moves is now smoothed in grey, as the browser itself does with moving layers, also on a plate of its own. Windows with ClearType probably had the same fault, but nobody has checked it there.
- A translucent picture that got its `ground()` only after it had started was too bright for a few frames, because the new image showed through the old one.
- A slow photo in another SVG of the page that a picture refers to (in a pattern or a mask) held up all the scenes after it.
- A picture hidden, changed, reported with `refresh(svg)` and shown again in one go kept its old look; so did one changed while a transform squeezed it to nothing, like a card being turned over.
- When the page took a photo that had not come yet out of a picture, the scene went on waiting for it.
- When a picture with a motion of your own was replaced and reported with `refresh(svg)` while it was being built, a warning about the old one was left in the console.

## [0.1.0] - 2026-12-30

The first public version.

- Motions in attributes: `float`, `sway`, `spin`, `pulse`, `glow`, `blink`, `orbit`, `path`, `follow`, `keys`, `cue`, `scroll`, `burst`, `particles`, `wave`, `frames`.
- Special effects on the CPU: `mesh`, `aurora`, `fog`, `water`, `globe`, `swarm`, `fluid`, `relief`.
- `data-draw`, `data-each`, states, entrances, a frame for narrow screens, reduced motion.
- `play`, `pause`, `seek`, `refresh`, `scan`, `addMove`, `ground`, `poster`, `unveil`, `stats`.
- A pixel painter in a worker with a WebAssembly SIMD kernel, with fallbacks down to the plain SVG.

[Unreleased]: https://github.com/KrakowiakK/wingbeat/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/KrakowiakK/wingbeat/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/KrakowiakK/wingbeat/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/KrakowiakK/wingbeat/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/KrakowiakK/wingbeat/releases/tag/v0.1.0
