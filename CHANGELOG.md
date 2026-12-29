# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). Before 1.0 a minor version may change attributes and functions.

## [Unreleased]

## [0.1.0]

The first public version.

- Motions in attributes: `float`, `sway`, `spin`, `pulse`, `glow`, `blink`, `orbit`, `path`, `follow`, `keys`, `cue`, `scroll`, `burst`, `particles`, `wave`, `frames`.
- Special effects on the CPU: `mesh`, `aurora`, `fog`, `water`, `globe`, `swarm`, `fluid`, `relief`.
- `data-draw`, `data-each`, states, entrances, a frame for narrow screens, reduced motion.
- `play`, `pause`, `seek`, `refresh`, `scan`, `addMove`, `ground`, `poster`, `unveil`, `stats`.
- A pixel painter in a worker with a WebAssembly SIMD kernel, with fallbacks down to the plain SVG.
