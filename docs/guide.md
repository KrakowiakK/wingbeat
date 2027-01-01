# Wingbeat guide

You draw a plain SVG and add attributes. The engine turns the picture into bitmaps and paints them in a worker, so the motion stays smooth without a graphics card and while the page scrolls.

- [Setting up](#setting-up)
- [First animation](#first-animation)
- [Motions](#motions): [keyframes](#keyframes-data-keys), [one after another](#one-after-another-data-each), [drawing itself](#drawing-itself-data-draw), [led by a number](#led-by-a-number-data-lead), [turning into another shape](#turning-into-another-shape-shape), [a glass lens](#a-glass-lens)
- [Signals, entrances, states](#signals-entrances-states) and the [JavaScript API](#javascript-api)
- [Text and photos](#text-and-photos)
- [Windows, light and shade](#windows-light-and-shade)
- [Special effects](#special-effects)
- [A frame for phones and a pose for standing still](#a-frame-for-phones-and-a-pose-for-standing-still)
- [What shows before the start](#what-shows-before-the-start) and [a faster first frame](#a-faster-first-frame)
- [Recipes](#recipes)
- [What not to combine](#what-not-to-combine)
- [When something does not move: the console](#when-something-does-not-move-the-console)
- [Content-Security-Policy](#content-security-policy)
- [Using with bundlers and frameworks](#using-with-bundlers-and-frameworks)
- [Pages without a graphics card](#pages-without-a-graphics-card)
- [Limitations](#limitations)

**Ready-made controls** (a Copy button, a dial, a lens over a photo, a heart and three more) are an add-on: [ui.md](ui.md). How the engine works inside, memory, quality levels and measuring: [internals.md](internals.md).

Costs given here in milliseconds and per cent were measured on one fast computer (Apple M4 Max). Take them as proportions: a weaker one needs more time.

## Setting up

Copy the `dist` folder to your site, for example as `/wingbeat/`, and add two lines to `<head>`:

```html
<link rel="stylesheet" href="/wingbeat/motion.css">
<script type="module" src="/wingbeat/wingbeat.js"></script>
```

There is no build step and nothing to configure. The engine finds every `<svg data-motion>` on the page by itself.

- **The stylesheet link is optional.** `wingbeat.js` brings the same styles with it. The link matters for pictures with an entrance (`data-cue="view"`): it hides them before the script arrives, so the finished picture does not flash first.
- **Keep the files together and on your own domain.** `motion.js` starts `painter.js` as a worker and loads the effects only when a picture uses them. A browser does not start a worker from another domain, so from a CDN everything is painted on the main thread.
- **The files need the right types**: `text/javascript` and `text/css`. Opening a page straight from disk (`file://`) does not work, because browsers do not load modules from there. Any static server will do.

## First animation

```html
<svg data-motion viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">
    <rect width="400" height="300" fill="#0c1530"/>
    <circle id="moon" cx="200" cy="110" r="46" fill="#f3d9ae"/>
    <circle data-move="orbit" data-rx="110" data-ry="24" data-every="9" data-behind="#moon" cx="200" cy="110" r="9" fill="#9fd0ff"/>
    <g data-move="float" data-by="9"><path data-move="sway" data-origin="200 215" d="M150 200h100l-18 26h-64zM196 201v-66l44 60z" fill="#d9634c"/></g>
    <rect data-move="water" y="220" width="400" height="80" fill="#0a1a30"/>
</svg>
```

`data-motion` goes on the SVG, `data-move` on whatever moves. Two motions at once: one group inside another.

**The most important rule: the first element is an opaque background over the whole frame** (over `data-narrow` too). Then the fast pixel painter does the work and the special effects run. Without a background the picture goes to an ordinary transparent canvas: the motions are the same, but the effects stand still, and the console says so. When the box has different proportions than the `viewBox`, add `preserveAspectRatio="xMidYMid slice"`. Give the picture its size in CSS.

`<svg data-motion="canvas">` chooses the transparent canvas from the start, for icons for example. It works also over a background, but the effects stand still then, and the console does not mention it. When every picture on the page has it, the browser does not download the pixel painter ([how much that saves](../README.md#size)). A picture that merely has no background still downloads it.

## Motions

| `data-move` | What it does | Attributes | By default |
|---|---|---|---|
| `float` | up and down | `data-by` (units of the picture) | 14, every 6 s |
| `sway` | swings around a point | `data-by` (degrees) | 4, every 6 s |
| `spin` | rotates | `data-by`, `-360` = the other way | 360, every 20 s |
| `pulse` | grows and shrinks | `data-by`, .12 = by 12% | .12, every 2.6 s |
| `glow` | dims | `data-by`, .65 = down to 35% | .65, every 3 s |
| `blink` | an eye blinks: always 230 ms, every `data-every` on average but at uneven intervals, and sometimes twice in a row. Put both eyes in one group, or give them the same `data-every` and `data-delay`; a different delay means different moments, so several characters do not blink together | `data-by` (how far it closes) | .9, every 5.4 s |
| `orbit` | circles; draw it in the centre of the orbit | `data-rx`, `data-ry`; `data-behind="#id"` = hides behind that element; `data-fade=".35"` = dims by 35% at the back; `data-angle="90"` = already drawn on the orbit, at this angle (0 = right, 90 = front) | 80, 24, no hiding, every 9 s |
| `path` | the `data-origin` point travels along a path, by default the centre of the element; draw it at the start of the path, because that is where it shows without the engine | `data-along="#id"`; `data-turn` = nose in the direction of flight; `data-rest=".8"` = a pause for 80% of the time; `data-keys` = your own timetable | no turning and no pause, every 14 s |
| `follow` | looks at the cursor | `data-by`, `data-turn` (degrees of tilt); `data-look="window"` on the SVG = the gaze takes in the whole window; `data-glance=".cta, .panel"` on the SVG = when the cursor rests or there is none (a phone), it glances at one of these things every few seconds | 8, 0 |
| `keys` | your own keyframes in a loop | `data-keys`, `data-draw` | every 6 s |
| `cue` | your own keyframes once, on a signal | `data-cue="name"`, `data-keys`, `data-draw` | .6 s |
| `scroll` | your own keyframes, led by the scrolling of the page | `data-keys`, `data-draw` | |
| `burst` | a single burst; the element is the pattern of a spark | `data-cue`, `data-count`, `data-from` and `data-by` (from where and how far) | 16, 0, 160, 1 s |
| `particles` | sparks, snow, leaves; the element is the pattern of a particle | `data-count` (up to 200), `data-by` (distance), `data-spread` (width), `data-angle` (0 = up, 180 = down), `data-turn` (degrees of rotation per flight), `data-fall` (0–1, speeds up), `data-sway` (wobble) | 16, 160, 240, 0, 0, 0, a slight drift, every 6 s |
| `wave` | waves: a flag, grass, the sea | `data-by`, `data-waves` (how many waves), `data-pin` = the edge that is held: `left` and `right` wave vertically, like a flag, `top` and `bottom` sideways, like a curtain or grass; with `none` the direction comes from `data-axis`, `x` or `y`; `data-shade` (shadow on the folds when it waves vertically; give liquids 0) | 8, 1, `left`, `x`, .27, every 5 s |
| `frames` | the children of a group show one after another, as in a cartoon | | the whole cycle 1 s |

**Common attributes.** Every attribute of a motion needs a value; only `data-draw`, and `data-turn` in `path`, may stand without one.

- `data-every` = seconds per period.
- `data-origin="x y"` = the point of rotation and scaling, by default the centre.
- `data-delay` means two things: `cue` and `burst` **wait** this many seconds after the signal, while a continuous motion **runs ahead** of the others by this much (a negative one is late).
- `data-density=".5"` = a smaller bitmap for a soft element, on the element itself or on a moving group above it. Memory goes down, the number of painted tiles sometimes goes up, so compare [`stats(svg)`](#when-something-does-not-move-the-console). `particles`, `burst`, `wave` and whatever lies in them always have the normal one.
- Name your own data for scripts with a hyphen in the middle, for example `data-chart-id`: the engine does not check those.

**Particles.** The distance, width and direction in `particles` and `burst` are counted in the coordinates of the whole picture: a scaled or rotated group changes the pattern of the particle, not how far and which way they fly. A negative `data-by` in `burst` gathers the sparks to the centre: `data-from="130" data-by="-120"`.

**Sharpness of what rotates.** On an ordinary screen, whatever rotates or grows gets a second bitmap, twice as dense, because otherwise it looks soft. The whole motion is painted from it; rest and plain shifts are painted from the first one. These do not get it: `particles`, `burst`, `wave`, `data-draw`, `shape:`, motions of your own from `addMove`, elements larger than 250,000 pixels (500×500), and those with their own `data-density` (so `data-density="1"` switches the extra bitmap and its memory off). All second bitmaps of a scene may take up 16 MB together; above that the largest elements go without. Soft glows gain nothing from it, so in a scene with a full background they do not get it. On a transparent canvas they do and only take up space, so give them `data-density="1"` there.

**A gust.** `<svg data-motion data-gust="14">`: every 14 s all `sway` and `wave` motions swing up to 2.6 times harder. It starts on the left in the first fifth of the period, reaches the right at most 2 s later and lasts up to 5 s. Whatever should break loose then gets `keys` with the same `data-every`.

**Something on a wave.** An element with its own `data-move` inside a `wave` does not bend, it rides the wave and tilts with it. `float` with `data-by="2"` is enough. Keyframes that change only `alpha` keep waving with the rest.

### Keyframes: `data-keys`

`"0 alpha:0; 40 y:-20 s:1.2 ease-out; 100"`: a percentage of the time, values, and the curve of the stretch that starts here. **A value you leave out is as drawn in the picture, not as in the previous keyframe**: repeat what should stay. Put values with separate rhythms on a group inside a group, for example `x` outside and `y` inside.

- **Values:** `x`, `y`, `turn` (degrees), `s`, `sx`, `sy` (scale), `alpha`, `draw` and `wipe` ([below](#drawing-itself-data-draw)), `shape:#id` ([below](#turning-into-another-shape-shape)), `at` (only in `path`: the place on the path in per cent), `time:1.5` (in `cue`: the group gains a second and a half of motion, so it speeds up for a moment).
- **Curves:** `ease` (the default; with [`data-lead`](#led-by-a-number-data-lead) it is `linear`), `linear`, `ease-in`, `ease-out`, `back` (overshoots the target and returns), `bounce`, `step` (stands still until the next keyframe).
- **A different curve for one value**, after a slash. A thrown ball: `"0 y:0/ease-out x:0/linear; 50 y:-150/ease-in x:100/linear; 100 x:200"`.
- **The timetable of a flight:** `data-move="path" data-keys="0 at:0; 40 at:50; 60 at:50; 100 at:100"` stops halfway. Such a flight does not fade at its ends by itself.

### One after another: `data-each`

`data-each=".08"` gives the same motion to every child separately, to each next one 0.08 s later (the opposite of a positive `data-delay` in a continuous motion). On `<text>` it splits the text into letters. You can add `random` (a random order, always the same one) and `words` (words instead of letters). It works with everything except `scroll`, `follow`, `frames` and the effects. Build entrances with `cue`: `keys` runs in a loop, so at the start the later children would show the end of the previous period.

### Led by a number: `data-lead`

`data-lead="volume"` puts a number from your script in place of time: 0 is the beginning of the motion and 1 its end. For sliders, gauges, counters and progress. Any motions may share a number, and a picture may have many of them.

```html
<svg data-motion viewBox="0 0 400 120" aria-hidden="true">
  <rect width="400" height="120" fill="#0c1530"/>
  <path d="M40 60H360" stroke="#4bf" stroke-width="12" stroke-linecap="round" data-move="keys" data-lead="volume" data-draw/>
  <circle cx="40" cy="60" r="18" fill="#fff" data-move="keys" data-lead="volume" data-keys="0; 100 x:320"/>
</svg>
<input type="range" max="1" step="any" value=".3" aria-label="Volume">
<script type="module">
  import { lead } from '/wingbeat/wingbeat.js';
  const [svg, input] = document.querySelectorAll('svg, input');
  lead(svg, { volume: input.value });
  input.addEventListener('input', () => lead(svg, { volume: input.value }, { time: .03 })); // under a finger
</script>
```

- **It works with** `float`, `sway`, `spin`, `pulse`, `glow`, `orbit`, `path`, `keys`, `particles`, `wave`, `frames` and motions of your own, which get the number instead of the seconds. `data-every` then means nothing, and `data-delay` and `data-each` count in the number: with `data-each=".1"` every next child starts 0.1 later, so the fifth one is at its end at 1.4.
- **It stops at 0 and 1**, whatever number you give. With `loop` it goes round instead, the same for every motion: 1, 2 and −1 look like 0, and −.25 like .75. (`wave` and `particles` are not where they started after one round, so with `loop` they jump there.) A strip with ten digits and the first one again under them turns from 9 to 0 and on with `data-lead="units loop" data-keys="0; 100 y:-400"` and `lead(svg, { units: n / 10 })`, where `n` keeps growing. A needle: `data-move="spin" data-by="270"`, or a clock hand with `loop`.
- **Softly:** the picture reaches the number in 0.3 s, or `{ time: 1 }`. When the number changes on the way, the motion goes on from where it is, with its speed. Turned back, it may still go on a little, but never past the furthest number you have asked for, also when the new time is longer. `{ time: 0 }` is at once; so is a time that is negative, endless or not a number, and the longest one is an hour. One number has one speed at a time; what should come later, like the tail of a drop, gets a second number.
- **Under a finger or a mouse:** `{ time: .03 }`. Events do not come in step with the screen, so a number put where the last one was stands in one frame and goes twice as far in the next. Below 0.05 s it does not wait between two events but goes on with the speed of the hand, and moves as evenly as the hand does. For a drag of your own listen to `pointerrawupdate` where it exists and to `pointermove` elsewhere: in Chrome the second comes when the painter has already begun its frame, so the picture would be a frame later.
- **Something that turns for as long as the page says so,** such as a record: `loop`, a number that only grows, a little in every frame of the page, and `{ time: 1 }`. It gathers speed and runs out by itself, and it does not stumble when the page is late.
- **A number is never lost:** you may set it before the scene is built, and the first frame already has it. When paused, off screen, in a hidden tab, stopped with `seek` or with reduced motion the picture goes to the number at once, so nobody comes back to a motion halfway.
- **Over a real control:** put an `<input type="range">` with `opacity: 0` over the picture, so the keys and screen readers work: `examples/numbers.html` in the repository. A dial with rolling digits over such an input is ready-made: [`dial`](ui.md#dial) of Wingbeat UI.

### Drawing itself: `data-draw`

An addition to `cue`, `scroll` or `keys`:

| Written as | What it does |
|---|---|
| `data-draw` | the line draws itself along its length; in a group the shapes go one after another, and with `data-each` each one in its own time. The shape has to be there directly, not through `<use>` |
| `data-draw="#id"` | a text or an image is uncovered along the given path, as if by a brush; its `stroke-width` is the width of the brush |
| `data-draw="left"`, `right`, `top`, `bottom`, `center` | from an edge or from the centre, with a soft border |
| `data-draw="noise"` | in patches |

Without keyframes it goes from 0 to 100%. In keyframes `draw` says how far it is drawn, and `wipe` how far it is erased from the start. A pulse that runs along a line: `"0 linear draw:0; 40 linear draw:40 wipe:0; 100 draw:100 wipe:100"`. Such an element is one bitmap: motion inside it is skipped, and a huge thin line takes as much memory as its whole box. Leave at least two stroke widths between neighbouring threads of the same line, otherwise its edge frays while it is being drawn.

**A ring that fills up** needs flat ends and dots of its own. Its end comes back to its start, and a round start then has steps instead of a smooth edge. So leave `stroke-linecap` out, put a still circle at the start and, for a round moving end, a second one that turns with the same number (here in a picture 120 wide):

```html
<path d="M60 14A46 46 0 1 1 59.99 14Z" fill="none" stroke="#2456c9" stroke-width="12" data-move="keys" data-lead="n" data-draw/>
<circle cx="60" cy="14" r="6" fill="#2456c9"/>
<circle cx="60" cy="14" r="6" fill="#2456c9" data-move="spin" data-lead="n" data-origin="60 60"/>
```

### Turning into another shape: `shape:`

A keyframe with `shape:#id` gives the element the outline of another one. It works in `keys`, `cue`, `scroll` and `path`, together with all the other values.

```html
<svg data-motion viewBox="0 0 800 300">
    <defs>
        <path id="star" d="M400 40L427 113 505 116 444 164 465 239 400 196 335 239 356 164 295 116 373 113z"/>
        <rect id="tile" x="310" y="60" width="180" height="180" rx="30"/>
    </defs>
    <rect width="800" height="300" fill="#191a2e"/>
    <circle data-move="keys" data-every="6" data-keys="0; 15 back; 35 shape:#star; 50 shape:#star back; 70 shape:#tile; 85 shape:#tile; 100" cx="400" cy="150" r="95" fill="#ffd166"/>
</svg>
```

- **Both are** a `<path>`, `<rect>`, `<circle>`, `<ellipse>`, `<line>`, `<polyline>` or `<polygon>`. Put the other one in `<defs>` and draw it in the place where it should appear, in the coordinates of the element. Its own `transform` counts; its colours, its stroke and the groups around it do not.
- **A keyframe without `shape:` has the element's own outline**, so repeat `shape:#id` as long as the new one should stay.
- **Which point goes where.** When both outlines have the same commands in the same order (relative or absolute, `H` and `V` count as `L`), every point goes to its counterpart, as with `d: path()` in CSS. There is one exception: when an outline would collapse on that way, for example because the other one was drawn from another corner, the engine looks for a better one. A mirror image is not such a case, it turns over like a page, and halfway it is only a line. An arrow to the right and an arrow up do that too when their outlines run in opposite directions: draw both the same way round. A shape that should only turn keeps its size with `turn:`. Outlines with other commands are always paired by the engine: holes with holes, corners with corners, symmetrical shapes symmetrically, the points of a chart straight up and down. Whatever is left over grows from a point or shrinks to one. Where the way between two outlines does not look right (two letters, for example, sometimes cross themselves), write both with the same commands.
- **The colours stay in place, only the outline moves.** A gradient, a pattern and a mask go by the frame of the element's own shape. When the other one is larger, give them `userSpaceOnUse`, because a mask ends a little beyond that frame.
- **A chart:** its line, the area under it and its points can follow one signal: `play(svg, 'new')` with `data-cue="new"`, and back with `play(svg, 'new', { back: true })`.
- **What does not work:** `data-each`, groups, texts and `<use>`: give `data-move` to the shape itself. Dashes, markers, `vector-effect`, `data-draw` and a `filter` (also of a group around it) are left out of such an element, and the console says so. An element with both a fill and a stroke is two layers: while its `alpha` changes, under a translucent `mask` and with a `mix-blend-mode`, the fill shows through the inner half of the stroke. A constant `opacity` is as it should be.
- **Limits of the outlines.** In a picture with `preserveAspectRatio="none"` the stroke is equally wide in all directions, it is not stretched with the picture. Where two subpaths touch along a slanted edge and run in opposite directions, a thin seam shows: draw them in the same direction. The same outline twice in one path with `evenodd` leaves a faint edge instead of nothing. A line wider than the circle it draws covers the middle too, where browsers leave a hole, and an open line that runs back over itself has slightly bolder edges there. An outline that reaches further than 16,000 screen pixels from the element is bent there, and a picture in which such an element is that large itself stays still.
- **What it costs.** Only the places where the outline moves are painted anew. A shape that turns or grows at the same time is painted whole, and that takes several times more, so let large ones only move and change.

Icons that answer a click, a loop, a chart and a landscape that turns into a town: `examples/shapes.html` in the repository.

### A glass lens

`data-move="lens"` turns a `<circle>` or a `<rect>` with `rx` into a piece of clear glass. It bends everything that lies under it in the same picture, also what moves there, and nothing of the page behind the picture. The lens is an add-on: load `ui/lens.js`, which brings the engine along. A page without it downloads nothing more.

```html
<script type="module" src="/wingbeat/ui/lens.js"></script>
<svg data-motion viewBox="0 0 800 300">
    <rect width="800" height="300" fill="#14213d"/>
    <path d="M0 220C150 120 260 260 420 180S690 90 800 170V300H0z" fill="#2a9d8f"/>
    <text x="70" y="140" font-size="64" fill="#fff">Look closer</text>
    <circle data-move="float" data-by="20" cx="600" cy="90" r="34" fill="#ffd166"/>
    <g data-move="keys" data-lead="x" data-keys="0 x:-400; 100 x:400">
        <g data-move="keys" data-lead="y" data-keys="0 y:-150; 100 y:150">
            <circle data-move="lens" cx="400" cy="150" r="80" fill="#fff" fill-opacity=".15"/>
        </g>
    </g>
</svg>
<script type="module">
    import { lead } from '/wingbeat/wingbeat.js';
    const svg = document.querySelector('svg');
    lead(svg, { x: .7, y: .5 });
    svg.addEventListener('onpointerrawupdate' in window ? 'pointerrawupdate' : 'pointermove', (e) => {
        const box = svg.getBoundingClientRect();
        lead(svg, { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height }, { time: .03 });
    });
</script>
```

| Attribute | What it does | Within |
|---|---|---|
| `data-by="1"` | how thick the glass is, that is how strongly the rim bends; 0 = flat glass, below 0 = a hollow one | −4 to 4 |
| `data-zoom="1.05"` | how much the calm middle enlarges | .5 to 8 |
| `data-rim=".52"` | how wide the bent rim is, as a part of half of the shorter side; it never goes deeper than the rounding of the corners | 0 to 1 |
| `data-split=".18"` | how far the colours part at the rim, 0 = not at all | 0 to 4 |
| `data-blur="4"` | frosted glass; a number like in `blur(4px)`, in units of the picture | |
| `data-shine="1"`, `data-shadow=".3"` | how strong the light on the glass and its shadow are | 0 to 3, 0 to 1 |
| `data-light="-35"` | where the light comes from: degrees on a clock face, 0 = from the top | |
| `data-colors="#0d1429 #fffaf0"` | the tint of the inner shadow and the colour of the light | |

A number beyond its limit counts as the limit.

- **A lens for a mouse, a finger and the keys, over a photo or a picture of yours, is ready-made:** the element [`lens`](ui.md#lens) of Wingbeat UI. What follows is for building your own.
- **The first element of the picture has to be opaque** and cover all of it, for example a `<rect>` for the sky, as for every special effect.
- **Any motion can carry it:** put the lens into a group with `path`, `float`, `keys` or `cue`. For the cursor, a finger or a slider use two groups, one inside the other, each [led by a number](#led-by-a-number-data-lead) of its own, as above. The lens takes the shift, the scale and the opacity of the group; it does not turn.
- **To lift the glass,** let its group grow (`s`, up to 1.5): the shadow goes further away by itself.
- **To make it come or go,** change the opacity of its group. The glass grows out of nothing, first a slight bend, then the whole lens, and at 0 it is gone without a trace. Frosted glass keeps its frost until the last step, so let it grow smaller at the same time.
- **What is drawn after the lens lies on the glass** and stays sharp: a label, or a translucent `<rect>` that makes text on frosted glass easier to read.
- **What it costs.** Only while something moves: a lens at rest over a still picture lets the scene sleep. Every lens takes one more copy of the image in memory: 5.3 MB in a picture of 960×360 on a dense screen. Frost takes one more at most.
- **Without WebAssembly** the plain shape stays, so give it a faint fill or a stroke.
- **A finger** scrolls the page. With `touch-action: pan-y` on the picture it can lead the lens sideways while the page still scrolls; `none` gives it both directions.

## Signals, entrances, states

- **An entrance when the picture comes on screen:** `data-move="cue" data-cue="view"`. It starts by itself, once, when about a third of the picture is visible (or when it takes up 40% of the window).
- **States:** `data-state="happy"` on the SVG and parts with `data-when="happy love"`. To change: `svg.dataset.state = 'love'`.
- **Scrolling:** `scroll` runs from the moment the picture enters the screen until it leaves, and inside an element with `position: sticky` from sticking to unsticking.
- **Clicking and hovering.** The SVG lies invisible under the image and still receives clicks, the cursor and focus, but at the place where an element was drawn, not where it has moved to. `:hover` and `:focus` in CSS change nothing, and the focus outline surrounds the whole picture. Change the look with `play` or a state: `el.addEventListener('pointerenter', () => play(svg, 'hop'))`, `pointerleave` with `{ back: true }`, the same for `focus` and `blur`.
- **Ready:** the `motion:ready` event on the SVG, when the image from the engine shows for the first time.

A stop button: `<button data-motion-toggle aria-pressed="false">`. WCAG 2.2.2 requires one for motion longer than 5 s.

### JavaScript API

```js
import { play, lead, pause, seek, refresh, scan, addMove, addEffect, ground, poster, unveil, stats } from '/wingbeat/wingbeat.js';
```

| Function | What it does |
|---|---|
| `play(svg, 'hop')` | starts every `cue` and `burst` with this name from the beginning; if they were just going back, they go on from where they are. Called again during the motion (fast clicking) it does not jump: a `cue` moves to its new beginning within 0.12 s |
| `play(svg, 'hop', { back: true })` | takes them back from where they are, without a delay, for example when the cursor leaves. One that is still on its way first loses its speed: the turn takes 0.06 s |
| `lead(svg, { volume: .4 })`, `lead(svg, { x: .1, y: .7 }, { time: .03 })` | sets the numbers that lead motions: softly, in 0.3 s or in `time` seconds. `.03` is for a finger, 0 is at once, see [`data-lead`](#led-by-a-number-data-lead) |
| `pause()`, `pause(true)`, `pause(false)` | toggles, stops, resumes all motion on the page. When paused, `play` gives the final pose at once, and entrances are over, also those interrupted halfway |
| `seek(svg, 4.2)`, `seek(svg)` | stops one picture at this second of its continuous motion, or at the current moment; `cue` and `scroll` stay where they were, also when the page is paused. The picture stands there also after `refresh` and after it comes back on screen, until `seek(svg, false)` lets it go on. `NaN` or `Infinity` changes nothing and gives a warning. For a screenshot: `pause(true); seek(svg, 12)` |
| `refresh(svg)` | call it **after every change to the picture, its colours or attributes** (a dark theme, for example), also while the engine is still building the scene, and when the picture moved only because the style of its parent changed; by itself the engine notices only `data-state`, a change of size and new siblings |
| `scan()` | call it after adding a new SVG to the page (after a new page or frame from Turbo it runs by itself). A picture taken off the page needs no call: the engine lets it go, and starts it again when the same element returns. One that has lost its `data-motion` is let go at the next `scan()`. You may also move it about the page: its layers follow |
| `addMove(name, …)` | a motion of your own, see below |
| `addEffect(name, …)` | a special effect in a file of its own, see [internals.md](internals.md#an-effect-of-your-own); the glass lens comes this way |
| `ground(svg, …)`, `poster(canvas)`, `unveil(element, …)` | for [pages without a graphics card](#pages-without-a-graphics-card) |
| `stats()`, `stats(svg)` | frames, time, memory, level; or the cost of every element, see [the console](#when-something-does-not-move-the-console) |

**A motion of your own.** Add it before the picture appears, or call `refresh(svg)` afterwards:

```js
import { addMove, refresh } from '/wingbeat/wingbeat.js';

addMove('hop', ({ by = 10, every, el }) => (t, look) => ({ x: 6 * look.x, y: -by * Math.abs(Math.sin(t / every * Math.PI)) }));
refresh(svg);
```

The first function receives the numbers from `data-*` and the element itself. The second one receives the seconds, the cursor (`x`, `y` from −1 to 1) and the scroll progress 0–1. Return `x`, `y`, `turn`, `sx`, `sy`, `alpha`, `draw`, `wipe`: only what changes. Such a scene is painted on the main thread.

- List the second and third argument only when you read them, and without a default value (`look = {}` does not count). By the second one the engine knows that the motion watches the cursor (`data-look` and `data-glance` work with it too), and by the third that scrolling leads it; with the third one the scene wakes up both on scrolling and on a move of the cursor.
- **`still: 2`** in the returned object says that nothing will change for two seconds. The painter sleeps then, unless it is catching up with the cursor or the scrolling. Without this field it paints your motion in every frame.
- The reach is checked once, over one `data-every` (with a negative `data-delay` that much earlier too), with the cursor in the middle, at the edges and in the corners: whatever goes further is cut off.

## Text and photos

- `<text>` uses the typefaces of the page, also variable ones and ones split into several files. Screen readers still see the text. For a typeface from another domain add `crossorigin` to its `<link>`.
- `<tspan>` does not move on its own: a coloured word with its own motion is a separate `<text>`. Right-to-left and vertical writing and `<textPath>` are not split into letters.
- Where the system smooths small text in colour (LCD, ClearType), the letters on moving pieces are smoothed in grey, as in the browser's own moving layers. Still text in a background that covers the whole picture stays the same as on the page, except with `data-motion="canvas"`.
- Split long text into words: each letter is a separate bitmap, so a hundred letters take clearly longer to build.
- `<image href>` has to come from the same domain or with CORS. Save transparent WebP with `-alpha_q` of at least 80.
- **The largest photo on the first screen:** announce it in `<head>` with `<link rel="preload" as="image" fetchpriority="high" href="/photos/hero.webp">`. The browser may otherwise find a photo inside an SVG late: in WebKit it waited for a script that held up the page, while an `<img>` beside it did not.
- **Photos further down the page:** write `data-href` instead of `href`. `loading="lazy"` does not work inside an SVG, so with `href` all of them are downloaded at the start. Photos with `data-href` wait for the engine, so they do not compete with what the first screen needs. The engine asks for them soon after it starts, the nearest first. It waits neither for scrolling nor for the previous photo; only on a page with a great many scenes do the furthest ones wait until somebody comes closer. For a picture hidden with `display: none` it asks only when the picture shows. Until then the place of the photo is empty, also in print, and without JS it stays empty. This works for photos in the picture itself, not in a `<symbol>` taken from another SVG.

## Windows, light and shade

The window stands still and something moves behind it:

| On a group with motion inside | The effect |
|---|---|
| `clip-path="url(#round)"` | a cutout of any shape |
| `mask="url(#fade)"` | a soft edge, a reflection, a vignette |
| `opacity=".5"` | opacity of the whole group at once, the parts do not show through one another |
| `<svg x y width height viewBox>` inside the picture | a picture in a picture, clipped to its frame |

A window usually speeds a scene up, because nobody paints what cannot be seen: the canvas ends where the `clip-path` ends, or the region of the mask (its `x`, `y`, `width` and `height`) and what is drawn in it. So a long reel of digits behind a small window is cheap. What is drawn in a mask counts only when it is plain shapes and gradients. With a text, `<use>`, an image, a filter, a marker or a `transform` in it the region counts alone, so give such a mask a region of its own. A special effect needs a canvas as large as its whole frame, also behind a small window. A soft window over a whole busy frame costs about 40% more. For a window in a room, draw the frame and the bars in the background and make the `clip-path` of the panes alone, because everything that lies above motion is pasted again in every frame.

`style="mix-blend-mode:plus-lighter"` adds light (a lamp, sparks) and is exact. `screen` (fog, smoke) and `multiply` (shadows) are exact for greys and approximate for colours. They cost as much as an ordinary element but need a full background. There are no other modes above motion.

## Special effects

They need a background that covers the whole picture.

| `data-move` | What it does | Attributes | By default |
|---|---|---|---|
| `mesh` | a large gradient that flows slowly; it is enough as a background | `data-colors` (2–6), `data-by` (bend), `data-steep` (sharpness of transitions), `data-shine` | light pastels, 1, 1, 0, 12 s |
| `aurora` | northern lights | `data-colors` (2), `data-by` (brightness), `data-count` (ribbons) | green and violet, 1, 3, 6 s |
| `fog` | fog | `data-colors` (1), `data-by` (thickness), `data-pin="bottom"` or `top` | white, .5, everywhere, 6 s |
| `water` | reflects everything above it; rings from the cursor | `data-colors` (1), `data-by` (wave), `data-squash` (flattening of the reflection), `data-shine` | navy, 3, 1, 1, 5 s |
| `globe` | a rotating planet | `data-map="#symbol"` (2:1), `data-angle` (axis), `data-sun="x y z"` | 0, `-.55 -.45 .7`, 40 s |
| `swarm` | points arrange themselves into one shape after another and flee from the cursor | `data-shapes="sphere galaxy ring wave #symbol"`, `data-count` (up to 40,000), `data-by` (brightness), `data-colors`, `data-around="#id"` | `sphere`, 9000, 1, 7 s per shape |
| `fluid` | a coloured fluid, stirred by the cursor | `data-colors`, `data-by` (strength) | three colours, 1 |
| `relief` | a picture as if carved, the light follows the cursor | `data-map="#symbol"`, `data-bump="#symbol"` (heights), `data-steep`, `data-shine`, `data-by` (ambient light), `data-colors` (light) | 1, .9, .2, warm white; without a cursor the light circles every 9 s |
| `snowflake` | a crystal that freezes out of vapour, cell by cell | `data-every` (how long it grows), `data-kind` (`dendrite`, `star`, `fern`, `needles`), `data-colors` (from the oldest ice to the newest), `data-by` (glow, 0 = none) | 16 s, `dendrite`, blue to white, 1 |

The element only marks the area; its `fill` shows without JS. `#symbol` is a `<symbol id viewBox>`. To dim an effect, put it in a group with `opacity`.

**A snowflake grows once and stays.** The same `data-kind` always gives the same crystal, exactly symmetrical, whatever its size. In a group that moves it travels with the group, but it does not turn or grow with it, like `globe` and `relief`.

- Its arms take 83% of the shorter side of the element; the rest is for the glow. The arms are 460 cells long, so the details show from about 400 px up.
- It grows only while the picture is in the window or close to it, so a crystal further down the page waits for the reader. `data-delay="-3"` plants it three seconds later.
- To let it grow again: `seek(svg, 0); seek(svg, false)`. This starts the whole picture from the beginning. Leave it out with `prefers-reduced-motion`, where the crystal is finished from the start and would stay a seed.
- `fill="none"` leaves an empty place without JS. A simple drawing for that case, hidden with `@media (scripting: enabled)`: see `examples/snowflake.html` in the repository.
- **Cost:** a 600 px crystal takes 1–1.3 s of one core for the whole growth (1.5–2 s on a dense screen), however long the growth lasts. With the usual 16 s that is as much per second as `mesh` or `fog` of that size, and half as much again near the end, when most of the ice freezes. A finished crystal costs nothing, and when nothing else moves, the scene sleeps. Its cells take 5 MB of memory on top of the pixels.

## A frame for phones and a pose for standing still

- `data-narrow="x y width height"` on the SVG: a different `viewBox` when the picture is narrower than 760 px (back again from 780). The engine sets it, so give the height in CSS so that the page does not jump (for `560 840`: `@media (max-width: 760px) { svg { aspect-ratio: 560 / 840 } }`), and choose `preserveAspectRatio` so that the ordinary `viewBox` also keeps what matters in the frame.
- `data-still="4.2"` on the SVG: the second at which the picture stands when it may not move from the very start. Find it with `seek`. Without it this is second 0. A picture with a `snowflake` stands at 99 times its `data-every`: the crystal has long been finished then, and everything else in the picture stands where it would be at that second, so choose the second yourself when something moves beside it.
- `data-still-scroll="100"` on the SVG: at what percentage of the way `scroll` stands then (0 by default). Shorten a long section in CSS too: `@media (prefers-reduced-motion: reduce) { section { height: auto } }`.

## What shows before the start

| When | What shows |
|---|---|
| Without JS, in print, after an error | the picture exactly as in the file, so it should look good standing still; photos with `data-href` may be missing |
| Before the engine builds the scene | the same SVG; off screen it is invisible, because a raw SVG makes scrolling stutter |
| An entrance, `data-cue="view"` | nothing (the page background) instead of the whole picture until the engine starts, for 2.5 s at most. Whoever then jumps to a picture that is not built yet sees it finished, without the entrance |
| Sparks and other things that exist only in motion | give them `style="display:none"`: the engine draws them anyway. Write it on the element with `data-move`, or in `particles` and `burst` on what lies directly in it. On an ordinary group above them, or deeper inside, it hides them for good |
| `data-when` | all the states at once, so add a CSS rule that hides the ones that do not match |
| `frames`; `data-narrow` | the first frame; the ordinary `viewBox` |
| `prefers-reduced-motion` | the image stands at `data-still`, entrances are over, lines in `keys` and `scroll` are whole (hide a line that shows only for a moment with `alpha:0` outside that moment), `scroll` stands at `data-still-scroll` |

### A faster first frame

`wingbeat.js` asks at once for `motion.js` and `painter.js`. `pixels.js` and the files of the effects come one step later, when the engine has seen that a picture needs them. If a picture is the most important thing on the first screen, announce all of them in the HTML of that page, and they will not wait for one another:

```html
<link rel="stylesheet" href="/wingbeat/motion.css">
<link rel="modulepreload" href="/wingbeat/motion.js">
<link rel="modulepreload" href="/wingbeat/painter.js">
<link rel="modulepreload" href="/wingbeat/pixels.js">
<link rel="modulepreload" href="/wingbeat/fields.js">
<link rel="modulepreload" href="/wingbeat/effects.js">
<link rel="modulepreload" href="/wingbeat/style.js">
<script type="module" src="/wingbeat/wingbeat.js"></script>
```

The first three links are for every picture (`data-motion="canvas"` does without `pixels.js`), the next two for the effect used here, and the last one is for a small file that the start waits for as well. Which files an effect needs:

| The picture has | Its files |
|---|---|
| `mesh`, `aurora`, `fog` | `fields.js`, `effects.js` |
| `swarm` | `fields.js`, `swarm.js` |
| `fluid` | `fields.js`, `fluid.js` |
| `snowflake` | `fields.js`, `snowflake.js` |
| `water`, `globe`, `relief` | `water.js`, `globe.js`, `relief.js` |
| `data-draw` | `draw.js` |
| `shape:` in `data-keys` | `shape.js`, `morph.js` |

From opening a page with one `aurora` scene to its `motion:ready` event, with an empty cache:

| Connection | Chrome, no hints | Chrome, with hints | Firefox, no hints | Firefox, with hints |
|---|---:|---:|---:|---:|
| 10 Mbit/s | 304 ms | 242 ms | 320 ms | 245 ms |
| 1.6 Mbit/s | 1070 ms | 783 ms | 1097 ms | 808 ms |

Medians of 11 visits without a window, on an Apple M4 Max with Chrome 159 and Firefox 162. The connection was simulated by a local server: gzip, 40 ms added to every request at 10 Mbit/s and 150 ms at 1.6 Mbit/s. The page held nothing but the picture.

- A picture with photos starts when it has them all, so announce the largest one too: see [Text and photos](#text-and-photos).
- **The files have to be cacheable**, with `Cache-Control: max-age=…` for example. The painter runs in a worker, which takes them from the browser's cache. With `no-store` it downloads them a second time, and the hints only add traffic.
- On a slow connection the hints compete with the styles and photos of the page. Leave them out where the picture is further down.
- With an import map, put the links after it and give the addresses with hashes.
- In Playwright's WebKit, which keeps no cache on disk, the worker downloaded the files again and little was gained. Safari itself has not been measured. A few seconds after the start it also wrote in the console that the files used only by the worker had been preloaded and not used: this is not an error.

## Recipes

Each one is ready to paste.

**A gradient with a heading.** The heading is ordinary HTML; it needs `position: relative`, because the layers of the picture are positioned.

```html
<div class="hero">
    <svg data-motion viewBox="0 0 1200 500" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect data-move="mesh" width="1200" height="500" fill="#dfe8ff"/></svg>
    <h1>Flows quietly in the background</h1>
</div>
<style>
    .hero { position: relative; height: 320px; display: grid; place-items: center }
    .hero svg { position: absolute; inset: 0; width: 100%; height: 100% }
    .hero h1 { position: relative; font: 800 56px system-ui; color: #1d2b53 }
</style>
```

**A text that enters letter by letter.**

```html
<svg data-motion viewBox="0 0 800 200">
    <rect width="800" height="200" fill="#10142a"/>
    <text data-move="cue" data-cue="view" data-every=".5" data-each=".04" data-keys="0 y:40 alpha:0 back; 100" x="400" y="125" text-anchor="middle" font-size="84" font-weight="800" fill="#ffd166">Good morning</text>
</svg>
```

**A line and a caption.**

```html
<svg data-motion viewBox="0 0 800 260">
    <rect width="800" height="260" fill="#fffdf7"/>
    <path data-move="cue" data-cue="view" data-every="1.4" data-draw d="M90 170C180 40 230 40 220 130S290 190 330 110 420 60 410 140 520 190 700 90" fill="none" stroke="#e2574c" stroke-width="9" stroke-linecap="round"/>
    <text data-move="cue" data-cue="view" data-delay="1.1" data-every=".8" data-draw="left" x="400" y="230" text-anchor="middle" font-size="34" font-style="italic" fill="#3b3a36">drawn in one stroke</text>
</svg>
```

**A scroll story.** A parent taller than the window gives the distance: 300vh − 100vh = two screens.

```html
<section style="height: 300vh">
    <div style="position: sticky; top: 0; height: 100vh">
        <svg data-motion viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid slice" style="width: 100%; height: 100%">
            <rect width="1200" height="600" fill="#f3efe6"/>
            <path data-move="scroll" data-draw data-keys="0 linear; 100" d="M100 430C300 300 420 520 620 400S920 330 1100 420" fill="none" stroke="#2a6f6b" stroke-width="10"/>
            <circle data-move="scroll" data-keys="0 linear; 100 x:900 turn:360" cx="150" cy="250" r="50" fill="#e2574c"/>
            <text data-move="scroll" data-keys="0; 30 alpha:0; 100 alpha:0" x="600" y="150" text-anchor="middle" font-size="60">First this</text>
            <text data-move="scroll" data-keys="0 alpha:0; 60 alpha:0; 90" x="600" y="150" text-anchor="middle" font-size="60">and then that</text>
        </svg>
    </div>
</section>
```

**A 3D card.** The engine is flat. A short reaction to the cursor is a job for CSS, without a `data-motion` picture inside the card.

```html
<a class="card" href="#">Hover over me</a>
<style>
    .card { display: grid; place-items: center; width: 260px; height: 160px; margin: 30px; border-radius: 16px; background: #1d2b53; color: #fff; transition: transform .35s }
    .card:is(:hover, :focus-visible) { transform: perspective(700px) rotateX(8deg) rotateY(-14deg) }
    @media (prefers-reduced-motion: reduce) { .card { transition: none } }
</style>
```

**A flag on a boat.**

```html
<svg data-motion viewBox="0 0 800 400">
    <rect width="800" height="400" fill="#bfe3f5"/>
    <g data-move="wave" data-pin="none" data-axis="y" data-by="10" data-waves="1.5">
        <path d="M0 270h800v160H0z" fill="#1f5f86"/>
        <g data-move="float" data-by="3">
            <path d="M300 250h200l-36 56H336z" fill="#7a3b22"/><path d="M396 80h8v172h-8z" fill="#4a2415"/>
            <path data-move="wave" data-every="2" data-by="9" d="M404 84h110v62H404z" fill="#e2574c"/>
        </g>
    </g>
</svg>
```

**Flowers in the wind.** The stem bends, and the flower rides on it, because it has a motion of its own.

```html
<svg data-motion data-gust="8" viewBox="0 0 800 300">
    <rect width="800" height="300" fill="#e9f4d8"/>
    <g data-move="sway" data-by="5" data-each=".3" data-every="3" fill="#7fae4e"><path d="M60 300q10-90 34-110-6 40-10 110z"/><path d="M330 300q4-80 30-120-8 60-8 120z"/><path d="M560 300q-6-70-34-100 26 10 52 100z"/><path d="M720 300q8-90 36-120-10 50-14 120z"/></g>
    <g data-move="wave" data-pin="bottom" data-by="14" data-waves=".5"><path d="M196 300q-4-90 0-170h6q-2 90 4 170z" fill="#4d8a3a"/><circle data-move="pulse" data-by=".04" cx="199" cy="120" r="26" fill="#e2574c"/></g>
    <g data-move="wave" data-pin="bottom" data-by="14" data-waves=".5" data-delay="-.6"><path d="M456 300q6-110 0-200h6q8 100 4 200z" fill="#4d8a3a"/><circle data-move="pulse" data-by=".04" cx="459" cy="90" r="32" fill="#f2b33d"/></g>
</svg>
```

**A chart.**

```html
<svg data-motion viewBox="0 0 800 340">
    <rect width="800" height="340" fill="#fff"/>
    <path d="M60 290H760" stroke="#cdd3e0" stroke-width="2"/>
    <g data-move="cue" data-cue="view" data-every=".6" data-each=".1" data-draw="bottom" fill="#8fb4ff"><path d="M90 200h80v90H90z"/><path d="M220 160h80v130h-80z"/><path d="M350 180h80v110h-80z"/><path d="M480 110h80v180h-80z"/><path d="M610 70h80v220h-80z"/></g>
    <path data-move="cue" data-cue="view" data-delay=".5" data-every="1" data-draw d="M130 180L260 135 390 150 520 85 650 45" fill="none" stroke="#e2574c" stroke-width="6" stroke-linejoin="round"/>
    <g data-move="cue" data-cue="view" data-delay=".6" data-every=".4" data-each=".18" data-keys="0 s:0 back; 100" fill="#e2574c"><circle cx="130" cy="180" r="10"/><circle cx="260" cy="135" r="10"/><circle cx="390" cy="150" r="10"/><circle cx="520" cy="85" r="10"/><circle cx="650" cy="45" r="10"/></g>
</svg>
```

**A curtain.** It opens once, and its hem waves all the time.

```html
<svg data-motion viewBox="0 0 800 300">
    <rect width="800" height="300" fill="#1b1230"/><text x="400" y="170" text-anchor="middle" font-size="64" font-weight="800" fill="#ffd166">Premiere</text>
    <defs><linearGradient id="folds" x2=".125" spreadMethod="reflect"><stop stop-color="#7d1226"/><stop offset="1" stop-color="#c22640"/></linearGradient></defs>
    <g data-move="cue" data-cue="view" data-delay=".6" data-every="1.8" data-keys="0; 100 x:-390"><path data-move="wave" data-pin="top" data-by="10" d="M-40 0h450v300H-40z" fill="url(#folds)"/></g>
    <g data-move="cue" data-cue="view" data-delay=".6" data-every="1.8" data-keys="0; 100 x:390"><path data-move="wave" data-pin="top" data-by="10" data-delay="2" d="M390 0h450v300H390z" fill="url(#folds)"/></g>
</svg>
```

**Steam.** Soft, light particles; `screen` brightens instead of covering.

```html
<svg data-motion viewBox="0 0 400 300">
    <rect width="400" height="300" fill="#2b211d"/>
    <defs><radialGradient id="puff"><stop stop-color="#8d857e"/><stop offset="1" stop-color="#8d857e" stop-opacity="0"/></radialGradient></defs>
    <circle data-move="particles" data-count="14" data-by="150" data-spread="70" data-sway="14" data-every="5" cx="190" cy="180" r="44" fill="url(#puff)" style="display:none;mix-blend-mode:screen"/>
    <path d="M120 190h140v40a50 50 0 0 1-50 50h-40a50 50 0 0 1-50-50z" fill="#e8dfd3"/><path d="M260 204h16a18 18 0 0 1 0 40h-18" fill="none" stroke="#e8dfd3" stroke-width="10"/>
</svg>
```

**A pen that writes.** The same path, the same `data-every` and the same percentages: `draw` in the line, `at` in the pen. The nib is at `data-origin`.

```html
<svg data-motion viewBox="0 0 800 260">
    <rect width="800" height="260" fill="#fffdf7"/>
    <path id="signature" data-move="keys" data-every="6" data-draw data-keys="0 linear draw:0; 60 draw:100; 100 draw:100" d="M90 170C180 40 230 40 220 130S290 190 330 110 420 60 410 140 520 190 700 90" fill="none" stroke="#24346b" stroke-width="7" stroke-linecap="round"/>
    <path data-move="path" data-along="#signature" data-every="6" data-keys="0 linear at:0; 60 at:100; 100 at:100" data-origin="90 170" d="M90 170l10-34 60-90 20 13-60 90z" fill="#3b3a36"/>
</svg>
```

## What not to combine

- **A picture with a picture.** Do not lay pictures over one another, or large transparent layers over a picture. One special effect per screen.
- **CSS `transform`, `filter`, `mask`, `clip-path`, `opacity` on an SVG with `data-motion` or its ancestors.** Put rotation and motion inside the picture. Under `transform: scale()` and `zoom` the image is blurred: change the width instead.
- **CSS `transition` and `@keyframes` inside the picture.** The engine switches `transition` off there, because it reads the look right after a change. Use `cue` for transitions.
- **A border, `box-shadow` and a CSS gradient on the SVG itself.** Put them on the parent; `border-radius` and `padding` can stay.
- **`position: fixed` and `sticky` on the SVG itself.** Put them on the parent, `sticky` always with `top`.
- **A `position: absolute` badge beside the picture, positioned from a further ancestor,** when their parent clips or scrolls: the engine has to give the parent `position: relative`, so the badge would move (the console says so). Give the picture its own `<div style="position: relative">`. Do the same when a menu or a tooltip that gets its place only after opening stands beside it, or a decoration made with `::before`: the engine does not see those and does not warn.
- **A window with a motion of its own.** A group with `clip-path` or `mask` with something moving inside has to stand still itself, and so does everything above it: put the window outside and the motion (even `alpha` alone) inside. An element that moves as a whole may have them.
- **Motion inside** `data-draw`, `particles`, `burst` and `<use>` is skipped. Put it on that element or on a group above it.
- **`swarm` and `water` with something else in the same translucent group** (`opacity`, a soft mask): the things show through one another there. A sharp window is fine.
- **The glass lens over something else in the same translucent group** (`opacity`, a soft mask), and so any effect of your own that reads what lies under it. The console says so once, the picture goes to an ordinary canvas, and all its effects stay plain shapes. Put the lens first in the group, or outside it. A sharp window is fine.
- **`data-behind` from one window into the middle of another.** When the orbit has a `clip-path`, a mask or a translucent group of its own, and it passes behind something in the middle of another translucent group, the things in that other group show through one another. Put both in one group. An orbit without a window of its own may stand anywhere.
- **Light with an effect or with a scene without a background:** on `fog`, `mesh` and the like `mix-blend-mode` does nothing.
- **Endless CSS animations** beside the engine. Leave continuous motion to it, and short reactions to CSS.
- **Still things above motion**, if they can lie under it: a background at the start of the SVG is free, and whatever lies above motion is pasted again.

## When something does not move: the console

A mistake gives one warning, `wingbeat: …`, with a clickable element and the list of what you can write. That element stands still, and the rest of the scene works.

A warning with `wasm-function` in Safari is not your mistake: the browser has miscompiled the painter, and the scene goes back to motion by itself. Only a second such error leaves the plain SVG in its place.

`console.table(await stats(svg))` counts for one second **what costs how much in this scene**: `tiles` are the 64×16 px tiles painted per frame, `megabytes` is memory. The `whole scene` row counts every tile once, and in memory it also has the image and the background (8 bytes per pixel; on an ordinary canvas the canvas itself, 4 bytes), so it is not the sum of the others. Few tiles and a lot of memory: `data-density=".5"`. Many tiles: make the element smaller or slower. `stats()` alone gives frames, time, memory and the level. This is the memory that the engine asks for. What the browser adds for every canvas and bitmap it does not say, and with many small pictures that is most of it: measure those on the process, in the task manager of the browser.

```js
import { stats } from '/wingbeat/wingbeat.js';

console.table(await stats(svg)); // one picture
console.log(await stats()); // the whole page
```

## Content-Security-Policy

```
script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; style-src 'self'
```

This is enough also with `default-src 'none'`. Checked in Chrome, Firefox and Playwright's WebKit.

- **WebAssembly:** `'wasm-unsafe-eval'` allows it. Without it an ordinary canvas without the effects remains. When your server sends the policy with every file, the worker obeys the one that comes with `painter.js`.
- **The worker:** without `worker-src` the browser looks at `script-src`. When the policy forbids the worker, everything is painted on the main thread.
- **Bitmaps:** the engine turns the SVG into a bitmap through `blob:`. Without it the picture stays a still SVG. `data:` in `img-src` is for photos inside the picture, and in `font-src` for text in the typeface of the page.
- **Downloads:** the engine fetches photos and typefaces itself, so if they come from other domains, add those to `connect-src` too.
- **Styles:** the engine needs no `'unsafe-inline'` and works even with `style-src-attr 'none'`, because it adds a constructed stylesheet and sets positions through the DOM. `'self'` is there for the `<link>` with `motion.css`. Inline `style="…"` attributes in your own markup do need permission, as always.
- `'nonce-…' 'strict-dynamic'` instead of `'self'` in `script-src` works too, with the nonce on the `<script>`.
- `require-trusted-types-for 'script'` is not supported: the browser refuses the worker, so everything is painted on the main thread, and a picture with `<use>` stays still.
- Safari older than 16.4 has no constructed stylesheets: under a strict `style-src` link `motion.css` as well.

## Using with bundlers and frameworks

**Do not bundle the engine, serve its folder.** `motion.js` finds `painter.js` and the rest by address, next to itself, and a worker cannot see what a bundler has put into another file. A bundled copy loses its worker and the pixel painter: a picture with an effect stays still, and the others are painted on the main thread. So copy the `dist` folder to the folder with static files (`public`, `static`) and load it from the HTML as in [Setting up](#setting-up).

When bundled code needs the API, import it by address, so that the bundler leaves it alone:

```js
const address = '/wingbeat/wingbeat.js';
const { play, scan } = await import(/* @vite-ignore */ /* webpackIgnore: true */ address);
scan();
```

- The page and the bundle then use the same copy, because a browser runs a module from one address only once.
- **File names with hashes** work through an import map, because the engine asks `import.meta.resolve` for every address. Map all the files, also the ones the engine loads later.
- **React, Vue, Svelte and the like:** call `scan()` after the SVG gets to the page and `refresh(svg)` after its content changes. The engine puts its layers right after the SVG, in the same parent, so give the picture an element of its own: then the framework finds no foreign nodes among its children.
- **Wingbeat UI** has the same rule about the folder and a few of its own: [frameworks and server patches](ui.md#frameworks-and-server-patches).
- **Turbo** needs nothing: the engine listens to `turbo:load`, `turbo:frame-load` and `turbo:before-cache`. After Turbo Streams call `scan()`.

## Pages without a graphics card

The engine alone is not enough: without a card, compositing the transparent layers of the page costs the most. The engine recognises such a computer and adds the `fx-slow` class to `<html>`. To see it on strong hardware, add `?fx=slow` to the address. Under this class, bring the page down to one flat, opaque layer.

- **A picture without a background:** `ground(svg, (ctx, { left, top, width, height, dots }) => …)` paints under it whatever lies there on the page; the point (0, 0) is the corner of the picture. The engine calls this function only without a card and **may call it many times** (a change of size, `refresh`). It may return a promise: a visible scene then starts without the ground and gets it when it is ready. `false` = leave it transparent. The ground stands still, so a scene in `sticky` has to have a background of its own.
- **The background of a section** is one opaque image made from a canvas: `poster(canvas)` returns a finished `<img>`; in a Firefox that protects pixels (see [Limitations](#limitations)) it rejects the promise. No `fixed`, `backdrop-filter`, huge shadows or `opacity` on whole sections.
- **A moving dot in CSS can kill a page:** Chrome makes separate layers of everything that comes after it. Close it in a small parent: `@supports (overflow-clip-margin: 1px) { .parent { overflow: clip; overflow-clip-margin: 2rem } }`.
- In Firefox without a card CSS gradients are computed anew in every frame: give a panel a solid colour.
- `:is(#a, .b)` has the strength of the `#a` selector and overrides the rules of the flat mode: use classes alone.

```js
import { ground } from '/wingbeat/wingbeat.js';

ground(svg, (ctx, { width, height }) => {
    ctx.fillStyle = '#f3efe6'; // the colour of the page under the picture
    ctx.fillRect(0, 0, width, height);
});
```

**What costs time in Firefox without a card.** It composites the page on the CPU from 1024×512 px tiles and repaints every tile on which something moved, with everything that lies on it: about 3 ms per tile, while a whole frame has 16 ms. Ordinary HTML, `<img>` and SVG always touch the tiles under them. A canvas does not, because it lies on a separate layer (below 1 ms), but it loses the layer and costs 5–19 ms per frame when:

- an arc cuts it: `border-radius` of its own or of a parent with `overflow` (a rectangular `overflow`, or an arc the canvas does not touch, does no harm),
- it has `opacity`, `mask`, `filter`, rotation or `backdrop-filter` above it, or `mix-blend-mode` beside it in the same stacking context,
- more than four storeys of canvases overlap in one place (those that lie side by side do not add up).

**A card that appears.** `opacity` and `transform` in CSS paint the card and whatever lies under it in every frame. Under `.fx-slow` put it in place finished and let a veil fade above it:

```js
import { unveil } from '/wingbeat/wingbeat.js';

if (document.documentElement.classList.contains('fx-slow')) unveil(card, { color: '#040710', wait: 100 }); // waits until the card is visible, then 100 ms, and fades within 650 (time)
```

- `color` is the opaque background colour **under** the card, when it is uniform there. When it is not (stars, a gradient, translucent backgrounds of ancestors), give a function that paints it instead: `paint: (ctx, { left, top, width, height }) => …`, where `left` and `top` are the position of the veil in the window, and (0, 0) on `ctx` is its corner, in page pixels. One pixel stands for 16 px of the page, so small things (stars, thin lines) vanish, while nebulae and gradients stay. The engine calls it twice: when putting the veil on and just before it fades, because the card may have moved.
- The veil is a rectangle and sticks out beyond the border by `spare` px: one number (usually 1) or `[top, right, bottom, left]`. A larger one covers what sticks out of the card (`box-shadow`, the glow of an icon), a negative one leaves the edge uncovered. To the right and downwards the veil does not go beyond the page, so as not to enlarge it. There is no need to clip the corners: under the rounding there is the same background.
- The veil covers the card at once, but it is the script that puts it on: do it before the card enters the window (half a screen earlier), and until then keep the card hidden in CSS. From start to finish the card has the class `is-veiled`: use it to put the card in place (`opacity: 1; transform: none; transition: none`), and make sure the same rules apply after it is gone.
- `unveil` returns a promise that is fulfilled when nothing covers the card any more. At once, when somebody enters the card with the keyboard or has reduced motion (then there is no veil at all); a second call on a veiled card waits for the first veil. A bad number in `wait` and `spare` or a bad curve in `ease` (`var()`, for example) rejects the promise and the card stays uncovered; the same after an error in `paint`, with a note in the console.
- For that time the card gets `isolation: isolate`, `position: relative` and an additional last child. When it has a `data-motion` picture inside, `position` stays, because its layers are positioned from it.
- A card with `overflow` would clip the veil with an arc (the console says so): veil its parent.

## Limitations

- **Safari has been checked only through Playwright's WebKit, and a weak laptop and a phone not at all**: the thresholds of the quality levels come from a fast Mac.
- [`shape:`](#turning-into-another-shape-shape) changes the outline of a single shape, not of a text, a photo or a group. `<animate>` is ignored.
- A module that imports the engine statically usually starts after `DOMContentLoaded`, because the engine asks a worker about the graphics card and waits for the answer (`await` at the end of `motion.js`). Do not wait for that event in it, or load the engine with `import()`. In return the right level and the `fx-slow` class are known at once.
- Firefox with `privacy.resistFingerprinting` (Tor Browser and LibreWolf work this way; checked in an ordinary Firefox with this setting) returns random stripes instead of the pixels of a canvas. The engine checks this at the start and reads nothing there: the background of the scene lies on a canvas of its own, the motions are the same, the special effects stand still, and an element with `data-draw` shows whole at once. `poster()` rejects its promise: leave the canvas itself or a CSS background.
- Markers and the shape of a path (`d`) work as attributes, not from a CSS rule. `vector-effect` depends on the size on screen, so it is not supported.
- `<foreignObject>` and `<use href="icons.svg#name">` from another file: the picture stays a still SVG. Put the HTML beside it, and paste the `<symbol>` into the page.
- `transform-box: fill-box` works inside a picture, with three exceptions: in Firefox a rule on an element inside a `<symbol>` shifts its copies made with `<use>`; outside Safari so does a rule that starts with `html` or `:root` (start from a class on the picture); in Safari a rotated text in a rotated group lands a few pixels off.
- In Safari on a dense screen the canvas of a picture that lies at a fraction of a pixel is sometimes one screen pixel off the plain SVG, and a strip of the page background shows at the edge. Give it whole dimensions, or a parent with a background in the colour of the picture.
- In Safari a picture in CSS columns (`columns`) lands in the wrong column.
- A gradient in `objectBoundingBox` units paints nothing on a perfectly horizontal line, and a filter cuts thick lines: give `gradientUnits` or `filterUnits="userSpaceOnUse"`.
