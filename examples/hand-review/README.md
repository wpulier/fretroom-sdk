# Silent playing study

This is an external host for the packed SDK. Run from the repository root with Node 24, Python 3, npm dependencies and local Chrome installed.

```sh
npm run build
tools/review-app.sh
python3 -m http.server 52741 --bind 127.0.0.1 --directory test-results/study
```

Open [the host](http://127.0.0.1:52741/) or [force WebGL 2](http://127.0.0.1:52741/?gl). The import map loads the extracted package and the host's copy of Three r187. The example uses no app code, sound or device access. Run these in another terminal while the host is up.

```sh
npm run test:contact
npm run test:review
npm run test:regression
VERIFY=1 node tools/review-shots.mjs electric-fret-1000 acoustic-edge-1044
VERIFY=1 GL=1 node tools/review-shots.mjs
```

The tests exercise 2D and 3D playback, simulated MIDI and an external media clock, the posed skin against the wires, two independent copies under different parents, moving label projection, camera and viewport changes, temporary ring overrides, and removal during a detail request. The projection test compares scene coordinates numerically, without optical detection. The narrow screen check runs in desktop Chrome.

The 60 BPM loop plays C → Am → C. Choose **Am** for the first beat of the middle chord. Slow to ¼× and scrub from 0.818 through 1.100 seconds. Check index and middle support, ring travel and the G-string pick stroke at 1.044 seconds. Try **Lift ring finger** and release it. Check the return at 2 seconds. Repeat from both edge views and with the other guitar. Manual visual review and a synchronized real-performance comparison remain separate from the automated checks.

Start with **Player** to inspect shoulder spacing and elbow direction. **Both hands** shows the two wrists against the instrument. Compare **Front**, **Picking**, **Pick edge** and **Grip** on the downstroke at 1.044 s and the upstroke at 1.510 s. The edge camera looks along the strings. The contact test samples all 180 display times at 60 fps plus extra transition and repeat-seek samples per instrument. It checks deformed thumb and index vertices near the finite blade faces, held fret contacts, idle finger bends, free digit clearance above the tip, elbow continuity, arm lengths and the reach diagnostic. These are sampled geometric checks. They cannot certify anatomical accuracy or rule out every collision.

Use **Pick wrist** to follow the hand across the guitar top, then **Fret wrist** for the arch of the wrist and the knuckles behind the neck. Watch the little finger at 0.900 s and again at 1.044 s. Switch to **Player** and compare the same motion at normal speed. The final downstroke starts at the loop boundary so the lead-in and first frame share the same target. This example sets `rig.body.follow` to 1. Set it to 0 to compare the same strokes with the shoulders fixed.

The motion regression also samples every 2 ms through the phrase, including the loop boundary. It checks projected arm angles in this specific camera, elbow and wrist continuity, variation in the free little fingers, and the blade at each scheduled attack. These bounds describe the example. Applications can still override every joint.

## Generate a phrase and inspect the hands

Use **Examples** to load a paused example, or type a request and choose **Generate** to play a silent three-second loop. Switch instruments or change the view at the same instant. Drag to orbit, use the time slider to stop on contact, then replay at ¼×.

| Request | Starting view | What to inspect |
| --- | --- | --- |
| Play an A minor pentatonic scale with alternate picking | Lead close-up | The resting fingers keep different bends as the pick changes strings. |
| Fingerpick an Am arpeggio down the neck | Down the neck | The thumb alternates between the fifth and fourth strings. The fingers play the three high strings. |
| Tap a two-hand pattern at fret 12 | Two hands | The right index alternates between frets 12 and 14. The left index holds fret 5. |
| Strum C to Am and back | Seated front | Follow the ring finger and both wrists. Check the pick edge at 1.044 s. |
| Play a quick E minor scale in a wide view | Wide angle | Watch the fretting little finger on the return and at the loop boundary. |

The [phrase generator](./phrases.js) is an example of composing public SDK cues in the host. It uses a small local vocabulary. It supports the four major, natural minor, major pentatonic and minor pentatonic scale families in standard tuning across all twelve roots. Use a flat or sharp such as Bb or F#. Captions use sharp spellings. **Quick** or **fast** plays the scale twice in the same time. **Wide** uses the wide camera. The arpeggio and chord requests use fixed shapes. Tapping accepts a starting fret from 10 through 17 and alternates with a note two frets higher. The input recognizes keywords and can ignore additional qualifiers.

Applications can supply scores directly or replace this parser with their own composer. With an instrument created as in [study.js](./study.js), the same example works without the text box.

```js
import { generate } from './phrases.js'

const piece = generate('Play a Bb major scale', (s, f) =>
  instrument.anchor(s, f).toArray(),
)
instrument.program([...piece.cues, { at: 3100 }])
instrument.updateAt(500)
```

The host loops at 3000 ms and allows a short tail for the last attack. The contact suite checks pitches in all 48 scale variants and tests the five example requests on both guitars. The demonstration uses no network AI service. It does not transcribe a performance.
