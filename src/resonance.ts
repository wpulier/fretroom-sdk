// All graphs use standard Web Audio nodes so the realtime and offline paths
// share the same transfer function. No external worklet or network dependency.
type Context = AudioContext | OfflineAudioContext
function filter(
  ctx: BaseAudioContext,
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
  // The bass consumes headroom quickly. Roll it off before clipping,
  // then recover the low mids on the speaker side of the power stage.
  const mid = filter(ctx, 'lowshelf', 265, 0, -2.2)
  // Bias the first stage for even harmonics. Remove its DC component
  // before the power stage so a sustained chord cannot shift the cone.
  // A light pick stays clean. A harder attack pushes the positive
  // half-cycle into saturation and excites the upper partials.
  const pre = shape(
    ctx,
    (x) => (Math.tanh(x * 4.65 + 0.6) - Math.tanh(0.6)) * 0.7,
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
  const detector = shape(ctx, (x) => -0.27 * (1 - Math.exp(-16 * x * x)))
  const envelope = filter(ctx, 'lowpass', 10, -5)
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
    (x) => (Math.tanh(1.62 * x + 0.34) - Math.tanh(0.34)) * 0.55,
  )
  const cabinet = filter(ctx, 'lowpass', 4350, -2)
  const cabinetRollOff = filter(ctx, 'lowpass', 5350, -3)
  const wood = filter(ctx, 'peaking', 190, 0.92, 1.7)
  const cone = filter(ctx, 'peaking', 2180, 1.1, 1.4)
  // The output transformer also blocks DC from the asymmetric power stage.
  headroom.connect(power).connect(dcBlock()).connect(wood).connect(cone)
    .connect(cabinetRollOff).connect(cabinet)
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

// A string moving towards a pole gives a stronger signal than the return
// stroke. On positions where the pickup has a null, this coupling is often
// the only sound at twice the string frequency. Model it from the recorded
// displacement, including its beating, rather than a free-running oscillator.
export function magnet(buffer: AudioBuffer, hz: number) {
  const rate = buffer.sampleRate
  const settle = 1 - Math.exp(-1 / (0.037 * rate))
  // Quadrature detection keeps the polarity through a change of phase.
  // The running averages span a full period and reject the other modes.
  const period = Math.max(6, Math.round(rate / hz))
  const w = 2 * Math.PI * hz / rate
  const cw = Math.cos(w), sw = Math.sin(w)
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const x = buffer.getChannelData(c)
    const size = 4 * period
    const state = new Float64Array(size)
    let a = 1, b = 0, i1 = 0, q1 = 0, i2 = 0, q2 = 0
    let strength = 0, inPhase = 0, power = 0, weight = 0
    for (let i = 0; i < x.length; i++) {
      const k = (4 * i) % size
      const u = a * a - b * b, v = 2 * a * b
      const y = x[i] * (2 / period)
      i1 += y * a - state[k]
      q1 += y * b - state[k + 1]
      i2 += y * u - state[k + 2]
      q2 += y * v - state[k + 3]
      state[k] = y * a
      state[k + 1] = y * b
      state[k + 2] = y * u
      state[k + 3] = y * v
      const re = i1 * i1 - q1 * q1, im = 2 * i1 * q1
      const norm = Math.sqrt(i1 * i1 + q1 * q1 + 0.0001)
      strength += settle * (norm * norm - strength)
      power += settle * (i2 * i2 + q2 * q2 - power)
      inPhase += settle * ((i2 * re + q2 * im) / norm - inPhase)
      // Opposing phases in the string and amp can cancel the octave.
      // Correct only the deficit and let the pick transient through.
      const expected = 0.31 * Math.sqrt(strength)
      const actual = (power - 2 * expected * inPhase) / (strength + 1e-6) + expected ** 2
      const nullDepth = Math.max(0, 1 - actual / 0.038)
      weight += settle * (Math.min(1, nullDepth) - weight)
      if (i > rate * 0.035)
        x[i] -= 0.15 * weight * (re * u + im * v) / norm *
          Math.min(1, (i / rate - 0.035) * 14)
      const next = cw * a - sw * b
      b = sw * a + cw * b
      a = next
    }
  }
}

