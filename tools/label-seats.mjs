// A label tells which string and which fret it belongs to by where it is: on that string,
// in that fret or behind the nut, whatever else has a label and however small the guitar.
import assert from 'node:assert/strict'
const { seat, settle } = await import('../src/layout.ts')

// A neck across the picture, a little askew. The nut is on the right, as in the front view.
const neck = (apart, tilt) => {
  const scale = apart * 62,
    [c, s] = [Math.cos(tilt), Math.sin(tilt)]
  const wire = (f) => scale * (1 - 2 ** (-f / 12))
  const at = (string) => (f) => {
    // A label has its place halfway between two frets, and an open string at the nut.
    const low = Math.floor(f),
      mid = (n) => (n < 1 ? 0 : (wire(n) + wire(n - 1)) / 2)
    const x = 900 - (mid(low) + (mid(low + 1) - mid(low)) * (f - low)),
      y = 200 + (string - 3.5) * -apart
    return [x * c - y * s, x * s + y * c]
  }
  const along = ([x, y]) => 900 - (x * c + y * s),
    across = ([x, y]) => y * c - x * s
  return { wire, at, along, across }
}
let seed = 7
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
let seen = 0,
  closest = Infinity
for (const apart of [6, 7.5, 9.4, 12, 16, 22, 30, 60])
  for (let round = 0; round < 400; round++) {
    const { wire, at, along, across } = neck(apart, 0.16 * random() - 0.08)
    // A chord within four frets somewhere on the neck, or the map of a scale.
    const low = Math.floor(random() * 9),
      map = round % 4 === 0
    const notes = [1, 2, 3, 4, 5, 6].flatMap((string) => {
      const some = map ? [0, 1, 2, 3] : [Math.floor(random() * 4)]
      return some
        .filter(() => random() < (map ? 0.6 : 0.85))
        .map((n) => ({
          string,
          fret: low < 1 || random() < 0.8 ? low + n : 0,
        }))
    })
    const seats = notes.map(({ string, fret }) =>
      seat(at(string), at(string === 6 ? 5 : string + 1), string, fret, 0),
    )
    settle(seats)
    for (const [i, p] of seats.entries()) {
      seen++
      const { string, fret } = notes[i],
        here = [p.x, p.y]
      const off = across(here) - (200 + (string - 3.5) * -apart)
      assert.ok(Math.abs(off) < 0.01, `a label left its string by ${off}`)
      if (fret)
        assert.ok(
          along(here) > wire(fret - 1) - 0.6 * apart &&
            along(here) < wire(fret) + 0.6 * apart,
          `a label of fret ${fret} is not in it, ${apart} apart`,
        )
      else
        assert.ok(along(here) <= -p.r, 'an open string is not behind the nut')
      assert.ok(p.r >= 6 && p.r <= 20)
      // Three notes to a hand's breadth have room for all of their labels.
      for (const [j, q] of seats.slice(0, i).entries())
        if (!map && apart >= 9 && notes[j].string !== string) {
          const room = Math.hypot(p.x - q.x, p.y - q.y) - p.r - q.r
          closest = Math.min(closest, room)
          assert.ok(
            room > -1.5,
            `labels cover each other by ${-room}, ${apart} apart: ${JSON.stringify([notes[i], notes[j]])}`,
          )
        }
    }
  }
console.log(
  `PASS ${seen} labels on their own strings and frets, the closest two ${closest.toFixed(1)} px apart`,
)
