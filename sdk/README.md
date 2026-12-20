# Fretroom guitar SDK

The SDK renders playable acoustic and electric guitars in a browser. Build lessons, interactive chord grids, MIDI controllers or hand animations in your own app. No hosted service is required.

## Install

Install the provided archive with `npm install ./fretroom-guitar-3.4.1.tgz`. Copy the installed `node_modules/@fretroom/guitar` directory to your static server at `/sdk/`. Keep its relative paths intact, including models, audio, lessons, studio.hdr and credits. Alternatively, extract the archive with `tar -xzf fretroom-guitar-3.4.1.tgz --strip-components=1 -C public/sdk` after creating `public/sdk`. Serve via HTTP.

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

## Build an interaction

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

See guitar.d.ts and its linked declarations for the full public contract. Import through the package root or guitar.js. The original SDK source is MIT licensed. Original 3D assets use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [ASSETS.md](ASSETS.md) for suggested attribution and scope. Keep the separate third-party notices for source assets, samples, fonts and included third-party code in credits/index.html.
