// Both clocks run in seconds. The SDK and the written attacks use milliseconds.
// Derive every loop from its absolute beat number, including fractional BPM periods.
export function plan(song, from, loop, speed, countBars) {
  const beat = 60000 / song.config.bpm
  const bar = song.events.findLast((e) => e.at <= from).bar
  const first = loop ? bar : 0
  const size = loop ? 1 : song.bars.length
  const origin = first * 4 * beat,
    span = size * 4 * beat
  const count = countBars * 4
  const selected = song.attacks.find((a) => a.at === from)
  const moment = (a) =>
    (a.bar - first) * 4 * beat +
    (song.events[a.event].slot * beat) / 2 +
    (a.at - song.events[a.event].at)
  const start = count
    ? (bar - first) * 4 * beat
    : selected
      ? moment(selected)
      : Math.max(0, from - origin)
  const rate = speed * 1000
  const offset = start - count * beat
  const wrap = (t) => ((t % span) + span) % span
  const events = Array.from({ length: size * 4 }, (_, i) => ({
    at: i * beat,
    click: i % 4,
  }))
  const notes = song.attacks.filter(
    (a) => a.bar >= first && a.bar < first + size,
  )
  for (const [i, a] of notes.entries()) {
    const e = song.events[a.event]
    const at = moment(a)
    const next = notes
      .slice(i + 1)
      .find((b) => b.s === a.s || song.events[b.event].grip !== e.grip)
    const duration = Math.max(25, (next ? next.at : span + origin) - a.at)
    events.push({
      at,
      note: a,
      velocity: song.cues[a.event].actions[0].velocity,
      duration: duration / rate,
    })
  }
  events.sort((a, b) => a.at - b.at)
  function frame(seconds) {
    const pos = offset + Math.max(0, seconds) * rate
    const counting = pos < start - 1e-6
    const tick = Math.floor((pos + 1e-6) / beat)
    return {
      time: Math.min(
        Math.round(origin + span) - 1,
        Math.round(origin + wrap(counting ? start : pos)),
      ),
      beat: ((tick % 4) + 4) % 4,
      remaining: counting ? Math.round(start / beat) - tick : 0,
    }
  }
  // Half-open time windows let adjacent audio scheduling passes share an edge.
  function between(begin, end, send) {
    const a = begin * rate + offset,
      b = end * rate + offset
    const sendAt = (at, e) => {
      const seconds = (at - offset) / rate
      if (seconds >= begin && seconds < end) send(seconds, e)
    }
    for (let k = 0; k < count; k++)
      sendAt(offset + k * beat, { click: k % 4, lead: true })
    for (
      let lap = Math.max(0, Math.floor(a / span) - 1);
      lap <= Math.floor(b / span) + 1;
      lap++
    ) {
      for (const e of events) {
        const t = lap * span + e.at
        if (t >= start - 0.00001 && t >= a - 0.001 && t <= b + 0.001)
          sendAt(t, e)
      }
    }
  }
  return { frame, between }
}

export function makePlayer() {
  let ctx, index, session, tone
  const cache = new Map()
  const base = new URL('./sdk/audio/', import.meta.url)
  async function load(path) {
    const r = await fetch(new URL(path, base))
    if (!r.ok) throw Error('Missing guitar recording')
    return r
  }
  async function prepare(model, notes) {
    tone ??= await import('@fretroom/guitar/three')
    index ??= await (await load('index.json')).json()
    const samples = new Map()
    for (const a of notes) {
      const f = Math.min(a.fret, 15),
        info = index[[model, a.s, f].join(':')]
      if (!info) throw Error('No recording for this string')
      if (!cache.has(info.file)) {
        const promise = load(info.file)
          .then((r) => r.arrayBuffer())
          .then((b) => ctx.decodeAudioData(b))
        cache.set(info.file, promise)
        promise.catch(() => cache.delete(info.file))
      }
      samples.set(a, {
        file: info.file,
        detune: (a.midi - info.sourceMidi) * 100 - info.cents,
      })
    }
    await Promise.all(
      [...samples.values()].map(async (s) => {
        s.buffer = await cache.get(s.file)
      }),
    )
    return samples
  }
  function stop() {
    if (!session) return
    const old = session
    session = undefined
    clearInterval(old.timer)
    if (old.bus) {
      const now = ctx.currentTime
      old.bus.gain.setTargetAtTime(0, now, 0.003)
      for (const node of old.nodes) node.stop(now + 0.018)
      setTimeout(() => old.bus.disconnect(), 50)
    }
  }
  async function start(song, model, options) {
    stop()
    const { from, loop, speed, count, click, guitar } = options
    const timeline = plan(song, from, loop, speed, count)
    const run = (session = { nodes: new Set() })
    if (!click && !guitar) {
      const start = performance.now()
      run.now = () => timeline.frame((performance.now() - start) / 1000)
      return
    }
    ctx ??= new AudioContext({ latencyHint: 'interactive' })
    const ready = ctx.resume()
    const [samples] = await Promise.all([
      guitar ? prepare(model, song.attacks) : null,
      ready,
    ])
    if (session !== run) return
    const bus = (run.bus = ctx.createGain())
    bus.connect(ctx.destination)
    const zero = ctx.currentTime + 0.065
    function schedule(seconds, e) {
      const at = zero + seconds
      if (e.note ? !guitar : !click) return
      const gain = ctx.createGain()
      gain.connect(bus)
      let node, until, shaped
      if (e.note) {
        node = ctx.createBufferSource()
        const sample = samples.get(e.note)
        node.buffer = sample.buffer
        node.detune.value = sample.detune
        const stroke = song.events[e.note.event]
        const touch = {
          kind: model,
          string: e.note.s,
          fret: e.note.fret,
          hz: 440 * 2 ** ((e.note.midi - 69) / 12),
          velocity: e.velocity,
          direction: stroke.direction,
          speed: stroke.spread ? Math.sqrt(22 / stroke.spread) : 1,
        }
        const response = tone.excitation(touch)
        if (ctx.createBiquadFilter && ctx.createDelay)
          shaped = tone.voiceTone(node, touch, at)
        gain.gain.setValueAtTime(0, at)
        gain.gain.linearRampToValueAtTime(
          0.32 * response.amplitude,
          at + response.attack,
        )
        gain.gain.setTargetAtTime(0, at + e.duration, 0.009)
        until = at + e.duration + 0.06
      } else {
        node = ctx.createOscillator()
        node.frequency.value = e.click === 0 ? 1440 : 960
        gain.gain.setValueAtTime(0.0001, at)
        gain.gain.exponentialRampToValueAtTime(
          e.click === 0 ? 0.13 : 0.085,
          at + 0.001,
        )
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.038)
        until = at + 0.042
      }
      const output = shaped ?? node
      output.connect(gain)
      run.nodes.add(node)
      node.onended = () => {
        run.nodes.delete(node)
        node.disconnect()
        shaped?.disconnect()
        gain.disconnect()
      }
      node.start(at)
      node.stop(until)
    }
    let through = 0
    function queue() {
      if (run !== session) return
      const now = ctx.currentTime - zero
      const end = now + 0.22
      if (end <= through) return
      timeline.between(Math.max(through, now), end, schedule)
      through = end
    }
    queue()
    run.timer = setInterval(queue, 25)
    run.now = () => timeline.frame(ctx.currentTime - zero)
  }
  return { start, stop, read: () => session?.now?.() }
}
