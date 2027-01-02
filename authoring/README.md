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

[Acoustic](art/player-acoustic.blend) and [electric](art/player-electric.blend) use the SDK's posed geometry at 1.044 s of the C → Am → C study. The player ends at the neck and the hips, where the page fades it out. The two files are editable posing references. The SDK still calculates motion from the host clock, the selected guitar and the hand controls.

Enable viewport overlays, select **Player**, and enter Pose Mode. Follow the chest through each clavicle, upper arm, forearm, palm and individual fingers. The pick has its own bone under the picking palm. Wrist and fingertip targets are optional. Raise the corresponding IK constraint influence and move its target to try a different reach. The files start in the measured pose with IK influence at zero. The rest pose here already contains skin compression, so use [the hand master](HANDS.md) for base topology and weight edits. Editing a study does not change the runtime.

To rebuild these two studies after updating the SDK assets, install dependencies at the repository root and run `BLENDER=/Applications/Blender.app/Contents/MacOS/Blender ./authoring/player.sh` there. This overwrites the two generated studies, so save manual edits under other names. It uses the SDK hand binaries, the same score fixture as the contact regression, and the two guitar masters. The build verifies that rotating either shoulder moves the corresponding hand and that returning to rest restores it.

See the [motion and reference study](guitar-motion-research.md) for the source review and remaining visual tests.

### Try the exports in the SDK

Copy the regenerated GLBs, JSON and contact maps from `public/models/` to the repository's `public/models/`. At the repository root run `npm run build`, `npm run test:contact`, and the [standalone scene checks](../examples/hand-review/README.md). Ensure the browser uses the new package when comparing edits. Verify both guitars after changing dimensions. Some rig offsets currently use a nominal six-string hand span.

### Sources and rights

See [ASSETS.md](../ASSETS.md), [the included MakeHuman notice](art/hand/hand-cc0.txt), the material attribution in [skin.mhmat](art/hand/skin.mhmat) (both from the head that the player had until 3.8.1, which nothing uses now) and [the full credits](../public/credits/index.html). Both hands share one mesh adapted from Dan Ulrich’s CC0 male body in Blender Studio’s Human Base Meshes 1.4.1. The studio environment is the same one used by the SDK. Guitar geometry, material generation, derived meshes and original hand edits use the project's asset terms. Private motion references are excluded.

[parts.json](parts.json) indexes the supported part IDs, studio replacements and hardware controls by SDK version. Regenerate it after a model rebuild with `node tools/inventory.mjs`. Exact pivots and attachment positions are in each exported model JSON.

The optional player is procedural. The sleeves are cut like cloth. The trunk grows out of both shoulders in one piece, the legs are plain shapes, and there is no head.

## Playback layers and evaluation

Keep the original middle steel layer and processed electric notes as a frozen comparison and fallback. Run `python3 -B authoring/tools/voice-bank.py STEEL.zip Clean` after preparing the original index. This uses FFmpeg and NumPy. The steel source is the [Meta Steel Guitar v1.0.0 OGG archive](https://github.com/facebookincubator/Meta-open-sound/releases/tag/meta-steel-guitar-v1.0.0) under CC0. Use velocities 1 and 3 from the same strings and positions as layer 2. For frets 16 through 20 keep all three native layers. Use the optional `--upper-only` flag to regenerate just those 90 recordings. SHA-256 is `a06baf193497ba36f20ccb67018e9f106155ad5e4f81d8a672530498038f68ed`.

Rebuild the middle layer of the low E at fret 14 with `python3 -B authoring/tools/steel-mode.py STEEL.zip` after generating the bank. Its fundamental was about 20 cents flat while harmonics two through four were close to pitch. The repair shifts only the lowest mode. The browser tests measure all steel layers and check the rendered note during decay.

The additional electric notes use the clean neck, middle and bridge pickups of EGFxSet under CC BY 4.0. The source WAV files for this build came from the [dataset mirror](https://huggingface.co/datasets/taohu/egfxset/blob/6b50483af117fb0f6066e9a844beb0705123674c/data/train-00002-of-00013.parquet), SHA-256 `2267ca8902144d852687ebb5d058fb8eca98af1634202a4004735ba6bcd66105`. Extract the audio bytes of each pickup into `Clean/{Neck,Middle,Bridge}/{string}-{fret}.wav`. Normalization, high-pass filtering, attack alignment and fades happen before encoding. The player applies pitch correction and the shared amplifier. Keep the [credits](../public/credits/index.html) in the distribution.

Pass `--electric-only` to rebuild all 414 dry pickup files. Prepare three separate recorded attacks per position. The pickup processing balances the first six string modes over time and stabilizes drifting fundamentals while retaining the original attack. A soft limit on compensation lets the natural decay through. The player chooses strikes by visit to the same string and fret, independent of seeks, and models magnetic coupling before amplification. These contacts come from different pickup positions. They are not a controlled set of velocity layers. The recipe uses only isolated source notes. The browser sound test measures all six strings through fret 22, checking the first six partials in 100 ms windows starting at 35, 300 and 830 ms. It also checks onset, tuning, audible upper partials and natural decay.

See the [private listening protocol](audio-review.md) for controlled comparisons, annotated measurements, ballot handling and the release gate.
