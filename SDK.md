# Fretroom guitar SDK

The SDK renders playable acoustic and electric guitars in a browser. Build lessons, interactive chord grids, MIDI controllers or hand animations in your own app. No hosted service is required.

## Install

Install the provided archive with `npm install ./fretroom-guitar-3.21.0.tgz`. Copy the installed `node_modules/@fretroom/guitar` directory to your static server at `/sdk/`. Keep its relative paths intact, including models, audio, lessons, studio.hdr and credits. Alternatively, extract the archive with `tar -xzf fretroom-guitar-3.21.0.tgz --strip-components=1 -C public/sdk` after creating `public/sdk`. Serve via HTTP.

Give the host element a nonzero height. For example use `<div id="guitar" style="height:400px"></div><button id="play">Play</button>` and a module script.

```js
import { createGuitar, createMidiInput } from '/sdk/guitar.js'
const guitar = await createGuitar(document.querySelector('#guitar'), { audio: true })
guitar.show(guitar.chart.chord('Db', 'm7♭5', 5))
guitar.set({ hands: 'both', labels: 'interval', camera: { horizontal: true } })
document.querySelector('#play').onclick = () => guitar.strum('down', 40)
const unsubscribe = guitar.subscribe(event => console.log(event))
// Call unsubscribe() and guitar.destroy() when unmounting.
```

A bundler can import the same API from `@fretroom/guitar` with `assets: '/sdk/'` in the configuration. The module includes its 3D dependencies. Assets are local. Audio needs a user gesture. The default renderer automatically falls back to a playable 2D board when both WebGPU and WebGL 2 are unavailable. Check `guitar.backend === '2D'` to show alternative instructions for the missing hand visuals. An explicit `renderer: 'webgl2'` requires WebGL 2. Missing files are still reported.

## From a musical idea to a playable lesson

Use `prepare` for an instrument that can play, or `resolveMusic(input)` to inspect an arrangement without a canvas, audio context or service. The resolver is exported by both public entry points. It chooses positions, grips and picking gestures. Preparation also checks bare-finger contact against the selected guitar. Keep the returned player while changing the view.

```js
import { createGuitar } from '@fretroom/guitar'

const guitar = await createGuitar(mount, {
  assets: '/sdk/', audio: true, loading: 'auto',
  initial: { instrument: 'acoustic', hands: 'both' }
})
const result = await guitar.prepare({
  kind: 'scale', root: 'A', family: 'minor pentatonic',
  position: 5, octaves: 1, direction: 'up', bpm: 80, subdivision: 'eighth'
})
if (!result.ok) {
  status.textContent = result.issues[0].message
} else {
  const { player } = result
  player.show({ labels: 'interval', map: 'full' })
  if (guitar.backend === '2D') status.textContent = 'Follow the highlighted notes.'
  playButton.onclick = () => player.play()
  pauseButton.onclick = () => player.pause()
  hideButton.onclick = () => player.view({ labels: 'none', hands: 'off' })
  showButton.onclick = () => player.view({ labels: 'note', hands: 'both' })
  console.table(player.arrangement.events)
  // On unmount, call player.destroy() before guitar.destroy().
}
```

By default a two-hand lesson frames the player and highlights the current attack. Use `player.view({ camera: { whole: false }, map: 'full' })` to inspect the scale box. An explicit camera target or range takes priority. The generated map hides each background badge while the active note occupies the same string and fret. Custom markers stay visible unless you set `hideOnNote: true`.

