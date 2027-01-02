const $ = (id) => document.getElementById(id)
const secs = (ms) => (ms / 1000).toFixed(2) + 's'

// The public arrangement is a defensive copy of the entire performance.
// Read it once per score, even with the metronome and tempo display running.
// Undo can return to an earlier player, and a live player can be revised
// without changing its identity.
const timings = new WeakMap()
export function practiceEvents(player) {
  let entry = timings.get(player)
  if (!entry) {
    entry = {}
    player.onRevision?.(() => {
      entry.events = undefined
    })
    timings.set(player, entry)
  }
  if (!entry.events) {
    const { events, timeline } = player.arrangement
    entry.events = events.map(({ at, beat, beatMs, section, sectionId, occurrence }) => ({ at, beat, beatMs, section, sectionId, occurrence }))
    entry.timeline = timeline
  }
  return entry.events
}

// Section-local timing is resolved by the player. Keep bar selections musical
// even when a revision changes the tempo or an earlier section's length.
export function boundaries(events, duration, music, fallback = 100) {
  const starts = [0]
  let next = 0,
    last,
    step
  for (const event of events) {
    const key = event.sectionId === undefined ? event.section : event.sectionId + '/' + event.occurrence
    if (key === last && step) continue
    const section = music?.sections?.find(
      (s, i) => event.sectionId === undefined ? s.name === event.section : String(s.id ?? i) === event.sectionId,
    )?.music
    const [count, unit] = section?.meter ?? music?.meter ?? [4, 4]
    if (step) {
      while (next < event.at - 0.01 && starts.length < 10000) {
        starts.push(next)
        next += step
      }
      if (event.at > starts.at(-1)) starts.push(event.at)
    }
    step =
      (event.beatMs * count * (section?.beatUnit ?? music?.beatUnit ?? unit)) /
      unit
    next = (step && last !== undefined ? event.at : 0) + step
    last = key
  }
  if (!step) next = step = 240000 / fallback
  while (next < duration - 0.01 && starts.length < 10000) {
    starts.push(next)
    next += step
  }
  starts.push(duration)
  return starts
}

