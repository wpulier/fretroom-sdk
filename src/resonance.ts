// All graphs use standard Web Audio nodes so the realtime and offline paths
// share the same transfer function. No external worklet or network dependency.
type Context = AudioContext | OfflineAudioContext
function filter(
  ctx: Context,
  type: BiquadFilterType,
  hz: number,
  q: number,
  gain = 0,
) {
  const node = ctx.createBiquadFilter()
  node.type = type
  node.frequency.value = Math.min(hz, ctx.sampleRate * 0.46)
  node.Q.value = q
  node.gain.value = gain
  return node
}

function shape(ctx: Context, fn: (x: number) => number) {
  const node = ctx.createWaveShaper()
  node.curve = Float32Array.from({ length: 4097 }, (_, i) => fn(i / 2048 - 1))
  return node
}

// One dry pickup bus. Chords share the headroom of the preamp and
// power stage. The envelope follower draws the supply down under load.
export function amplifier(ctx: Context, output: AudioNode, room: AudioNode) {
  const input = filter(ctx, 'highpass', 57, -2)
  const mid = filter(ctx, 'peaking', 520, 0.8, 0.9)
  // Bias the first stage for even harmonics. Remove its DC component
  // before the power stage so a sustained chord cannot shift the cone.
  // Set the operating point off centre so the leading nonlinearity
  // favours the octave. Keep the small-signal gain close to two.
  const pre = shape(
    ctx,
    (x) => (Math.tanh(x * 3.2 + 0.59) - Math.tanh(0.59)) * 0.84,
  )
  // RC coupling at 33 Hz. The single pole also avoids
  // amplifying rounding noise when more voices join an offline render.
  const k = Math.tan((Math.PI * 33) / ctx.sampleRate)
  const a = 1 / (1 + k)
  const dcBlock = () => ctx.createIIRFilter([a, -a], [1, (k - 1) * a])
  // Limit high harmonics before the drive stage. Browser oversampling
  // adds a render quantum per shaper and moves the sound behind the hand.
  const pickup = filter(ctx, 'lowpass', 7600, -3)
  const headroom = ctx.createGain()
  const detector = shape(ctx, (x) => -0.38 * (1 - Math.exp(-19 * x * x)))
  const envelope = filter(ctx, 'lowpass', 8, -5)
  input
    .connect(pickup)
    .connect(mid)
    .connect(pre)
    .connect(dcBlock())
    .connect(headroom)
  pre.connect(detector).connect(envelope).connect(headroom.gain)
  // The output stage rounds the peaks of the entire chord. Keep
  // some asymmetry as the input fades to avoid a hollow clean tail.
  const power = shape(
    ctx,
    (x) => (Math.tanh(1.5 * x + 0.42) - Math.tanh(0.42)) * 0.71,
  )
  const cabinet = filter(ctx, 'lowpass', 4620, -2)
  // Soften the cone breakup band without removing the blade transient.
  const cone = filter(ctx, 'peaking', 2330, 1.4, -3.8)
  // The output transformer also blocks DC from the asymmetric power stage.
  headroom.connect(power).connect(dcBlock()).connect(cone).connect(cabinet)
  cabinet.connect(output)
  cabinet.connect(room)
  return input
}

// Short soundboard modes and lightly coupled open-string modes. Bandpass
// returns decay naturally after a voice releases, without retriggering it.
export function body(
  ctx: Context,
  output: AudioNode,
  tuning: readonly number[],
) {
  const input = ctx.createGain()
  input.gain.value = 0.93
  input.connect(output)
  const mode = (hz: number, q: number, amount: number) => {
    const send = ctx.createGain()
    send.gain.value = amount
    input
      .connect(filter(ctx, 'bandpass', hz, q))
      .connect(send)
      .connect(output)
  }
  mode(103, 6, 0.17)
  mode(197, 9, 0.13)
  mode(376, 10, 0.12)
  for (const pitch of tuning) {
    const hz = 440 * 2 ** ((pitch - 69) / 12)
    mode(hz, Math.min(125, hz * 0.24), 0.07)
  }
  return input
}

