// Install in the test document before the SDK creates its audio context.
// A silent parallel branch counts consecutive silent samples on the audio
// thread, including while the main thread is busy. This test uses a continuous,
// ringing strum. It is not a detector for arrangements with written rests.

class Meter extends AudioWorkletProcessor {
  constructor() {
    super()
    this.reset()
    this.port.onmessage = ({ data: { id, action } }) => {
      if (action === 'reset') this.reset()
      this.port.postMessage({
        id,
        audioSeconds: this.frames / sampleRate,
        meterSpanSeconds: (this.end - this.start) / sampleRate,
        interruptions: this.holes,
        silentMs: (1000 * this.worst) / sampleRate,
      })
    }
  }
  reset() {
    this.frames = this.quiet = this.holes = this.worst = 0
    this.start = this.end = 0
  }
  process(inputs) {
    const channels = inputs[0]
    const size = channels[0]?.length ?? 128
    if (!this.frames) this.start = currentFrame
    this.end = currentFrame + size
    for (let i = 0; i < size; i++) {
      let amplitude = 0
      for (const channel of channels)
        amplitude = Math.max(amplitude, Math.abs(channel[i]))
      this.quiet = amplitude > 1e-6 ? 0 : this.quiet + 1
      this.worst = Math.max(this.quiet, this.worst)
      if (this.quiet === Math.ceil(0.02 * sampleRate)) this.holes++
    }
    this.frames += size
    return true
  }
}
registerProcessor('output-meter', Meter)