export function practice(app, space, session, controls) {
  const { prefs, toast } = space
  let points,
    bars,
    section,
    starts = [],
    slot,
    played,
    previous
  const clock = () => app.program.snapshot()
  // A chat link commonly opens a second studio. Leave the first tab playing
  // while the revision is reviewed. Hand off only when the next player starts.
  let playback,
    wasPlaying = false,
    handedOff = false
  try {
    playback = new BroadcastChannel('fretroom.playback')
    playback.onmessage = ({ data }) => {
      if (data !== 'playing' || !app.program || !clock().playing) return
      handedOff = true
      app.program.pause()
      toast('Paused because another Fretroom tab started playing.')
    }
  } catch {
    // Some private browsing modes block communication between tabs.
  }
  const takeControl = () => {
    handedOff = false
  }
  document.addEventListener('pointerdown', takeControl, true)
  document.addEventListener('keydown', takeControl, true)
  const events = () =>
    app.current.directed ? practiceEvents(session.player) : []
  function timeline() {
    if (!app.current.directed) return
    events()
    return timings.get(session.player).timeline
  }
  function eventAt(time) {
    const all = timeline()?.changes ?? events()
    let low = 0,
      high = all.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (all[middle].at <= time) low = middle + 1
      else high = middle
    }
    return all[Math.max(0, low - 1)]
  }
  const tempo = (time) => {
    const event = eventAt(time)
    return event
      ? 60000 / event.beatMs
      : app.current.tempo || app.state.fields.bpm || 100
  }
  const selection = () => ({
    ...clock(),
    bars,
    view: $('views').dataset.active,
    labels: app.words,
    bpm: Math.round(tempo(clock().time) * clock().speed),
  })
  let lastTempo, lastSpeed
  const update = (c = clock()) => {
    if (c.playing && !wasPlaying) {
      takeControl()
      playback?.postMessage('playing')
    }
    wasPlaying = c.playing
    const bpm = tempo(c.time)
    if (bpm !== lastTempo || c.speed !== lastSpeed) {
      controls.showTempo(c, bpm)
      if (points) $('points').textContent = times(c.speed)
      lastTempo = bpm
      lastSpeed = c.speed
    }
    if (c.playing && !played && slot) {
      played = true
      prefs.set('played.' + slot, Date.now())
    }
  }
  const times = (speed) => points.map((ms) => secs(ms / speed)).join(' – ')
  function labels() {
    $('points').textContent = points ? times(clock().speed) : ''
    for (const button of $('phrase').children)
      button.ariaPressed = String(button.value === section?.id)
    $('whole').ariaPressed = String(!points && !section)
    $('range').textContent = !points
      ? (section?.title ?? 'Set range')
      : bars
        ? bars[0] === bars[1]
          ? 'Bar ' + bars[0]
          : 'Bars ' + bars.join('–')
        : 'Custom passage'
    $('range').title = points || section
      ? 'Edit loop range · ' + $('range').textContent
      : 'Choose a passage to loop'
    $('range').setAttribute('aria-expanded', String(!$('rangePanel').hidden))
  }
  const findSection = (id) =>
    id && app.current.directed
      ? session.track.phrases.find((p) => p.id === id)
      : undefined
  function selectSection(id) {
    section = findSection(id)
    points = bars = undefined
    labels()
  }
  function set(range, selected) {
    if (
      !(
        range[0] >= 0 &&
        range[1] <= app.current.duration &&
        range[1] >= range[0] + 50
      )
    ) {
      toast('Select an end after the start, within this piece.')
      return
    }
    bars = selected
    points = range
    section = undefined
    $('loop').checked = true
    app.current.once = false
    app.program.loop(points)
    if (!clock().playing) app.seek(points[0])
    labels()
    save()
  }
  function save() {
    if (
      app.studying || handedOff ||
      !slot ||
      slot !== app.current?.slot ||
      slot !== app.state.slot ||
      !app.program ||
      app.still
    )
      return
    const { time, loop, speed } = clock()
    const { view, turn, zoom, led } = app.state
    const snapshot = {
      time,
      loop,
      speed,
      slowMotion: app.current.directed ? undefined : app.motionRate.value,
      view,
      turn,
      zoom,
      led,
      bars,
      points,
      manual: app.current.directed ? session.controls : undefined,
      paper: app.worn.paper,
      phrase: section?.id,
      count: $('countIn').checked,
      click: $('clickBeat').checked,
    }
    const key = JSON.stringify(snapshot)
    if (key === previous) return
    if (!prefs.set('practice.' + slot, snapshot))
      $('savedWhere').textContent = 'Practice settings couldn’t be saved'
    previous = key
  }
  function load(editing) {
    const { current, state, program } = app
    if (slot !== current.slot) takeControl()
    slot = current.slot
    previous = undefined
    if (!editing) {
      played = false
      $('rangePanel').hidden = true
    }
    const phrases = current.directed ? session.track.phrases : []
    $('phrase').hidden = !phrases.length
    $('phrase').replaceChildren(
      ...phrases.map(({ id, title }) => {
        const button = document.createElement('button')
        button.value = id
        button.textContent = title
        return button
      }),
    )
    if (editing) section = findSection(section?.id)
    $('welcome').hidden = current.key !== 'board.empty' || !!space.lesson
    $('practiceRow').hidden = current.key === 'board.empty'
    document.querySelector('.beatOptions').hidden = !current.duration
    const sync = space.syncState?.()
    $('savedWhere').textContent = slot && space.temporary
      ? 'Temporary · Download to keep'
      : sync && sync !== 'Synced' ? sync : ''
    if (!current.duration) return
    enableClick()
    const barsOfScore = timeline()?.bars
    starts = barsOfScore ? [...barsOfScore.map(b => b.at), current.duration] : boundaries(
      events(),
      current.duration,
      state.fields.music,
      tempo(0),
    )
    const count = starts.length - 1
    for (const id of ['firstBar', 'lastBar']) $(id).max = count
    const p = slot && prefs.get('practice.' + slot)
    if (!editing) {
      $('firstBar').value = p?.bars?.[0] ?? 1
      $('lastBar').value = p?.bars?.[1] ?? Math.min(2, count)
      $('countIn').checked = !!p?.count
      $('clickBeat').checked = !!p?.click
      if (p) {
        points = p.points
        bars = p.bars
        Object.assign(state, {
          // An automatic 2D fallback or a previous default is not a camera choice.
          view: p.led ? p.view : state.view,
          turn: p.turn,
          zoom: p.zoom,
          led: p.led || state.led,
        })
        if (current.directed) {
          if (p.manual && Object.keys(p.manual).length)
            session.direct(p.manual, true)
          section = findSection(p.phrase)
          state.pace = 100 * p.speed
        } else app.motionRate.value = p.slowMotion || '1'
        if (p.paper) Object.assign(app.worn.paper, p.paper)
        program.speed(p.speed)
        const range = p.loop && p.loop[1] <= current.duration ? p.loop : false
        $('loop').checked = !!range
        current.once = !range
        program.loop(range)
        program.seek(Math.min(current.duration, p.time))
        controls.refresh()
      }
    }
    if (bars) points = [starts[bars[0] - 1], starts[bars[1]]]
    if (
      points &&
      (!(points[1] <= current.duration) || !(points[1] > points[0]))
    ) {
      selectSection()
      toast(
        'The previous selection no longer fits this piece. Choose a new passage.',
      )
    } else if (
      points &&
      $('loop').checked &&
      String(points) !== String(clock().loop)
    )
      program.loop(points)
    labels()
    lastTempo = undefined
    update()
  }
  $('range').onclick = (event) => {
    $('rangePanel').hidden = !$('rangePanel').hidden
    labels()
    if (!$('rangePanel').hidden && event.detail === 0)
      ($('phrase').querySelector('[aria-pressed=true]') ??
        $('phrase').firstElementChild ?? $('firstBar')).focus()
  }
  $('rangeDone').onclick = () => {
    $('rangePanel').hidden = true
    labels()
    $('range').focus()
  }
  $('rangePanel').onkeydown = (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      $('rangeDone').click()
    }
  }
  $('loopBars').onclick = () => {
    const from = +$('firstBar').value,
      to = +$('lastBar').value
    set([starts[from - 1], starts[to]], [from, to])
  }
  $('setA').onclick = () =>
    set([clock().time, points?.[1] ?? app.current.duration])
  $('setB').onclick = () => set([points?.[0] ?? 0, clock().time])
  $('whole').onclick = () => {
    $('rangePanel').hidden = true
    selectSection()
    $('loop').checked = true
    $('loop').onchange()
  }
  function enableClick() {
    const enabled = $('clickBeat').checked
    if (app.current?.directed) session.player.practiceClicks?.(enabled)
    else if (app.program?.practiceClicks) {
      const [count, unit] = (app.state.fields.meter || '4/4').split('/').map(Number)
      const step = 60000 / tempo(0) * 4 / unit
      const clicks = []
      for (let i = 0; i * step < app.current.duration && i < 100000; i++)
        clicks.push({ at: i * step, accent: i % count === 0 })
      app.program.practiceClicks({ clicks, bars: [] }, enabled)
    }
  }
  $('clickBeat').onchange = enableClick
  setInterval(() => {
    if (!app.current || app.still) return
    save()
    const audio = app.guitar.audioState()
    const status = !controls.audible()
      ? ''
      : audio === 'disabled'
        ? 'Audio unavailable'
        : audio === 'suspended' && clock().playing
          ? 'Audio paused · Press Play to resume'
          : ''
    if ($('audioInfo').textContent !== status)
      $('audioInfo').textContent = status
  }, 1000)
  const range = () => points ?? (section && [section.from, section.to])
  return {
    load, save, update, selectSection, selection, tempo, range, set,
    capture: () => ({ points, bars, section }),
    restore(saved) {
      ;({ points, bars, section } = saved)
      labels()
    },
    retime(loop) {
      bars = section = undefined
      points = loop && (loop[0] || loop[1] < app.current.duration) ? loop : undefined
      $('loop').checked = !!loop
      app.current.once = !loop
      app.program.loop(loop)
      labels()
      save()
    },
  }
}
