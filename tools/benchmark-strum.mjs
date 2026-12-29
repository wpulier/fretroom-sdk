// BASELINE points at another checkout with dependencies installed. Compare
// both versions at the same timestamps, alternating who goes first. Keep
// score construction, checks, rendering, canvas copies and audio out of scope.
import { performance } from 'node:perf_hooks'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import * as current from './hand-fixture.mjs'
import { build } from '../dist/pieces.js'

const interval = 1000 / 60
const previous = process.env.BASELINE
const runs = previous ? 5 : 1
const versions = [current]
if (previous) {
  const base = await import(
    pathToFileURL(resolve(previous, 'tools/hand-fixture.mjs'))
  )
  assert.notEqual(base.Hands, current.Hands, 'Select a different checkout')
  versions.unshift(base)
}
const percentile = (a, p) => a[Math.floor(p * (a.length - 1))]
const mean = (a) => a.reduce((sum, n) => sum + n, 0) / a.length
const round = (n) => +n.toFixed(3)
const checks = []
for (const spec of current.models) {
  const { value, duration } = await build('strum', {
    strings: 'D - D U - U D U',
    frets: '0 2 2 0 0 0',
    bpm: 96,
    kind: spec.id,
    style: 'pick',
  })
  value[0].set.rig.body = { visible: true, follow: 1 }
  const players = versions.map(({ Hands, phrase }) => ({
    hands: new Hands(),
    at: phrase(spec, structuredClone(value), [0, duration]),
    times: [],
    cpu: [],
  }))
  const reverse = players.slice().reverse()
  // Discard one full bar of warm-up for each player.
  for (let bar = 0; bar <= runs; bar++) {
    for (let i = 0; i * interval < duration; i++) {
      for (const { hands, at, times, cpu } of (bar + i) % 2
        ? players
        : reverse) {
        const { o, rows } = at(i * interval)
        o.shutter = interval
        const since = process.threadCpuUsage()
        const start = performance.now()
        const report = hands.update(o, rows)
        const dt = performance.now() - start
        if (bar) {
          const { user, system } = process.threadCpuUsage(since)
          times.push(dt)
          cpu.push((user + system) / 1000)
        }
        assert.ok(report.pick && report.fret && report.plectrum)
      }
    }
  }
  const results = players.map(({ hands, times, cpu }) => {
    hands.dispose()
    times.sort((a, b) => a - b)
    cpu.sort((a, b) => a - b)
    assert.equal(times.length, 150 * runs)
    return {
      frames: times.length,
      median: round(percentile(times, 0.5)),
      p95: round(percentile(times, 0.95)),
      threadMean: round(mean(cpu)),
      threadMedian: round(percentile(cpu, 0.5)),
      threadP95: round(percentile(cpu, 0.95)),
    }
  })
  const result = results.at(-1)
  const saved = 100 * (1 - result.threadMean / results[0].threadMean)
  console.log(
    JSON.stringify({
      model: spec.id,
      ...result,
      ...(previous && { baseline: results[0], cpuSavedPercent: round(saved) }),
    }),
  )
  if (previous && process.env.CHECK) {
    if (
      saved < 20 ||
      result.p95 > results[0].p95 ||
      result.median > results[0].median
    )
      checks.push(spec.id + ' missed the CPU or elapsed time target')
  }
  if (process.env.MAX_MS && !(result.median <= Number(process.env.MAX_MS)))
    checks.push(spec.id + ' exceeded MAX_MS')
}
assert.deepEqual(checks, [])
