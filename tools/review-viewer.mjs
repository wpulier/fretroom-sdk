import { camera } from '/camera.js'
import { readReply } from '/handoff.js'
const $ = (id) => document.getElementById(id)
const video = $('video'),
  slider = $('timeline'),
  play = $('play')
const status = (message) => {
  $('status').textContent = message
}
const flat = location.search === '?flat'
const demo = {
  kind: 'scale',
  family: 'major',
  root: 'C',
  direction: 'up',
  octaves: 1,
  bpm: 90,
  subdivision: 'eighth',
  style: 'fingerstyle',
}
let pair = [],
  turn = [0, 0],
  instrument,
  source,
  ctx,
  frame,
  generation = 0
let fileURL,
  recordingReady = false,
  loading = false,
  attacks = [],
  matches = [],
  shownAttack = -2
const startAt = () => Number($('offset').value)
const duration = () => Number(slider.max)
const cursor = () => Number(slider.value)
const shot = () =>
  camera(
    { width: $('base').clientWidth, height: $('base').clientHeight },
    {
      view: $('view').value,
      kind: instrument,
      zoom: Number($('zoom').value),
      turn,
    },
    null,
    cursor(),
  )

function updateCamera() {
  for (const { player } of pair) player.view({ camera: shot() })
}
// Leave both planners free to choose fingers. Verify that pitches, strings,
// onset times, articulations, tuning and any explicit instructions still match.
function compare(a, b) {
  const written = ({ style, notes, ...event }) => ({
    ...event,
    notes: notes.map(({ player, finger, ...note }) => note),
  })
  if (
    a.duration !== b.duration ||
    JSON.stringify(a.events.map(written)) !==
      JSON.stringify(b.events.map(written))
  )
    throw Error(
      'The builds resolved different music. Check the exact TAB, positions and timing.',
    )
  const label = (e) =>
    e.notes
      .map((n) => {
        const fret = n.fret
          ? 'fret ' + n.fret + ' (' + (n.finger ?? '–') + ')'
          : 'open'
        return (
          'String ' +
          n.string +
          ' · ' +
          fret +
          ' · ' +
          (n.player ?? n.technique ?? 'stroke')
        )
      })
      .join(' / ')
  // Release and damping cues can sit between attacks. A silent contact
  // belongs to the grip at that onset, never to the next audible note.
  const contacts = (take) =>
    new Map(take.cues.filter((c) => c.set?.frets).map((c) => [c.at, c]))
  const left = contacts(a)
  const right = contacts(b)
  const describe = (e, cue) => {
    const held = (cue?.restIndex ?? []).slice().sort((s, t) => t - s)
    const set = cue?.set
    const positions = new Map()
    for (const [i, fret] of (set?.frets ?? []).entries()) {
      if (fret == null || fret <= (set.capo ?? 0)) continue
      if (!positions.has(fret)) positions.set(fret, [])
      positions.get(fret).push(set.fingers?.[6 - i])
    }
    const choices = []
    for (const [fret, fingers] of positions) {
      if (fingers.length < 2) continue
      const choice = fingers.every(Boolean)
        ? new Set(fingers).size < fingers.length
          ? 'barre'
          : 'separate fingers'
        : 'shared fret'
      choices.push(choice + ' at fret ' + fret)
    }
    if (held.length) choices.push('silent index on ' + held.join(', '))
    return {
      text: [label(e), ...choices].join(' · '),
      repeated: choices.length > 0,
      support: held.length > 0,
    }
  }
  return a.events.flatMap((e, i) => {
    if (!e.notes.length) return []
    const base = describe(e, left.get(e.at))
    const next = describe(b.events[i], right.get(e.at))
    return [
      {
        at: e.at,
        base: base.text,
        next: next.text,
        changed: base.text !== next.text,
        repeated: base.repeated || next.repeated,
        support: base.support || next.support,
      },
    ]
  })
}
function attackAt(t, list = attacks) {
  let lo = 0,
    hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (list[mid].at <= t + 1e-6) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}
