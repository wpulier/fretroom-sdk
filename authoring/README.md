# Editable Fretroom assets

The SDK runs from the compact exports in the repository's `public/models`, `src/hand.bin` and `src/picking-hand.bin`. This folder contains the production inputs and Blender masters for local editing. The package builder excludes it.

## Rebuild in a fresh working copy

Use Node 24, Blender 4.5 LTS and a Python environment that can install the pinned packages. From this directory run the following commands. The builder writes generated meshes, including the five Blender masters, so keep hand edits in a separate working copy.

```sh
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
PYTHON=.venv/bin/python BLENDER=/Applications/Blender.app/Contents/MacOS/Blender ./build.sh
```

The build uses the included material maps and environment. Run `.venv/bin/python tools/wood.py` and `.venv/bin/python tools/timber.py` here first to regenerate the wood bakes after editing grain parameters. Run `tools/model.py` in background Blender with the additional arguments `-- gallery render` to produce Cycles reference views. Model generation places the nut at the origin. In SDK space, X increases from bass to treble, Y points out of the fingerboard and Z runs toward the bridge. Local coordinates are millimeters.

### Instrument source

Edit [art/spec.json](art/spec.json) to change the scale, board radius, neck widths, outer string span, bass and treble action, neck relief, six gauges in thousandths of an inch, compensation or fret count. The width and span pairs set the taper and spacing. [tools/model.py](tools/model.py) builds the necks, materials, standard assets and attachment frames. [tools/gallery.py](tools/gallery.py) builds the full bodies. The `acoustic` and `electric` masters each have a `-studio` counterpart. Change the generators to retain changes across builds.

The `trial` option produces a separate shorter acoustic with altered span and blue-green inlays. Inspect `art/modified.glb` and `art/acoustic-trial.json`. [tools/export.mjs](tools/export.mjs) compares unoptimized and optimized assets, checks names, pivots, axes, limits, fret frames and texture assignments and validates glTF. Reports go to `evidence/export.json`. Compare manifests and geometry, since exporter ordering can change file hashes.

### Picking hand

The [picking-hand master](art/picking-hand.blend) adapts Dan Ulrich’s CC0 hand. It has a continuous forearm, palm, web and finger surface with five separate nail shells. Pose the picking rig in Blender. The SDK solves the same three links per digit at playback time. Local units are millimetres. The palm points along +X, with +Z toward the back of the hand.

