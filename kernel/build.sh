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
"$CLANG" --target=wasm32 -O2 -fno-unroll-loops -fno-vectorize -fno-slp-vectorize -ffast-math -msimd128 -mbulk-memory -ffreestanding -fno-builtin-memset -nostdlib -Wall -Wno-unknown-pragmas -c kernel.c -o "$TMP/k.o"
# The first page of memory: the shared image and sine (kernel.c), then separate constants and stacks (the largest frame has 192 B).
base=5120
build() { # file, end of its place in memory, functions
    local file="$1" end="$2"
    shift 2
    "$LD" --no-entry --import-memory --strip-all --compress-relocations -z stack-size=2048 --global-base="$base" "${@/#/--export=}" "$TMP/k.o" -o "$TMP/k.wasm"
    python3 embed.py "$TMP/k.wasm" "../src/$file.js" "$end"
    base="$end"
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