This plays A3, C4, D4, E4, G4 and A4 from 0 to 1,875 ms and ends at 2,250 ms. A full map includes other positions in the box. Only the selected route sounds. Use `map: 'current'` to follow just the active shape. The host supplies the elements in this example and handles disposal on both result paths. See `example/` in the [lesson space](https://wpulier.github.io/fretroom-sdk/guide.html#space) for a complete working app.

### Other inputs

Pass any one of these definitions to `guitar.prepare`. The [authoring types](authoring.d.ts) document the fields.

```js
const progression = {
  kind: 'progression', chords: ['Am', 'F', 'C', 'G'],
  pattern: 'down-on-beats', beatsPerChord: 4, bpm: 120
}
const notes = { kind: 'notes', notes: ['C4', 64, 'G4'], style: 'fingerstyle' }
const tab = {
  kind: 'tab', bpm: 80, timebase: 'beats',
  events: [
    { id: 'pair', at: 0, duration: 1, notes: [
      { pitch: 'E4', string: 2, fret: 5, finger: 3 },
      { pitch: 'G4', string: 1, fret: 3 }
    ] },
    { at: 1, duration: 0.5, rest: true },
    { at: 1.5, duration: 1, notes: [{ string: 2, fret: 5, slideTo: 8, player: 'index' }] }
  ]
}
const pasted = {
  kind: 'textTab', bpm: 80, subdivision: 'eighth',
  text: [
    'e|---------5--|', 'B|---5--8-----|', 'G|-7----------|',
    'D|------------|', 'A|------------|', 'E|------------|'
  ].join('\n')
}
const song = {
  kind: 'song', sections: [
    { name: 'Intro', music: pasted, repeat: 2 },
    { name: 'Verse', music: progression }
  ]
}
```

- `kind: 'events'` and `kind: 'tab'` take grouped attacks in increasing time order. A pitch is a MIDI number or scientific name such as `F#3`. A group with one to four notes uses individual attacks by default. Use an explicit `stroke` for a sweep. Swept strings can have individual `dead` and `harmonic` techniques. They share the stroke direction and timing. A hammer, pull or separate picking finger requires its own attack. `rest` adds no attack. `mute` ends ringing notes. The song clock uses one timeline even across repeated sections.
- For a pitched palm mute, use `technique: 'palmMute'` on a single note in a pick passage. A low-level action takes `{ type: 'palmMute', string: 6 }`. Keep the note separate from sweeps, simultaneous attacks and finger or hybrid playing. The heel settles by the bridge before the blade releases the string, follows closely spaced muted strokes and lifts for an ordinary stroke. The note keeps its fret, pitch and timing. The string and voice decay faster, especially in the upper partials. Use `dead` for the much shorter percussive sound. Explicit hand or blade placement overrides automatic geometry.
- Supply tuning in MIDI order from low E to high E. String 6 is the lowest string and string 1 is the highest. Fret 0 is open at the capo. Input frets and slide destinations count **from the capo**. Low-level `Cue.set.frets` and markers use physical frets for stopped notes. Specify `instrument`, `tuning`, `capo`, `position` and `style` per passage or section.
- The default is 100 BPM with eighth notes. One beat defaults to a quarter note. Use `beatUnit` or the meter denominator for another beat unit. Use `subdivision` for inferred note lengths, `beatsPerChord` for a progression, `timebase: 'ms'` for milliseconds, or `onsets` for one exact start per group. `player.speed(0.5)` halves the rate without altering the source.
- Event duration advances the written clock. Note duration controls how long a string may ring, including across a section boundary. A new attack on the string, loss of fret contact or a mute can stop it earlier. Without a note duration, a fingerpicked bass can ring under a following treble line for up to two beats. Set the note duration equal to the event duration for an exact cutoff. Written onsets stay fixed. Explicit note velocities take precedence over event dynamics and inferred phrasing.
- A single fretted electric melody note can develop gentle vibrato after at least two approach notes when it lands at a peak or the end of a phrase and is held substantially longer. Set `vibrato: false` for a steady note or `vibrato: true` for deliberate vibrato. Explicit note durations and raw cue sequences bypass this inference. Written velocities override the phrasing of repeats, pickups and landings.
- A slide or bend starts at the written fret, travels according to distance and settles before the end of the note. A repeated attack at the starting fret resets the string at contact. Vibrato on a bent note relaxes toward the fret and returns to the target. Use separate timed cues for a custom pitch path.
- Text TAB accepts successive six-line systems, high to low, with aligned bars and optional tuning labels. Simultaneous frets stack in one column. Dashes separate tokens. The studio accepts these systems directly in a plain text or .tab file. A system with simultaneous attacks of two to four notes uses fingers throughout that passage, including single notes. Set `style` explicitly for picking or hybrid playing. The default rhythm is an estimate. Edit BPM, subdivision or exact onsets and prepare again. Supported examples include `5h7p5`, `5/8`, a descending backslash slide, `7b9`, `5~` and `x`. Bends need an explicit target up to two semitones. Unsupported notation produces an issue with line and column when available.
- Scales include major, minor, the seven modes, major and minor pentatonic, blues, harmonic minor, melodic minor and chromatic. Supply `intervals` as increasing semitones starting at zero for a custom scale. A `pins` object can specify positions by zero-based step. Direction can be `up`, `down` or `both`.
- Chords include triads, power, suspended, diminished, augmented, sixth, seventh, ninth, add9, selected altered dominants and slash basses. The search is bounded. For a specific voicing, pass `{ kind: 'chord', chord: 'Am', frets: [null,0,2,2,1,0] }`. Use a shape or grouped notes for spellings outside this vocabulary.
- The resolver keeps explicit position and finger constraints. On a conflict, inspect `issues` for a code, event ID, original input, location and suggested alternative when available. For example, E4 and G4 cannot both use string 1 in a single group. The resolver can suggest E4 at string 2 fret 5. Set `correct: true` to allow position corrections and inspect `applied`. A failed preparation leaves the active player alone.

### Imported timing and practice

The studio requests a Web Audio buffer of 24 ms to tolerate a busy foreground. The optional `createGuitar` setting `latencyHint` takes seconds or a browser latency category. Standalone instruments retain the default `interactive` category. The device determines actual latency. Use the audio clock for synchronization.

The studio also opens Guitar Pro (.gp3, .gp4, .gp5, .gpx and GPIF-based .gp), partwise MusicXML (.xml, .musicxml, .mxl) and standard MIDI types 0 and 1 (.mid, .midi). Each import produces one editable guitar part. The browser isolates decoding in a worker, loads the Guitar Pro library only on demand and retains the original locally. MIDI supplies sounding pitches. The player infers their positions. Select a preferred fret in Adjust to guide that choice.

Use a six-string part with playable pitches and explicit timing. For notation with jumps or nested repeats, unfold it before export. Complex articulations such as pre-bends, grace notes and pitch-wheel gestures may require manual entry. Review the result against the source. This is a guitar part importer and does not retain page layout, lyrics, backing audio or the mix as playable tracks.

A passage can include a one-based tempo and meter map such as `changes: [{beat: 5, bpm: 90}, {beat: 9, meter: [3, 4]}]`. Set `beatUnit: 4` when tempo is given in quarter notes. The unit stays fixed within the passage. Use `pickup` for an initial partial bar in beats, `swing: 2/3` for a long-short subdivision and `lengthBeats` for an explicit written end. Millisecond onsets and durations stay literal. Sustain can continue across a section boundary. Repeat occurrences have independent section and playback coordinates. The resolved `arrangement.timeline` contains tempo changes, bar starts, clicks and section ranges. Call `player.practiceClicks(true)` to enable sound on the playback clock. A second argument can display a one-bar count-in before the next play.

Studio imports ignore uploaded correction permission. A change of explicit position requires a reviewed suggestion and a new validation of the resulting score. The SDK opt-in remains available to trusted callers. Raw uploads are kept separately in the importing browser. History offers the original file while that browser storage remains available. The editable piece contains the interpretation and any approved position changes. Downloaded or synced pieces do not contain raw source bytes.

Plain text import accepts headers for title, artist, BPM or tempo, meter, tuning, capo, style and instrument. A rhythm line uses `w h q e s` with optional dots, triplet suffix `t` and rest prefix `r`. For a chord sheet, use chord names above words or bracketed chords. Label sections with headings such as `[Verse] x2`. Missing tempo defaults to 100 BPM. Unmeasured six-line TAB uses even eighth notes. The SDK's low-level `parseTextTab` still requires aligned systems.

### Live changes, audition and saving

```js
// Call from a gesture to unlock local sound.
guitar.audition({ chord: 'Am', stroke: 'down' })
guitar.audition({ note: 'E4', string: 2, fret: 5 })

// Use the player returned for the progression above.
const change = await player.changeChord('F', { when: 'nextBeat' })
if (change.ok) console.log(change.id, change.at, change.beat, change.reason)
else console.warn(change.issues)
const saved = { version: 1, music: player.exportMusic(), clock: player.snapshot() }
```

Lesson beats start at 1 and continue through repeats, tempo changes and section boundaries. Both `proposedBeat` and the accepted `beat` use that numbering. For example, four beats at 120 BPM followed by a section at 60 BPM place beat 5 at 2,000 ms. A velocity edit on a hammer-on or pull-off retains its leading note. An incompatible fret change returns an issue.

Serve `planner.js` beside `guitar.js` with the same version and asset root. The browser reuses a module worker for lesson planning. Environments that block workers fall back to local planning on the main thread. `resolveMusic()` remains synchronous.

`show` silently seeks to the start. `view` changes hands, map, camera or labels during playback. `changeChord` seeks the next reachable written attack and updates the remaining repetitions of that chord. A late edit can move to a later attack. If a sample stalls, the edit waits with the clock. Single notes, chords by name and plain chords over another bass answer at once without a capo, because their grips are tried when the SDK is built. Any other shape is tried on the hand first, which can take up to a few seconds for a chord that is hard to hold. `when: 'now'` permits a short audio scheduling lead and a less natural hand transition. Use `player.edit(eventId, { notes: ['E4'] })` to change one event. Re-prepare for timing changes. Overlapping requests supersede older work. Before awaiting the request you can read its immediate `id`, `proposedAt` and `proposedBeat`. Subscribe with `player.onRevision(callback)` to receive accepted scheduling boundaries, rejections and cancellations. Use the returned unsubscribe function on teardown. Observe the guitar's `time` or `pluck` events for playback.

`player.arrangement` returns a copy with original source, normalized events, resolved choices, map, issues and low-level cues. Keep the original source to edit symbols or pasted TAB. `exportMusic()` freezes current choices including live changes as timed notes. To resume, prepare the saved music, restore the clock with `player.restore(saved.clock)` and call `play()` from a gesture. Keep the source and view settings separately for an editable scale map. For guided steps or quizzes, embed `arrangement.cues` in a version 2 lesson and use the existing lesson progress methods.

### Loading and performance

`loading: 'auto'` loads the selected base guitar first, warms opening samples when sound is enabled and schedules more as the clock advances. Both instruments' specifications remain available. Play unlocks the audio context. If a sample stalls, the transport can report `buffering` while it waits to resume. `await guitar.prepareInstrument('electric')` preloads another model. Once the page is at rest its shaders are compiled too, so changing to it later shows it at once. With `quality: 'studio'` its finer parts follow in the background. `await guitar.switchInstrument('electric')` switches when ready and returns false if superseded. Preload before synchronous `set` or `program` calls that reference a different model.

`createGuitar` and `switchInstrument` settle once the guitar can be drawn, so the page stays free to answer while shaders compile. They don't wait for Studio detail that is still loading, and neither does `play`. `await guitar.shown()` settles once the canvas shows everything that was last asked for, Studio detail included. Use it before you take a picture or lift a cover. Don't make playing wait for it: on a slow computer the last details may only arrive once the music pauses. In a tab that lies in the background, or a frame that is scrolled out of view, it waits until the guitar is seen.

For a close view automatic loading can request Studio detail. `guitar.prepareQuality(kind)` explicitly preloads it and allows a retry. `quality: 'studio'` requests it for the current view. Study remains visible while it loads. Adaptive rendering only steps in when the graphics cannot keep up. It then draws fewer pixels, and as a last step leaves out the shadows. It goes back up once there is time again. Pose, timing and sound never change with it. `adaptive: false` keeps rendering quality fixed. `gpuHands: false` keeps all deformation on the CPU. For compatibility the default loading mode is `'eager'`. Automatic mode enables adaptive rendering and, where supported, WebGPU shading and normals for both hands. WebGPU also smooths the picking mesh. Fretting geometry, pad pressure and the contact decisions that drive playback stay on the CPU. If compute setup fails, the renderer keeps the CPU path.

The CPU path uses a small WebAssembly SIMD module embedded in the JavaScript bundle. It needs no external download, worker, cross-origin isolation or additional server configuration. If the browser or its content security policy blocks the module, JavaScript performs the same skinning, lighting and normal calculations. Mesh density and animation timing stay the same.

In a Three.js host, set `gpuHands: true` on creation and call `instrument.afterRender(renderer)` after rendering the scene so the instrument can acquire its GPU buffers. In that mode the JavaScript copy of both skins is only partly up to date. Use CPU mode for raycasts against the hands or to read their current positions, normals and colors. Contact decisions use the CPU in both modes.

## Use your own Three.js scene

The experimental `@fretroom/guitar/three` entry uses the host's Three.js installation. Install `three@0.187.0` and, for TypeScript, `@types/three@0.187.0`. Use a single module instance for `three/webgpu` and `three/tsl`. Initialize a `WebGPURenderer` with your own canvas, environment, lights, camera and animation loop. For WebGL 2, pass `forceWebGL: true` to that renderer.

```js
import { createInstrument } from '@fretroom/guitar/three'

const instrument = await createInstrument({
  model: 'electric', assets: '/sdk/', initial: { hands: 'both', quality: 'studio' }
})
scene.add(instrument.root)
await instrument.prepareQuality()
instrument.contact(2).add(marker)
instrument.program([
  { at: 0, set: { frets: [null,null,null,null,2,null], slides: { 2: 2 } } },
  { at: 1000, set: { slides: { 2: 6 } } }
])
function draw(timeMs) {
  const pose = instrument.updateAt(timeMs)
  renderer.render(scene, camera)
  return pose
}
draw(500)
```

Each root is independent. Local coordinates are millimeters, with positive Z toward the bridge and positive Y above the fretboard. Use `anchor(2, 5)` for a fixed local point and `contact(2)` for a moving attachment. Convert with `root.localToWorld(point)` or use the attachment's `getWorldPosition`. The return value of `updateAt` includes string curves, pad locations and the enabled hands' joints. Call `part('fret.02')` to inspect the active mesh. Resolve parts again after switching detail. No clock or audio starts automatically.

While it plays, pass the length of one picture so ringing strings blur as they do on film: `instrument.updateAt(timeMs, { shutter: 1000 / 60 })`. Without it every picture is sharp, which suits stills.

The first `updateAt` after `program` works out the hands for the whole first position. That can take from a tenth of a second for two chords to a few seconds for thirty different barre chords, so call it once before the music starts. Later positions are worked out ahead, a little in each picture. The complete player from `createGuitar` does all of it in small steps.

Use `instrument.pose('fret','ring',{lift:8})` to take over the ring finger. Call `instrument.release('fret','ring',160)` and advance the host clock to blend lift, pressure, twist, spread and offsets back to the score. Explicit joint arrays, targets and curls switch back at the end of the release. A zero duration releases immediately. Use `set(patch)` to exit the program at its current pose. Call `destroy()` to remove the instance. The host owns its renderer, scene, lights and any objects it attaches.

## Direct the picking hand

During a bare finger stroke, `approach` guides the direction from the last joint toward the tip. This optional vector uses guitar coordinates. Its magnitude has no effect. A zero vector leaves the automatic solve in control. The solver blends toward the direction during the stroke, respects available reach and fits the pad to the string. Explicit `curl` and `joints` take priority. A manually chosen direction can still miss a string or catch a neighbour.

```js
instrument.program([
  { at: 0, set: {
    hands: 'both', frets: [0, 0, 0, 0, 0, 0],
    rig: { pick: { fingers: {
      thumb: { approach: [0.42, -0.56, -0.72], twist: -9 }
    } } }
  } },
  { at: 310, actions: [
    { type: 'pluck', string: 6, player: 'thumb', velocity: 0.74 },
    { type: 'pluck', string: 3, player: 'index', velocity: 0.74 },
    { type: 'pluck', string: 2, player: 'middle', velocity: 0.74 }
  ] },
  { at: 1000 }
])
instrument.updateAt(310)
```

For a flatpick stroke, the thumb and index share the blade. Change the other fingers independently with `instrument.pose('pick', 'middle', { curl: [11, 35, 16] })`. Curl angles are in degrees, starting at the knuckle nearest the palm. The middle and end joints take the angle you give. The knuckle counts from the resting palm, which is not level: with a held pick it opens about 21° less than you ask, and with bare fingers it closes about 20° more. The example poses and collision tests in `tools/picking-rig.mjs` run with `npm run test:picking-rig` in the source checkout.

## From bare strings to a player

A picture is made of layers. `hiddenLayers` hides whole ones by name: `strings`, `frets`, `guitar`, `notes`, `markers`, `guides`, `callouts`, or a layer of your own. The hands are in `hands`, and the player they belong to is in `rig.body`. All of it can change while a program plays.

```js
guitar.set({ hiddenLayers: ['guitar'], hands: 'off' }) // strings, frets and labels
guitar.set({ hiddenLayers: [], hands: 'fret' }) // a hand on the neck
guitar.set({ hands: 'both', rig: { body: { visible: true } } }) // somebody who plays
```

Fingers are planned when a program is made. To show the hands halfway, make the program with `hands: 'both'` and hide them with `guitar.set({ hands: 'off' })` until then. The flat 2D fretboard has strings, frets and labels only.

The room is lit for whoever is in it: softly for hands and a player, evenly for a guitar alone. Set `lighting: 'player'` to keep the player's light when hands or player are switched off. In a mounted guitar, whoever comes or goes while the camera stands still fades in or out in a quarter of a second.

Labels are discs that lie on the fretboard under the strings, each on its own string and in its own fret. `labelStyle` says what a finger on top of them does:

```js
guitar.set({ labelStyle: 'board' }) // it covers them, the default
guitar.set({ labelStyle: 'through' }) // they show through it
guitar.set({ labelStyle: 'flat' }) // labels lie over the picture, as in 2D
```

`labels: 'note'` writes the name of a note, such as G. Add `octaves: true` for G3.

`labels: 'interval'` counts from the current root. In a G chord, G, B and D read **1, 3 and 5**. In G/B the bass B reads **3**. A written chord also gives extensions their spelling, so D reads **9** in Cadd9.

For `MusicInput`, name each chord with `chord`. Include `frets` on the event to keep a particular voicing. For a melody, partial chord or key-relative exercise, set `root` on the passage or individual note group. A note can specify its exact `role`, such as `'9'` for A over G. The SDK checks that it fits the pitch.

For unkeyed TAB and events, the player looks for a recognizable grip using the tuning, capo and ringing strings. It keeps the last recognized chord through passing notes within that section and repetition. With no context the initial root is C. For low-level `guitar.set` and `guitar.program` calls, supply `root` on each change and optional `roles` by string alongside `frets`.

With `labels: 'all'` a disc shows the interval, and a plate beside it the note and the finger. Where strings are too close together on the screen for that, only the disc is left. Marker texts of four or more characters stand beside the neck on a line. Every label keeps a button for touch and keyboard, with its text in `data-text`.

## Fit the player to the guitar

Set `initial: { hands: 'both', rig: { body: { visible: true } } }` to see the player in the Three.js host. The arms are dressed from the shoulders to the cuffs. The rest of the player is a plain shape without a head. It is one sweater with the sleeves across the shoulders, darkens further down and fades out at the neck and the shins, so the hands stay the subject on a light page and on a dark one. The arm solver runs with or without the player. Both hands must be enabled to show the body. Frame the full player using the host camera.

The shoulder midpoint defaults to `origin: [-231, -228, 456]` in local millimeters. Use `shoulderWidth` (418), `upperArm` (308) and `forearm` (254) to adjust the two arms together. Set `rig.body.follow` between 0 and 1 to let the shoulders give slightly with changes in fingering and picking. The default of 0 holds it fixed. The silent review uses 1. With 1 the fretting shoulder goes up to 12 mm after its hand, and the picking shoulder gives about 1 mm with a strum and otherwise stays where it is. Hips and legs never move. The adjustment is calculated from the pose at each time, so it works when seeking backward too. Each elbow is solved from the shoulder and wrist. In a score the fretting elbow also goes by the way the hand points, takes a little longer than the hand from grip to grip and wanders a little while a grip is held. With `physics.inertia: 0` it keeps step with the hand. Hands retain their contact targets even when the selected dimensions make the pose unreachable. Read `pose.pick.reachError` or `pose.fret.reachError` for the resulting upper arm length error in millimeters. Each hand also reports `shoulder`, `elbow` and `wrist`. The older `arm` field is a point 120 mm from the wrist. A manual hand `arm` override takes precedence over the automatic direction.

For automatic flatpicking, set `rig.plectrum.openness` from `0` (default, free fingers hang half open) to `1` (fingers extended). The palm rolls with the pick while the three free fingers unfold in separate planes. A supplied blade rotation sets the angle directly. Individual finger targets, curls and joint chains still take priority. In hybrid picking the thumb and index hold the blade while the free fingers leave the arch for their own string contacts. Explicit palm placement uses separate reach controls.

For pick strokes, `pose.plectrum` is the tip. `pose.blade` supplies the grip point, normal toward the index finger and direction toward the tip. The default picking pose coordinates the thumb and index around the two faces. Explicit finger overrides can break the grip. Tune or check those contacts in your own application.

## Play a picking pattern

Open **Playground → Techniques → Picking pattern** for a playable score. Enter six frets in bass-to-treble order, using x for a muted string. Each space advances one eighth note. Try `6+1 3 2 3 5+1 3 2 3` over `0 2 2 0 0 0`. Use D and U for a sweep, D432 for a partial sweep and a dash for a rest. Open **Code** for its JSON and edit individual actions there for precise timing, changes of chord or finger overrides. Export lesson saves the applied score.

[This side view](https://wpulier.github.io/fretroom-sdk/playground.html?program=motion&clip=Pattern&style=travis&view=side) shows the approach along the strings. Set `camera.roll` in radians to bank a 3D view around its optical axis. Zero preserves the default orientation. A roll of `Math.PI` turns a horizontal neck to face the audience. The picking presets use a slight additional tilt.

Both entry points export `planPicking`. Give it one group per onset, with conventional string numbers from 6 (bass) to 1 (treble). The result is an array of ordinary editable action arrays. Your cues determine tempo and chord changes.

```js
import { planPicking } from '@fretroom/guitar/three'

const beats = planPicking([
  [5, 2], [4], [3], [2], [2], [],
  [5, 3, 2, 1],
  { strings: [5, 4, 3, 2, 1], direction: 'down', spread: 24 },
  { strings: [1, 2, 3], direction: 'up', spread: 16 },
])
const cues = beats.map((actions, i) => ({
  at: i * 250,
  ...(i === 0 ? { set: { frets: [null, 3, 2, 0, 1, 0] } } : {}),
  actions,
}))
instrument.program([...cues, { at: 2600 }])
```

The planner assigns independent thumb, index, middle and ring strokes to groups of up to four notes. A repeated treble note alternates fingers. Larger groups roll across the strings. An explicit direction or spread requests a brush, and an empty group leaves the strings ringing. Use `planPicking(groups, 'pick')` for alternating flatpicking and pick sweeps. Override individual actions for a specific player's fingering. A finger pluck defaults to up, a thumb or pick to down. Authored directions take priority.

When importing TAB or grouped events, automatic flatpicking alternates from the last stroke played with the pick. A hammer-on, pull-off or a separate finger pluck leaves the next pick direction unchanged. An explicit brush sets the direction for the return. The arm follows the span of sounding strings, including skipped strings between them. Narrow brushes use a shorter return while keeping the written attack times.

### Hybrid picking

When the SDK resolves a picked attack, the blade or fingertip must meet the wire. An authored miss suppresses the attack and leaves a previously ringing voice intact. Hybrid strokes use the blade for the bass and the free fingers for the other notes. The solver checks the deformed surface at release and checks thumb plucks at planting. It uses the score clock so a late display frame cannot skip the contact decision. Audio uses the sampled instrument.

Use `planPicking(groups, 'hybrid')` to keep the pick between thumb and index. On each beat the pick plays the lowest string in the group and the middle and ring fingers take the higher strings. Four or more notes, an explicit direction or an explicit spread request a pick sweep. To pluck just a treble note while holding the pick, specify its player.

```js
const [pinch, inside, sweep] = planPicking([
  [6, 2, 1], [5, 3], { strings: [1, 2, 3], direction: 'up', spread: 26 }
], 'hybrid')

instrument.program([
  { at: 0, set: { hands: 'both', frets: [0, 2, 2, 0, 0, 0] }, actions: pinch },
  { at: 320, actions: [{ type: 'pluck', player: 'ring', string: 1, hybrid: true }] },
  { at: 640, actions: inside },
  { at: 960, actions: sweep },
  { at: 1600 }
])
```

A scored phrase containing a pick and outside fingers, with no thumb or index strokes, infers the held grip. A simultaneous pick and finger attack also selects it regardless of action order. Set `rig.plectrum.hybrid` to `true` to maintain a grip through a finger-only passage, or use `hybrid: true` on individual actions or live plucks. The thumb and index are occupied in that grip. Schedule a separate fingerstyle passage to use them. Explicit hand and pick targets remain available. Extreme custom poses can still intersect the instrument.

`rig.plectrum.distance` sets the center of the picking area in millimeters from the saddle. Each finger has its own place along the string. In a hybrid grip the free fingers are drawn a little further from the pick than they sound, so that they clear the thumb and index. The tone keeps the distance you set. `rig.plectrum.travel` sets the stroke excursion. The fingers prepare, load, release and recover independently. The palm follows wide reaches. `rig.pick.fingers` can still override a fingertip or an entire joint chain.

Use `{ type: 'dead', string: 5, player: 'thumb' }` for an audible damped hit on an enabled string (75 ms by default, up to 120 ms). A `mute` action stops an existing voice. A `null` fret disables a string. Hammer-ons, pull-offs and slide targets move the fretting hand without a new picking stroke.

## Plan a phrase and feel the contact

Use the public Three.js entry point with the instrument and draw function above. The planner searches for a low-travel path across the phrase. It favors common fingers, penalizes stretches and can use an index barre. Give it absolute frets from string 6 to string 1. Use `null` to mute a string and `0` to play it open. Supply a partial `fingers` map keyed by string number to keep a particular finger in place.

```js
import { planFingerings } from '@fretroom/guitar/three'

const changes = [
  { frets: [null, 3, 2, 0, 1, 0], fingers: { 2: 1 } },
  { frets: [null, 0, 2, 2, 1, 0] },
  { frets: [1, 3, 3, 2, 1, 1] },
]
const model = instrument.snapshot().instrument
const path = planFingerings(changes.map(step => ({
  ...step,
  instrument: model,
  requireBodyClearance: true,
})))
const cues = changes.map(({ frets }, i) => ({
  at: i * 1200,
  set: {
    frets, fingers: path[i],
    rig: { body: { follow: 1, support: 0.84, mass: 1 } },
    physics: { gravity: 1, inertia: 1, sweep: 0.9, resonance: 0.6 },
  },
  actions: [{ type: 'strum', direction: 'down', spread: 19, velocity: 0.8 }],
}))
instrument.program([...cues, { at: 3600 }])
const pose = draw(30)
console.log(pose.strings[4].contact, pose.fret.supportTorque)
```

With hands enabled, omit `fingers` on a new fret shape to plan automatically. A partial map locks those strings while the solver fills in the remaining digits. Programs use the loaded guitar. When calling `planFingerings` separately, give each step an `instrument` of `'electric'` (default) or `'acoustic'`. Plan the whole phrase once, outside the animation loop. The first call builds a spatial index of the hand and subsequent calls reuse checks for the same instrument, capo, frets and finger assignments.

The planner scores finger movement relative to the wrist, common notes, first-position reaches, independent mutes and full or partial index barres. It checks the default rig at rest for joint limits, bone spacing, intersecting skin, fingertip contact and clearance along each sounding string. The string test includes the radius and begins 3 mm beyond the fret. It also tests against the exported headstock, heel and body collision meshes. Set `requireBodyClearance: true` on each step to reject a grip when all possible assignments intersect these surfaces. By default the SDK favors a clear grip but can preserve the requested position when the wrist cannot clear a high barre.

The body ends the room for a barre. The last fret is 12 on the acoustic and 16.5 on the electric. Each fret another finger reaches beyond the barre takes half a fret off, and so does including string 6, so a plain six-string barre stops at fret 11 on the acoustic and 16 on the electric. Two single notes are also out of reach: string 6 fret 18 with the index on the acoustic, and string 6 fret 22 with the little finger on the electric. With `requireBodyClearance: true` the planner refuses these. Without it you can still ask for one, and the hand will look forced.

 The test uses the base body and both levels of detail for headstock and heel. The offline performance audit checks both complete guitar exports. The planner preserves pitches, strings and tempo.

Call `planFingerings` directly when an application must reject a shape. It throws a `RangeError` if no assignment passes the hard checks. The general display API still accepts an unplayable diagram and may use a fallback pose for it. Custom joint overrides, bends, moving strings and travel time require playback checks. Use explicit fingers to direct uncommon grips and thumb fretting.

| Control | Effect |
| --- | --- |
| `rig.body.support` (0–1) and `mass` (0.5–2) | Fraction of gravity supported and relative arm mass. The hand report gives approximate shoulder torque in N·m. |
| `physics.gravity` and `inertia` (0–2) | Relative gravity and the strength of trailing arm motion. The response can be scrubbed in either direction. |
| `physics.sweep` (0–1) | Zero keeps equal spacing. Higher values accelerate a downstroke and slow an upstroke while preserving the first and last attacks. `sweepAt(index, count, spreadMs, isUp, physics)` returns a zero-based attack offset in ms. |
| `physics.resonance` (0–1) | Mix the short string reflection and instrument body color into the recorded attack. |
| `rig.fret.fingers.index` | Animate `lift` in mm and `pressure` from 0 to 1 in a cue. A lift unloads the compressed pad before opening a gap. Use the same controls on other digits. |

Each string reports `contact` (free, hover, touch, pressed or harmonic) and `compression` in mm. With a finger assigned, a gap above 0.1 mm leaves the string hovering. An effective load below 0.72 at contact damps the note. Full pressure compresses the modeled pad by 0.44 mm. These are tunable pose and sound approximations. The arm solver uses joint constraints and analytic load response. It does not compute forces between every mesh triangle.

## Synchronize sound with a host scene

Prepare the current score on a host-owned audio context. Start a live context inside a user gesture. Schedule ahead and sample that same clock on every frame. This example plays the three grips above once.

```js
async function play(context) {
  await context.resume()
  const track = await instrument.prepareAudio(context)
  const start = context.currentTime + 0.08
  track.schedule(start, 0, 3600, 1)
  function tick() {
    const ms = Math.max(0, (context.currentTime - start) * 1000)
    draw(Math.min(ms, 3600))
    if (ms < 3600) requestAnimationFrame(tick)
    else track.destroy()
  }
  tick()
}
```

`prepareAudio(context, destination)` accepts an optional mixer input belonging to the same context. `schedule(whenSeconds, fromMs, toMs, speed)` uses a half-open score window and speed 0.05–4. Call `stop()` to cancel scheduled voices or `destroy()` to free the track. Replacing the program with `set` or `program` invalidates prepared tracks. Live `pose` overrides are visual. Author pressure, damping and release as score cues when the audio should follow.

For a silent bounce use `const ctx = new OfflineAudioContext(2, 4 * 48000, 48000)`, prepare the track, call `track.schedule(0, 0, 3600)`, then `await ctx.startRendering()`. The host owns the context. The Touch studies example in the source repository (`examples/performance-lab/touch.js`) shows looping, scrubbing and slow playback.

## Read the performance as it plays

Both a prepared cue program and the player returned by `guitar.prepare(music)` expose a read-only `PerformanceTimeline`. Fetch it again after replacing a score. Each timeline describes one accepted performance and is built on first access from the same fingering, attack and release data used for playback.

```js
const program = await guitar.prepareProgram(cues)
const { time, loop } = program.snapshot()
const { current, next, change, sounding } = program.timeline.at(time, loop)
```

Version 1 uses score milliseconds. `actions` is a frozen array of `Movement` objects with an index, stable event or local cue ID, tuning, capo, contacts, releases, rests, muted strings and strikes. Authored events can supply a source ID, beat, section, chord and key. `timing` identifies written, generated or raw cue timing. A `FretContact` uses string order 6 to 1. Its physical fret includes the capo and its displayed fret counts from the capo. Omitted strings are silent. A supporting barre can still touch them. A `Strike` gives the string, actual onset, end, player, direction, missed contact and slide or bend path. A sweep has staggered strikes in one movement.

Pass the playback clock to `at` on a time update or after seeking. Keep the previous view while buffering. `current` is the most recent movement, `next` is the following action and `change` is the next different grip. These can be absent. Only a loop containing the playhead wraps the preview. Its start is inclusive and its end exclusive. `sounding` lists active strikes clipped at the loop end independently of which fingers are still down. Changing speed leaves score times unchanged.

## Build an interaction

Use `guitar.projectStrings()` to get each visible string’s nut and saddle coordinates in host CSS pixels. With `input: 'fret'`, enable `openWhenEmpty: true` to audition all six open strings while every fret is null. The first selected fret restores normal muting. Pass `{ brush: true }` to `guitar.pluck` for each crossing in a swipe to keep attacks in order while samples load.

Use string numbers 6 through 1, low to high. A six-entry frets array uses that order. Use null for muted and 0 for open. Pitches are MIDI note numbers. Use `guitar.input('select')` for app-controlled input. The neck emits `position` and custom dots emit `marker`. Listen for both. Demo playback may emit `pluck` too, so use only learner input for scoring. Use guitar.set for partial updates and guitar.performance() for live hand joints and string positions.

```js
const player = guitar.program([
  { at: 0, set: { frets: [null,null,null,null,7,null], fingers:{2:3}, hands:'both', bends:{2:0}, camera:{range:[4,9]} } },
  { at: 300, actions: [{type:'pluck',string:2}] },
  { at: 950, ease:'smooth', set: {bends:{2:2}} },
  { at: 1800, set: {bends:{2:0}} }
])
player.seek(0)
document.querySelector('#play').onclick = () => player.play(0)
```

Cue and player times are milliseconds. Use `createLesson(guitar, document)` with a version 2 lesson, call `session.open(stepId)`, then use `session.player` or `session.submit({string:2,fret:7})`. See lessons/phrase.json and lessons/movement.json. Use `player.follow(media)` for an external audio or video clock. The return value detaches the listener.

## Portable lessons and camera framing

Save `session.definition()` and `session.snapshot()` together. The version 2 definition now includes the initial guitar state used by every step. To resume on a different mount, call `createLesson(guitar, definition)` and then `session.restore(progress)`. Older definitions without `initial` inherit the current guitar when loaded. Load any studio-only parts with `prepareQuality(kind)` before creating a lesson that refers to them.

Automatic framing includes open strings and all active frets. Set `camera.range` for a fixed crop or `camera.autoFit: true` to resume automatic framing. A whole guitar view or a custom target takes precedence. A selected moving badge reports the nearest physical fret and nearest sounding MIDI pitch. A bend changes pitch while the contact stays on the same fret. A following marker follows these rules too.

The exported standard tuning and note names are read-only. Edit a copy such as `const dropD = [...tuning]`. Use `adaptCell(cell, dropD, capo)` to keep a chord’s concert pitches. Showing the standard cell at a different tuning preserves its physical shape and recomputes changed intervals.

## A call and response lesson

`session.submit` compares one contact or an unordered fingering. For an ordered melody set `const g = guitar` and `const player = session.player` after opening a step. Use this pattern with a player that demonstrates C, C, D. The app checks each contact in order. A wrong note leaves the cursor in place. With `input('select')` both taps on C sound. With `input('fret')` the second tap on a held dot clears it.

```js
const phrase = [{string: 3, fret: 5}, {string: 3, fret: 5}, {string: 3, fret: 7}]
let cursor = 0, listening = false
g.input('select')
const offEnd = player.onEnd(() => { listening = true })
const offTap = g.subscribe(e => {
  if (!listening || (e.type !== 'position' && e.type !== 'marker')) return
  g.fret(e.string, e.fret, true)
  const target = phrase[cursor]
  if (target.string !== e.string || target.fret !== e.fret) return
  if (++cursor === phrase.length) {
    listening = false
    console.log('Phrase complete')
  }
})
function replay() {
  cursor = 0
  listening = false
  return player.play(0)
}
// On step change or unmount, call offTap(), offEnd() and player.pause().
```

Call `replay()` from a button. The promise from `play(0)` resolves at startup. Register `onEnd` once per player before pressing Play. It runs at each natural finish of local playback, including slow retries. Pausing, seeking, cancelling, looping and other players never trigger it. For external media use the media element’s `ended` event.

Handle `e.type === 'error'` in the guitar subscription. For example, if a sample fails to load, clear the busy state, show the message and let the learner replay. A failed start does not emit a natural finish.

Use `player.speed(0.7)` before replay for a slower demo. For touch screens, `g.project(string, fret)` returns local CSS coordinates. Give closely spaced positions separate, comfortably sized controls when needed.

## MIDI input

```js
const midi = createMidiInput(guitar, {position: 5})
midi.send([0x90, 66, 96])
midi.send([0x80, 66, 0])
// When the host has a MIDIInput, use input.onmidimessage = e => midi.send(e.data)
// Call midi.reset() before switching modes or disconnecting.
```

During playback the default MIDI mode, `play-along`, temporarily takes control of the played string. Releasing it restores the score at the current time. Use `mode: 'listen'` with `onInput` to observe input, or `mode: 'takeover'` to take control of the guitar. Live camera and label edits leave the program clock running. Call `guitar.releaseView('zoom')` to return zoom to the program or `guitar.releaseView()` to clear all view overrides.

Messages include note on, note off, velocity, CC 120 and CC 123. Zero velocity releases the note. Set channelStrings to a one-based channel-to-string map for per-string controllers. Unmapped channels use free strings near the requested fret. Out-of-range, unsupported or unplayable messages return false. The adapter never requests device access. It does not parse MIDI files, handle pitch wheels or send hardware output.

## Multiple boards

```js
import { createBoards, compileSheet } from '/sdk/guitar.js'
const boards = await createBoards()
const chart = compileSheet(await fetch('/sdk/chords.json').then(r => r.json()))
const cell = chart.cell(0,{root:'C'})
const spec = boards.specs.acoustic
const view = boards.draw(canvas, {spec, view:0, notes:cell.notes, range:cell.range, horizontal:true, relative:true})
const point = view?.project(spec.frames['6:8'].label, canvas.clientWidth, canvas.clientHeight)
```

Use the same collection for all canvases. Projection uses CSS pixels. Call view.pick(x,y) with normalized 0–1 coordinates on the last live drawing. For still diagrams only, pass true as the final draw argument to cache. Call boards.prepareQuality(kind) for the gallery models. From a click handler use boards.audio.pluck(kind,string,fret,viewId). For a scheduled chord, await boards.audio.prepare(kind,cell.notes) and call boards.audio.note(kind,s,f,viewId,boards.audio.now + delaySeconds) per note. Use boards.audio.strokes(viewId), boards.audio.retune(viewId, centsForString) and boards.audio.stop(). Audio clock times use seconds. Call boards.destroy() on unmount.

Pass `{temporal: true}` to `createBoards` to accumulate samples across repeated live 3D draws. Cached stills use supersampling. Keep the same view ID and canvas for a continuous shot. Change the view ID on a cut to discard history. Gallery lighting defaults to the center of the view if you omit the target.

See guitar.d.ts and its linked declarations for the full public contract. Import through the package root or guitar.js. The original SDK source is MIT licensed. Original 3D assets use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [ASSETS.md](ASSETS.md) for suggested attribution and scope. Keep the separate third-party notices for source assets, samples, fonts and included third-party code in credits/index.html.

### Fingerstyle playback

For a repeated pair on the high strings, the planner weighs a short index barre against independent fingers and checks the grip against the instrument. In an alternating-bass passage the index can stay flat while only one side is picked. The same support can continue through a hammer on a different string. You can still supply explicit fretting fingers in the music.

Generated cues may include `restIndex`, the string numbers under the silent part of a continuing barre. Keep this field when copying a resolved performance. These strings stay null in the written frets and do not create pitches, labels or attacks. An open or lower note in the span requires a different grip.

For a scored pluck, the cue time is the release and the audio onset. A bare thumb begins loading 40 ms earlier. Other free fingers use 31 ms, with 18 ms for hybrid plucks. Leave a lead-in before the first note to show the approach. A note at zero begins at release. These times refer to the score clock, so playing at quarter speed makes the loading phase four times longer on screen.

Use the same frame from `instrument.updateAt(ms)` for the joints and wire. On `frame.strings[6 - string]`, subtract `pickRest` from `pick` to inspect displacement in millimetres. A fingertip joint is inside the skin. Contact is resolved against the pad surface. When a programmed picking hand is visible, bare-finger plucks check the distal skin triangles against the curved string segments and their radii at release. The thumb also checks the start of loading. The renderer and scheduler use the same decision. A missed gesture continues through the air without exciting the wire or scheduling a new note. Author lifts and targets in the score for deterministic playback. The Three.js host also checks active picking-finger overrides when scheduling. Stop and reschedule a prepared track after changing live poses to replace audio already queued.

For a bare thumb, the side of the pad drives a compliant string. A quasistatic spring model uses the picking location, effective span, effort, available travel and nominal material properties to estimate the draw. Friction limits that draw. Stored energy sets the intensity of the recorded voice. Adjust picking-thumb `pressure` from 0 to 1 or use `lift` in millimetres. A zero-pressure stroke produces no attack. `physics.gain` and `physics.strings[string].amplitude` remain visual controls. The released string uses damped modes. Score time still sets the release deadline. This model does not simulate unrestricted contacts or synthesize the acoustic body from scratch. Strums, hybrid strokes, standalone sample triggers and MIDI retain their own timing paths.

A score programmed through the Three.js entry point uses the next stroke of the same finger to plan its recovery. The timing comes from the score, so reverse seeks and speed changes reproduce the same hand. A thumb sweep follows the string spacing through the final contact.

For bare fingerstyle, an explicit `{type: 'mute'}` returns available fingers to ringing strings. A second stop after a dead note silently returns to that string. A single-string stop accepts `string` as usual. These touches never schedule another note. The visual stop supports up to five strings at once. A sixth string still stops in the audio. Blade and hybrid strokes keep their existing grip. An explicit finger target or authored pose takes priority.

Set `rig.body.visible` for the seated player and `rig.body.follow` to adjust posture response. The player is a study model. Joint transforms, shading and wire interaction are approximations. Developers can use any camera with the public scene root.

### What the hands do on their own

Joints work like joints. The thumb and fingers never leave their sockets, hinges only hinge, and limits come from the Blender rig. When a note is far away the palm travels. A pose you write yourself (`joints`, `curl`, `twist` or `target`) is drawn as asked, even past a limit. On the thumb behind the neck, `curl` sets the middle and end joints, and the neck keeps deciding where its base points.

A pluck gets the skin behind the string, pulls it aside and lets go. At full strength the thumb and the fingers pull it about 5 mm and a pick about 2.5 mm. When thumb and finger pinch neighbouring strings they pull less, so they do not meet. If no skin is on the string, that note stays silent.

With a pick, the arm follows the notes and the wrist makes the strokes. The free fingers hang half open above the strings.

While a string rings, the player draws the soft band an eye or a camera would see. A paused picture shows the string sharp. The CPU path uses a small WebAssembly SIMD module embedded in the JavaScript bundle. It needs no external download, worker, cross-origin isolation or additional server configuration. If the browser or its content security policy blocks the module, JavaScript performs the same skinning, lighting and normal calculations. Mesh density and animation timing stay the same.

In a Three.js host, pass `shutter` to `updateAt` for the same band.

### Soft shadows in your own scene

Three.js turns its shadow samples at every pixel, which shows as a hatched pattern on smooth skin. `softShadow` uses nine fixed samples and gives an even edge. It needs `WebGPURenderer`, which also covers WebGL 2.

```js
import { softShadow } from '@fretroom/guitar/three'

light.castShadow = true
light.shadow.filterNode = softShadow
```

## The hand asset

One hand, made in Blender, serves both sides. The player mirrors it for picking. It is embedded in both SDK entry points. `rig.pick`, `rig.plectrum` and the digit controls drive it. The four reported points still mark the start of each link and the endpoint. For the default grip, leave the thumb and index unassigned and set the other fingers individually. Explicit joint locations or targets can deliberately break the grip. For hybrid picking use middle, ring or pinky alongside the blade.

[Edit or replace the Blender hands](https://github.com/wpulier/fretroom-sdk/blob/v3.13.0/authoring/HANDS.md) or [get the hand and both player scenes](https://github.com/wpulier/fretroom-sdk/releases/download/v3.13.0/fretroom-hands-3.13.0.zip). Personal footage and reference photos are excluded.

## Save music in sets

A set is an ordered list of editable pieces. Paste a set, one piece or a standalone MusicInput into the Playground or drop in the file. In the local app sets are saved in `lessons/`. Signed-out browser sessions use local storage. The piece title menu offers **Save a copy** and **Download folder**.

```js
import { createPerformanceSession, createMusicSet } from '@fretroom/guitar'
const session = createPerformanceSession(guitar)
const score = {kind:'scale', root:'C', family:'major'}
const result = await session.apply(score)
if (!result.ok) throw Error(result.issues[0].message)
const piece = session.exportPiece('scale', 'C major')
const json = JSON.stringify(createMusicSet('Warmups', [piece]))
// Save json to a file or your application storage.
await session.apply(JSON.parse(json).items[0], 'open')
session.direct({view:'fret', labels:'interval'})
session.direct({camera:{orbit:[-0.45,-0.28],zoom:0.55}})
```

The same `MusicInput` works with `session.validate(score)`, `session.apply(score)`, `createMusicPiece(score)`, and `createMusicSet('Warmups', [score])`. Titles and unique piece IDs are optional on creation. The set stores editable notation. Playback resolves timing, tuning, strings, grips, picking, sound, TAB and labels. Omit any view or camera directions to keep the 3D view under live control.

A chord sheet uses `{kind:'sheet', text:'[C:2] [G:2]\n[Am]', bpm:90}`. It shares the editor’s bracketed chord and chord-over-words parser. Each chord gets one downstroke. An unmarked chord fills a bar. A suffix such as `:2` gives a length in quarter notes, and each bar must add up. For exact picking and fingering use `events` or `tab`. A song can mix passage types in its sections.

In the local player use MCP `save_music` with `{music:score}`. It validates and saves the piece in one call. The reply includes `file`, `url`, `set`, `pieceId` and `rev`. The link works while the local server is running at that address. Supply the last three fields with the revised music to update the same piece. Omit the ID to keep both versions. A raw score saved as a new JSON file under `lessons/` also opens directly. The first saved change converts that file to a set.

Pieces loop by default. Song sections supply the loop menu automatically when no custom phrases are present. The source, live controls and playback clock are independent. `direct` merges controls. A new preset clears custom lens settings. Use `releaseCamera()` to keep the labels or `direct(null)` to clear all overrides. Editing the current score preserves the controls. Opening a different piece resets them. Only the authored score and optional directions and phrases go into `exportPiece`.

With Web Audio, sessions pre-render a stereo loop of up to 30 seconds at the selected speed. The audio thread repeats this buffer even when drawing stalls. Longer ranges use the progressive scheduler. For live per-string MIDI takeover or muting, pass `{bufferLoops:false}` to `createPerformanceSession` so the player retains independent voices.

## Direct a performance

```js
import { createPerformanceSession } from '@fretroom/guitar'
const session = createPerformanceSession(guitar)
const source = {
  music: {kind:'song', bpm:90, sections:[
    { id:'intro', name:'Introduction', repeat:2, music:{
      kind:'events', events:[
        {id:'first', notes:['C4'], duration:1},
        {id:'last', notes:['E4'], duration:1}
      ]
    }}
  ]},
  directions: [
    {at:0, view:'front', labels:'note'},
    {at:{event:'intro/1/first'}, view:'fret', glide:300, caption:'Repeat slowly.'}
  ],
  phrases:[{id:'intro', title:'Introduction', from:0, to:{beat:5}}]
}
const result = await session.apply(source)
if (result.ok) playButton.onclick = () => session.transport({action:'play', phrase:'intro'})
// On a later edit
await session.apply([{section:'intro',event:'last',occurrence:2,patch:{notes:['F4']}}])
const editable = session.inspect().source
// On teardown, destroy the session before the guitar.
```

`validate(source)` performs the same musical and physical checks without taking over playback. Both validate and apply return `ok` and `issues` with an event ID or source location where available. Call `undo()` for the preceding revision. The session keeps up to twenty edits in memory. Use `apply(source, 'open')` to start another document. The host owns persistence. Keep the editable source. The resolved copy in `session.player.arrangement` includes the chosen notes, string assignments and generated cues.

Use `validate(source, {events:true})` to inspect resolved notes before applying. To make an editable copy of a scale, progression or six-line text TAB, call `editPerformance(source, [{expand:true}])`. For a song, specify the section with `{section:'intro', expand:true}`. Generated scale overlays are omitted when converted to individual events. The original remains unchanged.

Use milliseconds, one-based global beats or resolved event IDs as anchors. A song event is identified by section ID, zero-based repeat index and source event ID separated by slashes. The edit option `occurrence` counts from one. Omit it to edit every repeat. Specify a new passage in a section edit to replace its music and clear its variations. For legacy inputs, the session assigns IDs on first use. Save them before rearranging sections.

Each direction is a complete shot until the next point. Set `view` to front, own, fret, pick, thumb, side or neck. Override the camera with a partial SDK Camera. Add labels, markers, guides, lighting, hands, hiddenLayers, callouts, octaves or labelStyle. A glide is measured in score milliseconds. Sample the timed caption with `session.track.caption(time)`. Call `session.direct(shot)` for a temporary override, then `session.direct(null)` to resume. `session.preview('frame', 0)` returns a JPEG data URL when paused. `session.preview('audio', 0, 3000)` gives a stereo AudioBuffer rendered at 48 kHz. Use `player.renderAudio()` for the full performance. The host must provide a visible mount for frame capture.

`session.transport` accepts an action (play, pause, stop, seek), at, speed, phrase and loop. A phrase selects its range and loops unless loop is false. Start live audio from a gesture. Use `guitar.audioState()` to check audio availability and `session.capabilities()` to discover supported controls. See session.d.ts for the complete types.
