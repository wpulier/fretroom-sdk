import type { Timeline } from './beat-map.ts'
import type { Sound } from './sound.ts'

// The audio context owns both the count-in and the notes. Timers only
// replenish the scheduling window and display the count on the screen.
export function practiceClock() {
  let grid: Timeline | undefined
  let enabled = false
  let lead: ((beat: number) => void) | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  const captions = new Set<ReturnType<typeof setTimeout>>()
  const pending = new Map<OscillatorNode, boolean>()
  let pump: (() => void) | undefined
  function stop() {
    clearInterval(timer)
    pump = undefined
    for (const id of captions) clearTimeout(id)
    captions.clear()
    for (const node of pending.keys()) node.stop()
    pending.clear()
  }
  function toggle(
    t: Timeline | undefined,
    on: boolean,
    count?: (beat: number) => void,
  ) {
    grid = t
    lead = count
    if (enabled === on) return
    enabled = on
    clearInterval(timer)
    if (!on) {
      for (const [node, intro] of pending) if (!intro) node.stop()
    } else if (pump) {
      pump()
      timer = setInterval(pump, 100)
    }
  }
  function begin(
    sound: Sound,
    origin: number,
    from: number,
    end: number,
    rate: number,
    loop: number | false,
    intro?: (beat: number) => void,
  ) {
    stop()
    const ctx = sound.ctx
    const clicks = grid?.clicks ?? []
    if (!clicks.length) return origin
    function tick(when: number, accent: boolean, count = false) {
      const node = ctx.createOscillator(),
        gain = ctx.createGain()
      node.frequency.value = accent ? 1150 : 780
      gain.gain.setValueAtTime(0.06, when)
      gain.gain.exponentialRampToValueAtTime(0.001, when + 0.035)
      node.connect(gain).connect(sound.output!)
      pending.set(node, count)
      node.onended = () => {
        pending.delete(node)
        gain.disconnect()
      }
      node.start(when)
      node.stop(when + 0.04)
    }
    const bar = grid?.bars.findLast((b) => b.at <= from)
    if (intro && bar) {
      const step = bar.step / rate
      for (let i = 0; i < bar.count; i++) {
        const when = origin + i * step
        tick(when, !i, true)
        captions.add(
          setTimeout(() => intro(i + 1), (when - ctx.currentTime) * 1000),
        )
      }
      origin += bar.count * step
      captions.add(
        setTimeout(() => intro(0), (origin - ctx.currentTime) * 1000),
      )
    }
    let start = from,
      base = origin,
      last = -Infinity
    const index = (at: number) => {
      let lo = 0,
        hi = clicks.length
      while (lo < hi) {
        const m = (lo + hi) >>> 1
        if (clicks[m].at < at - 1e-7) lo = m + 1
        else hi = m
      }
      return lo
    }
    let i = index(start)
    pump = () => {
      const now = ctx.currentTime
      while (base <= now + 1) {
        if (i >= clicks.length || clicks[i].at >= end - 1e-7) {
          if (loop === false || loop >= end) return
          base += (end - start) / rate
          start = loop
          i = index(start)
          if (i >= clicks.length || clicks[i].at >= end - 1e-7) return
          if (base < now - 1) {
            const span = (end - start) / rate
            base += Math.floor((now - base) / span) * span
          }
          continue
        }
        const when = base + (clicks[i].at - start) / rate
        if (when > now + 1) return
        if (when >= now - 0.002 && when > last) {
          tick(when, clicks[i].accent)
          last = when
        }
        i++
      }
    }
    if (enabled) {
      pump()
      timer = setInterval(pump, 100)
    }
    return origin
  }
  return {
    stop,
    toggle,
    begin,
    takeLead() {
      const fn = lead
      lead = undefined
      return fn
    },
  }
}
