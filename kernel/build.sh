#!/bin/bash
# Compiles kernel.c to WebAssembly SIMD and pastes the kernels into the files in src.
# Needed only after changing kernel.c: clang with the wasm32 target (brew install llvm) and a linker (rust-lld from rustup, or wasm-ld).
# Without automatic vectorisation: the kernel is written with vectors by hand, and the compiler bloated short loops at the edges (by 12 KB, and by a
# quarter more instructions when rotating sprites).
set -euo pipefail
cd "$(dirname "$0")"
CLANG="${CLANG:-/opt/homebrew/opt/llvm/bin/clang}"
LD="${WASM_LD:-$(command -v wasm-ld || ls ~/.rustup/toolchains/*/lib/rustlib/*/bin/gcc-ld/wasm-ld 2>/dev/null | head -1)}"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
FLAGS=(--target=wasm32 -O2 -fno-unroll-loops -fno-vectorize -fno-slp-vectorize -ffast-math -msimd128 -mbulk-memory -ffreestanding -fno-builtin-memset -nostdlib -Wall -Wno-unknown-pragmas)
STACK=2048
"$CLANG" "${FLAGS[@]}" -c kernel.c -o "$TMP/k.o"
# The first 72 KiB of memory (top in ../src/pixels.js): the shared image and sine (kernel.c), then a separate place for the constants and the stack
# of each kernel (the largest frame has 192 B).
base=5120
build() { # file, end of its place in memory, functions
    local file="$1" end="$2"
    shift 2
    "$LD" --no-entry --import-memory --strip-all --compress-relocations -z stack-size="$STACK" --global-base="$base" "${@/#/--export=}" "$TMP/k.o" -o "$TMP/k.wasm"
    python3 embed.py "$TMP/k.wasm" "../src/$file.js" "$end"
    base="$end"
}
# The kernel of an add-on has no fixed place, because nobody knows how many of them a page will have: it is position-independent, and JS tells it where
# its constants and its stack lie (ROOM in the file, see start in pixels.js). No --compress-relocations: with it the linker (LLD 20) crashes on the
# address of a constant.
addon() { # file, functions
    local file="$1"
    shift
    "$CLANG" "${FLAGS[@]}" -fPIC -fvisibility=hidden -c kernel.c -o "$TMP/p.o"
    "$LD" -shared --experimental-pic --no-entry --import-memory --strip-all "${@/#/--export=}" "$TMP/p.o" -o "$TMP/k.wasm" 2> "$TMP/log" || { cat "$TMP/log"; exit 1; }
    python3 embed.py "$TMP/k.wasm" "../src/$file.js" "$STACK" addon
}
build pixels   8192 target clip restore premultiply map_runs sprite touch shadow columns reveal gaps affine pane hush queue merge both contrast settle
build fields  16384 setup pack spread blit stir pile wipe smooth expose
build effects 24576 between aurora fog
build swarm   32768 weights swarm rub
build fluid   40960 fluid pour
build water   49152 water pond
build globe   57344 dense globe
build relief  65536 normals survey sweep relief
build snowflake 69632 flake plant grow colour etch ribs shine drift
build morph   73728 morph
# After the last of them pixels.js (top) and tests/kernel.test.mjs (FREE) start the buffers of a scene.
addon ui/lens-paint lens frost
