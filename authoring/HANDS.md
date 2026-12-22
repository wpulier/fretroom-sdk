# Edit a Fretroom hand

[Play the current rig](https://wpulier.github.io/fretroom-sdk/editor.html?program=motion&clip=Pattern&style=travis) · [Get the 3.6.0 Blender files](https://github.com/wpulier/fretroom-sdk/releases/download/v3.6.0/fretroom-hands-3.6.0.zip) · [Runtime map](../src/hands/README.md)

Open the files in Blender 4.5 LTS. You can inspect, pose and sculpt either hand offline. To put an edit into the browser, use a [checkout of the SDK](https://github.com/wpulier/fretroom-sdk). Put edited masters back in `authoring/art/` under the same filenames.

| I want to change | Open | Select |
| --- | --- | --- |
| Thumb pad, nail, finger web or pick grip | [picking-hand.blend](art/picking-hand.blend) | **Performer** for shape and weights, **Picking rig** for pose |
| Pressure, curled fingers or reach on the neck | [fretting-hand.blend](art/fretting-hand.blend) | **fret.skin** for shape and weights, **fret.rig** for pose |
| Whole-arm alignment on a guitar | [player-acoustic.blend](art/player-acoustic.blend) or [player-electric.blend](art/player-electric.blend) | **Player** in Pose Mode. Both files are generated snapshots |

## Compare against the shipping hands

| View | Acoustic | Electric |
| --- | --- | --- |
| Picking, hybrid and strum | [Three angles](previews/acoustic-pick.jpg) | [Three angles](previews/electric-pick.jpg) |
| Thumb load and release | [Three angles](previews/acoustic-thumb.jpg) | [Three angles](previews/electric-thumb.jpg) |
| Pressure, barre, bend and crossing | [Three angles](previews/acoustic-fret.jpg) | [Three angles](previews/electric-fret.jpg) |

Run `npm run hands:review` with Chrome installed. It builds the SDK, renders the same six sheets at fixed camera angles and times, and writes them to `test-results/technique-views/`. It leaves the reference sheets untouched. Review the images before updating them for a new release.

## Make a first edit

1. Save a copy or work on a branch. Select the armature in the Outliner and enter Pose Mode. If bones are hidden, enable viewport overlays. Frame a selection with Numpad Period.
2. On the picking hand, use the Dope Sheet’s Action Editor to compare **Fingerstyle**, **Wide pinch**, **Flatpick · open** and **Flatpick · closed**. For fretting, select a fingertip target and raise the corresponding IK constraint influence to preview a reach. Set it back to zero for direct control.
3. Switch to Rest Position in Armature Data Properties. Sculpt the mesh in local millimetres or paint its bone weights. Apply any geometry modifiers you want baked. Leave the Armature modifier intact. Save. The exporter reads the rest mesh and edit bones. Pose Mode, constraints and animation actions stay in Blender.
4. In the SDK root, run the following with Node 24 and Python 3.9 or newer. Blender is needed only for asset work. Set the `BLENDER` environment variable to the executable if Blender is outside the Mac default location and your PATH.

```sh
npm ci --ignore-scripts
npm run hands:export -- picking
npm run hands:check
npm run dev
```

Use `-- fretting` for the other hand or omit the argument to export both. In PowerShell, set the executable with `$env:BLENDER = 'C:\Program Files\Blender Foundation\Blender 4.5\blender.exe'`. On macOS or Linux, use `export BLENDER="/path/to/blender"`.

5. Open [local Travis picking](http://127.0.0.1:5193/editor.html?program=motion&clip=Pattern&style=travis). Inspect string 6 and string 4 at load, release and recovery. Orbit underneath. Try a wide pinch, flatpick, strum and hybrid grip on both guitars. Inspect finger separation and the contact side of the thumb. For fretting, compare a barre, bend, slide and chord change. After another export run `npm run build` in a second terminal and reload.
6. Run `npm run test:contact`, `npm run test:picking-rig` and `npm run test:thumb`. Use `npm run hands:studies` to regenerate both player scenes from the editor’s saved exports. This rewrites the two **player-** files. Save personal poses elsewhere.

Commit the edited master, its binary in [src/hands/assets](../src/hands/assets/), the generated `sources.json` and refreshed player scenes together. The build verifies the source and binary hashes without launching Blender. The read-only `hands:check` additionally exports into a temporary directory and compares every byte. Use Blender 4.5.9 to reproduce 3.6.0.

## Replace an entire hand

Use the existing armature as a template. Retopology and new vertex ordering are allowed. Transfer the weight groups and point attributes from the old surface to the new surface, preserve the object names, and rebind to the armature. Keep the mesh and rig in the same local frame. The palm extends toward +X and the back of the hand faces +Z. The picking side is mirrored by the runtime. Avoid applying a second mirror.

| Contract | Picking | Fretting |
| --- | --- | --- |
| Bone and vertex group names | `Palm`, `Forearm`, `Thumb`, `Index`, `Middle`, `Ring`, `Little` with digit suffixes `.0`, `.1`, `.2` | `palm`, `arm`, `thumb`, `index`, `middle`, `ring`, `pinky` with digit suffixes `.1`, `.2`, `.3` |
| Point attributes | Float `Flush` and `Plate` for skin and nail masks | Byte color `Skin` with nail mask in alpha |
| Rest mesh in 3.6.0 | 62,635 vertices | 27,849 vertices |

Each chain has three connected segments. Keep the hinges inside the knuckles and the palm head at the wrist. The strongest weight identifies the anatomical region for several contact calculations. Every vertex needs a valid influence. Four weights per vertex are retained. Stay within 65,535 vertices per hand including nails. The picking master has room for 2,900 more vertices.

For a different bone count, a new coordinate system or a larger mesh, update [the exporter](tools/export_hands.py), [asset validation](../tools/check-hand-asset.mjs), [runtime readers](../src/hands/), [GPU passes](../src/hands/compute.ts) and [the study builder](tools/player.py) together. After moving joint centres or changing proportions, revisit grip offsets and contact distances. A successful import alone says nothing about how natural a new hand looks.

## What to keep private

Keep personal footage, reference boards and unlicensed scans outside the repository. Include source, license and modification notes for any replacement. Read [asset terms](../ASSETS.md) before distributing changes. Blender files and build tools stay out of the browser package.