// The pad drives the moving wire at each fret crown. The short collision
// excites higher modes of the *same* string, with no new pick or independent
// note. A lateral bend never crosses a fret. It changes pickup coupling.
export function movingContact(
  input: AudioNode,
  e: import('./touch.ts').Excitation,
  at: number,
) {
  const m = e.motion
  if (!m || e.contact !== 'pressed') return input
  const ctx = input.context
  const { fret, cents, duration } = m
  const dt = duration / (fret.length - 1)
  const pickup = e.kind === 'electric'
  const air = filter(ctx, 'highshelf', Math.min(1850, 2.2 * e.hz), 0)
  const coupling = ctx.createGain()
  const presence = new Float32Array(fret.length)
  const level = new Float32Array(fret.length)
  const bus = ctx.createGain()
  input.connect(bus)
  let load = 0
  const rate = ctx.sampleRate
  for (let i = 0; i < fret.length; i++) {
    const j = Math.max(0, i - 1)
    const span = Math.abs(fret[i] - fret[j])
    const speed = span / dt
    const bend = Math.abs((cents[i] - cents[j]) / 100 - (fret[i] - fret[j])) / dt
    // Radial movement changes the distance to the pole piece. Use the
    // actual speed of the hand, including practice tempo and authored stops.
    const force = Math.min(1, speed / 45 + bend / 21)
    load += (force - load) * (1 - Math.exp(-dt / (force > load ? 0.013 : 0.115)))
    presence[i] = (pickup ? 5.4 : 3.2) * load
    level[i] = 1 + (pickup ? 0.21 : 0.12) * load
    if (Math.round(fret[i]) === Math.round(fret[j]) || speed < 1) continue
    const direction = Math.sign(fret[i] - fret[j])
    for (let f = Math.round(fret[j]); f !== Math.round(fret[i]); f += direction) {
      const u = Math.abs(f + 0.5 * direction - fret[j]) / span
      const delay = (j + u) * dt
      const frequency =
        m.root * 2 ** ((cents[j] + u * (cents[i] - cents[j])) / 1200)
      const hit = ctx.createBuffer(1, Math.ceil(rate * 0.046), rate)
      const x = hit.getChannelData(0)
      const energy = (pickup ? 0.034 : 0.028) * Math.min(1, Math.sqrt(speed / 48))
      const damping = 85 + speed * 0.41
      // Free response to an impulse near the end of a string. Avoid
      // exciting any mode above the usable bandwidth at high frets.
      for (let h = 2; h < 13 && h * frequency < Math.min(6300, rate * 0.4); h++) {
        const w = 2 * Math.PI * frequency * h / rate
        const loss = Math.exp(-(damping + 7 * h) / rate)
        const a = 2 * Math.cos(w) * loss
        const b = loss * loss
        let prev = 0
        let y = direction * energy * Math.sin(w) * Math.sin(h * 0.31) / Math.sqrt(h)
        for (let k = 0; k < x.length; k++) {
          x[k] += y
          const next = a * y - b * prev
          prev = y
          y = next
        }
      }
      for (let k = 1; k <= 96; k++) x[x.length - k] *= k / 96
      const impact = ctx.createBufferSource()
      impact.buffer = hit
      impact.connect(bus)
      impact.onended = () => impact.disconnect()
      impact.start(at + delay)
    }
  }
  air.gain.setValueCurveAtTime(presence, at, duration)
  coupling.gain.setValueCurveAtTime(level, at, duration)
  return bus.connect(air).connect(coupling)
}

