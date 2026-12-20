// Build close-position and drop-3 seventh voicings from standard tuning.
// Semitone offsets relative to the bass note become frets on each string.
export function defaultChords() {
  const open = [40, 45, 50, 55, 59, 64]
  const rows = [6, 5, 4]
  const tones = {
    maj7: [4, 7, 11],
    7: [4, 7, 10],
    m7: [3, 7, 10],
    'm7♭5': [3, 6, 10],
    dim7: [3, 6, 9],
  }
  const columns = ['maj7', '7', 'm7', 'm7♭5', 'dim7']
  const offsets = rows.map((root) =>
    columns.map((name) => {
      const [third, fifth, seventh] = tones[name]
      const bass = 6 - root
      const voices =
        root === 6
          ? [0, null, seventh, third + 12, fifth + 12]
          : [0, fifth, seventh, third + 12]
      return open.map((pitch, i) =>
        voices[i - bass] == null ? null : voices[i - bass] + open[bass] - pitch,
      )
    }),
  )
  return {
    version: 1,
    title: 'Standard tuning voicings',
    mode: 'comparison',
    requires: [],
    columns,
    rows,
    offsets,
    changes: [
      'Major seventh',
      'Dominant seventh',
      'Minor seventh',
      'Half diminished',
      'Fully diminished',
    ],
    roles: {
      0: '1',
      3: '♭3',
      4: '3',
      6: '♭5',
      7: '5',
      9: '♭♭7',
      10: '♭7',
      11: '7',
    },
  }
}