// Independent comparison instrument. A triangular pluck excites damped
// string modes, each with its own stiffness shift and loss per second.
export function modal(
  ctx: Context,
  midi: number,
  s: number,
  electric: boolean,
) {
  const rate = 24000
  const buffer = ctx.createBuffer(1, rate * 5, rate)
  const y = buffer.getChannelData(0)
  const hz = 440 * 2 ** ((midi - 69) / 12)
  for (let n = 1; n <= 36 && hz * n < rate * 0.44; n++) {
    const phase =
      (2 * Math.PI * n * hz * Math.sqrt(1 + (n * n - 1) * 0.000023)) / rate
    const loss = Math.exp(
      -(0.88 + 0.055 * n + 0.009 * n * n + (electric ? 0 : 0.35)) / rate,
    )
    const k = 2 * Math.cos(phase) * loss
    const square = loss * loss
    const amplitude =
      Math.sin(Math.PI * n * (0.125 + s * 0.009)) / Math.pow(n, 1.45)
    let a = 0,
      b = amplitude * Math.sin(phase)
    for (let i = 0; i < y.length; i++) {
      y[i] += b
      const next = k * b - square * a
      a = b
      b = next
    }
  }
  let energy = 0
  for (let i = 0; i < rate / 3; i++) energy += y[i] * y[i]
  const gain = 0.115 / Math.sqrt(energy / (rate / 3))
  for (let i = 0; i < y.length; i++) y[i] *= gain
  return buffer
}

// A magnetic pickup can hear the octave more strongly than the fundamental
// as the two vibrating planes of a wound string beat against one another.
// Follow the energy in the first three modes in the *dry* recording, before
// pitching, looping or amplification. This keeps the correction attached
// to the moving string through a slide and out of neighbouring voices.
export function balancePickup(buffer: AudioBuffer, hz: number) {
  const rate = buffer.sampleRate
  const follow = 1 - Math.exp(-1 / (0.042 * rate))
  const smooth = 1 - Math.exp(-1 / (0.035 * rate))
  const band = (frequency: number, q: number) => {
    const w = (2 * Math.PI * frequency) / rate
    const alpha = Math.sin(w) / (2 * q)
    const b = alpha / (1 + alpha)
    const c = (2 * Math.cos(w)) / (1 + alpha)
    const d = (1 - alpha) / (1 + alpha)
    let y1 = 0, y2 = 0
    return (diff: number) => {
      const y = b * diff + c * y1 - d * y2
      y2 = y1
      y1 = y
      return y
    }
  }
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const x = buffer.getChannelData(channel)
    const fundamental = band(hz, 6)
    const octave = band(2 * hz, 9)
    const third = band(3 * hz, 10)
    let x1 = 0, x2 = 0
    let low = 0, high = 0, upper = 0
    let blend = 0, edge = 0
    for (let i = 0; i < x.length; i++) {
      const diff = x[i] - x2
      x2 = x1
      x1 = x[i]
      const root = fundamental(diff)
      const second = octave(diff)
      const overtone = third(diff)
      low += follow * (root * root - low)
      high += follow * (second * second - high)
      upper += follow * (overtone * overtone - upper)
      // Preserve the initial pick, quiet tails and naturally balanced
      // notes. Share the change between the two partials, with a hard
      // bound on the boost even when the root momentarily disappears.
      if (i < rate * 0.028) continue
      const excess = Math.max(0, high - 0.11 * low) / (high + 0.11 * low + 1e-7)
      // Let the third partial speak on the attack, then damp it where
      // the pickup favours that mode over the other upper harmonics.
      const bite =
        Math.max(0, upper - 0.005 * low) / (upper + 0.005 * low + 1e-7)
      blend += smooth * (excess - blend)
      edge += smooth * (bite - edge)
      x[i] += blend * (0.54 * root - 0.65 * second) - edge * 0.53 * overtone
    }
  }
}
