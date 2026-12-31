# Wingbeat UI

Controls whose motion is made with Wingbeat: an add-on, not finished yet. It lies in `dist/ui`, next to the engine, and a page that does not load it downloads nothing more.

```html
<link rel="stylesheet" href="/wingbeat/ui/ui.css">
<script type="module" src="/wingbeat/ui/ui.js"></script>

<button type="button" data-ui="copy" data-text="npm run build"><span>Copy code</span></button>
```

The `<link>` is needed: the sizes have to be there before the script. `ui.js` finds `data-ui` on the page, also in what is added later, and downloads the file of each element it finds. Your own HTML stays the control, with its value, its name, its focus and its events; the add-on only gives it its look and its motion.

| `data-ui` | What it is | Moves with |
|---|---|---|
| `copy` | a button that copies a text and shows how it went | the engine |
| `dial` | a range turned like a knob | the engine |
| `lens` | a dome of glass over a picture | the engine |
| `heart` | liked or not | the engine |
| `pill` | links with a marker that travels | CSS |
| `play` | play and pause | CSS |
| `wave` | a slider in the shape of a sound | CSS |

## Colours and sizes

Set these on `:root`, on a section or on one control. Any rule of yours wins over the defaults, and the defaults follow `color-scheme`.

| Property | Light | Dark | |
|---|---|---|---|
| `--ui-ink` | `#14191b` | `#e8ece9` | marks, digits, text |
| `--ui-dim` | `#4f5a5c` | `#9aa8ab` | secondary text |
| `--ui-line` | `#7c8886` | `#66757b` | unlit marks, edges |
| `--ui-body` | `#f8faf9` | `#172027` | the surface of a control |
| `--ui-accent` | `#b32b15` | `#ff8a6b` | what reads the value, what is liked |
| `--ui-cap`, `--ui-on-cap` | the ink, the body | the same | a filled part and what lies on it |
| `--ui-round` | `14px` | | corners |
| `--ui-size` | `44px` | | the height of a button |
| `--ui-lift` | `1` | | how strong the soft shadow and the lit edge are; 0 = flat |

## From a script

```js
import { mount, update } from '/wingbeat/ui/ui.js';
```

| Function | What it does |
|---|---|
| `await mount(box, options)` | makes an element, or makes it again with other options; boxes on the page are found without it |
| `update(box)` | after a change that the browser does not announce: `input.value` set by a script, new `data-*` on the box |
