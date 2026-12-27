# Songs and practice

Nine pieces and an exercise generator, played by the SDK. They are the examples in the **Playground** of the built site (`npm run dev`, then `playground.html`).

| Way of playing | Pieces |
| --- | --- |
| Pick | Paper Moonrise (acoustic), Whiskey Before Breakfast (acoustic), Midnight Motor (electric) |
| Hybrid | House of the Rising Sun (acoustic), Redwood Twang (electric), Blue Hour (electric) |
| Fingerstyle | Porch Light (acoustic), Romance (acoustic), Greensleeves (acoustic) |

The pieces are written as plain Fretroom cues in [songs.js](songs.js). Each has an `id`, `title`, `credit`, `style`, `guitar`, `bpm`, `cues` and a `duration` in milliseconds. Pass `cues` to `guitar.program()`.

## Make an exercise

[practice.js](practice.js) turns a key and a set of notes into cues. It uses the SDK's own planners for the fingering and the strokes. `style` is `pick`, `hybrid` or `fingerstyle`.

```js
import { planFingerings, planPicking } from '@fretroom/guitar'
import { arpeggios, chords, line, scales } from './practice.js'

const sdk = { planFingerings, planPicking }
const scale = line(sdk, { root: 'A', steps: scales['minor pentatonic'], style: 'pick', bpm: 96 })
const arpeggio = line(sdk, { root: 'G', steps: arpeggios.maj7, style: 'hybrid', instrument: 'electric' })
const song = chords(sdk, { names: 'C Am F G', style: 'fingerstyle' })

guitar.set({ instrument: 'acoustic', hands: 'both' })
await guitar.program(scale.cues).play(0)
```

A scale or arpeggio covers two octaves in one hand position, up and back down.

## Choose the fingers

The Playground shows the finger of every fretted note under the TAB. Click a number, or press **Change a finger**, to pick another one. In a chord the other fingers move out of the way, and a finger that no hand could use there is dimmed. **Code** then holds your version, ready to copy into `guitar.program()`.

In code, name the fingers of a shape by string, from 1 for the index to 4 for the little finger. The SDK fills in the ones you leave out.

```js
{ at: 0, set: { frets: [null, null, 7, null, null, null], fingers: { 4: 3 } } }
```

## Check

`npm run test:songs` takes under a minute. It also checks the finger numbers and what choosing one changes. It checks that every note of every piece and exercise has a finger, that no finger touches a string that should ring, that each piece uses the technique it is listed under, and that the palm reaches each chord in time. `npm run test:playing` then watches the hands play them.
