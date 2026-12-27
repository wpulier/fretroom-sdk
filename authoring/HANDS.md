# Edit a Fretroom hand

[Play the current rig](https://wpulier.github.io/fretroom-sdk/playground.html?program=motion&clip=Pattern&style=travis) · [Get the 3.13.0 Blender files](https://github.com/wpulier/fretroom-sdk/releases/download/v3.13.0/fretroom-hands-3.13.0.zip) · [Runtime map](../src/hands/README.md) · [What went wrong, and the way to 9 of 10](hands-history.md)

Open the files in Blender 4.5 LTS. One hand serves both sides. The player mirrors it for the picking side, so an edit reaches both. To put an edit into the browser, use a [checkout of the SDK](https://github.com/wpulier/fretroom-sdk) and save the master back to `authoring/art/hand.blend`.

| I want to change | Open | Select |
| --- | --- | --- |
| Shape, creases, nails or skin weights | [hand.blend](art/hand.blend) | **Cage** for form and weights, **Skin** for fine detail |
| How flesh bulges and folds as a joint bends | [hand.blend](art/hand.blend) | **Cage**, Shape Keys. Each key follows one joint of one digit |
| Joint positions, hinge directions and limits | [hand.blend](art/hand.blend) | **Rig**. Move joints in Edit Mode, limits are bone constraints |
| Whole-arm alignment on a guitar | [player-acoustic.blend](art/player-acoustic.blend) or [player-electric.blend](art/player-electric.blend) | **Player** in Pose Mode. Both files are generated snapshots |

## Compare against the shipping hands

| View | Acoustic | Electric |
| --- | --- | --- |
| Picking, hybrid and strum | [Three angles](previews/acoustic-pick.jpg) | [Three angles](previews/electric-pick.jpg) |
| Thumb load and release | [Three angles](previews/acoustic-thumb.jpg) | [Three angles](previews/electric-thumb.jpg) |
| Pressure, barre, bend and crossing | [Three angles](previews/acoustic-fret.jpg) | [Three angles](previews/electric-fret.jpg) |

Run `npm run hands:review` with Chrome installed. It builds the SDK, renders the same six sheets at fixed camera angles and times, and writes them to `test-results/technique-views/`. It leaves the reference sheets untouched. Look at the new images before copying them over the old ones for a release. The home page also shows a still picture while it loads. `npm run site:poster` takes a new one.

Then watch the hands play. The Playground (`playground.html` in the built site) has nine pieces and an exercise generator, with a close view of each hand.

## Make a first edit

1. Save a copy or work on a branch. Select the armature in the Outliner and enter Pose Mode. If bones are hidden, enable viewport overlays. Frame a selection with Numpad Period.
2. Rotate a bone. X flexes the joint, Y rolls it and Z moves it sideways. The limits stop the pose where a real joint stops, and the shape keys move the flesh exactly as the player does.
3. Switch to Rest Position in Armature Data Properties. Sculpt **Cage** for form or **Skin** for detail, in millimetres, or paint the weights on **Cage**. Keep the vertex order, the Armature modifier and the shape key names. Save. The exporter reads the rest mesh, shape keys, edit bones and limits. Poses stay in Blender.
4. In the SDK root, run the following with Node 24 and Python 3.9 or newer. Blender is needed only for asset work. Set the `BLENDER` environment variable to the executable if Blender is outside the Mac default location and your PATH.

```sh
npm ci --ignore-scripts
npm run hands:export
npm run hands:check
npm run grips
npm run dev
```

In PowerShell, set the executable with `$env:BLENDER = 'C:\Program Files\Blender Foundation\Blender 4.5\blender.exe'`. On macOS or Linux, use `export BLENDER="/path/to/blender"`.

5. Open [local Travis picking](http://127.0.0.1:5193/playground.html?program=motion&clip=Pattern&style=travis). Inspect string 6 and string 4 at load, release and recovery. Orbit underneath. Try a wide pinch, flatpick, strum and hybrid grip on both guitars. Inspect finger separation and the contact side of the thumb. For fretting, compare a barre, bend, slide and chord change. After another export run `npm run build` in a second terminal and reload.
6. Run the checks below. They need no browser. Set `MODEL=acoustic` or `MODEL=electric` to test one guitar at a time.

| Command | What it proves |
| --- | --- |
| `npm run test:skin` | At rest no digit's skin crosses itself. Bent, the player moves the skin exactly as Blender does, in six poses of the master you saved |
| `npm run test:anatomy` | Thumb and fingers stay in their sockets, hinges only hinge, and no joint passes its limit |
| `npm run test:grips` | The list of chord grips in `src/known-grips.json` still says what this hand can hold. `npm run grips` tries them all anew, which takes a few minutes |
| `npm run test:posture` | Every barre, single note and lab chord is a grip a person could hold, and no part of a hand is inside the guitar |
| `npm run test:playing` | Both hands through whole pieces. Nothing passes through anything, nothing jumps, every written note sounds |
| `npm run test:pluck` | A digit gets behind the string, pulls it aside and lets go |
| `npm run test:pick-motion` | The wrist leads the pick and the free fingers hang half open |
| `npm run test:strum` | A strumming arm swings from the elbow at any pace. The pick is on each string as it lets go, and clears the ones it does not play |
| `npm run test:contact`, `test:picking-rig`, `test:thumb` | Contact and grip on fixed phrases. A bare thumb swings and lifts from its middle joint, without folding or rising at the root |

   `test:posture` and `test:playing` are long. Split them over several terminals with `SHARD=1/4` to `SHARD=4/4`.

7. Use `npm run hands:studies` to regenerate both player scenes from the editor’s saved exports. This rewrites the two **player-** files. Save personal poses elsewhere.

`hands:export` also poses the saved master inside Blender and writes the result to `tools/skin-reference.json`, which `test:skin` reads. Commit the edited master, that file, `src/known-grips.json`, `hand.bin`, `rig.ts` and `sources.json` in [src/hands/assets](../src/hands/assets/) and the refreshed player scenes together. The build verifies the source and binary hashes without launching Blender, and `test:skin` stops if the master is newer than its reference. The read-only `hands:check` additionally exports into a temporary directory and compares every byte. Use Blender 4.5.9 to reproduce the shipped file.

## Replace an entire hand

Use the existing armature as a template and keep the object names. The palm extends toward +X, the back of the hand faces +Z and the thumb sits on −Y. The runtime mirrors the hand for the picking side. Avoid applying a second mirror.

| Contract | Value |
| --- | --- |
| Bones and vertex groups | `Palm`, `Forearm`, then `Thumb`, `Index`, `Middle`, `Ring`, `Little` with joints `.0`, `.1`, `.2` |
| **Cage** | 15,214 vertices, all quads. Holds the weights and 50 shape keys |
| **Skin** | 60,765 vertices. Every cage quad split in four, for sculpted detail |
| Nail mask | Point attribute on **Skin** |

Keep every hinge inside its knuckle. Each vertex keeps its four strongest weights. The browser draws at most 65,535 vertices a hand.

For a different bone count, a new coordinate system or a larger mesh, update [the exporter](tools/export_hands.py), [asset validation](../tools/check-hand-asset.mjs), [runtime readers](../src/hands/), [GPU passes](../src/hands/compute.ts) and [the study builder](tools/player.py) together. After moving joint centres or changing proportions, run `npm run test:anatomy` and revisit the pick grip in [pick-arch.ts](../src/hands/pick-arch.ts). A successful import alone says nothing about how natural a new hand looks.

## What to keep private

Keep personal footage, reference boards and unlicensed scans outside the repository. Include source, license and modification notes for any replacement. Read [asset terms](../ASSETS.md) before distributing changes. Blender files and build tools stay out of the browser package.
