#!/bin/sh
# Only needed when changing skin.c. Zig 0.14.1 produces the checked-in kernel.
set -eu
cd "$(dirname "$0")/../.."
out=src/hands/assets/skin.wasm
"${ZIG:-zig}" cc -target wasm32-freestanding -nostdlib -msimd128 \
  -ffp-contract=off -O3 -Wl,--no-entry -Wl,--export=__heap_base \
  -Wl,--strip-all -o "$out" authoring/tools/skin.c
chmod 644 "$out"
