// The examples of the home page. The page prints the body of `run` as the code of an
// example and then calls that same function, so what stands there is what is heard. No
// imports: the code can be read while the guitar is still on its way.
export const demos = {
  Song: {
    about: 'Switch between fingers and a pick as the song plays.',
    view: 'front',
    song: 'twang',
    frets: [0, 9],
    async run({ guitar, songOf, replay, style }) {
      const { cues, duration } = songOf('twang')
      const part = cues.filter(c => c.at < duration)
      part.push({ at: duration })

      const player = await guitar.prepareProgram(
        replay(part, style),
      )

      return player
    },
  },
  Chords: {
    about: 'Name the chords. The SDK finds the grips and strums them in time.',
    view: 'front',
    program: 'chord',
    frets: [0, 4],
    async run({ guitar, style }) {
      const { player } = await guitar.prepare({
        kind: 'progression',
        style,
        chords: ['Am', 'F', 'C', 'G'],
        bpm: 96,
      })

      return player
    },
  },
  Scale: {
    about: 'Ask for a scale. Label the whole box while the hand plays it.',
    view: 'fret',
    at: 200,
    // Less from above, so that the labels of neighboring strings stand apart.
    tilt: [0.34, 0.12],
    closer: 1.3,
    program: 'scale',
    async run({ guitar, style }) {
      const { player } = await guitar.prepare({
        kind: 'scale',
        style,
        root: 'A',
        family: 'minor pentatonic',
        position: 5,
        octaves: 2,
        bpm: 84,
      })
      player.show({
        labels: 'interval',
        map: 'full',
      })

      return player
    },
  },
  TAB: {
    about: 'Paste text TAB, with its slides, bends and hammer-ons.',
    view: 'fret',
    at: 200,
    program: 'lesson',
    async run({ guitar, style }) {
      const { player } = await guitar.prepare({
        kind: 'textTab',
        style,
        bpm: 76,
        text: `
e|-------------5-8-5-----|
B|-------5h8-------8-5~--|
G|-5/7-7-----------------|
D|-----------------------|
A|-----------------------|
E|-----------------------|`,
      })

      return player
    },
  },
  Bend: {
    about: 'Time each gesture in milliseconds.',
    view: 'fret',
    at: 236,
    program: 'Bend',
    run({ guitar, style }) {
      const grip = {
        frets: [null, null, null, null, 7, null],
        fingers: { 2: 3 },
        rig: { brace: true },
      }
      const pluck = { type: 'pluck', string: 2 }
      pluck.player = style === 'pick'
        ? 'pick' : 'middle'
      const player = guitar.program([
        { at: 0, set: grip },
        { at: 340, actions: [pluck] },
        { at: 570 },
        { at: 1280, set: { bends: { 2: 2 } } },
        { at: 1830 },
        { at: 2630, set: { bends: { 2: 0 } } },
        { at: 3100 },
      ])
      return player
    },
  },
  MIDI: {
    about:
      'Pass on MIDI messages. Here the keys below the guitar send them, as a real input would.',
    view: 'fret',
    at: 200,
    program: 'midi',
    run({ guitar, createMidiInput, keys }) {
      const midi = createMidiInput(guitar, {
        position: 5,
      })

      keys.onmidimessage = (event) => {
        midi.send(event.data)
      }
    },
  },
}

/** The body of an example as somebody would write it in their own app. */
export function source(name, style) {
  const lines = String(demos[name].run).split('\n').slice(1, -1)
  const indent = Math.min(
    ...lines.filter((l) => /^ {4}/.test(l)).map((l) => l.search(/\S/)),
  )
  const code = lines
    .map((l) => (/^ {4}/.test(l) ? l.slice(indent) : l))
    .join('\n')
    .replace(/return player$/, 'player.play()')
  if (name === 'MIDI') return code
  return [
    ...(demos[name].song
      ? ["import { songOf, replay } from './pieces.js'", '']
      : []),
    `const style = '${style}'`,
    code,
  ].join('\n')
}

const token =
  /(`[^`]*`|'[^']*')|\b(const|await|async|return|import|from|for|of|new)\b/g
/** Prints an example with its strings and keywords in color. */
export function print(name, style) {
  const code = source(name, style),
    parts = []
  let end = 0
  for (const match of code.matchAll(token)) {
    const node = document.createElement(match[1] ? 'i' : 'span')
    node.textContent = match[0]
    parts.push(code.slice(end, match.index), node)
    end = match.index + match[0].length
  }
  document.getElementById('code').replaceChildren(...parts, code.slice(end))
  document.getElementById('about').textContent = demos[name].about
  document.getElementById('songTitle').hidden = !demos[name].song
  document.getElementById('picking').hidden = name === 'MIDI'
  for (const b of document.querySelectorAll('[data-clip]'))
    b.setAttribute('aria-pressed', String(b.dataset.clip === name))
}

const asked = new URLSearchParams(location.search).get('demo')
export const opening = Object.hasOwn(demos, asked) ? asked : 'Song'
export const openingStyle = document.querySelector(
  '[data-style][aria-pressed=true]',
).dataset.style
print(opening, openingStyle)
