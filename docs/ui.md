# Wingbeat UI

Seven controls for a page: a Copy button, a dial, a glass lens over a picture, a heart, a row of links with a travelling marker, a play button and a slider in the shape of a sound. You write ordinary HTML, a `<button>`, an `<input>`, a `<nav>`, and add `data-ui`. The add-on gives it its look and its motion. The control itself stays: its value, its name, its focus, its keys and its events.

It is an add-on in `dist/ui`, next to the engine. A page that does not load it downloads nothing more.

- [In one minute](#in-one-minute)
- [What a page downloads](#what-a-page-downloads)
- [Copy](#copy), [Dial](#dial), [Lens](#lens), [Heart](#heart), [Pill](#pill), [Play](#play), [Wave](#wave)
- [When something is missing](#when-something-is-missing)
- [Accessibility](#accessibility)
- [Colours and sizes](#colours-and-sizes)
- [From a script](#from-a-script)
- [Frameworks and server patches](#frameworks-and-server-patches)
- [Content-Security-Policy](#content-security-policy)
- [Bundlers and copying the folder](#bundlers-and-copying-the-folder)
- [Limits](#limits)
- [What is not in the set](#what-is-not-in-the-set)

The engine itself, for pictures of your own: [guide.md](guide.md). How the add-on works inside and how to add an element: [internals.md](internals.md#wingbeat-ui-inside). Live pages: `examples/ui/` in the repository.

## In one minute

Copy the whole `dist` folder to your site, for example as `/wingbeat/`. Put the first two lines into `<head>` and a button on the page:

```html
<link rel="stylesheet" href="/wingbeat/ui/ui.css">
<script type="module" src="/wingbeat/ui/ui.js"></script>

<button type="button" data-ui="copy" data-text="npm run build"><span>Copy command</span></button>
```

That is all. `ui.js` finds every `data-ui` on the page, also in what is added later, and downloads the file of each element it finds. It asks for the engine by itself when an element needs it, so there is no need to load `wingbeat.js` as well.

- **The `<link>` is needed.** Sizes and places come from it, so nothing moves when the script arrives (one exception: [a player further away](#play) from its play button). When it is missing, the console says so. Put it after a reset sheet: the rule `[type='button'] { background: none }` of Tailwind 3 weighs as much as ours, and when it comes later the play button loses its surface.
- **Without JavaScript** the browser's own control is there and works: a slider, a checkbox, links, a player with its own buttons. Where there is JavaScript, it waits unseen for the script, two seconds at most, so it does not turn into another shape before the eyes of the visitor. Only the Copy button hides, because it could do nothing. [The whole list](#when-something-is-missing).
- **A mistake** gives one warning, `wingbeat ui: …`, and the control works on without the picture. Numbers in an attribute may be parted by spaces or commas; a value that makes no sense is named in the warning, and the default is taken.

| `data-ui` | What it is | The control in it | Moves with |
|---|---|---|---|
| [`copy`](#copy) | a button that copies a text, or does another job, and shows how it went | `<button>` | the engine |
| [`dial`](#dial) | a scale, a ring and a number, turned like a knob | `<input type="range">`, `<meter>` or `<progress>` | the engine |
| [`lens`](#lens) | a piece of glass over a picture | `<img>` or `<svg>`, and two ranges if you like | the engine |
| [`heart`](#heart) | liked or not | `<input type="checkbox">` or `<button>` | the engine |
| [`pill`](#pill) | links, tabs or radio buttons with a marker that travels | `<a>`, `<button>` or `<input type="radio">` | CSS |
| [`play`](#play) | play and pause | `<button>` | CSS |
| [`wave`](#wave) | a slider in the shape of a sound | `<input type="range">` | CSS |

**Why three of them do without the engine.** We built the first versions both ways and measured them in Chrome. With the engine the play sign took two to four times as much work as plain CSS, forty waves took three times the memory, and the marker gained nothing. The dial is the opposite case: there the engine did a third to a quarter of the work of CSS. The heart was cheaper with it too, and for `copy` the two were level.

## What a page downloads

<!-- numbers:elements -->
| `data-ui` | With the page | Near the screen | At the first use | Together |
|---|---:|---:|---:|---:|
| [`copy`](#copy) | 12.1 kB | 55.2 kB | 15.9 kB | 83.2 kB |
| [`dial`](#dial) | 13.2 kB | 55.3 kB | – | 68.5 kB |
| [`lens`](#lens) | 11.3 kB | 78.7 kB | – | 90.0 kB |
| [`heart`](#heart) | 11.1 kB | 52.7 kB | 2.6 kB | 66.4 kB |
| [`pill`](#pill) | 10.1 kB | – | – | 10.1 kB |
| [`play`](#play) | 8.8 kB | – | – | 8.8 kB |
| [`wave`](#wave) | 10.7 kB | – | – | 10.7 kB |
<!-- /numbers:elements -->

Measured on `dist` by `npm run numbers`, each file compressed separately with gzip at level 9.

- **With the page** come `ui.js`, `ui.css` (one sheet for all seven) and the file of the element. A page with several elements downloads the shared files once.
- **Near the screen** means closer than half a window. `copy` and `heart` also wait until the page is idle. When nobody scrolls that far, the engine is not downloaded.
- **At the first use:** when somebody rests the pointer on the button, focuses it or presses it.
- **For a Copy button alone the engine is a lot.** With `data-plain`, which works on `copy` and `heart`, the page stays at the first column: the same states and the same look, drawn by CSS, with a simpler motion. Leave it out where the page has the engine anyway.

## Copy

```html
<div>
    <pre><code>npm install
npm run build</code></pre>
    <button type="button" data-ui="copy"><span>Copy code</span></button>
</div>
```

The button copies the `<pre>` or `<code>` that lies in the same parent. While it works it turns a spinner, then it shows a tick and "Copied", or a cross and "Not copied". It is as wide as its longest text from the start, so nothing around it moves.

| Attribute | What it does |
|---|---|
| `data-text="…"` | copies this text |
| `data-copy="#id"` | copies the value of this field, or the visible text of this element. `data-text` goes first |
| `data-done="Copied"` | the text after success. An empty one keeps the label, and a screen reader then hears nothing |
| `data-fail="Not copied"` | the text after a failure |
| `data-busy="Working"` | what a screen reader hears when a job takes longer than a second |
| `data-shrink` | while busy, the body of the button draws in to a circle round the spinner. The layout does not change |
| `data-plain` | without the engine, see [above](#what-a-page-downloads) |

- **The label** lies in an element of its own, for example a `<span>`. It is dimmed while the button works. A bare text in the button works too, but it does not change into "Copied".
- **An icon of your own:** an `<svg>` directly in the button replaces the two sheets.
- **Only an icon:** leave the label out and give the name in `aria-label="Copy the command"`. The button is a square then.
- **The states** stand in `data-state` on the button: `idle`, `busy`, `done`, `fail`. A job shorter than 0.15 s shows no spinner, and a spinner that has come stays for half a second. "Copied" stays for 1.6 s and "Not copied" for 2.4 s. A click while it works does nothing; a click on the outcome starts again. The button is never `disabled`, so it does not lose the focus.
- **Before the script** the button has its full look already, but a click in that moment is lost. For a button on the first screen shorten it with `<link rel="modulepreload" href="/wingbeat/ui/copy.js">`.
- **Copying needs https** (or `localhost`). Without it the button uses the older way of the browser, which some pages and browsers refuse; then it says "Not copied".

**Another job.** The button can wait for anything that gives a promise, for example a form being saved:

```html
<form>
    <label>Name <input name="name" value="Ada" required></label>
    <button type="button" id="save" data-ui="copy" data-done="Saved" data-fail="Not saved">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9M6 8.5l4 4 4-4M3.5 16.5h13" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
        <span>Save changes</span>
    </button>
</form>
<script type="module">
    document.querySelector('#save').addEventListener('ui:run', (e) => {
        const { form } = e.target;
        if (!form.reportValidity()) { e.preventDefault(); return; } // the browser says what is missing
        e.detail.wait(fetch('/save', { method: 'POST', body: new FormData(form) }).then((answer) => {
            if (!answer.ok) throw new Error(answer.statusText); // fetch() itself does not count a 404 or a 500 as a failure
        }));
    });
</script>
```

Keep `type="button"`: a `submit` would also send the form in the old way and leave the page. Enter in a field does that too, so stop it: `form.addEventListener('submit', e => e.preventDefault())`. Give the button an icon of its own, as above, because two sheets mean "copy".

A button that is made again in the middle of its job, by a patch or a framework, goes on with the same job.

| Event | When | `event.detail` |
|---|---|---|
| `ui:run` | after the click, before the job | `text`: what will be copied; you may replace it, also by a promise of a text. `wait(promise)`: do not copy, wait for this; several promises are waited for together. `preventDefault()` stops the job, and the button says nothing |
| `ui:done` | as soon as the job has succeeded | what the job gave: a list when it came through `wait()` |
| `ui:fail` | as soon as it has failed | the error |

All three bubble, so one listener on `document` can serve every button. A script has nothing to call: the attributes are read at the click. After a change of what lies in the button, its label or its `<svg>`, call [`mount(button)`](#from-a-script).

## Dial

```html
<div data-ui="dial" data-unit="%">
    <input type="range" id="humidity" name="humidity" min="0" max="100" value="68">
    <label for="humidity">Humidity</label>
</div>
```

Take hold of the ring and turn it, press anywhere on the scale, or use the keys of the slider. The middle does not hold a finger: there the page scrolls. Over a `<meter>` or a `<progress>` the dial only shows.

| Attribute | What it does | By default |
|---|---|---|
| `min`, `max`, `step`, `value` | on the control, as always; the scale fits them | those of the browser |
| `data-unit="%"` | stands beside the number, and a screen reader hears it with the value, over a `<meter>` and a `<progress>` too. An `aria-valuetext` of your own is left alone | nothing |
| `data-arc="0 360"` | where the scale begins and how far it goes, in degrees clockwise from the top; `0 360` is a full circle, `-90 180` the upper half | `-135 270` |
| `data-ticks="40"` | into how many parts the marks divide the scale | what fits the step and the size |

- **The caption** is any other element in the box. A `<label>`, as above, is the name of the control at the same time. With a `<small>` or without a caption give the control an `aria-label`.
- **The number:** whole numbers from 0 to 100 with whole steps roll like a counter, and on the way nobody reads a value that lies outside the old and the new one. Every other number (halves, thousands, below zero) is a plain text that is right at every moment. It has as many decimals as the step; with `step="any"` as many as a thousandth of the scale needs. It is written in the language of the page (`lang`).
- **Under a finger** the digits roll only as long as the numbers leave them time. From 25 numbers a second they change at once, because nobody could read them rolling. A plain text that changes now and then gives way softly, in 0.12 s.
- **A `<meter>` or a `<progress>`** rolls as long as its values are whole, so round them: `Math.round(100 * done / all)`. After the first fraction it stays a plain text. A `<progress>` without a value shows three dots. The dial does not show `low`, `high` and `optimum` of a `<meter>`; a screen reader still has them.
- **The size** is one rule of yours: `[data-ui="dial"] { inline-size: 11rem }`. Without it the dial is 13.75rem wide (220 px). Up to 223 px it is as sharp as the screen on phones too, larger ones are painted at density 2 at most.
- **Events** are those of the slider: `input` while it turns, and one `change` when it is let go.
- **`disabled`** on the control, or on a `<fieldset>` around it, dims the dial and stops it, also in the middle of a turn: the value stays where it was, and `change` comes once.

**Set by a script.** A browser does not announce `input.value = …`, so say it with `update()`. A `<meter>` and a `<progress>` need no call.

```html
<div data-ui="dial" data-unit="%" id="fan"><input type="range" value="20" aria-label="Fan"></div>
<button type="button" id="full">Full speed</button>
<script type="module">
    import { update } from '/wingbeat/ui/ui.js';

    const fan = document.querySelector('#fan');
    document.querySelector('#full').addEventListener('click', () => {
        fan.querySelector('input').value = 100;
        update(fan); // the ring glides there and the digits roll
    });
</script>
```

While somebody holds the ring, `update()` waits: the finger goes first.

## Lens

```html
<figure data-ui="lens">
    <img src="/photos/hills.webp" width="800" height="500" alt="Green hills at dusk">
    <figcaption>Hold the glass and move it</figcaption>
</figure>
```

A piece of glass over a photo or over an SVG of your own; `<picture>` and `srcset` work too. A mouse or a finger drags it. At the edge of the picture it holds back softly, and when it is let go it settles inside. Beside the glass a finger scrolls the page.

| Attribute | What it does | By default |
|---|---|---|
| `data-size=".4"` | the diameter, as a part of the shorter side of the picture | .4 |
| `data-at=".5 .5"` | where it lies: across and down, 0 to 1 | the middle |
| `data-follow` | it follows a mouse over the picture without pressing, and goes back when the mouse leaves. This is only a look: a drag writes the two ranges, a passing mouse does not | |
| `data-by`, `data-zoom`, `data-rim`, `data-split`, `data-blur`, `data-shine`, `data-shadow`, `data-light`, `data-colors` | the glass itself, see [A glass lens](guide.md#a-glass-lens) in the guide | |

**An SVG may move under the glass.** Anything with `data-move` works in it. Its first element has to be an opaque ground that covers the whole picture.

```html
<figure data-ui="lens" data-follow data-at=".7 .4">
    <svg viewBox="0 0 800 400" role="img" aria-label="A yellow sun rises and sinks over the sea">
        <rect width="800" height="400" fill="#bfe3f5"/>
        <circle data-move="float" data-by="60" cx="560" cy="190" r="60" fill="#ffd166"/>
        <path d="M0 260Q200 230 400 260T800 260V400H0z" fill="#1f5f86"/>
    </svg>
</figure>
```

- **For the keys** put two ranges into the box, the first one across, the second one down: `<input type="range" aria-label="Across"><input type="range" aria-label="Down">`. They are not seen, the glass shows their focus, and `input` and `change` come from them when somebody drags. Their values say where the glass lies, instead of `data-at`. After a drag it lies where the steps of the ranges allow it. A range that is `disabled` holds its direction; with both disabled the glass only lies there, and a finger scrolls the page. Without them the glass is decoration, and the picture needs only its `alt` or its `aria-label`.
- **It bends what the picture holds**, not the page around it, and it enlarges the pixels that are there: small text does not become readable under it.
- **A photo has to fill its box.** With `object-fit: contain` a band stays empty, the engine says so in the console, and the picture stays a plain one.
- **A photo from another server** needs the header `Access-Control-Allow-Origin`, because the engine reads its pixels. Without it the plain picture stays, with one line in the console.
- **`update(box)`** after a change of `data-size`, `data-at` or the glass. When only the drawing in your SVG has changed, `refresh(svg)` of the [engine](guide.md#javascript-api) is enough. Another file in the `<img>` is noticed by itself.

## Heart

```html
<label data-ui="heart"><input type="checkbox" name="like" aria-label="Like"></label>

<label data-ui="heart"><input type="checkbox" name="like" checked><span>Like</span></label>
```

When a person likes, a pen colours the heart in, it beats twice, and marks fly out beyond the button. When the like is taken back, the same pen goes back, also halfway. When the page sets it, there are no marks and no beat.

- **A checkbox** works in a form, without JavaScript, with Space, and sends `change`. In CSS a liked one is `[data-ui="heart"]:has(:checked)`.
- **Its name:** `aria-label` on the checkbox, or a text in the label.
- **A button** works too, but only with your script. The page changes `aria-pressed`, and the heart follows; there is nothing to call. A change within a second after the click still counts as the work of a person, so there is time to ask the server.

```html
<button type="button" data-ui="heart" id="like" aria-pressed="false" aria-label="Like"></button>
<script type="module">
    document.querySelector('#like').addEventListener('click', ({ currentTarget: button }) => {
        button.setAttribute('aria-pressed', button.getAttribute('aria-pressed') !== 'true');
    });
</script>
```

- **`update(box)`** is needed only after `input.checked = …` in a script.
- **`data-plain`**: without the engine, see [above](#what-a-page-downloads). The pen and the beat stay, the marks do not fly.
- **The size** is `--ui-size`.

## Pill

```html
<nav data-ui="pill" aria-label="Main">
    <a href="#home" aria-current="page"><span>Home</span></a>
    <a href="#search"><span>Search</span></a>
    <a href="#library"><span>Library</span></a>
</nav>
```

The marker lies on the item with `aria-current`, on the tab with `aria-selected="true"`, or on the label whose radio is checked. Change these as you do anyway, and the marker goes there. The edge ahead is faster than the one behind, and icons and texts change their colour exactly where the edge passes. Turned back on the way, it keeps its speed.

```html
<fieldset data-ui="pill">
    <legend>View</legend>
    <label><input type="radio" name="view" value="map" checked><span>Map</span></label>
    <label><input type="radio" name="view" value="list"><span>List</span></label>
</fieldset>
```

- **Items** are `<a>`, `<button>` and `<label>`, also in a `<ul>`. An icon alone needs a name: `<a href="/" aria-label="Home"><svg aria-hidden="true">…</svg></a>`. The `<legend>` is not seen, but read.
- **Another element of the set** in the row, for example a play button, is no item: it looks as it does elsewhere, and the marker never stops on it. An icon that is a scene of the engine stands still under the marker.
- **The keys** of radio buttons are the browser's. For tabs (`role="tablist"`) the arrow keys are your script, as in any other set of tabs.
- **Too many items** for the width scroll sideways, and the chosen one comes into sight. `flex-wrap: wrap` makes them wrap, `flex-direction: column` puts them under each other.
- **The shape:** `--ui-round: 99px` makes it round, `--ui-lift: 0` flat.
- **`update(box)`** is needed only after `radio.checked = true` in a script.
- **Copies.** The texts under the marker are a second row, in the other colour, inside our own node. They take over the font, the sizes and the spacing of your items; a rule that goes from parent to child (`li > a > b`) does not reach them, so give what lies in an item a class, `.badge { … }`. It is inert and hidden from screen readers, but a script that goes through `nav.querySelectorAll('a')` finds it too: use `nav.querySelectorAll('a:not(.wing-own a)')`.

## Play

```html
<audio id="song" src="/song.mp3" controls></audio>
<button type="button" data-ui="play" data-for="#song" aria-pressed="false" aria-label="Play"></button>
```

| Attribute | What it does |
|---|---|
| `data-for="#song"` | the `<audio>` or `<video>` that it plays. The sign shows what the sound really does, also when the song ends or somebody uses the keys of a headset. Without it your page changes `aria-pressed`, and the sign follows |
| `data-keep` | the browser's own controls stay beside the button |

Place the `<audio>` right before the button, as above: then it takes no room while the script is on its way. Anywhere else the browser's player shows first and goes when the button is ready, and what lies below moves up. If that happens within the first screen, hide the player yourself: `@media (scripting: enabled) { #song { display: none } }`.

- **A sound that starts pauses the others** that have such a button. Of several started at once the last one plays on.
- **The sign** is a triangle of two halves that part into two bars. Pressed again on the way, they turn round with the speed they have.
- **The name stays "Play"** in both states, because `aria-pressed` says the rest. A text in the button is a name too; it is not seen.
- **Events** are those of the sound: `play`, `pause`, `ended`.
- The `<audio>` has to be on the page before the button is made. After a change of `data-for` or `data-keep`, or when another `<audio>` has come under the same name, call [`update(button)`](#from-a-script). The old sound plays on without the button.

## Wave

```html
<audio id="tune" src="/song.mp3" controls></audio>
<button type="button" data-ui="play" data-for="#tune" aria-pressed="false" aria-label="Play"></button>
<div data-ui="wave" data-for="#tune" data-format="time" data-peaks="12 30 55 80 60 42 33 70 95 74 51 38 22 41 66 83 59 34 18 9">
    <input type="range" max="214" value="0" step="any" aria-label="Position in the song">
</div>
```

| Attribute | What it does |
|---|---|
| `data-peaks` | how loud the sound is from the beginning to the end, 0 to 100, best 48 to 120 numbers. Without them the marks are even, for example for a volume |
| `data-for="#tune"` | it goes along with this `<audio>` or `<video>`, and what a person sets is where it goes on |
| `data-format="time"` | screen readers hear "1 minute, 23 seconds" instead of 83, in the language of the page |

The control is the browser's own slider, lying over the picture: a finger, the keys, a form and screen readers work as always, with `input` and `change`. The painted handle stays under the pointer, also between the steps of the slider, and settles on the value when it is let go.

- **With a sound** the element writes the position into the slider once a second, and its `max` as soon as the length of the file is known. Until then `max` is yours: in a list of songs give it, together with `preload="none"` on the sounds, and nothing is downloaded before somebody plays one. The handle goes evenly, also where the browser says the time only 25 times a second. It waits for a sound that is late, and does not go back.
- **`update(box)`** after a script has changed `input.value`, `min`, `max`, `data-peaks`, `data-for` or `data-format`, or when another `<audio>` has come under the same name. While somebody holds the handle, `update()` and the sound do not move it.
- **The size:** as wide as its parent, 1.3 times `--ui-size` high. A narrower wave has fewer marks, not thinner ones.

**Where the peaks come from.** Make them once and write them into the page. Open a page of your site, paste this into the console and give it the address of the file:

```js
const peaks = async (address, count = 96) => {
    const sound = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await (await fetch(address)).arrayBuffer());
    const [wave, step] = [sound.getChannelData(0), sound.length / count];
    const tops = Array.from({ length: count }, (_, i) => wave.subarray(i * step, (i + 1) * step).reduce((top, v) => Math.max(top, Math.abs(v)), 0));
    return tops.map(v => Math.round(100 * v / Math.max(...tops))).join(' ');
};
console.log(await peaks('/song.mp3'));
```

## When something is missing

A file that did not arrive is asked for again when the next box needs it, after five seconds at the earliest. The HTML always shows the right state by itself. The scene of the engine only shows how it gets there, so nothing waits for it.

| | Without JavaScript | When the engine does not come | When nothing may move |
|---|---|---|---|
| `copy` | hidden, its place stays | it copies and says so; the tick and the cross are drawn by CSS | the end at once; three still dots while it works |
| `dial` | the slider, `<meter>` or `<progress>` of the browser in the middle of the plate, with the caption, without the number | it turns and shows the value, everything at once | the value at once |
| `lens` | the plain picture | the plain picture, one warning; nothing can be dragged, and the two ranges take no focus. The same without WebAssembly, but without our warning | the glass lies in its place and goes at once under a pointer |
| `heart` | the checkbox of the browser in the round button; it works in a form. A heart made of a `<button>` stays empty | the pen and the beat in CSS, no marks | full or empty at once |
| `pill` | the chosen item has the same cap | it never asks for the engine | the marker is there at once |
| `play` | with `data-for` the browser's own player and no button | it never asks | the sign changes at once |
| `wave` | the slider of the browser | it never asks | the handle is there at once |

- **"Nothing may move"** is `prefers-reduced-motion`, the [stop button](guide.md#signals-entrances-states) of the page, and a computer on which the engine has stopped because it could not keep up.
- **Forced colours** (high contrast on Windows): the elements take the colours of the system instead of yours, and the bodies get a border.
- **Right to left:** `copy`, `heart` and `pill` follow the layout. `wave` runs from right to left, and so does the range "across" of a lens. The dial turns clockwise and the play sign points to the right everywhere.
- **In print** the plain drawing shows.

## Accessibility

What you have to give:

- **A name for every control:** a `<label>`, a text in the button or `aria-label`. For a lens it is the `alt` or the `aria-label` of the picture. An `<svg>` beside a text gets `aria-hidden="true"`.
- **The texts in your language:** `data-done`, `data-fail` and `data-busy` of `copy`, and `lang` on the page for the numbers of `dial` and the times of `wave`.
- **A focus ring that is seen.** The elements bring none of their own: the ring is that of the browser or your `:focus-visible`, and it goes round the whole control. Only the glass of a lens draws one.
- **Contrast,** when you change the colours: at least 3:1 between a mark and what lies under it.

What the elements do:

- Everything we add is hidden from screen readers. They meet the control itself, with its role, its value and its state.
- `copy` says how it went through one `role="status"` for the whole page, a quarter of a second after the outcome. Several fast clicks on one button are one announcement, the outcomes of different buttons are said one after another. When modal dialogs are open, the region lies in the one opened last, because everything outside it is silent.
- Everything that can be dragged can also be pressed or moved with the keys. For a lens this takes the two ranges.
- Buttons are 44 px high unless you change `--ui-size`.

## Colours and sizes

Set these on `:root`, on a section or on one control. Any rule of yours wins over the defaults, and the defaults follow `color-scheme`: write `:root { color-scheme: light dark }` when your page has a dark look.

| Property | Light | Dark | |
|---|---|---|---|
| `--ui-ink` | `#14191b` | `#e8ece9` | marks, digits, text |
| `--ui-dim` | `#4f5a5c` | `#9aa8ab` | secondary text |
| `--ui-line` | `#7c8886` | `#66757b` | unlit marks, edges |
| `--ui-body` | `#f8faf9` | `#172027` | the surface of a control |
| `--ui-accent` | `#b32b15` | `#ff8a6b` | what reads the value, what is liked |
| `--ui-cap`, `--ui-on-cap` | the ink, the body | the same | a filled part (the Copy button, the play button, the marker) and what lies on it |
| `--ui-round` | `14px` | | corners of `copy` and `pill`; `play` is round unless you give `0px` |
| `--ui-size` | `44px` | | the height of a button; `wave` is 1.3 times as high |
| `--ui-lift` | `1` | | how strong the soft shadow and the lit edge are; 0 = flat |

```html
<style>
    .quiet { --ui-cap: #fffaf2; --ui-on-cap: #3b1d0f; --ui-accent: #a2401d; --ui-round: 99px; --ui-lift: 0 }
</style>
<div class="quiet"><button type="button" data-ui="copy" data-text="npm run build"><span>Copy command</span></button></div>
```

- **The accent has to suit the cap.** The tick of a Copy button is a mixture of `--ui-accent` and `--ui-on-cap`. On a strongly coloured `--ui-cap` the default accent can be hard to see (red on a full blue had about 2:1), so give both.
- **Write a unit:** `--ui-round: 0px`, not `0`, because the elements calculate with it.
- **With `prefers-contrast: more`** the defaults for `--ui-dim` and `--ui-line` are stronger.
- **A dark theme** needs no call: a change of `color-scheme`, of the colours of the system, and a class or an attribute on `<html>` or `<body>` are noticed. When a class deeper in the page changes the colours of a dial or a lens that is already there, call `mount(box)`.
- The rules of the elements have the weight of one attribute. A class of yours in a sheet after `ui.css` wins over them, a plain `button { … }` does not. The surface of `copy` is stronger: change it with `--ui-cap`.

## From a script

```js
import { mount, update } from '/wingbeat/ui/ui.js';
```

| Function | What it does |
|---|---|
| `update(box)` | shows what is true now, after a change that the browser does not announce |
| `await mount(box, options)` | makes an element, or makes it again; gives an object with `update()`, which works also after the element was made again, or `undefined` when something is wrong. `options` go to the element; none of the seven has any yet |

**You need not call anything** when boxes are added, moved or removed, when `data-ui` changes, when a control or a picture comes later than its box or is replaced, when a form is reset, and when the theme changes. The same goes for `aria-current`, `aria-selected` and `aria-pressed`, for `min`, `max` and `step` of a dial, for the value of a `<meter>` or `<progress>`, and for another file in the `<img>` of a lens.

**Call `update(box)`** after a script has set `input.value` or `input.checked`, and after a change of the `data-*` of a dial, a lens (all but `data-follow`), a play button or a wave.

**Call `mount(box)`** after `data-shrink` or `data-follow` has changed, and when the label or the icon of a Copy button has been replaced.

- On the box there is the class `is-ui` as long as the element works. Our own nodes lie at the end of the box and have the class `wing-own`. Yours are never moved, wrapped or emptied.
- When a page loads `ui.js` twice, from two addresses or in two bundles, the first copy does the work. The others hand their `mount()` and `update()` on to it.
- A shadow root is not searched, neither by `ui.js` nor by the engine. `mount()` on a box in a shadow root or in another document (an `<iframe>`) gives one warning and `undefined`, and the native control stays as it is.

## Frameworks and server patches

**Tried** in Chrome, Firefox and Playwright's WebKit, without any framework: boxes added and removed by a script, copied with `innerHTML`, patched so that our nodes disappear, and a new `<body>`, as Turbo brings it. The elements are found, made again and cleaned up by themselves.

**Not tried** with React, Vue, Svelte, htmx or Turbo themselves. From how the add-on works, three things matter:

1. **Load `ui.js` after hydration.** The elements add a node at the end of the box. When that happens before a framework has taken over the HTML from the server, it finds a node it does not know. An `import()` in an effect comes late enough.
2. **The class of the box may change.** A framework that changes `className` writes the whole attribute, and the class `is-ui` goes with it. It is put back before the next paint. A script that takes the class or our node away every time gets the box back as you wrote it, with one warning in the console.
3. **A value set by the framework** is a value set by a script, so call `update()` after it. In the other direction there is nothing to do: the dial writes the value the way the browser does and sends `input`, so a controlled input should hear it. We checked this with an imitation of how React guards its inputs, not with React.

A sketch for React, not run:

```jsx
const address = '/wingbeat/ui/ui.js';
const ui = () => import(/* @vite-ignore */ /* webpackIgnore: true */ address);

export function Dial({ label, value, onChange }) {
    const box = useRef(null);
    useEffect(() => { ui().then(({ update }) => update(box.current)); }, [value]);
    return (
        <div data-ui="dial" ref={box}>
            <input type="range" value={value} onChange={onChange} aria-label={label} />
        </div>
    );
}
```

`dist/ui/ui.d.ts` describes the functions and the events: `import type { UiRun } from 'wingbeat/ui'`. Checked with TypeScript 6.0 in its strict mode.

## Content-Security-Policy

The policy from the [guide](guide.md#content-security-policy) is enough for the whole set; for sounds add `media-src`. A page with only `pill`, `play` and `wave` needs `script-src 'self'; style-src 'self'` and nothing for WebAssembly or workers. Tried in Chrome with all seven on one page.

## Bundlers and copying the folder

The same rule as for the engine: **do not bundle it, serve the folder.** `ui.js` finds the files of the elements next to itself and the engine one folder up (`../wingbeat.js`), so copy the whole `dist` and keep it together. Both come from one version and are not meant to be mixed.

When bundled code needs `mount` or `update`, import it by address, so that the bundler leaves it alone:

```js
const address = '/wingbeat/ui/ui.js';
const { update } = await import(/* @vite-ignore */ /* webpackIgnore: true */ address);
update(document.querySelector('[data-ui]'));
```

With an import map for names with hashes, map all the files of `dist/ui` too. More about both in the [guide](guide.md#using-with-bundlers-and-frameworks).

## Limits

Measured on 2026-12-31 and 2027-01-01 in Chrome without a window and without a graphics card, on an Apple M4 Max that was busy with other work. Memory is that of the whole process of the page, as the system counts it.

**At rest nothing is painted**, however many there are. What remains is memory.

**A dial keeps its scene as long as it is near the screen.** On a dense screen a page with many of them is heavy:

| Dials on the page | 1× screen | 2× screen |
|---|---:|---:|
| 1 | 46 MB | 59 MB |
| 5 | 71 MB | 138 MB |
| 20 | 162 MB | 378 MB |

That is a few seconds after the start; twenty dials on the 2× screen begin with 403 MB. Twenty plain sliders took 27 MB on the 1× screen. With all twenty dials moving, one frame of the painter took 1.4 ms at 1× and 3.3 ms at 2×.

**Icons (`copy`, `heart`) are plain SVGs at rest,** and at most four of them are awake on a page. A fifth takes the place of the one unused for longest; when all four are at work, it moves with CSS. A scene goes to sleep six seconds after its last use. A slow mouse over 50 Copy buttons added 16 to 26 MB, most of it for a few seconds only, and 50 to 57 MB in a block with CSS columns. Over 50 hearts the page went from 28 MB to 67 at most, and to 51 after they had fallen asleep.

**Waves cost almost nothing:** forty of them took 33 MB, forty plain sliders 27.

**Not checked:** Safari itself and real phones (only Playwright's WebKit), screen readers by ear, a graphics card, a weak computer, and older browsers. The styles use `:has()`, `color-mix()`, `light-dark()` and container units; where `light-dark()` is missing, the light colours show, and without `CSS.registerProperty` (Firefox before 128) the play sign changes at once.

## What is not in the set

**A toggle**, because CSS does it better: seven lines, no script, and the browser's own checkbox underneath. It works from right to left and in forced colours, where the dot is a border and so stays visible. The colours are those of the set; on a page without `ui.css` write your own.

```html
<label><input class="toggle" type="checkbox" role="switch" checked> Notifications</label>
<style>
    .toggle { appearance: none; box-sizing: border-box; position: relative; inline-size: 52px; block-size: 32px; margin: 0; border: 2px solid; border-radius: 16px; vertical-align: middle; color: var(--ui-line); transition: color .2s, background-color .2s }
    .toggle::before { content: ""; position: absolute; inset-block-start: 4px; inset-inline-start: 4px; border: 10px solid; border-radius: 50%; transition: inset-inline-start .2s }
    .toggle:checked { color: var(--ui-body); border-color: var(--ui-ink); background-color: var(--ui-ink) }
    .toggle:checked::before { inset-inline-start: 24px }
    .toggle:active::before { border-inline-width: 12px; margin-inline: -2px }
    .toggle:disabled { opacity: .5 }
    @media (prefers-reduced-motion: reduce) { .toggle, .toggle::before { transition: none } }
</style>
```

**Cards that are dragged.** The motion is the easy part, and CSS does it. The hard part is HTML: moving a card with the keys, saying where it is now, scrolling while dragging. An engine for pictures has nothing to add there.

**An editor of easing curves.** Few pages need one, and a handle that goes in two directions takes two sliders each for the keys. It may come later.

**Rolling digits for any number.** The dial rolls 0 to 100. For a counter of your own, a strip of ten digits [led by a number](guide.md#led-by-a-number-data-lead) is in the guide.
