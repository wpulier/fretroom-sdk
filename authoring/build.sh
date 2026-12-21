#!/bin/sh
set -eu
cd "$(dirname "$0")"
: "${BLENDER:=/Applications/Blender.app/Contents/MacOS/Blender}"
: "${PYTHON:=python3}"
mkdir -p src public/models evidence
"$PYTHON" tools/hand_asset.py
"$BLENDER" --background --factory-startup --python-exit-code 1 -P tools/atelier.py -- --from-master
"$BLENDER" --background --factory-startup --python-exit-code 1 -P tools/rig.py
"$BLENDER" --background --factory-startup --python-exit-code 1 -P tools/model.py -- gallery trial
node tools/export.mjs --trial
node tools/contact.mjs
node tools/inventory.mjs
