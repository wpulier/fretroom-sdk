#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
out="${1:-test-results/study}"
mkdir -p "$out/three/examples"
cp examples/hand-review/* "$out/"
cp -R node_modules/three/build "$out/three/"
cp -R node_modules/three/examples/jsm "$out/three/examples/"
cp node_modules/three/LICENSE "$out/three/"
mkdir -p "$out/sdk"
tar -xzf "dist/downloads/fretroom-guitar-$(node -p "require('./sdk-manifest.json').version").tgz" --strip-components=1 -C "$out/sdk"
