// Beat numbers in files and public anchors start at one. A passage's beat
// unit stays fixed when the written time signature changes.
export type TimingChange = {
  beat: number
  bpm?: number
  meter?: [number, number]
}
type Segment = { at: number; beat: number; beatMs: number; swing: number }
export type Timeline = {
  changes: Segment[]
  bars: { at: number; count: number; unit: number; step: number }[]
  clicks: { at: number; accent: boolean }[]
  sections: { id: string; repeat: number; at: number; end: number }[]
}
export const newTimeline = (): Timeline => ({
  changes: [],
  bars: [],
  clicks: [],
  sections: [],
})

function swingBeat(b: number, split: number, inverse = false) {
  if (split === 0.5) return b
  const i = Math.floor(b),
    x = b - i
  const a = inverse ? split : 0.5,
    c = inverse ? 0.5 : split
  return i + (x <= a ? (x * c) / a : c + ((x - a) * (1 - c)) / (1 - a))
}
function preceding<T>(list: T[], before: (item: T) => boolean) {
  let lo = 0,
    hi = list.length
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1
    if (before(list[mid])) lo = mid
    else hi = mid
  }
  return list[lo]
}
export function beatTime(changes: Segment[], beat: number) {
  const c = preceding(changes, (v) => v.beat <= beat)
  return c.at + swingBeat(beat - c.beat, c.swing) * c.beatMs
}

export function passageClock(
  p: {
    bpm?: number
    changes?: TimingChange[]
    swing?: number
    pickup?: number
    meter?: [number, number]
    lengthBeats?: number
  },
  unit: number,
) {
  const swing = p.swing ?? 0.5
  if (!(Number.isFinite(swing) && swing >= 0.5 && swing <= 0.8))
    throw Error('Use a swing split from 0.5 to 0.8.')
  const segments = [{ at: 0, beat: 1, beatMs: 60000 / (p.bpm ?? 100), swing }]
  const meters = [{ beat: 1, meter: p.meter ?? [4, 4] }]
  const ms = (b: number) => beatTime(segments, b + 1)
  const at = (t: number) => preceding(segments, (c) => c.at <= t)
  const beats = (t: number) => {
    const c = at(t)
    return c.beat - 1 + swingBeat((t - c.at) / c.beatMs, swing, true)
  }
  for (const c of p.changes ?? []) {
    const last = segments.at(-1)!
    if (
      !Number.isFinite(c.beat) ||
      c.beat <= last.beat ||
      (swing !== 0.5 && !Number.isInteger(c.beat)) ||
      (c.bpm !== undefined &&
        !(Number.isFinite(c.bpm) && c.bpm >= 1 && c.bpm <= 600))
    )
      throw Error(
        'Check the tempo map. Changes must follow beat one in increasing order.',
      )
    if (c.meter) meters.push({ beat: c.beat, meter: c.meter })
    segments.push({
      at: ms(c.beat - 1),
      beat: c.beat,
      beatMs: c.bpm ? 60000 / c.bpm : last.beatMs,
      swing,
    })
  }
  for (const { meter } of meters)
    if (
      !Array.isArray(meter) ||
      meter.length !== 2 ||
      !Number.isInteger(meter[0]) ||
      meter[0] < 1 ||
      meter[0] > 128 ||
      ![1, 2, 4, 8, 16].includes(meter[1])
    )
      throw Error('Check the time signature.')
  if (
    p.pickup !== undefined &&
    !(
      Number.isFinite(p.pickup) &&
      p.pickup > 0 &&
      p.pickup < (meters[0].meter[0] * unit) / meters[0].meter[1]
    )
  )
    throw Error('A pickup must be shorter than a full bar.')
  if (
    p.lengthBeats !== undefined &&
    !(Number.isFinite(p.lengthBeats) && p.lengthBeats > 0)
  )
    throw Error('Supply a positive written length in beats.')
  function append(
    t: Timeline,
    offset: number,
    beat: number,
    length: number,
    id: string,
    repeat: number,
  ) {
    if (
      segments.at(-1)!.at >= length ||
      !Number.isFinite(length) ||
      length <= 0
    )
      throw Error('A timing change falls outside this passage.')
    t.sections.push({ id, repeat, at: offset, end: offset + length })
    for (const c of segments)
      t.changes.push({ ...c, at: offset + c.at, beat: beat + c.beat - 1 })
    const stop = beats(length)
    for (let i = 0; i < meters.length; i++) {
      const {
        meter: [count, denominator],
        beat: first,
      } = meters[i]
      const step = unit / denominator
      const end = meters[i + 1] ? meters[i + 1].beat - 1 : stop
      let b = first - 1
      while (b < end - 1e-8) {
        if (t.bars.length >= 10000 || t.clicks.length + count > 100000)
          throw Error('Split the music into shorter passages.')
        const pickup = b === 0 && p.pickup
        const until = Math.min(end, b + (pickup || count * step))
        const start = offset + ms(b)
        t.bars.push({
          at: start,
          count,
          unit: denominator,
          step: at(ms(b)).beatMs * step,
        })
        for (let j = 0; b + j * step < until - 1e-8; j++)
          t.clicks.push({
            at: offset + ms(b + j * step),
            accent: !pickup && j === 0,
          })
        b = until
      }
    }
    return stop
  }
  return { ms, beats, at, append }
}