function filterAttacks() {
  const focus = $('focus').value
  matches = focus === 'all' ? attacks : attacks.filter((e) => e[focus])
  $('matches').textContent = focus === 'all' ? '' : matches.length + ' matching'
  shownAttack = -2
  showAttack()
}
function adjacent(step) {
  const i = attackAt(cursor(), matches)
  if (step > 0) return matches[i + 1]
  // When the current attack is outside the filter, the last match is
  // already the previous one. Don't skip over it.
  return matches[i] === attacks[attackAt(cursor())]
    ? matches[i - 1]
    : matches[i]
}
function showAttack() {
  const i = attackAt(cursor())
  $('takeTime').textContent = recordingReady
    ? 'Video ' + (1000 * video.currentTime).toFixed(1) + ' ms'
    : 'No recording loaded'
  if (shownAttack === i) return
  shownAttack = i
  const note = attacks[i]
  $('attack').textContent = note
    ? 'Attack ' +
      (i + 1) +
      ' of ' +
      attacks.length +
      ' · ' +
      note.at.toFixed(1) +
      ' ms'
    : ''
  $('baseNotes').textContent = note?.base ?? ''
  $('nextNotes').textContent = note?.next ?? ''
  $('prevNote').disabled = !adjacent(-1)
  $('nextNote').disabled = !adjacent(1)
}
function draw(t, align = true) {
  slider.value = String(Math.min(duration(), Math.max(0, t)))
  $('time').textContent = cursor().toFixed(1) + ' ms'
  for (const { player } of pair) player.seek(cursor())
  if (align && recordingReady)
    video.currentTime = Math.max(0, (cursor() + startAt()) / 1000)
  showAttack()
}
function pause() {
  generation++
  cancelAnimationFrame(frame)
  if (source) {
    source.stop()
    source.disconnect()
    source = undefined
  }
  video.pause()
  play.textContent = 'Play'
}
function scrub(t) {
  pause()
  draw(t)
}
function fail(error) {
  pause()
  status(error.message || String(error))
}
function reset() {
  turn = [0, 0]
  $('zoom').value = 1
  updateCamera()
}
for (const host of document.querySelectorAll('.stage')) {
  host.onpointerdown = (e) => host.setPointerCapture(e.pointerId)
  host.onpointermove = (e) => {
    if (!host.hasPointerCapture(e.pointerId)) return
    turn[0] += e.movementX * 0.007
    turn[1] += e.movementY * 0.007
    updateCamera()
  }
}
$('view').onchange = $('reset').onclick = reset
$('zoom').oninput = updateCamera
new ResizeObserver(updateCamera).observe($('base'))
slider.oninput = () => scrub(cursor())
$('back').onclick = () => scrub(cursor() - 1000 / Math.max(1, +$('fps').value))
$('step').onclick = () => scrub(cursor() + 1000 / Math.max(1, +$('fps').value))
$('offset').onchange = () => scrub(cursor())
$('focus').onchange = filterAttacks
for (const [id, step] of [
  ['prevNote', -1],
  ['nextNote', 1],
]) {
  $(id).onclick = () => {
    const note = adjacent(step)
    if (note) scrub(note.at)
  }
}
$('listen').onchange = $('rate').onchange = pause
video.onerror = () => {
  recordingReady = false
  fail(Error('Unable to decode the local recording.'))
}
video.onloadedmetadata = () => {
  recordingReady = true
  document.documentElement.style.setProperty(
    '--aspect',
    video.videoWidth + '/' + video.videoHeight,
  )
  scrub(cursor())
}
$('film').onchange = () => {
  pause()
  recordingReady = false
  if (fileURL) URL.revokeObjectURL(fileURL)
  const file = $('film').files[0]
  if (file) video.src = fileURL = URL.createObjectURL(file)
  else video.removeAttribute('src')
  showAttack()
}

