// Use unrounded measurements for decisions. Include the edges so a frozen
// first or last frame cannot disappear from a truncated sample.
export function frameMetrics({ times, start, elapsed }, target) {
  const end = start + elapsed
  const gaps = times.slice(1).map((t, i) => t - times[i])
  const edges = times.length
    ? [times[0] - start, end - times.at(-1)]
    : [elapsed]
  gaps.sort((a, b) => a - b)
  const at = (p) => gaps[Math.floor((gaps.length - 1) * p)] ?? elapsed
  const limit = 3000 / target
  return {
    fps: (1000 * times.length) / elapsed,
    medianMs: at(0.5),
    p95Ms: at(0.95),
    p99Ms: at(0.99),
    worstMs: Math.max(...edges, at(1)),
    stalls:
      gaps.filter((g) => g > limit).length +
      edges.filter((g) => g > limit).length,
  }
}

// A worklet reset may arrive before its acknowledgement. The last read can
// arrive after the test window. Compare aligned clocks and also require the
// original minimum number of samples. Neither proves audible continuity.
export function audioClockOK({
  elapsed,
  contextSeconds,
  audioSeconds,
  meterSpanSeconds,
}) {
  const wall = elapsed / 1000
  return (
    [elapsed, contextSeconds, audioSeconds, meterSpanSeconds].every(
      (x) => Number.isFinite(x) && x > 0,
    ) &&
    contextSeconds >= 0.98 * wall &&
    contextSeconds <= 1.02 * wall &&
    audioSeconds >= 0.98 * wall &&
    audioSeconds >= 0.98 * meterSpanSeconds &&
    audioSeconds <= 1.02 * meterSpanSeconds
  )
}

// The practice loop plays at 1x. Convert the position given to the TAB and
// guitar to an absolute AudioContext time, using the actual buffer period.
// Choose the nearest lap when the pose is issued, before the GPU can block
// across a loop boundary. Comparing two wrapped times afterwards loses laps.
export function pictureTime(loop, durationMs, scoreMs, now) {
  if (
    !loop ||
    ![loop.origin, loop.period, durationMs, scoreMs, now].every(
      Number.isFinite,
    ) ||
    loop.period <= 0 ||
    durationMs <= 0 ||
    scoreMs < 0 ||
    scoreMs > durationMs
  )
    return null
  const fraction = scoreMs / durationMs
  const lap = Math.round((now - loop.origin) / loop.period - fraction)
  return loop.origin + (lap + fraction) * loop.period
}

export function playbackFailures(metrics, target) {
  const faults = []
  if (!(metrics.fps >= target * 0.99)) faults.push('frame rate')
  if (!(metrics.p95Ms <= 1050 / target)) faults.push('p95')
  if (!(metrics.worstMs <= 3000 / target)) faults.push('foreground stall')
  if (!(metrics.longestPause <= 3000 / target)) faults.push('transport stall')
  if (
    !Number.isFinite(metrics.maxPictureErrorMs) ||
    metrics.maxPictureErrorMs < 0 ||
    metrics.maxPictureErrorMs > 3000 / target
  )
    faults.push('picture timing')
  if (metrics.hidden) faults.push('lost foreground')
  if (!audioClockOK(metrics)) faults.push('audio clock')
  if (metrics.interruptions !== 0) faults.push('silent output')
  return faults
}

export function monitorOutput() {
  const connect = AudioNode.prototype.connect
  AudioNode.prototype.connect = function (destination, ...args) {
    const result = connect.call(this, destination, ...args)
    const ctx = this.context
    if (
      !window.measureOutput &&
      ctx instanceof AudioContext &&
      destination === ctx.destination
    ) {
      const source = this
      window.outputTime = () => ctx.currentTime
      let next = 0
      const pending = new Map()
      const ready = ctx.audioWorklet.addModule('/__qa-meter.js').then(() => {
        const node = new AudioWorkletNode(ctx, 'output-meter')
        node.port.onmessage = ({ data: { id, ...sample } }) => {
          pending.get(id)?.(sample)
        }
        source.connect(node).connect(destination)
        return node
      })
      window.measureOutput = async (action) => {
        const node = await ready
        return new Promise((resolve, reject) => {
          // A minute checkpoint can still be outstanding at the final read.
          const id = ++next
          const timer = setTimeout(() => {
            pending.delete(id)
            reject(Error('Output meter did not respond'))
          }, 5000)
          pending.set(id, (data) => {
            pending.delete(id)
            clearTimeout(timer)
            resolve(data)
          })
          node.port.postMessage({ id, action })
        })
      }
    }
    return result
  }
}
