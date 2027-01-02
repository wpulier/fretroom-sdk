import { performanceProfile } from './interpret.ts'
import {
  amplifier,
  body,
  modal,
  fretImpulse,
  movingContact,
  magnet,
  settleSteel,
} from './resonance.ts'
import { fades, voiceTone, excitation, type Excitation } from './touch.ts'
import { cueState, type Exercise, type Spot, type Kind } from './music.ts'
type Sample = {
  file: string
  midi: number
  layers?: Record<string, Sample>
  sourceMidi: number
  cents: number
  /** Seconds of hand noise in the file before the string is struck. */
  lead?: number
}
const isPickup = (file: string) => /-(pickup|middle|bridge)\.mp3$/.test(file)
// Pole balance, indexed by string. The bank is mastered by RMS, but the
// plain strings have much sharper pick transients. Trim each pole once,
// before the shared amplifier, so equal strokes give comparable peaks.
// Keep the larger sustained energy of the wound strings and the variation
// between frets and takes. See the full-bank sweep in intonation-test.
const poleGain = [0, -1.5, -0.8, 0, 0.45, 2.3, 3.3].map((db) => 10 ** (db / 20))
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
  private amp?: AudioNode
  private boards = new Map<string, AudioNode>()
  private readonly model = performanceProfile.instrument
  private room?: GainNode
  // One common set of walls, measured in metres from the direct path.
  // The first returns are coherent and directional. The diffuse field
  // starts afterwards, with more damping at short wavelengths.
  private space() {
    if (this.room) return this.room
    const ctx = this.ctx
    const rate = ctx.sampleRate
    const echo = ctx.createBuffer(2, Math.round(rate * 1.6), rate)
    let seed = 7
    for (let c = 0; c < 2; c++) {
      const x = echo.getChannelData(c)
      let soft = 0
      const first = Math.round(rate * 0.021)
      for (let i = first; i < x.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        const t = (i - first) / rate
        soft += (seed / 2 ** 31 - 1 - soft) * (0.13 + 0.48 * Math.exp(-t * 8))
        x[i] = soft * Math.exp(-t * 4.8) * Math.min(1, t * 65)
      }
      let energy = 0
      for (const y of x) energy += y * y
      const gain = 0.115 / Math.sqrt(energy)
      for (let i = first; i < x.length; i++) x[i] *= gain
      for (const [distance, width, strength] of [
        [2.78, 0.15, 0.104],
        [4.09, -0.32, -0.082],
        [6.42, 0.44, 0.067],
        [9.73, -0.48, 0.051],
        [15.3, 0.36, -0.038],
      ]) {
        const index = Math.round(((distance + (c ? width : -width)) / 343) * rate)
        x[index] += strength
      }
    }
    const reverb = ctx.createConvolver()
    reverb.normalize = false
    reverb.buffer = echo
    const walls = ctx.createBiquadFilter()
    walls.type = 'lowpass'
    walls.Q.value = -3
    walls.frequency.value = Math.min(4900, rate * 0.45)
    this.room = ctx.createGain()
    this.room.connect(walls).connect(reverb).connect(this.filter!)
    return this.room
  }
  private sustain = new WeakMap<
    AudioBuffer,
    { buffer: AudioBuffer; begin: number; end: number; decay: number }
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
    // The slice fades while it plays. Repeated like that, a held note would swell
    // each time round. Keep the slice level and let the voice go on fading.
    const level = (at: number) => {
      let sum = 1e-12
      for (let i = at - fade; i < at; i++) sum += x[i] * x[i]
      return Math.sqrt(sum)
    }
    const fall = Math.max(1.02, level(begin) / level(end))
    const buffer = this.ctx.createBuffer(source.numberOfChannels, end + 1, rate)
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const out = buffer.getChannelData(c)
      out.set(source.getChannelData(c).subarray(0, end + 1))
      for (let i = begin; i <= end; i++)
        out[i] *= fall ** ((i - begin) / (end - begin))
      for (let i = 0; i <= fade; i++) {
        const t = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade)
        out[end - fade + i] =
          out[end - fade + i] * (1 - t) + out[begin - fade + i] * t
      }
    }
    const loop = {
      buffer,
      begin: begin / rate,
      end: end / rate,
      decay: (end - begin) / rate / Math.log(fall),
    }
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
  index: Record<string, Sample>
  failure: () => void
  private assets: string
  private readonly latencyHint: AudioContextLatencyCategory | number
  constructor(
    index: Record<string, Sample>,
    failure: () => void,
    assets = '',
    latencyHint: AudioContextLatencyCategory | number = 'interactive',
  ) {
    this.latencyHint = latencyHint
    this.index = index
    this.failure = failure
    this.assets = assets
  }
  get now() {
    return this.ctx?.currentTime ?? 0
  }
  private primed = false
  private outputContext() {
    const context = new AudioContext({ latencyHint: this.latencyHint })
    this.attach(context, context.destination)
    return context
  }
  // Opening the audio device can take much longer than decoding a note.
  // Leave it suspended until the user actually plays the instrument.
  primeOutput() {
    if (this.ctx) return
    try {
      const context = this.outputContext()
      this.primed = true
      void context.suspend().catch(() => {})
    } catch {
      // A browser may require a direct gesture. Retry on the first strike.
    }
  }
  unlock() {
    if (!this.ctx) this.outputContext()
    if (this.primed || this.ctx.state !== 'running') {
      this.primed = false
      void this.ctx.resume().catch(this.failure)
    }
  }
  private unavailable = new Set<string>()
  sample(k: Kind, s: number, f: number, velocity = 0.8, take = 0): Sample {
    const base = this.index[[k, s, Math.min(f, 15)].join(':')]
    if (this.model === 'legacy') return base
    if (this.model === 'physical') {
      const midi = base.midi + Math.max(0, f - 15)
      return {
        midi,
        sourceMidi: midi,
        cents: 0,
        file: 'modal:' + k + ':' + s + ':' + midi,
      }
    }
    if (k === 'electric' && this.model === 'samples') return base
    if (k === 'electric') {
      const suffix = f > 15 ? String(f) : ''
      const position = take === 2 ? 'bridge' : take === 1 ? 'middle' : 'pickup'
      for (const name of [position, 'pickup']) {
        const layer = base.layers?.[name + suffix]
        if (layer && !this.unavailable.has(layer.file)) return layer
      }
      return base
    }
    const layer = velocity < 0.62 ? 'soft' : velocity >= 0.89 ? 'hard' : ''
    const key = f > 15 ? (layer || 'medium') + f : layer
    const enhanced = base.layers?.[key]
    return enhanced && !this.unavailable.has(enhanced.file) ? enhanced : base
  }
  // Network warming is safe before a gesture.
  private downloads = new Map<string, Promise<ArrayBuffer>>()
  private decoder?: OfflineAudioContext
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
    if (
      this.model !== 'physical' &&
      !this.bank.has(file) &&
      !this.pending.has(file)
    )
      void this.download(file).catch(() => {})
  }
  // Open strings are playable as soon as the sheet appears. Decode these
  // samples without activating the speakers or interrupting other audio.
  warmStrings(k: Kind, notes: Spot[]) {
    let decoder = this.ctx
    if (!decoder) {
      try {
        decoder = this.decoder ??= new OfflineAudioContext(1, 1, 44100)
      } catch {
        for (const n of notes) this.warm(k, n.s, n.f)
        return
      }
    }
    for (const n of notes) void this.load(k, n.s, n.f, decoder).catch(() => {})
  }
  async load(
    k: Kind,
    s: number,
    f: number,
    decoder = this.ctx,
    velocity?: number,
    take = 0,
  ) {
    const { file, midi, sourceMidi, cents, lead } = this.sample(
      k,
      s,
      f,
      velocity,
      take,
    )
    // Build the electric room before the transport takes its start time.
    // A warm sample may have been decoded without the output context.
    if (k === 'electric' && this.ctx && decoder === this.ctx && !this.room)
      this.space()
    if (this.bank.has(file)) return
    if (this.model === 'physical') {
      this.bank.set(file, modal(decoder, midi, s, k === 'electric'))
      return
    }
    if (!this.pending.has(file))
      this.pending.set(
        file,
        (async () => {
          const bytes = await this.download(file)
          this.downloads.delete(file)
          const b = await decoder.decodeAudioData(bytes)
          if (this.model === 'hybrid' && isPickup(file))
            magnet(b, 440 * 2 ** ((sourceMidi + cents / 100 - 69) / 12))
          if (this.model === 'hybrid' && k === 'acoustic')
            settleSteel(
              b,
              440 * 2 ** ((sourceMidi + cents / 100 - 69) / 12),
              lead,
            )
          this.bank.set(file, b)
        })().finally(() => this.pending.delete(file)),
      )
    try {
      await this.pending.get(file)
    } catch (error) {
      if (file === this.index[[k, s, Math.min(f, 15)].join(':')].file)
        throw error
      // An older offline cache may only contain the single-layer bank.
      this.unavailable.add(file)
      await this.load(k, s, f, decoder, velocity, take)
    }
  }
  prepare(k: Kind, notes: Spot[]) {
    this.unlock()
    return Promise.all(notes.map((n) => this.load(k, n.s, n.f)))
  }
  cut(v: Voice, at = this.now, seconds = fades.struck) {
    this.damp(v, at, seconds)
    if (v.onset > at) v.node.stop(at)
    this.live = this.live.filter((x) => x !== v)
  }
  /** Let a voice die away from `at`. Nothing on a guitar stops like a switch. */
  damp(v: Voice, at: number, seconds: number) {
    v.gain.gain.cancelScheduledValues(at)
    v.gain.gain.setTargetAtTime(0, at, seconds)
    v.node.stop(at + 7 * seconds)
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
    for (const v of [...this.live])
      if (v.s === s) this.cut(v, this.now, fades.lifted)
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
    const chosen = this.sample(k, s, f, scheduled ? velocity : undefined, input?.take)
    // Manual audition and direct hosts can have just the base sample warm.
    const info = this.bank.has(chosen.file) ? chosen : this.sample(k, s, f)
    const buf = this.bank.get(info.file)
    if (!buf) return
    const midi =
      this.index[[k, s, Math.min(f, 15)].join(':')].midi + Math.max(0, f - 15)
    const bias = (midi - info.sourceMidi) * 100 - info.cents
    const rate = 2 ** (bias / 1200)
    const into = offset * rate + (info.lead ?? 0)
    const age = input?.age ?? offset
    const long =
      scheduled &&
      hold > 0 &&
      into + hold * rate * 2 ** (detune / 1200) > (buf.duration - 0.5) * 0.9
    if (!long && into >= buf.duration) return
    if (!scheduled)
      for (const v of [...this.live])
        if (v.s === s && v.start <= when && (view !== -3 || v.view === -3))
          this.cut(v, when)
    const node = this.ctx.createBufferSource(),
      gain = this.ctx.createGain()
    const loop = long ? this.extended(buf) : undefined
    if (loop) {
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
      hz: 440 * 2 ** ((midi + detune / 100 - 69) / 12),
    }
    if (this.model === 'legacy' || this.model === 'samples')
      profile.remaining = undefined
    const response = excitation(profile)
    const pickup = this.model === 'hybrid' && isPickup(info.file)
    const amp =
      0.39 *
      response.amplitude *
      (pickup ? poleGain[s] : 1) *
      Math.exp(-age / response.decay) *
      (loop ? Math.exp(-Math.max(0, into - loop.begin) / loop.decay) : 1)
    const attack = age ? 0.012 : response.attack
    gain.gain.setValueAtTime(0, when)
    gain.gain.linearRampToValueAtTime(amp, when + attack)
    const bus = this.ctx.createGain()
    bus.gain.value = scheduled && this.covered.has(s) ? 0 : 1
    let inputNode: AudioNode = node
    if (
      this.model === 'hybrid' &&
      !age &&
      (technique === 'hammer' || technique === 'pull')
    ) {
      // The recording begins beyond the pick. Supply the missing finger
      // impulse at the new contact, before the shared filters and amplifier.
      inputNode = node.connect(this.ctx.createGain())
      fretImpulse(this.ctx, inputNode, profile, when)
    }
    if (this.model === 'hybrid' && profile.motion)
      inputNode = movingContact(inputNode, profile, when)
    const tone = voiceTone(inputNode, profile, when, pickup)
    tone.connect(gain).connect(bus)
    let last: AudioNode = bus
    if (technique === 'harmonic') {
      const resonator = this.ctx.createBiquadFilter()
      resonator.type = 'bandpass'
      resonator.frequency.value = 440 * 2 ** ((midi + detune / 100 - 69) / 12)
      resonator.Q.value = 6
      last = bus.connect(resonator)
    }
    const modeled = this.model === 'hybrid' || this.model === 'physical'
    if (modeled && k === 'electric' && (this.model === 'physical' || pickup)) {
      this.amp ??= amplifier(this.ctx, this.filter!, this.space())
      last.connect(this.amp)
    } else if (modeled && k === 'acoustic') {
      const tuning = input?.openPitches ?? [40, 45, 50, 55, 59, 64]
      const key = tuning.join(',')
      let board = this.boards.get(key)
      if (!board) {
        board = body(this.ctx, this.filter!, tuning)
        this.boards.set(key, board)
      }
      last.connect(board)
    } else {
      last.connect(this.filter!)
      if (k === 'electric') last.connect(this.space())
    }
    const v = {
      node,
      bus,
      gain,
      s,
      f,
      start: when - age,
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
    else if (loop)
      gain.gain.setTargetAtTime(
        0,
        when + Math.max(attack, (loop.begin - into) / rate),
        loop.decay,
      )
    const position =
      long && into >= node.loopEnd
        ? node.loopStart +
          ((into - node.loopStart) % (node.loopEnd - node.loopStart))
        : into
    node.start(when, position)
    if (!age) {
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
