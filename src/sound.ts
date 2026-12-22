import { voiceTone, excitation, type Excitation } from './touch.ts'
import { cueState, type Exercise, type Spot, type Kind } from './music.ts'
type Sample = { file: string; midi: number; sourceMidi: number; cents: number }
type Voice = {
  bus: GainNode
  gain: GainNode
  node: AudioBufferSourceNode
  s: number
  f: number
  start: number
  view: number
  onset: number
  bias: number
}
export class Sound {
  ctx!: AudioContext | OfflineAudioContext
  bank = new Map<string, AudioBuffer>()
  pending = new Map<string, Promise<void>>()
  live: Voice[] = []
  log: { s: number; f: number; start: number; view: number; kind: Kind }[] = []
  invalid = 0
  attach(context: AudioContext | OfflineAudioContext, destination: AudioNode) {
    if (this.ctx || destination.context !== context)
      throw Error('Invalid audio routing')
    this.ctx = context
    this.output = context.createGain()
    this.filter = context.createBiquadFilter()
    this.filter.type = 'lowpass'
    this.filter.frequency.value = Math.min(20000, context.sampleRate * 0.47)
    this.filter.Q.value = -3
    this.filter.connect(this.output).connect(destination)
  }
  private sustain = new WeakMap<
    AudioBuffer,
    { buffer: AudioBuffer; begin: number; end: number }
  >()
  // Crossfade a short section of the real decay so long holds do not restart the attack.
  private extended(source: AudioBuffer) {
    const existing = this.sustain.get(source)
    if (existing) return existing
    const rate = source.sampleRate
    const begin = Math.floor(source.length * 0.29)
    const nominal = Math.floor(source.length * 0.46)
    const fade = Math.min(
      Math.round(rate * 0.05),
      Math.floor(source.length * 0.05),
    )
    const radius = Math.min(Math.round(rate * 0.008), fade)
    // Search about one low-E period for a phase match. Use normalized
    // correlation so an already decaying tail cannot win by being quiet.
    const x = source.getChannelData(0)
    let end = nominal,
      best = -Infinity
    for (
      let candidate = nominal - radius;
      candidate <= nominal + radius;
      candidate++
    ) {
      let ab = 0,
        aa = 0,
        bb = 0
      for (let i = 0; i < fade; i += 8) {
        const a = x[begin - fade + i],
          b = x[candidate - fade + i]
        ab += a * b
        aa += a * a
        bb += b * b
      }
      const score = ab / Math.sqrt(aa * bb + 1e-20)
      if (score > best) {
        best = score
        end = candidate
      }
    }
    const buffer = this.ctx.createBuffer(source.numberOfChannels, end + 1, rate)
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const out = buffer.getChannelData(c)
      out.set(source.getChannelData(c).subarray(0, end + 1))
      for (let i = 0; i <= fade; i++) {
        const t = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade)
        out[end - fade + i] =
          out[end - fade + i] * (1 - t) + out[begin - fade + i] * t
      }
    }
    const loop = { buffer, begin: begin / rate, end: end / rate }
    this.sustain.set(source, loop)
    return loop
  }
  output?: GainNode
  filter?: BiquadFilterNode
  mix(level: number, cutoff: number) {
    if (!this.output || !this.filter) return
    this.output.gain.setTargetAtTime(level, this.now, 0.012)
    this.filter.frequency.setTargetAtTime(cutoff, this.now, 0.012)
  }
  constructor(
    public index: Record<string, Sample>,
    public failure: () => void,
    private assets = '',
  ) {}
  get now() {
    return this.ctx?.currentTime ?? 0
  }
  unlock() {
    if (!this.ctx) {
      const context = new AudioContext({ latencyHint: 'interactive' })
      this.attach(context, context.destination)
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(this.failure)
  }
  sample(k: Kind, s: number, f: number) {
    return this.index[[k, s, Math.min(f, 15)].join(':')]
  }
  // Network warming is safe before a gesture. Only unlock() creates an AudioContext.
  private downloads = new Map<string, Promise<ArrayBuffer>>()
  private download(file: string) {
    const active = this.downloads.get(file)
    if (active) return active
    const job = fetch(this.assets + '/audio/' + file)
      .then((r) => {
        if (!r.ok) throw Error(file)
        return r.arrayBuffer()
      })
      .catch((err) => {
        this.downloads.delete(file)
        throw err
      })
    this.downloads.set(file, job)
    return job
  }
  warm(k: Kind, s: number, f: number) {
    const file = this.sample(k, s, f).file
    if (!this.bank.has(file) && !this.pending.has(file))
      void this.download(file).catch(() => {})
  }
  async load(k: Kind, s: number, f: number) {
    const { file } = this.sample(k, s, f)
    if (this.bank.has(file)) return
    if (!this.pending.has(file))
      this.pending.set(
        file,
        (async () => {
          const bytes = await this.download(file)
          this.downloads.delete(file)
          const b = await this.ctx.decodeAudioData(bytes)
          this.bank.set(file, b)
        })().finally(() => this.pending.delete(file)),
      )
    await this.pending.get(file)
  }
  prepare(k: Kind, notes: Spot[]) {
    this.unlock()
    return Promise.all(notes.map((n) => this.load(k, n.s, n.f)))
  }
  cut(v: Voice, at = this.now) {
    v.gain.gain.cancelScheduledValues(at)
    v.gain.gain.setTargetAtTime(0, at, 0.009)
    try {
      v.node.stop(v.onset > at ? at : at + 0.052)
    } catch {}
    this.live = this.live.filter((x) => x !== v)
  }
  private covered = new Set<number>()
  cover(s: number, on: boolean) {
    if (on) this.covered.add(s)
    else this.covered.delete(s)
    for (const v of this.live)
      if (v.view === -2 && v.s === s)
        v.bus.gain.setTargetAtTime(on ? 0 : 1, this.now, 0.006)
  }
  stop() {
    this.covered.clear()
    this.invalid++
    for (const v of [...this.live]) this.cut(v)
  }
  interrupt() {
    for (const v of [...this.live])
      if (v.view === -2) {
        if (v.onset > this.now) this.cut(v)
        else {
          const detune = v.node.detune
          if (detune.cancelAndHoldAtTime) detune.cancelAndHoldAtTime(this.now)
          else detune.cancelScheduledValues(this.now)
          v.view = 0
        }
      }
  }
  mute(s: number) {
    for (const v of [...this.live]) if (v.s === s) this.cut(v)
  }
  note(
    k: Kind,
    s: number,
    f: number,
    view: number,
    when = this.now,
    offset = 0,
    detune = 0,
    velocity = 1,
    scheduled = false,
    technique = 'pluck',
    hold = 0,
    input?: Excitation,
  ) {
    const info = this.sample(k, s, f),
      buf = this.bank.get(info.file)
    if (!buf) return
    const long =
      scheduled &&
      hold > 0 &&
      (offset + hold) * 2 ** (detune / 1200) > buf.duration * 0.58
    if (!long && offset >= buf.duration) return
    if (!scheduled)
      for (const v of [...this.live])
        if (v.s === s && v.start <= when && (view !== -3 || v.view === -3))
          this.cut(v, when)
    const node = this.ctx.createBufferSource(),
      gain = this.ctx.createGain()
    const bias =
      (info.midi + Math.max(f - 15, 0) - info.sourceMidi) * 100 - info.cents
    if (long) {
      const loop = this.extended(buf)
      node.buffer = loop.buffer
      node.loop = true
      node.loopStart = loop.begin
      node.loopEnd = loop.end
    } else node.buffer = buf
    node.detune.value = bias + detune
    const profile = input ?? {
      kind: k,
      string: s,
      fret: f,
      velocity,
      technique,
      hz:
        440 * 2 ** ((info.midi + Math.max(0, f - 15) + detune / 100 - 69) / 12),
    }
    const response = excitation(profile)
    const amp = 0.39 * response.amplitude * Math.exp(-offset / response.decay)
    const attack = offset ? 0.012 : response.attack
    gain.gain.setValueAtTime(0, when)
    gain.gain.linearRampToValueAtTime(amp, when + attack)
    const bus = this.ctx.createGain()
    bus.gain.value = scheduled && this.covered.has(s) ? 0 : 1
    const tone = voiceTone(node, profile, when)
    tone.connect(gain).connect(bus)
    if (technique === 'harmonic') {
      const resonator = this.ctx.createBiquadFilter()
      resonator.type = 'bandpass'
      resonator.frequency.value =
        440 * 2 ** ((info.midi + Math.max(0, f - 15) + detune / 100 - 69) / 12)
      resonator.Q.value = 6
      bus.connect(resonator).connect(this.filter!)
    } else bus.connect(this.filter!)
    const v = {
      node,
      bus,
      gain,
      s,
      f,
      start: when - offset,
      onset: when,
      view,
      bias,
    }
    this.live.push(v)
    node.onended = () => {
      this.live = this.live.filter((x) => x !== v)
      node.disconnect()
      tone.disconnect()
      gain.disconnect()
      bus.disconnect()
    }
    if (response.decay < 100)
      gain.gain.setTargetAtTime(0, when + attack, response.decay)
    else if (long)
      gain.gain.setTargetAtTime(
        0,
        when + Math.min(hold * 0.4, 1),
        k === 'acoustic' ? 2.1 : 3.2,
      )
    const position =
      long && offset >= node.loopEnd
        ? node.loopStart +
          ((offset - node.loopStart) % (node.loopEnd - node.loopStart))
        : offset
    node.start(when, position)
    if (!offset) {
      this.log.push({ s, f, start: when, view, kind: k })
      if (this.log.length > 300) this.log.shift()
    }
    return v
  }
  pluck(k: Kind, s: number, f: number, view: number, cents = 0) {
    this.unlock()
    const token = this.invalid
    if (this.bank.has(this.sample(k, s, f).file))
      this.note(k, s, f, view, this.now, 0, cents)
    else
      this.load(k, s, f)
        .then(() => {
          if (token === this.invalid)
            this.note(k, s, f, view, this.now, 0, cents)
        })
        .catch(this.failure)
  }
  async swap(k: Kind) {
    const token = this.invalid
    await Promise.all(this.live.map((v) => this.load(k, v.s, v.f)))
    if (token !== this.invalid) return
    for (const v of [...this.live]) {
      const at = Math.max(v.start, this.now),
        offset = at - v.start
      this.cut(v)
      this.note(k, v.s, v.f, v.view, at, offset, v.node.detune.value - v.bias)
    }
  }
  technique(k: Kind, l: Exercise, t: number) {
    const { time, c } = cueState(l, t),
      v = this.note(k, l.string, l.from, -1, this.now, time)
    if (!v) return
    const rem = c.duration - time
    if (rem < 0.002) return
    const curve = Float32Array.from(
      { length: 121 },
      (_, i) =>
        v.bias + 100 * cueState(l, t + ((rem - 0.0001) * i) / 120).semis,
    )
    v.node.detune.setValueCurveAtTime(curve, this.now, rem)
  }
  strokes(view: number) {
    return this.live
      .filter((v) => v.view === view)
      .map((v) => ({ string: v.s, age: (this.now - v.start) * 1000 }))
  }
}