// Initial conditions for a fretting-hand attack. A hammer transfers normal
// velocity at the fret, a pull releases lateral displacement from the pad.
// Only model the short contact. The sustained modes come from the played
// string's calibrated recording, without a second pick or looping impulse.
export function fretImpulse(
  ctx: Context,
  input: AudioNode,
  e: import('./touch.ts').Excitation,
  at: number,
) {
  const hammer = e.technique === 'hammer'
  const rate = ctx.sampleRate
  const buffer = ctx.createBuffer(1, Math.ceil(rate * 0.042), rate)
  const out = buffer.getChannelData(0)
  const phase = 2 * Math.PI * (e.phase ?? 0)
  const displacement = (e.remaining ?? 0) * Math.sin(phase)
  const force = (hammer ? 0.047 : 0.036) * (0.74 + 0.26 * e.velocity)
  for (let h = 1; h <= 10 && h * e.hz < rate * 0.42; ++h) {
    const angle = (2 * Math.PI * h * e.hz) / rate
    const amplitude =
      (force * Math.sin(Math.PI * h * (hammer ? 0.082 : 0.14))) /
      (hammer ? Math.sqrt(h) : h)
    const loss = (hammer ? 97 : 74) + 11 * h
    for (let j = 0; j < out.length; j++) {
      const v = Math.sin(angle * j),
        x = Math.cos(angle * j)
      out[j] +=
        amplitude *
        Math.exp((-loss * j) / rate) *
        ((hammer ? v : x) + 0.45 * displacement * x)
    }
  }
  for (let j = 1; j <= 96; j++) out[out.length - j] *= j / 96
  const contact = ctx.createBufferSource()
  contact.buffer = buffer
  contact.connect(input)
  contact.onended = () => contact.disconnect()
  contact.start(at)
}

// Wound strings can couple to an air or soundboard mode. The fundamental
// then wanders against otherwise well-tuned upper partials. Demodulate one
// mode only. Two centred period averages reject neighbouring harmonics.
// Run once on a decoded recording, before applying authored pitch motion.
export function settleSteel(buffer: AudioBuffer, hz: number, lead = 0) {
  if (hz > 275) return
  const rate = buffer.sampleRate
  const radius = Math.floor(rate / (2 * hz))
  const step = (2 * Math.PI * hz) / rate
  const start = Math.round((lead + 0.045) * rate)
  const hop = Math.round(rate * 0.08)
  const average = (x: Float32Array, scratch: Float32Array) => {
    for (const [from, to] of [
      [x, scratch],
      [scratch, x],
    ]) {
      let sum = 0
      for (let i = -radius; i < x.length; i++) {
        sum += (from[i + radius] ?? 0) - (from[i - radius - 1] ?? 0)
        if (i >= 0) to[i] = sum / (2 * radius + 1)
      }
    }
  }
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const y = buffer.getChannelData(c)
    if (y.length < start + 9 * hop) continue
    const u = new Float32Array(y.length),
      v = new Float32Array(y.length)
    const cos = Math.cos(step),
      sin = Math.sin(step)
    let a = 1,
      b = 0
    for (let i = 0; i < y.length; i++) {
      u[i] = 2 * a * y[i]
      v[i] = 2 * b * y[i]
      const next = a * cos - b * sin
      b = a * sin + b * cos
      a = next
    }
    const scratch = new Float32Array(y.length)
    average(u, scratch)
    average(v, scratch)
    let drift = 0,
      weight = 0
    for (let i = start; i < start + 8 * hop; i += hop) {
      const j = i + hop
      const dot = u[i] * u[j] + v[i] * v[j]
      const cross = u[i] * v[j] - v[i] * u[j]
      const strength = Math.sqrt(Math.hypot(dot, cross))
      drift += strength * Math.abs(Math.atan2(cross, dot))
      weight += strength
    }
    // Leave well centred and inaudible modes alone. Keep the attack, the
    // beating envelope and a little of the original transverse movement.
    if (weight < 0.02 || drift < weight * step * hop * (2 ** (4 / 1200) - 1))
      continue
    const phase = Math.atan2(v[start], u[start])
    a = Math.cos(start * step)
    b = Math.sin(start * step)
    const real = Math.cos(phase),
      imag = Math.sin(phase)
    for (let i = start; i < y.length; i++) {
      const t = Math.min(1, (i - start) / (0.05 * rate))
      const locked =
        (a * real + b * imag) * Math.sqrt(u[i] * u[i] + v[i] * v[i])
      const original = a * u[i] + b * v[i]
      y[i] += 0.91 * t * t * (3 - 2 * t) * (locked - original)
      const next = a * cos - b * sin
      b = a * sin + b * cos
      a = next
    }
  }
}
