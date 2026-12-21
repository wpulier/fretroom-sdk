// No audio or device access. Public package only.
export async function checkPlayback(g, createMidiInput, fret = 7) {
  const start = {
    at: 0,
    set: { frets: [null, null, null, null, fret, null], bends: { 2: 0 } },
    actions: [{ type: 'pluck', string: 2 }],
  }
  const end = { at: 1000, set: { bends: { 2: 2 } } }
  const midi = createMidiInput(g, { channelStrings: { 1: 1 } })
  const failures = []
  try {
    for (const [name, cue] of Object.entries({
      baseline: null,
      zoom: { set: { camera: { zoom: 1.2 } } },
      labels: { set: { labels: 'none' } },
      caption: { caption: 'Hold' },
    })) {
      const p = g.program(
        cue ? [start, { at: 500, ...cue }, end] : [start, end],
      )
      for (const t of [0, 250, 500, 750, 1000, 500]) {
        p.seek(t)
        const bend = g.snapshot().bends[2]
        if (bend !== t / 500) failures.push([name, t, bend])
      }
    }
    const p = g.program([start, end])
    const playing = () => p.snapshot().playing
    await p.play(0)
    g.set({ camera: { zoom: 1.1 } })
    if (!playing()) failures.push('live zoom stopped playback')
    await p.play(0)
    g.set({ labels: 'interval' })
    if (!playing()) failures.push('live labels stopped playback')
    await p.play(0)
    if (!midi.send([144, 67, 96]) || !playing()) failures.push('note on')
    else if (!midi.send([128, 67, 0]) || !playing()) failures.push('note off')
    const link = g.program([
      start,
      { at: 500, set: { camera: { zoom: 1.25 } } },
      end,
    ])
    const clock = Object.assign(new EventTarget(), {
      currentTime: 0.2,
      paused: false,
      ended: false,
    })
    const detach = link.follow(clock)
    try {
      g.set({ camera: { zoom: 1.3 }, labels: 'none' })
      midi.send([144, 67, 96])
      clock.currentTime = 0.75
      clock.dispatchEvent(new Event('timeupdate'))
      midi.send([128, 67, 0])
      if (
        link.snapshot().time !== 750 ||
        !link.snapshot().playing ||
        g.snapshot().bends[2] !== 1.5 ||
        g.snapshot().camera.zoom !== 1.3
      )
        failures.push('follow lost its clock, bend, or view override')
      g.releaseView('zoom')
      if (g.snapshot().camera.zoom !== 1.25)
        failures.push('view did not return to the score')
    } finally {
      detach()
    }
  } finally {
    midi.reset()
    g.stop()
  }
  if (failures.length) throw Error(JSON.stringify(failures))
}

export function checkContact(g) {
  const results = []
  for (const action of [
    { type: 'pluck', string: 3 },
    { type: 'strum', spread: 22 },
  ]) {
    const p = g.program([
      {
        at: 0,
        set: {
          hands: 'both',
          frets: [null, 3, 2, 0, 1, 0],
          fingers: { 5: 3, 4: 2, 2: 1 },
        },
      },
      {
        at: 1000,
        set: { frets: [null, 0, 2, 2, 1, 0], fingers: { 3: 3, 4: 2, 2: 1 } },
        actions: [action],
      },
      { at: 1600 },
    ])
    const frame = (ms) => {
      p.seek(ms)
      return g.performance()
    }
    const onset = frame(action.type === 'strum' ? 1044 : 1000),
      settled = frame(1200)
    const shift = Math.hypot(
      ...onset.fret.fingers.ring[3].map(
        (n, i) => n - settled.fret.fingers.ring[3][i],
      ),
    )
    if (shift > 0.75) results.push([action.type, shift])
  }
  if (results.length)
    throw Error('Ring still moving (mm): ' + JSON.stringify(results))
}
