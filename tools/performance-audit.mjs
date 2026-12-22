import { inspectHand, guitarParts } from './pick-intersections.mjs'
import { generatedSong, Hands, specs, phrase } from './hand-fixture.mjs'
import {
  library,
  arrange,
  names,
  roots,
  families,
  vary,
} from '../examples/performance-lab/scores.js'
import {
  obstruction,
  padProbe,
  pickGap,
  padIssue,
  pickIssue,
  distance,
} from '../examples/performance-lab/measure.js'
const { score } = await import('../src/score.ts')
const { initial, patchState } = await import('../src/program.ts')
import * as T from 'three/webgpu'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const { perform } = await import('../src/hands.ts')
const bytes = fs.readFileSync('src/hands/assets/fretting-hand.bin')
const base = 260 + 12 * bytes.readUInt32LE(0)
const owner = (i) => names[Math.floor((bytes[base + 4 * i] - 2) / 3)]
const hands = new Hands()
let inspect, parts
const round = (x) => (x === null ? null : Math.round(x * 1000) / 1000)
function examine(spec, cfg) {
  const song = generatedSong(arrange(cfg), spec)
  const sample = phrase(spec, song.cues)
  const seq = score(
    patchState(initial(), { instrument: spec.id, hands: 'both' }, specs),
    song.cues,
    specs,
  )
  const scheduled = seq.voices.filter((v) => v.at < song.duration)
  assert.deepEqual(
    scheduled.map((v) => [v.at, v.s, v.f]),
    song.attacks.map((v) => [v.at, v.s, v.fret]),
  )
  const issues = [],
    hits = []
  const totals = {
    attacks: 0,
    fretted: 0,
    pads: 0,
    misses: 0,
    held: 0,
    picks: 0,
    wrong: 0,
    frames: 0,
    jumps: 0,
    reach: 0,
    close: 0,
    intersections: 0,
    blocked: 0,
    guitar: 0,
  }
  let peak = { mm: 0 },
    prev
  function flag(a, type, mm, part, s = a.s) {
    issues.push({
      at: a.at,
      bar: a.bar,
      event: a.event,
      s,
      type,
      mm: round(mm),
      part,
    })
  }
  for (const a of song.attacks) {
    const { o, rows } = sample(a.at)
    const report = hands.update(o, rows),
      r = rows[6 - a.s]
    const { grip } = song.events[a.event]
    totals.attacks++
    if (process.env.GENERATED) assert.deepEqual(o.fingers, grip.set.fingers)
    inspect ??= inspectHand(hands, 'left')
    // Intersect the vibrating polyline, not its chord, with the refitted
    // skin. Exclude the seat on the fret and the length behind it.
    const cutoff = r.wire[2] + 3
    const first = r.points.findIndex((p) => p[2] > cutoff)
    const points = r.points.slice(first)
    const p = new T.Vector3(...r.points[first - 1])
    const q = new T.Vector3(...points[0])
    points.unshift(p.lerp(q, (cutoff - p.z) / (q.z - p.z)).toArray())
    const hits3d = inspect(parts, [{ ...r, points }])
    const crossed = hits3d.filter(
      (h) =>
        !h.pair.includes('/string.') &&
        !h.pair.includes('/base.') &&
        !h.pair.includes('/studio.'),
    )
    const solid = hits3d.find(
      (h) => h.pair.includes('/base.') || h.pair.includes('/studio.'),
    )
    if (solid) {
      totals.guitar++
      flag(a, 'guitar', null, solid.pair)
    }

    if (crossed.length) {
      totals.intersections++
      flag(a, 'skin intersection', null, crossed[0].pair)
    }
    const block =
      hits3d.find((h) => h.pair.includes('/string.')) ??
      obstruction(T, hands.left, r)
    if (block) {
      totals.blocked++
      flag(a, 'string obstruction', null, block)
    }
    if (
      r.fret !== a.fret ||
      r.finger !== a.finger ||
      Math.abs(r.hz - 440 * 2 ** ((a.midi - 69) / 12)) > 0.001 ||
      r.pressure < 0.99
    ) {
      totals.wrong++
      flag(a, 'wrong note or finger', null, r.finger)
    }
    const pick = pickGap(T, hands.pick, r)
    if (pickIssue(pick)) {
      totals.picks++
      flag(a, pickIssue(pick), pick, 'pick')
    }
    let actual = null
    for (const row of rows) {
      const finger = names[grip.set.fingers[row.string]]
      if (!finger) continue
      totals.pads++
      const { gap, other } = padProbe(
        hands.left,
        row,
        (i) => owner(i) === finger,
      )
      if (a.s === row.string) {
        totals.fretted++
        actual = round(gap)
      }
      const fault = padIssue(gap)
      if (fault) {
        if (a.s === row.string) totals.misses++
        else totals.held++
        flag(a, fault, gap, finger, row.string)
      }
      if (other !== null && other < -0.35)
        flag(a, 'other finger at pad', other, finger, row.string)
    }
    hits.push([a.at, a.s, a.fret, actual, round(pick)])
    assert.ok(report.plectrum)
  }
  // Uniform frames plus denser samples during travel. Test the loop seam too.
  const times = new Set()
  for (let frame = 0; frame < (song.duration * 60) / 1000; frame++)
    times.add(Math.round((frame * 1000) / 60))
  for (const cue of song.cues)
    if (cue.set && cue.at > 0 && cue.at <= song.duration) {
      for (let ms = Math.max(0, cue.at - 190); ms <= cue.at; ms += 5)
        times.add(ms)
    }
  let k = 0
  for (const time of [...times].sort((a, b) => a - b)) {
    while (song.events[k + 1]?.at <= time) k++
    const e = song.events[k]
    const a = { at: time, event: k, bar: e.bar }
    const { o, rows } = sample(time)
    const pose = perform(o, rows, 'both').report
    totals.frames++
    for (const side of ['fret', 'pick']) {
      const hand = pose[side]
      if (hand.reachError > 0.05) {
        totals.reach++
        flag(a, 'arm reach', hand.reachError, side)
      }
      if (!prev) continue
      const dt = time - prev.time
      for (const d of [...names, 'wrist', 'elbow']) {
        const pos = (h) => h.fingers[d]?.[3] ?? h[d]
        const mm = distance(pos(hand), pos(prev.pose[side]))
        if (!Number.isFinite(mm)) throw Error('Invalid pose')
        const rate = mm / dt
        if (rate > peak.mm)
          peak = { at: time, mm: round(rate), part: side + '.' + d }
        if (mm > 5 && rate > 1.5) {
          totals.jumps++
          flag(a, 'fast travel', mm, side + '.' + d)
        }
      }
      // Flag close endpoints for review. A centre distance is not a collision test.
      if (side === 'fret') {
        for (let i = 1; i < 4; i++)
          for (let j = i + 1; j < 5; j++) {
            const x = names[i],
              y = names[j]
            const gap = distance(hand.fingers[x][3], hand.fingers[y][3])
            if (gap < 6) {
              totals.close++
              flag(a, 'close tips', gap, x + ' + ' + y)
            }
          }
      }
    }
    prev = { time, pose }
  }
  const counts = {}
  for (const i of issues) counts[i.type] = (counts[i.type] || 0) + 1
  return {
    config: cfg,
    model: spec.id,
    duration: song.duration,
    totals,
    counts,
    peak,
    issues,
    hits,
  }
}
// Prove a real off-string override is detected by the same probe.
const fault = phrase(specs.electric, [
  {
    at: 0,
    set: {
      ...libraryShape(),
      rig: { fret: { fingers: { index: { lift: 10 } } } },
    },
  },
  { at: 500 },
])(0)
function libraryShape() {
  return arrange(library[0]).events[0].grip.set
}
hands.update(fault.o, fault.rows)
const missed = padProbe(hands.left, fault.rows[4], (i) => owner(i) === 'index')
assert.ok(padIssue(missed.gap), 'Lifted index escaped detection')
const reports = []
// The longer run stresses every root at 180 BPM and forces fresh voicings.
// Keep diagnostics for fast transitions even if a stress take exceeds a review bound.
const stress = process.argv.includes('--stress')
const suite = stress
  ? [
      ...roots.flatMap((root) =>
        Object.keys(families).map((family) => ({
          ...library[5],
          prompt: root + ' ' + family + ' scale',
          bpm: 180,
        })),
      ),
      ...library.flatMap((s, i) => {
        const free = { ...vary(s, 315 + i * 193), bpm: 180 }
        return ['barre', 'seventh'].includes(s.style)
          ? [free, { ...free, compact: true }]
          : [free]
      }),
    ]
  : library
for (const spec of Object.values(specs)) {
  parts = await guitarParts(spec.id)
  for (const cfg of suite) {
    const report = examine(spec, cfg)
    reports.push(report)
    console.log(
      spec.id,
      cfg.style,
      JSON.stringify(report.totals),
      JSON.stringify(report.peak),
    )
    if (process.env.OUTPUT)
      fs.writeFileSync(process.env.OUTPUT, JSON.stringify(reports))
  }
}
hands.dispose()
assert.equal(reports.length, suite.length * 2)
for (const r of reports) {
  const t = r.totals
  assert.equal(
    t.misses +
      t.held +
      t.wrong +
      t.picks +
      t.reach +
      t.intersections +
      t.blocked +
      t.guitar,
    0,
    JSON.stringify([r.model, r.config, t, r.issues.slice(0, 2)]),
  )
  if (!stress || r.config.compact)
    assert.equal(
      r.issues.length,
      0,
      JSON.stringify([r.model, r.config, t, r.issues.slice(0, 2)]),
    )
}