Edit the mesh, bone positions and skin weights in the master, then save it. From this folder, export with Blender 4.5.

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 -P tools/atelier.py -- --from-master
```

The exporter reads the saved master with the pose modifier disabled. Keep the Performer mesh, Picking rig, Palm and Forearm groups, three bones for each digit, and the Flush and Plate point attributes. The runtime uses up to four bone weights per vertex and 16-bit triangle indices. The export goes straight to `../src/picking-hand.bin`. Rebuild the SDK to use it. The exporter reads the saved sculpt and never replaces it.

The Action Editor contains four single-frame poses in palm space. Choose **Flatpick · closed**, **Flatpick · open**, **Wide pinch** or **Fingerstyle** at frame 1. The SDK evaluates the finger arcs, soft tissue and contact deformation at runtime. The Blender actions show the joint poses before runtime correction. The flatpick flexion angles, rest spread and orientation in blade space are in [pick-arch.ts](../src/pick-arch.ts). The thumb has one metacarpal and two phalanges. Preserve its saddle, knuckle and interphalangeal pivots when resculpting the pad. See the [asset provenance](../ASSETS.md).

### Fretting hand

[art/hands.blend](art/hands.blend) contains two pose rigs, a shared bind mesh with four influences per vertex and a Skin color attribute whose alpha holds the nail mask. The 17 bones per hand are the arm, palm and three segments of each of five digits. In Pose Mode, rotate bones directly or turn up the distal bone's IK influence and move its named target. Leave influence at zero for direct control. Pose previews stay local to Blender. The app supplies joint motion, compression, pick handling and surface shading at runtime.

To use mesh, weight, rest-joint or vertex color edits, save the file and run the following from this folder. Export reads the fretting bind mesh. The picking hand uses its own asset. Keep the bone and vertex group names, a connected chain for every digit and fewer than 65,536 vertices.

```sh
mkdir -p src
/Applications/Blender.app/Contents/MacOS/Blender -b art/hands.blend --python-exit-code 1 -P tools/rig.py -- --export
cp src/hand.bin ../src/hand.bin
```

To regenerate the base from the included HM08 inputs, run `.venv/bin/python tools/hand_asset.py` and use `tools/rig.py` in background Blender without the export switch. The renderer uses the same joint and color layout. Editing or requantizing weights can change the binary. For reproducibility the default build uses the direct exporter.

### Player proportion studies

[Acoustic](art/player-acoustic.blend) and [electric](art/player-electric.blend) use the SDK's posed geometry at 1.044 s of the C → Am → C study. The two files are editable posing references. The SDK still calculates motion from the host clock, the selected guitar and the hand controls.

Enable viewport overlays, select **Player**, and enter Pose Mode. Follow the chest through each clavicle, upper arm, forearm, palm and individual fingers. The pick has its own bone under the picking palm. Wrist and fingertip targets are optional. Raise the corresponding IK constraint influence and move its target to try a different reach. The files start in the measured pose with IK influence at zero. The rest pose here already contains skin compression, so use [the neutral rig](art/hands.blend) for base topology and weight edits. Editing a study does not change the runtime.

To rebuild these two studies after updating the SDK assets, install dependencies at the repository root and run `BLENDER=/Applications/Blender.app/Contents/MacOS/Blender ./authoring/player.sh` there. This overwrites the two generated studies, so save manual edits under other names. It uses the SDK hand binary, the same score fixture as the contact regression, and the two guitar masters. The build verifies that rotating either shoulder moves the corresponding hand and that returning to rest restores it.

See the [motion and reference study](guitar-motion-research.md) for the source review and remaining visual tests.

### Try the exports in the SDK

Copy the regenerated GLBs, JSON and contact maps from `public/models/` to the repository's `public/models/`, and the hand binary into the repository's `src/`. At the repository root run `npm run build`, `npm run test:contact`, and the [standalone scene checks](../examples/hand-review/README.md). Ensure the browser uses the new package when comparing edits. Verify both guitars after changing dimensions. Some rig offsets currently use a nominal six-string hand span.

### Sources and rights

See [ASSETS.md](../ASSETS.md), [the included MakeHuman notice](art/hand/hand-cc0.txt), the material attribution in [skin.mhmat](art/hand/skin.mhmat) and [the full credits](../public/credits/index.html). The HM08 topology, skeleton, weights and diffuse map supply the starting mesh and colors. The studio environment is the same one used by the SDK. Guitar geometry, material generation, derived meshes and original hand edits use the project's asset terms. Private motion references are excluded.

[parts.json](parts.json) indexes the supported part IDs, studio replacements and hardware controls by SDK version. Regenerate it after a model rebuild with `node tools/inventory.mjs`. Exact pivots and attachment positions are in each exported model JSON.

### Opposition and thumb flexion

The separate [opposition master](art/opposition.blend) contains independent mesh data on `pick.skin` and `fret.skin`. Keep the original vertex order. Edit the Oppose and Flex shape keys in rest space. These keys currently affect the picking side only. The original rig remains available in `art/hands.blend`.

The master was saved with Blender 5.3.1. To re-export an edited master from this directory, use a compatible Blender version or a Python environment with the matching bpy module and NumPy.

```sh
blender -b art/opposition.blend --python-exit-code 1 --python tools/opposition.py
python3 tools/player_detail.py
cd ..
npm run test:thumb
npm run build
```

The optional `--seed` argument to the Python script rebuilds the master from the original rig and replaces its sculpted keys. Run that operation only in a disposable copy. A normal export validates the source basis, triangle indices, correspondence with the runtime mesh and displacement limits. The payload uses micrometre offsets at stable vertex indices. The browser blends the keys in millimetres before skinning. The shipping rig has its own painted weights. The build checks the source hash and the common joint, position and triangle digest in `tools/check-hand-asset.mjs`. Inspect correspondence before changing a digest when revising the topology.

The optional player uses a head and neck derived from the included MakeHuman asset. The exporter reads the original mesh and samples its texture through the local sharp dependency. The seated clothing, shoes and support geometry are procedural. The head is attached to the shoulder frame. Facial expressions and additional character proportions are outside this study.
