import { cueState, type Exercise, type Spot, type Kind } from './music.ts'
type Sample = { file: string; midi: number; sourceMidi: number; cents: number }
type Voice = {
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
  ctx!: AudioContext
  bank = new Map<string, AudioBuffer>()
  pending = new Map<string, Promise<void>>()
  live: Voice[] = []
  log: { s: number; f: number; start: number; view: number; kind: Kind }[] = []
  invalid = 0
  private sustain = new WeakMap<AudioBuffer, AudioBuffer>()
  // Crossfade a short section of the real decay so long holds do not restart the attack.
  private extended(source: AudioBuffer) {
    const existing = this.sustain.get(source)
    if (existing) return existing
    const b = this.ctx.createBuffer(
      source.numberOfChannels,
      source.length,
      source.sampleRate,
    )
    const end = Math.floor(source.length * 0.51),
      begin = Math.floor(source.length * 0.32),
      fade = Math.floor(source.length * 0.04)
    for (let c = 0; c < b.numberOfChannels; c++) {
      const out = b.getChannelData(c)
      out.set(source.getChannelData(c))
      for (let i = 0; i < fade; i++) {
        const t = i / fade
        out[end - fade + i] =
          out[end - fade + i] * (1 - t) + out[begin - fade + i] * t
      }
    }
    this.sustain.set(source, b)
    return b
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
      this.ctx = new AudioContext({ latencyHint: 'interactive' })
      this.output = this.ctx.createGain()
      this.filter = this.ctx.createBiquadFilter()
      this.filter.type = 'lowpass'
      this.filter.frequency.value = 20000
      this.filter.Q.value = -3
      this.filter.connect(this.output).connect(this.ctx.destination)
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(this.failure)
  }
  sample(k: Kind, s: number, f: number) {
    return this.index[[k, s, Math.min(f, 15)].join(':')]
  }
  async load(k: Kind, s: number, f: number) {
    const { file } = this.sample(k, s, f)
    if (this.bank.has(file)) return
    if (!this.pending.has(file))
      this.pending.set(
        file,
        (async () => {
          const r = await fetch(this.assets + '/audio/' + file)
          if (!r.ok) throw Error(file)
          const b = await this.ctx.decodeAudioData(await r.arrayBuffer())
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
  stop() {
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
  ) {
    const info = this.sample(k, s, f),
      buf = this.bank.get(info.file)
    if (!buf) return
    const long =
      scheduled &&
      hold > 0 &&
      (offset + hold) * 2 ** (detune / 1200) > buf.duration * 0.84
    if (!long && offset >= buf.duration) return
    if (!scheduled)
      for (const v of [...this.live])
        if (v.s === s && v.start <= when) this.cut(v, when)
    const node = this.ctx.createBufferSource(),
      gain = this.ctx.createGain()
    const bias =
      (info.midi + Math.max(f - 15, 0) - info.sourceMidi) * 100 - info.cents
    node.buffer = long ? this.extended(buf) : buf
    if (long) {
      node.loop = true
      node.loopStart = Math.floor(buf.length * 0.32) / buf.sampleRate
      node.loopEnd = Math.floor(buf.length * 0.51) / buf.sampleRate
    }
    node.detune.value = bias + detune
    const soft = technique === 'hammer' || technique === 'pull'
    const amp = 0.39 * velocity * (soft ? 0.76 : 1)
    const attack = offset ? 0.012 : soft ? 0.007 : 0.002
    gain.gain.setValueAtTime(0, when)
    gain.gain.linearRampToValueAtTime(amp, when + attack)
    node.connect(gain)
    if (technique === 'harmonic') {
      const resonator = this.ctx.createBiquadFilter()
      resonator.type = 'bandpass'
      resonator.frequency.value =
        440 * 2 ** ((info.midi + Math.max(0, f - 15) + detune / 100 - 69) / 12)
      resonator.Q.value = 6
      gain.connect(resonator).connect(this.filter!)
    } else gain.connect(this.filter!)
    const v = {
      node,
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
      gain.disconnect()
    }
    if (long)
      gain.gain.setTargetAtTime(amp * 0.58, when + Math.min(hold * 0.4, 1), 2.6)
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
