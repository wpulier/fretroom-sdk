# Editable Fretroom assets

**[Start here to edit or replace a hand](HANDS.md)** · [Hand master](art/hand.blend) · [Runtime map](../src/hands/README.md)

The browser loads compact exports only. The hand master is independent of the guitar generator. Run `npm run hands:export` at the SDK root for hands. The guitar build below rewrites the instrument files.

## Rebuild the guitars

Use Node 24, Blender 4.5 LTS and a Python environment that can install the pinned packages. From this directory run the following commands. The builder writes generated meshes, including the four instrument masters, so keep hand edits in a separate working copy.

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

### Instrument sound

The electric recordings come from the clean Stratocaster notes of [EGFxSet](https://zenodo.org/records/7044411). That is the plain signal of the guitar, so [tools/electric.py](tools/electric.py) adds a clean amplifier and speaker, evens the loudness and writes `public/audio`. Download and unpack `Clean.zip` (431 MB), then run `python3 authoring/tools/electric.py PATH/TO/Clean` at the repository root. It needs numpy and ffmpeg. Another pickup is one option away, for example `--pickup Bridge --treble -2`. Run `npm run test:sound` after a change.

### Player proportion studies

[Acoustic](art/player-acoustic.blend) and [electric](art/player-electric.blend) use the SDK's posed geometry at 1.044 s of the C → Am → C study. The two files are editable posing references. The SDK still calculates motion from the host clock, the selected guitar and the hand controls.

Enable viewport overlays, select **Player**, and enter Pose Mode. Follow the chest through each clavicle, upper arm, forearm, palm and individual fingers. The pick has its own bone under the picking palm. Wrist and fingertip targets are optional. Raise the corresponding IK constraint influence and move its target to try a different reach. The files start in the measured pose with IK influence at zero. The rest pose here already contains skin compression, so use [the hand master](HANDS.md) for base topology and weight edits. Editing a study does not change the runtime.

To rebuild these two studies after updating the SDK assets, install dependencies at the repository root and run `BLENDER=/Applications/Blender.app/Contents/MacOS/Blender ./authoring/player.sh` there. This overwrites the two generated studies, so save manual edits under other names. It uses the SDK hand binaries, the same score fixture as the contact regression, and the two guitar masters. The build verifies that rotating either shoulder moves the corresponding hand and that returning to rest restores it.

See the [motion and reference study](guitar-motion-research.md) for the source review and remaining visual tests.

### Try the exports in the SDK

Copy the regenerated GLBs, JSON and contact maps from `public/models/` to the repository's `public/models/`. At the repository root run `npm run build`, `npm run test:contact`, and the [standalone scene checks](../examples/hand-review/README.md). Ensure the browser uses the new package when comparing edits. Verify both guitars after changing dimensions. Some rig offsets currently use a nominal six-string hand span.

### Sources and rights

See [ASSETS.md](../ASSETS.md), [the included MakeHuman notice](art/hand/hand-cc0.txt), the material attribution in [skin.mhmat](art/hand/skin.mhmat) and [the full credits](../public/credits/index.html). Both hands share one mesh adapted from Dan Ulrich’s CC0 male body in Blender Studio’s Human Base Meshes 1.4.1. The player’s head started with MakeHuman HM08 geometry and skin color. The studio environment is the same one used by the SDK. Guitar geometry, material generation, derived meshes and original hand edits use the project's asset terms. Private motion references are excluded.

[parts.json](parts.json) indexes the supported part IDs, studio replacements and hardware controls by SDK version. Regenerate it after a model rebuild with `node tools/inventory.mjs`. Exact pivots and attachment positions are in each exported model JSON.

The optional player uses a head and neck derived from the included MakeHuman asset. The exporter reads the original mesh and samples its texture through the local sharp dependency. The seated clothing, shoes and support geometry are procedural. The head is attached to the shoulder frame. Facial expressions and additional character proportions are outside this study.
