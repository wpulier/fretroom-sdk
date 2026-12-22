# Runtime hand map

Start with [the Blender workflow](../../authoring/HANDS.md) for shape, topology or skin weights. For motion, start with [Hands.update](../hands.ts). A lesson supplies a score and clock through the public SDK. These files are internal implementation details.

| Symptom or task | Start here |
| --- | --- |
| Wrong hand, event, transition or pick handoff | [perform.ts](perform.ts) assembles both poses and handles regrips |
| Missed note, unexpected silence or wrong release | [contacts.ts](contacts.ts) checks the posed surface against a string. [blade.ts](blade.ts) owns pick geometry and bevel contact. [touch.ts](../touch.ts) plans the stroke |
| Thumb crossing, side contact, finger travel | [fingerstyle.ts](fingerstyle.ts) computes reach and free strokes |
| Strum, flatpick, hybrid, resting motion | [picking-stroke.ts](picking-stroke.ts) owns travel and recovery. [pick-arch.ts](pick-arch.ts) places the grip |
| Barre and chord preparation | [fretting-grip.ts](fretting-grip.ts) and [grip-fit.ts](../grip-fit.ts) |
| Wrist and joint angles | [solve.ts](solve.ts) fits the palm and digit chains using [math.ts](math.ts). Shoulder and arm motion live in [posture.ts](../posture.ts) |
| Rest mesh, joints, fingertip triangles | [bind.ts](bind.ts) selects the bind, reads fretting data and finds distal triangles. [picking-bind.ts](picking-bind.ts) reads picking data. [decode.ts](decode.ts) decodes both |
| Webbing, compression, self-intersection | [deform.ts](deform.ts) dispatches to [picking-skin.ts](picking-skin.ts) or [fretting-skin.ts](fretting-skin.ts). [pad-spacing.ts](pad-spacing.ts) separates pads |
| Shading, nails, normals or GPU work | [skin.ts](skin.ts) and [compute.ts](compute.ts) |

Contact probes and visible meshes share the same pose and deformation functions. Keep that invariant when optimizing. The solver works in instrument millimetres. Camera changes belong in the renderer. Lesson content belongs in consumer apps.