async function load() {
  pause()
  play.disabled = $('load').disabled = loading = true
  status('Resolving both performances…')
  const made = []
  try {
    for (const { player, guitar } of pair) {
      player.destroy()
      guitar.destroy()
    }
    pair = []
    attacks = []
    filterAttacks()
    for (const id of ['base', 'next']) $(id).replaceChildren()
    const file = $('tab').files[0]
    if (file?.size > 1000000) throw Error('Choose a score up to 1 MB.')
    const input = file ? readReply(await file.text()) : demo
    const music = input.music ?? input
    instrument = music.instrument || $('kind').value
    $('kind').value = instrument
    const initial = {
      instrument,
      hands: 'both',
      lighting: 'player',
      labels: 'none',
      quality: 'studio',
      camera: shot(),
      rig: { body: { visible: true, follow: 1 } },
    }
    const versions = []
    for (const [slot, role] of [
      ['base', $('baseline').value],
      ['next', 'candidate'],
    ]) {
      const assets = '/' + role + '/sdk/'
      const { createGuitar, version } = await import(assets + 'guitar.js')
      const guitar = await createGuitar($(slot), {
        assets,
        initial,
        audio: true,
        adaptive: false,
        renderer: flat ? '2d' : 'auto',
      })
      made.push({ guitar })
      if (!flat) await guitar.prepareQuality()
      const result = await guitar.prepare(structuredClone(music))
      if (!result.ok || result.issues.some((i) => i.applied))
        throw Error(
          role + ' • ' + result.issues.map((i) => i.message).join(' '),
        )
      const { player } = result
      made.at(-1).player = player
      player.show({
        camera: shot(),
        labels: 'none',
        hands: 'both',
        map: 'current',
      })
      await guitar.shown()
      versions.push(role + ' ' + version + ' / ' + guitar.backend)
    }
    const [a, b] = made.map((x) => x.player.arrangement)
    attacks = compare(a, b)
    filterAttacks()
    const changes = attacks.filter((e) => e.changed).length
    const same = JSON.stringify(a.cues) === JSON.stringify(b.cues)
    $('baseName').textContent = '02 / ' + versions[0]
    $('newName').textContent = '03 / ' + versions[1]
    slider.max = a.duration
    pair = made
    draw(0)
    play.disabled = false
    status(
      (file ? 'Matching score' : 'Calibration scale') +
        ' · ' +
        a.events.length +
        ' events · ' +
        (a.duration / 1000).toFixed(2) +
        ' s. ' +
        (same
          ? 'Matching actions. '
          : 'Different actions. Inspect both hands. ') +
        (changes ? changes + ' attacks with different finger choices. ' : '') +
        (file &&
        music.kind === 'textTab' &&
        !music.onsets &&
        music.subdivision === undefined
          ? 'Estimated rhythm. Verify against the take. '
          : '') +
        'Drag to orbit both views.' +
        (flat ? ' Flat test mode.' : ''),
    )
  } catch (e) {
    for (const { player, guitar } of made) {
      player?.destroy()
      guitar.destroy()
    }
    pair = []
    fail(e)
  } finally {
    $('load').disabled = loading = false
  }
}
$('load').onclick = load
for (const id of ['tab', 'kind', 'baseline'])
  $(id).onchange = () => {
    pause()
    play.disabled = true
    status('Reload to apply the selection.')
  }
async function start() {
  if (loading || play.disabled) return
  if (play.textContent !== 'Play') return pause()
  const token = ++generation
  if (cursor() >= duration()) draw(0)
  const from = cursor(),
    speed = Number($('rate').value),
    which = $('listen').value
  if (which === 'video' && !recordingReady)
    throw Error('Select a local recording first.')
  if (
    recordingReady &&
    (from + startAt() < 0 ||
      duration() + startAt() >
        video.duration * 1000 + 1000 / Number($('fps').value))
  )
    throw Error(
      'The aligned score would extend outside this recording. Check the offset and TAB duration.',
    )
  play.textContent = 'Cancel'
  const selected = pair[which === 'base' ? 0 : 1]
  const generated = which === 'base' || which === 'next'
  if (generated) {
    ctx ??= new AudioContext()
    await ctx.resume()
    // Render the complete passage once. Seeking then preserves ringing notes.
    selected.audio ??= await selected.player.renderAudio()
    if (token !== generation) return
  }
  if (recordingReady) {
    video.muted = which !== 'video'
    video.playbackRate = speed
    video.currentTime = (from + startAt()) / 1000
    await video.play()
    if (token !== generation) return
  }
  const now = () =>
    recordingReady
      ? video.currentTime * 1000 - startAt()
      : from +
        speed *
          ((generated ? ctx.currentTime * 1000 : performance.now()) - origin)
  const origin = generated ? ctx.currentTime * 1000 : performance.now()
  const anchor = now()
  if (generated) {
    source = ctx.createBufferSource()
    source.buffer = selected.audio
    source.playbackRate.value = speed
    source.connect(ctx.destination)
    source.start(0, Math.max(0, anchor / 1000))
  }
  play.textContent = 'Pause'
  function tick() {
    if (token !== generation) return
    const t = now()
    draw(t, false)
    if (t >= duration() || (recordingReady && video.ended)) return pause()
    if (
      recordingReady &&
      generated &&
      Math.abs(t - anchor - (ctx.currentTime * 1000 - origin) * speed) >
        Math.max(50, 1000 / Number($('fps').value))
    ) {
      fail(
        Error('Audio and recording clocks drifted. Review this passage again.'),
      )
      return
    }
    frame = requestAnimationFrame(tick)
  }
  tick()
}
play.onclick = () => start().catch(fail)
