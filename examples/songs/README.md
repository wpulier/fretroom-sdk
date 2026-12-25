# Songs and practice

Nine pieces and an exercise generator, played by the SDK. Open the **Songs** page of the built site (`npm run dev`, then `songs.html`).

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

## Check

`npm run test:songs` takes under a minute. It checks that every note of every piece and exercise has a finger, that no finger touches a string that should ring, that each piece uses the technique it is listed under, and that the palm reaches each chord in time. `npm run test:playing` then watches the hands play them.
