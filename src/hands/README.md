# Runtime hand map

Start with [the Blender workflow](../../authoring/HANDS.md) for shape, topology or skin weights. For motion, start with [Hands.update](../hands.ts). A lesson supplies a score and clock through the public SDK. These files are internal implementation details. Before you change how the hands look or move, read [what went wrong before and what the next version aims for](../../authoring/hands-history.md).

| Symptom or task | Start here |
| --- | --- |
| Where the palm goes, and when it leaves for the next chord | [palm-plan.ts](../palm-plan.ts) plans from the score. `Hold` lists the notes and fingers of one grip, the strings left to ring `open` under arched fingers, and a `weight`. Weights add up to one. `over` runs from 0 under the neck to 1 over the body |
| A barre or a reach too close to the body | [over-body.ts](../over-body.ts). `lastBarre` is the last fret for a barre |
| Wrong hand, event, transition or pick handoff | [perform.ts](perform.ts) assembles both poses and handles regrips |
| Missed note, unexpected silence or wrong release | [contacts.ts](contacts.ts) checks the posed surface against a string. [blade.ts](blade.ts) owns pick geometry and bevel contact. [touch.ts](../touch.ts) plans the stroke |
| Thumb crossing, side contact, finger travel | [fingerstyle.ts](fingerstyle.ts) computes reach and free strokes |
| Strum, flatpick, hybrid, resting motion | [picking-stroke.ts](picking-stroke.ts) owns travel and recovery. The arm follows the average place of nearby notes and the wrist makes most of the rest. [pick-arch.ts](pick-arch.ts) places the grip |
| Where along the string a finger plucks | `pluckPlace` in [performance.ts](../performance.ts). Beside a pick, a finger is seen to pluck clear of it. A bare fingertip is seen within 4 mm of where it sounds, the thumb on string 6 within 5. The sound keeps its own distance from the saddle (`attackDistance`) |
| The bare thumb folds, or its root rises from the hand | `swingThumb` in [joints.ts](joints.ts). How far the thumb has swung decides the bend of its middle joint (`swingBend`), and the contact slides along the string until the reach fits. The height of the tip comes from that joint too, a few degrees sideways (`swingLift`). `thumbShape` in [free-hand.ts](free-hand.ts) hands it the way of the string, and lets the end joint give under it |
| A dip or a knob on the back of the straight thumb | `backShape` in [web.ts](web.ts), solved by [web.py](../../authoring/tools/web.py) |
| How far a string is pulled, and how it leaves the finger | [performance.ts](../performance.ts). `Stroke.room` shortens the pull when thumb and finger pinch neighbouring strings. `Stroke.crowded` sets two fingertips apart that land together. Neither changes the sound |
| A ringing string looks frozen or too busy | [string-blur.ts](../string-blur.ts) draws the soft band. `Playing.shutter` is how long one picture lasts and `StringPose.swing` is how far each point travels in it |
| Which string each finger presses, and changes between chords | [fretting-grip.ts](fretting-grip.ts) and [grip-fit.ts](../grip-fit.ts) |
| How far behind the fret each finger stands | [palm-plan.ts](../palm-plan.ts) fills `places` from the score, in millimetres by `string:fret:finger`. A note that lasts through several grips keeps one place. Without `places`, the present grip decides |
| Palm, thumb and finger angles on the neck | [fretting-hand.ts](fretting-hand.ts). [palm-plan.ts](../palm-plan.ts) decides from the score where the palm travels |
| Picking hand joints | [held-hand.ts](held-hand.ts) with a pick and [free-hand.ts](free-hand.ts) without. [solve.ts](solve.ts) places the palm and handles authored poses |
| Joint limits, hinges and reach | [joints.ts](joints.ts), read from [rig.ts](assets/rig.ts), which Blender exports. Shoulder and arm motion live in [posture.ts](../posture.ts) |
| Rest mesh, joints, fingertip triangles | [master.ts](master.ts) unpacks `hand.bin` and [bind.ts](bind.ts) finds the fingertip triangles. Both sides use the same hand |
| Flesh, webbing, compression, self-intersection | [flesh.ts](flesh.ts) shapes the flesh from the joint angles. [deform.ts](deform.ts) dispatches to [picking-skin.ts](picking-skin.ts) or [fretting-skin.ts](fretting-skin.ts). [pad-spacing.ts](pad-spacing.ts) separates pads |
| Skin color, nails, how light passes through the edges | [skin.ts](skin.ts) and [skin-light.ts](skin-light.ts). [shade.ts](shade.ts) darkens skin that faces other skin |
| Whole hands on the CPU | [kernels.ts](kernels.ts) runs the embedded [SIMD kernels](../../authoring/tools/skin.c). The JavaScript equivalents are in [flesh.ts](flesh.ts), [shade.ts](shade.ts) and [skin.ts](skin.ts) |
| Normals or GPU work | [skin.ts](skin.ts) and [compute.ts](compute.ts) |

## Rules the solver keeps

- **Joints are mechanisms.** The thumb and fingers never leave their sockets and a hinge only hinges. The limits come from Blender. When a target is out of reach the palm moves, not the joint. A pose written by an app (`joints`, `curl`, `twist`, `target`) is drawn as asked, even past a limit.
- **A pluck starts behind the string.** The skin reaches past the middle of the wire, the pad gives, and the last part of the stroke is quick. If no skin is on the wire, the note is missed and stays silent.
- **A bare thumb swings, it doesn't fold.** It stays almost straight and swings and lifts from its middle joint, while the flesh at its root by the wrist hardly moves. That joint opens a little on the way out to string 6 and closes a little toward the treble. String 6 is nearer to the root, so the thumb meets it a little nearer to the neck instead of folding.
- **A fretting finger stands just behind the fret wire.** Between 5 mm on narrow frets and 8.5 mm on wide ones. Fingers that share a fret line up behind it.
- **Free fingers stay loose.** With a pick they hang half open and float above the strings, the body and the electric's pickup switch.

`npm run test:posture`, `test:playing`, `test:pluck`, `test:pick-motion`, `test:thumb` and `test:anatomy` check these rules. [HANDS.md](../../authoring/HANDS.md#make-a-first-edit) lists what each one proves.

Contact probes and visible meshes share the same pose and deformation functions. Keep that invariant when optimizing. The solver works in instrument millimetres. Camera changes belong in the renderer. Lesson content belongs in consumer apps.

## Updating CPU skin calculations

Keep the two CPU paths in sync. With Zig 0.14.1 available, run `sh authoring/tools/skin.sh` to rebuild the embedded module after editing the C source. Building the SDK itself needs no compiler for this file. Use `FULL=1 npm run test:skin-parity` after building to compare every vertex, normal, colour, joint report and scene transform with WebAssembly enabled and blocked. Run `npm run test:skin`, `npm run test:contact` and the performance lab's GPU readback check separately.
