# Fretroom performance lab

Play an original TAB sheet on either guitar, edit the progression or scale, then inspect the hands at the instant each string is played. It opens silently. The metronome and sampled guitar can each be enabled independently. The score generator and checking tools live outside the SDK.

## Run locally

Use the repository dependencies, a Node version supporting module hooks and type stripping (tested on 24.1), and Chrome. From the SDK root run

```sh
npm run build
tools/performance-lab.sh
python3 -m http.server 52746 --bind 127.0.0.1 --directory test-results/performance
```

Open [the lab](http://127.0.0.1:52746/) or [force WebGL 2](http://127.0.0.1:52746/?gl). The server serves an extracted copy of the packaged SDK. Repeat the first two commands after changing it.

1. Choose **Night Ferry**. Pick the second bar, choose **Along neck** and advance through the six individual string attacks. Check the first finger on the high E as well as the fretted bass note.
2. Choose **Three steps ahead** at ¼×. Compare the wrist and elbow in **Both hands**, then the trailing fingers at **String height**. Drag to orbit and scroll to change the distance. Use the left and right arrows to step 1/60 of a second. Hold Shift to move by string attack.
3. Choose **Sevenths at 180 BPM** and run **Check every attack**. Select a flagged shift to jump there. **Keep positions** offers a lower playback rate when the sampled fingers, elbow or wrist travel too quickly. This changes playback speed and the timing readout while leaving every written note and finger in place. Under **Edit sheet**, enable **Short shifts**, generate the same progression and check again. This minimizes squared changes in average fret position, including the return to bar one. It can change the root string, voicing and number of struck strings. It does not change the harmony.
4. Use **New take** for a variation or enter your own progression. The exported JSON contains the configuration and plain SDK cues. Print the TAB or replay it with the same seed.

## Touch studies

Open [Touch studies](http://127.0.0.1:52746/touch.html?at=0) from the server above. Select **Pressure**, choose ¼× and press **Play**. Watch the open G string, light touch, fretted D and release. Enable sound explicitly to hear the same attacks. Switch models and drag the view to compare the fretting and picking sides. The buttons below the pressure study seek to the three attacks. The elbow and shoulder load readout is an estimate.

Compare the downstroke and upstroke in **Chord changes** at different gravity and arm support values. **Bend & slide** uses two supporting digits, vibrato and a return to pitch. **Fingerstyle triads**, **Scale** and **Sevenths** show successive finger assignments. Change the starting view with `?study=2&view=pad&model=acoustic&at=1200` or add `&gl` for WebGL 2. The cues in [takes.js](takes.js) and the scene and sound transport in [touch.js](touch.js) only use the public package and host libraries.

Compare [Hybrid picking](http://127.0.0.1:52746/touch.html?study=6&view=wire) with [Fingerstyle pinches](http://127.0.0.1:52746/touch.html?study=7&view=bridge). Both play the same phrase. In [Grip changes](http://127.0.0.1:52746/touch.html?study=8) the wrist lifts as the thumb and index close around the blade. A change to bare fingers hides the pick during the transfer. Retrieving or stowing the pick is outside this model. Use the frame buttons to move by 1/60 s, or drag the timeline to inspect a precise release. Each camera can still orbit and zoom. Click **Copy pose link** to pause on a problem frame and save the local URL with its study, time, model, camera position and target, speed, fingering and mechanics. If clipboard access is unavailable, copy the updated address from the browser. A teammate can replace the origin with their own local lab address. The link carries no video or audio.

### Checking new hand motions

1. Run `npm run test:techniques`. It checks both guitar bodies and hardware, every ordered assignment of one to four thumb and finger contacts or one to three hybrid contacts, and all 63 nonempty string subsets with each planner. It also checks staggered releases, the order of simultaneous actions, manual grip selection and backward seeks. The switch test samples joint positions every millisecond. The skin tests measure triangle intersections at releases and sampled frames between them.
2. Run a different reproducible set of crossings with `PICKING_SEED=7727 npm run test:techniques`. The generator accepts integers from 1 through 2147483646. A failure includes the instrument, pattern and time. Keep the failing seed or reduce it to a short sequence in the tests.
3. Run `npm run test:technique-views` against the local lab. Inspect both models from all three angles in `test-results/technique-views/`. Set `HAND_VIEWS` to compare two builds side by side. Look for a collapsed knuckle, a fingertip poking through a string, a blade floating away from the thumb or a crease moving across the skin. Check the same timestamps at quarter speed. Static contacts alone cannot establish natural motion.

From the repository root run `npm run test:dynamics` for the solver and `npm run test:touch` against the running local server. Set `LAB_URL` with a trailing slash for a different port. Set `TOUCH_REPORT` to a JSON file to save the results. The browser checks both instruments, WebGPU when available, forced WebGL 2, normal and quarter speed, fingertip framing, contact and reach. An offline Web Audio pass checks every scheduled source time, measures first attack offset, peak, damping and pitch during a bend and slide, and verifies silence after seeking into a released note. No live audio output is needed.

## Play along

- Choose a sheet, click the bar to start from and set the tempo from 50–180 BPM. Tap at least twice for tap tempo. The four numbered indicators follow the beat, with beat one accented.
- Enable **Click** for an audible pulse. Enable **Guitar** to hear the recorded guitar part. Leave Guitar off to play the part yourself. Choose one or two bars of count-in and press **Play**. The count-in starts at the beginning of the selected bar. With no count-in, Play resumes from the current cursor.
- Use **Loop this bar** to repeat one measure, including the correct hand preparation for its return. Three-quarter, half and quarter speed slow the click and performance together. The speed control preserves recorded pitch. Switching tabs pauses playback.
- [Inspect the F barre from the front](http://127.0.0.1:52746/?sheet=2&bar=4&view=front) or [replay the fast barre test](http://127.0.0.1:52746/?sheet=7&bar=3&view=front). The 180 BPM barre preset uses Short shifts. Disable it in Edit sheet to inspect the more demanding alternating root strings.
- The host schedules both click and backing through [transport.js](transport.js). With sound enabled it uses a single Web Audio clock. The timeline advances by the exact fractional beat interval, without accumulating the rounded cue times. The transport works without microphone access.

## Generate your own score

```js
import { arrange, library, vary } from './scores.js'

const run = arrange({ ...library[5], prompt: 'Bb major pentatonic scale', bpm: 138 })
const take = vary(library[3], 894)
const chords = arrange({
  ...take, prompt: 'Ebm7 Bmaj7 Gbmaj7 Db7 | Abm7 Ebm7 Db7 Gbmaj7',
  compact: true, bpm: 180,
})
```

Use the returned `cues` with the SDK. The `events` describe strokes and the `attacks` list the time, string, fret, finger and MIDI note for each struck string. Times are milliseconds. Stop or wrap at `duration` because the next downbeat is included for motion planning. Six-element fret arrays run from low E to high E. Strings are numbered 6 to 1. A null fret is silent and zero is open.

The grammar supports 1–16 chord names, one per bar in 4/4. Open and broken use the dictionary in [scores.js](scores.js). Movable barres use major and minor chords. Seventh and cycle accept maj7, 7, m7, m7b5 and dim7 on strings 6, 5 and 4. Cycle plays the progression on each of those root strings. Scale runs and sequences take a root and major, minor, major pentatonic or minor pentatonic. Use whole-number tempos from 50 to 180 and seeds from 0 to 999999. No model or API key is required.

## Repeatable checks

Run these from the repository root. The first eight run offline. The last two use the local page above with silent browser checks. File variables are optional.

```sh
OUTPUT=test-results/standard.json npm run test:performance
CLEARANCE=test-results/clearance.json npm run test:clearance
PICKING=test-results/path.json npm run test:picking
npm run test:grip
OUTPUT=test-results/stress.json npm run test:stress
npm run test:barres
POSES=test-results/fingers.json npm run test:fingers
npm run test:shapes
npm run test:practice
VIEWS=test-results/views.json npm run test:views
```

- **Performance** checks chord intervals, scales and regenerated seeds, then compares the seven written sheets with scheduled voices, string state, deformed finger pads and pick geometry. It checks the other fingers on a held shape as well as the struck note. An intentionally lifted finger must fail. Each report's `hits` stores time, string, fret, pad gap and pick gap. Null means open for a zero fret and no pad intersection for a fretted note.
- **Clearance** traces the struck string centreline from 3 mm beyond the fret or nut to the saddle through both hand meshes. It includes a deliberately obstructed test segment. The browser uses this same probe. This approximation can miss a tangential graze or a problem between attacks.
- **Picking** checks the direction at each attack and compares the bevelled blade to each string at 5 ms intervals, allowing ±10 ms on that string for a written strike. It measures the angles of the free fingers, checks the loop seam and guards against driving them all with the same curve in the thirds exercise. Correlation is a regression indicator specific to this rig.
- **Grip** compares each moving finger with the other fingers, palm, pick and both exported versions of the guitar. It checks the full thickness of all six moving strings, allowing only the active plucking or tapping finger on its intended string during contact. It samples each attack in the seven sheets and two fast variations, full strum cycles, fingerstyle and taps starting at frets 10–17. Two deliberate blade penetrations check that the test detects both sides of the grip. These are sampled poses. Custom rigs and hardware transforms need their own checks.
- **Shapes** checks the fretting hand for intersections between skin surfaces on both instruments. It covers thirteen open shapes and samples the open and broken-chord changes at 6 ms intervals. It also checks the free little finger on three-finger G and short F, the G ring knuckle and the direction of the short barre. Fixed cameras compare eight projected joints per shape with estimated landmarks from two lesson photographs. The measurements track drift from the reviewed poses. The photographs stay outside the SDK.
- **Stress** generates the four scale types in twelve keys, seven new 180 BPM takes and two shorter-shift alternatives on both guitars. Note, pad, pick or reach failures fail the run. Fast transitions are recorded for review.
- **Barres** checks lateral joint alignment in guitar coordinates, traces string obstructions across the 48 major and minor shapes on each model, and tests the compact 180 BPM run every millisecond between the final stroke and the following attack. The 8° sideways limit is a rig-specific regression check. It does not constrain individual authored joint overrides.
- **Fingers** checks all ten digits in 3D for sideways bends, excessive curl and reversals. It covers all single-note placements on both necks with each of the four fretting fingers, contiguous index barres, open grips, chart and performance voicings, technique examples, generated scales and changes between notes. Held poses also check pad fit, clearance of sounding strings and a 7 mm minimum between finger bone segments. A passing centreline test can still miss skin touching skin. The test samples the open chord changes every millisecond to catch a discontinuity during F. Use `MOTION_ONLY=1` or `HOLDS_ONLY=1` for an individual pass. Developers can still specify custom joint coordinates or curl angles outside the automatic rig’s limits.
- **Practice** checks cue timing at five tempos and three speeds, the 5,000th loop, per-note seeking, pause, count-in, click without backing, optional backing, single-bar hand preparation and the mobile layout. A simulated audio clock records events without producing sound.
- **Views** checks three attacks per sheet per camera, instrument and renderer, the projected position of targets, measurement stability, warning navigation, narrow layout and editor recovery. Inspect the logged backend to confirm WebGPU is available. Projection inside the frame does not rule out occlusion.

Pad gaps outside −0.30 to +0.20 mm and pick gaps outside −0.18 to +0.08 mm trigger review. Negative values represent overlap. The offline motion pass samples at 60 Hz and adds 5 ms steps near grip changes. It flags a joint moving over 5 mm at over 1.5 m/s in one sample and fretting fingertips with centres under 6 mm apart. The page uses a quicker 20 ms scan and groups its fastest fingertip warning by change. Sample counts and change counts differ. These are engineering checks for this animation. They cannot certify technique, sound or photographic realism.


### Automatic fingering

The lab opens in **Automatic fingering** mode. Switch to **Written fingering** to keep the original assignment on the same sheet. The automatic version keeps the same strings, frets, mutes, tempo and picking pattern. Its score receives no finger maps. **Chord changes** and **Sevenths** in Touch studies offer the same switch. Append `?fingering=written` to open the authored version.

Run `npm run test:automatic` for the opening loop and targeted in-between checks. Run `npm run test:generated` to include the shape sweep, the song sheets, every scale root and the 180 BPM stress cases. Use `GENERATED=1` with the other playing tests to strip assignments from their song sheets. Deliberately authored techniques and single-finger isolation tests retain their explicit constraints. A movement over 1.5 m/s is reported separately on an unrestricted stress take. The compact versions must pass at full speed.

If the palm would intersect the guitar, the lab lists the affected bars. For barres and sevenths, **Find clear positions** enables **Short shifts** and tests candidate root strings on the selected guitar before choosing the sequence. This can change voicings, string choices and the number of attacks. The original tempo, harmony and bar sequence stay the same. Turn off **Short shifts** and regenerate to restore the original positions.
