// Fewer pixels help only when the graphics are what keeps a picture waiting. A
// slow processor must never cost the viewer sharpness or shadows.
import assert from 'node:assert/strict'
import { Pace } from '../src/pace.ts'

// A computer that needs `work` ms on the processor and `graphics` ms for all the
// pixels, and shows a picture at the next refresh once both are done.
function play(
  pace,
  seconds,
  { work, graphics, other = 0, refresh = 1000 / 60 },
  clock = { now: 0 },
) {
  const seen = []
  for (const end = clock.now + 1000 * seconds; clock.now < end;) {
    const need = Math.max(work + other, graphics * pace.scale ** 2)
    pace.picture(clock.now, work)
    seen.push(pace.level)
    clock.now += refresh * Math.max(1, Math.ceil(need / refresh - 1e-6))
  }
  return seen
}
const last = (list) => list.at(-1)
const share = (list, level) =>
  list.filter((x) => x === level).length / list.length

// The processor is slow, the graphics are not: always the full picture.
for (const work of [18, 25, 40, 70])
  assert.ok(
    play(new Pace(), 60, { work, graphics: 6 }).every((x) => x === 0),
    `${work} ms of work lowered the level`,
  )
// Both are fast.
assert.ok(play(new Pace(), 60, { work: 8, graphics: 9 }).every((x) => x === 0))
// The graphics are slow: down as far as it takes, and it stays there.
assert.equal(last(play(new Pace(), 8, { work: 5, graphics: 24 })), 1)
assert.equal(last(play(new Pace(), 8, { work: 5, graphics: 40 })), 2)
// It tries for more now and then, but ever more rarely.
assert.ok(share(play(new Pace(), 300, { work: 5, graphics: 40 }), 2) > 0.85)
// The page itself is slow around the picture. Fewer pixels are tried once, do
// nothing, and are given up.
const page = play(new Pace(), 300, { work: 5, graphics: 6, other: 34 })
assert.equal(last(page), 0)
assert.ok(share(page, 0) > 0.9, 'pixels went for nothing')
// Something else kept the graphics busy for a while. The full picture returns,
// also when the processor is slow by then.
for (const work of [5, 25]) {
  const pace = new Pace(),
    clock = { now: 0 }
  assert.ok(last(play(pace, 8, { work: 5, graphics: 40 }, clock)) > 0)
  assert.equal(
    last(play(pace, 40, { work, graphics: 6 }, clock)),
    0,
    `still coarse with ${work} ms of work`,
  )
}
// A page that was hidden or stood still says nothing about speed.
const idle = new Pace()
for (let i = 0; i < 500; i++) idle.picture(400 * i, 5)
assert.equal(idle.level, 0)
console.log('PASS fewer pixels only when they help')
