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
  const pre = shape(
    ctx,
    (x) => (Math.tanh(x * 3.6 + 0.38) - Math.tanh(0.38)) * 0.62,
  )
  // One RC coupling capacitor, 33 Hz. The single pole also avoids
  // amplifying rounding noise when more voices join an offline render.
  const k = Math.tan((Math.PI * 33) / ctx.sampleRate)
  const a = 1 / (1 + k)
  const coupling = ctx.createIIRFilter([a, -a], [1, (k - 1) * a])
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
    .connect(coupling)
    .connect(headroom)
  pre.connect(detector).connect(envelope).connect(headroom.gain)
  const power = shape(ctx, (x) => Math.tanh(1.45 * x) * 0.62)
  const cabinet = filter(ctx, 'lowpass', 4620, -2)
  const cone = filter(ctx, 'peaking', 2350, 1, 0.8)
  headroom.connect(power).connect(cone).connect(cabinet)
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
