# Contributing

Thank you for wanting to help. Bug reports with a small SVG that shows the problem are the most useful thing you can send.

## Reporting a bug

Please give:

- the smallest SVG that shows it, ready to paste into a page,
- the browser and its version, the system, and the pixel density of the screen,
- whether the browser uses a graphics card (in Chrome: `chrome://gpu`, "Compositing"),
- what the console says (`wingbeat: …`) and what `await stats()` returns.

## Working on the code

You need Node 22 or newer. There is nothing to install.

```bash
npm test               # the kernel, the painter, the rhythm, the build, the documentation: some two minutes
npm run build          # after a change in src: writes dist and src/style.js
npm run numbers        # after a build: the sizes in the README, docs/internals.md and docs/ui.md
npm run serve          # http://localhost:8080/examples/
```

`dist` is in the repository, so that the engine can be used without a build. The tests fail when it does not match `src`: run the build and commit both.

[docs/internals.md](docs/internals.md) describes how the engine is divided and what to watch for when changing it. A few rules:

- **No dependencies**, also in the tools and tests. The one exception is `bench/`, which installs the libraries it compares.
- **Every change comes with a test** that fails without it. The painter is compared with an exact reference image, the browser tests with the plain SVG.
- **Speed is measured, not guessed**: CPU instructions in real frames, the old and the new version in turns.
- **A change that users will notice** gets a line under "Unreleased" in the [changelog](CHANGELOG.md).
- **Plain SVG first.** Whatever you add, the picture has to look right without JS and with reduced motion.
- **In Wingbeat UI the native control comes first.** An element keeps the value, the name, the focus and the keys of the `<button>` or `<input>` in it. How one is made: [an element of your own](docs/internals.md#an-element-of-your-own).

### Browser tests

```bash
npm run test:chrome
npm run test:firefox
npm run test:webkit
```

They start browsers without a window, in disposable profiles. The engine takes some minutes, Wingbeat UI about a quarter of an hour.

- Chrome and Firefox are taken from their usual places; `CHROME=/path` and `FIREFOX=/path` point elsewhere.
- WebKit comes from Playwright: `npm install -g playwright && npx playwright install webkit`, or `PLAYWRIGHT=/path/to/playwright`.
- The tests of Wingbeat UI alone: `node tests/run.mjs chrome ui/`, one element: `node tests/ui/dial.test.mjs chrome`.
- Some tests measure time, so close other heavy programs, and repeat a failed test alone: `node tests/browser.test.mjs chrome "part of its name"`.

### The kernel

`kernel/kernel.c` needs compiling only after a change in it: clang with the wasm32 target and `wasm-ld` (on a Mac: `brew install llvm`, and the linker comes with Rust). `CLANG=/path` and `WASM_LD=/path` point to them. Then run `kernel/build.sh` and `npm run build`. The result goes into the `KERNEL` lines in `src`; do not edit those by hand.

## Pull requests

One change per pull request, with a description of what was wrong and how you checked it. By sending one you agree to publish your work under the [MIT licence](LICENSE).
