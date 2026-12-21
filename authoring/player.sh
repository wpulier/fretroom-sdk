#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
: "${BLENDER:=/Applications/Blender.app/Contents/MacOS/Blender}"
node --experimental-strip-types authoring/tools/player.mjs
for model in electric acoustic; do
  "$BLENDER" --background --factory-startup --python-exit-code 1 -P authoring/tools/player.py -- "$model"
done
