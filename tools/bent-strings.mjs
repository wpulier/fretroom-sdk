// A bent string pushes the ones beside it ahead of the finger. They lie side by
// side there, each with its own thickness, and never on top of each other.
import assert from 'node:assert/strict'
import { specs } from './hand-fixture.mjs'
const { stringsAt } = await import('../src/performance.ts')
const { initial } = await import('../src/program.ts')
let pushed = 0,
  tight = Infinity
for (const spec of Object.values(specs))
  for (const s of [1, 2, 3, 4, 5, 6])
    for (const fret of [2, 5, 7, 9, 12])
      for (const bend of [0.5, 1, 2, 3])
        for (const pressure of [0.3, 0.7, 1]) {
          const rows = (bent) =>
            stringsAt({
              ...initial(),
              spec,
              motions: [{ s, fret, bend: bent }],
              fingers: { [s]: 3 },
              rig: { pressure: { ring: pressure } },
            })
          const still = rows(0),
            now = rows(bend)
          const at = now[6 - s].wire[2]
          const x = (row) => {
            const j = row.points.findIndex((p) => p[2] >= at - 1e-6)
            const [a, b] = [row.points[Math.max(0, j - 1)], row.points[j]]
            return a[0] + ((b[0] - a[0]) * (at - a[2])) / (b[2] - a[2] || 1)
          }
          for (let i = 0; i < 5; i++) {
            const space = x(now[i + 1]) - x(now[i])
            const room = now[i].radius + now[i + 1].radius
            const where = `${spec.id}, string ${s} fret ${fret} bent ${bend}, strings ${6 - i} and ${5 - i}`
            tight = Math.min(tight, space - room)
            assert.ok(
              space > room + 0.15,
              `${space.toFixed(2)} mm between two strings, ${room.toFixed(2)} thick (${where})`,
            )
            if (Math.abs(x(now[i]) - x(still[i])) > 0.1 && 6 - i !== s) pushed++
          }
        }
assert.ok(pushed > 100, 'a bend reaches the strings beside it')
console.log(
  `PASS ${pushed} pushed strings lie side by side, ${tight.toFixed(2)} mm apart at least`,
)
// A vibrato rocks the string from rest and brings it back there. It may begin and end
// at any time, and be made wider or quicker on the way: the finger never jumps, and
// turns round without a jolt. A picture taken out of turn shows the same.
{
  const { timeline } = await import('../src/program.ts')
  const { offsetForBend } = await import('../src/performance.ts')
  let worst = 0
  for (const spec of Object.values(specs))
    for (const [s, fret] of [
      [2, 10],
      [3, 7],
      [5, 5],
    ])
      for (const hz of [3.7, 5.45, 7.3])
        for (const depth of [0.18, 0.5])
          for (const [on, more, stop] of [
            [230, 0, 1410],
            [517, 1190, 2003],
            [1013, 1340, 1777],
          ]) {
            const frets = [6, 5, 4, 3, 2, 1].map((n) => (n === s ? fret : null))
            const base = { ...initial(), instrument: spec.id }
            const program = timeline(
              base,
              [
                { at: 0, set: { frets, fingers: { [s]: 3 } } },
                { at: on, set: { vibrato: { [s]: { depth, hz } } } },
                ...(more
                  ? [
                      {
                        at: more,
                        set: {
                          vibrato: {
                            [s]: { depth: 1.6 * depth, hz: 1.3 * hz },
                          },
                        },
                      },
                    ]
                  : []),
                { at: stop, set: { vibrato: {} } },
                { at: 2600, set: {} },
              ],
              specs,
            )
            const bend = (ms) => program.sample(ms).bends[s] ?? 0
            const where = `${spec.id}, string ${s} fret ${fret}, ${hz} a second, ${depth} deep, from ${on}`
            const wide = more ? 1.6 * depth : depth,
              quick = 2 * Math.PI * (more ? 1.3 * hz : hz)
            const far = Math.abs(offsetForBend(spec, s, fret, wide))
            const bends = [],
              x = []
            for (let ms = 0; ms <= 2600; ms += 2) {
              bends.push(bend(ms))
              x.push(offsetForBend(spec, s, fret, bends.at(-1)))
            }
            assert.ok(
              bends.slice(0, on / 2).every((b) => !b),
              `moves before it begins (${where})`,
            )
            assert.ok(
              bends.slice(stop / 2 + 100).every((b) => !b),
              `never comes to rest (${where})`,
            )
            assert.ok(
              Math.abs(Math.max(...bends) - wide) < 0.03 * wide,
              `${Math.max(...bends)} at its widest (${where})`,
            )
            for (let i = 2; i < x.length; i++) {
              const jolt =
                Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]) /
                ((far / 2) * (0.002 * quick) ** 2)
              worst = Math.max(worst, jolt)
              assert.ok(
                jolt < 5,
                `the string jolts ${jolt.toFixed(1)} at ${2 * i} (${where})`,
              )
            }
            for (const ms of [1500, 700, 1998, 1300])
              assert.equal(bend(ms), bends[ms / 2], where)
          }
  console.log(
    `PASS vibrato, at most ${worst.toFixed(1)} times the push of an even swing`,
  )
}
