// The code panel: what the SDK is told, as JSON to change and as JavaScript to copy, with
// the pose of each finger and the live state of the guitar. It is the same for every piece.
import { createLesson } from './sdk/guitar.js'
import { lessonFor, saveLesson } from './example.js'

const $ = (id) => document.getElementById(id)

/** One cue to a line. A pose or a lesson is written out, with its lists on one line. */
function pretty(value) {
  if (Array.isArray(value))
    return (
      '[\n' + value.map((c) => '  ' + JSON.stringify(c)).join(',\n') + '\n]'
    )
  return JSON.stringify(value, null, 2).replace(
    /\[\n[-\d.n,\sul]+\]/g,
    (list) => list.replace(/\s+/g, '').replaceAll(',', ', '),
  )
}
/* The same as somebody would write it in JavaScript. */
const quote = (s) =>
  "'" +
  JSON.stringify(s).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'") +
  "'"
const name = (key) => (/^([A-Za-z_$][\w$]*|\d+)$/.test(key) ? key : quote(key))
const entries = (o) => Object.entries(o).filter(([, v]) => v !== undefined)
function literal(v) {
  if (typeof v === 'string') return quote(v)
  if (typeof v === 'number') return String(+v.toFixed(4))
  if (Array.isArray(v)) return '[' + v.map(literal).join(', ') + ']'
  if (!v || typeof v !== 'object') return String(v)
  const inside = entries(v).map(([k, x]) => name(k) + ': ' + literal(x))
  return inside.length ? '{ ' + inside.join(', ') + ' }' : '{}'
}
function script(v, indent = '') {
  const flat = literal(v)
  if (!v || typeof v !== 'object' || flat.length + indent.length < 88)
    return flat
  const deeper = indent + '  '
  const [rows, from, to] = Array.isArray(v)
    ? [v.map((x) => script(x, deeper)), '[', ']']
    : [entries(v).map(([k, x]) => name(k) + ': ' + script(x, deeper)), '{', '}']
  const body = rows.map((row) => deeper + row + ',\n').join('')
  return from + '\n' + body + indent + to
}

// What differs from a guitar that has only just been made.
function changes(state, defaults) {
  const diff = {}
  for (const [key, value] of Object.entries(state)) {
    if (JSON.stringify(value) === JSON.stringify(defaults[key])) continue
    diff[key] = key === 'camera' ? changes(value, defaults.camera) : value
  }
  return diff
}
function save(name, value) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }),
  )
  link.download = name + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 2000)
}

/**
 * `app` lends the guitar, `current`, `program`, the `cast` with every cue as the guitar
 * gets it, `factory` with the state of a new guitar, and `apply`, `restore` and `look`.
 */
export function createEditor(app) {
  const { guitar } = app
  const text = $('cues'),
    readout = $('readout'),
    tabs = ['json', 'code', 'hands', 'inspect']
  let tab = 'json',
    given = '',
    // What somebody has added to the pose of a finger, by hand and finger, and that of
    // every piece. Once they have been moved, the hands are told every time.
    poses = new Map(),
    touched = false,
    slowed = false,
    lastTap,
    frame

  const open = () => !$('editor').hidden
  // Whether `cues` are what is written there, in whatever way.
  function says(cues) {
    if (text.value === cues) return true
    try {
      return pretty(JSON.parse(text.value)) === cues
    } catch {
      return false
    }
  }
  // Whether somebody is still writing what has not been played.
  const writing = () => !says(given)
  function say(message, wrong = false) {
    $('note').textContent = message
    $('note').classList.toggle('error', wrong)
  }

  /* --------------------------------------------------------- its panels */

  function panel(key) {
    tab = key
    for (const id of tabs)
      $(id).setAttribute('aria-pressed', String(id === tab))
    text.hidden = $('apply').hidden = $('restore').hidden = tab !== 'json'
    $('handPanel').hidden = tab !== 'hands'
    readout.hidden = tab !== 'code' && tab !== 'inspect'
    $('copy').hidden = tab === 'hands'
    $('explains').textContent = {
      json: 'Everything the SDK is told. Change it and play it.',
      code: 'What is on now, for your own page.',
      hands: '',
      inspect: 'Live, in mm and Hz.',
    }[tab]
    readout.scrollTop = 0
    refresh()
  }
  for (const id of tabs) $(id).onclick = () => panel(id)
  function show(on) {
    $('editor').closest('main').toggleAttribute('data-editor', on)
    $('editor').hidden = $('fine').hidden = !on
    $('tools').setAttribute('aria-expanded', String(on))
    if (!on) return app.fullSpeed()
    refresh()
    // Under the guitar on a small screen.
    if (matchMedia('(max-width: 900px)').matches)
      $('editor').scrollIntoView({ block: 'nearest' })
  }
  panel(tab)
  $('tools').onclick = () => show(!open())
  $('closeTools').onclick = () => {
    show(false)
    $('tools').focus()
  }
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open()) $('closeTools').click()
  })
  function refresh() {
    if (!open() || !app.program) return
    if (tab === 'code') readout.textContent = source()
    if (tab === 'inspect') readout.textContent = state()
    if (tab === 'hands') watch()
  }
  // Not more than once to a picture. The code stays the same while it plays.
  const soon = (anew = false) => {
    if (!anew && tab === 'code') return
    frame ??= requestAnimationFrame(() => {
      frame = undefined
      refresh()
    })
  }

  /* --------------------------------------------------------------- code */

  // The cues as the guitar plays them now, for somebody else's page.
  function baked() {
    const list = structuredClone(app.cast),
      [first] = list,
      { factory, still } = app
    const { tonic, ...pose } = still ? guitar.snapshot() : first.set
    pose.camera = { ...pose.camera, ...app.aim(0) }
    // Somebody looks from another side than the cues do.
    if (!app.cued)
      for (const { set } of list) if (set !== first.set) delete set?.camera
    first.set = {
      instrument: pose.instrument,
      ...changes({ ...factory, ...pose }, factory),
    }
    if (poses.size && !still)
      for (const cue of list)
        if (cue === first || cue.set?.rig) cue.set.rig = bend(cue.set.rig)
    return list
  }
  // Each step of a lesson starts with the guitar that it is made for.
  function lesson() {
    const { value, title } = app.current
    if (value?.version !== 2) return lessonFor(title, baked())
    const doc = structuredClone(value)
    for (const { cues } of doc.steps)
      cues[0].set = {
        instrument: app.state.kind,
        quality: 'studio',
        ...cues[0].set,
      }
    return doc
  }
  function source() {
    const { value, duration, step, once } = app.current
    const { still, midi, taps } = app
    const cues = baked()
    const { instrument, quality } = cues[0].set
    const steps = value?.version === 2
    const uses = [
      'createGuitar',
      ...(steps ? ['createLesson'] : []),
      ...(midi ? ['createMidiInput'] : []),
    ]
    const code = [
      `import { ${uses.join(', ')} } from './sdk/guitar.js'`,
      '',
      "const guitar = await createGuitar(document.querySelector('#guitar'), {",
      '  audio: true,',
      `  initial: { instrument: '${instrument}', quality: '${quality}' },`,
      '})',
    ]
    const play = (what) =>
      code.push(`document.querySelector('#play').onclick = () => ${what}`)
    if (steps)
      code.push(
        `const lesson = createLesson(guitar, ${script(lesson())})`,
        `lesson.open(${quote(step)})`,
        'const { player } = lesson',
      )
    else if (still) code.push(`guitar.set(${script(cues[0].set)})`)
    else code.push(`const player = guitar.program(${script(cues)})`)
    if (taps === 'fret') code.push("guitar.input('fret')")
    if (midi)
      code.push(
        'const midi = createMidiInput(guitar, { channelStrings: { 1: 2 } })',
        'const access = await navigator.requestMIDIAccess()',
        'for (const input of access.inputs.values())',
        '  input.onmidimessage = (event) => midi.send(event.data)',
      )
    if (still) {
      if (cues[0].set.frets) play("guitar.strum('down')")
      return code.join('\n')
    }
    if (!once) code.push(`player.loop([0, ${duration}])`)
    code.push('player.seek(0)')
    play('player.play()')
    return code.join('\n')
  }
  function state() {
    const { frets, fingers, bends, slides, camera, instrument } =
      guitar.snapshot()
    const { fret, pick, plectrum, strings } = guitar.performance()
    const values = {
      lastTap,
      instrument,
      time: Math.round(app.program.snapshot().time),
      frets,
      fingers,
      bends,
      slides,
      strings: strings.map(
        ({ string, fret, hz, offset, pressure, wire, pad, pick }) => ({
          string,
          fret,
          hz,
          offset,
          pressure,
          wire,
          pad,
          pick,
        }),
      ),
      frettingHand: fret,
      pickingHand: pick,
      plectrum,
      camera,
    }
    return JSON.stringify(
      values,
      (_, value) => (typeof value === 'number' ? +value.toFixed(3) : value),
      2,
    )
  }
  /* -------------------------------------------------------------- hands */

  const posed = new Map(),
    fields = ['lift', 'spread', 'twist']
  const finger = () => $('side').value + '.' + $('digit').value
  function bend(rig) {
    const next = structuredClone(rig ?? {})
    for (const [key, more] of poses) {
      const [side, digit] = key.split('.')
      const pose = (((next[side] ??= {}).fingers ??= {})[digit] ??= {})
      for (const field of fields) pose[field] = (pose[field] ?? 0) + more[field]
    }
    return next
  }
  function sliders() {
    for (const field of fields) {
      const value = poses.get(finger())?.[field] ?? 0
      $(field).value = value
      $(field + 'Value').value = value + (field === 'lift' ? ' mm' : '°')
    }
  }
  $('side').onchange = $('digit').onchange = sliders
  for (const field of fields)
    $(field).oninput = () => {
      touched = true
      poses.set(
        finger(),
        Object.fromEntries(fields.map((f) => [f, +$(f).value])),
      )
      sliders()
      app.look()
    }
  function unbend() {
    poses.clear()
    sliders()
    app.look()
  }
  $('clearHands').onclick = unbend
  $('slow').onchange = () => app.look()
  $('save').onclick = () => save('fretroom-cues', app.current.value)
  $('pose').onclick = () =>
    save('fretroom-pose', {
      at: app.program.snapshot().time,
      state: guitar.snapshot(),
      pose: guitar.performance(),
    })
  // The string that is played now, from its fret to the bridge.
  function watch() {
    const { cues } = app.current,
      { time } = app.program.snapshot()
    const last =
      cues.findLast((c) => c.at <= time && c.actions?.length) ??
      cues.find((c) => c.actions?.length)
    const struck = last?.actions.find((a) => a.string || a.type === 'strum')
    const frets = guitar.snapshot().frets
    const s =
      struck?.string ??
      struck?.strings?.at(-1) ??
      [6, 5, 4, 3, 2, 1].find((s) => frets[6 - s] !== null) ??
      2
    const row = guitar.performance().strings[6 - s]
    $('string').textContent = s
    $('pitch').textContent = row.hz.toFixed(1) + ' Hz'
    $('fret').textContent = +row.fret.toFixed(2) || 'Open'
    $('travel').textContent = Math.abs(row.offset).toFixed(1) + ' mm'
    const { wire, saddle } = row
    const line = row.points
      .filter((p) => p[2] >= wire[2])
      .map(([x, , z]) => {
        const t = (z - wire[2]) / (saddle[2] - wire[2])
        const rest = wire[0] + (saddle[0] - wire[0]) * t
        const y = Math.max(1, Math.min(45, 23 - (x - rest) * 15))
        return (4 + 266 * t).toFixed(1) + ',' + y.toFixed(2)
      })
    $('path').setAttribute('d', 'M' + line.join(' L'))
  }

  /* ------------------------------------------------------------ actions */

  function parsed() {
    const value = JSON.parse(text.value)
    if (value?.version === 2) createLesson(guitar, value)
    return value
  }
  async function apply() {
    try {
      say('')
      const heard = await app.apply(parsed())
      if (heard) say(heard)
    } catch (e) {
      say(e.message, true)
    }
  }
  $('apply').onclick = apply
  text.onkeydown = (e) => {
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return
    e.preventDefault()
    apply()
  }
  text.oninput = () => say(writing() ? 'Not played yet' : '')
  $('restore').onclick = app.restore
  $('copy').onclick = async () => {
    const code = tab === 'json' ? text.value : readout.textContent
    try {
      await navigator.clipboard.writeText(code)
      say('Copied')
    } catch {
      if (tab === 'json') text.select()
      say('Select the text to copy it', true)
    }
  }
  $('export').onclick = () => {
    try {
      const doc = lesson()
      createLesson(guitar, doc)
      saveLesson(doc)
    } catch (e) {
      say(e.message, true)
    }
  }
  sliders()
  return {
    say,
    soon,
    refresh,
    parsed,
    get open() {
      return open()
    },
    get text() {
      return text.value
    },
    get writing() {
      return writing()
    },
    write(value, force = true) {
      const next = pretty(value)
      // Somebody who has written the same keeps their own lines.
      if ((force || !writing()) && !says(next)) {
        text.value = next
        text.scrollTop = 0
      }
      given = next
      soon(true)
    },
    /** This is on now, in whatever way it is written there. */
    played(value) {
      given = pretty(value)
      soon(true)
    },
    draft(code) {
      text.value = code
      say('Not played yet')
    },
    tapped(event) {
      lastTap = event
      if (tab === 'inspect') soon()
    },
    /** The hands of another piece. */
    turnTo(key) {
      if (!posed.has(key)) posed.set(key, new Map())
      poses = posed.get(key)
      // The finger they moved last.
      const [side, digit] = [...poses.keys()].at(-1)?.split('.') ?? []
      if (side) {
        $('side').value = side
        $('digit').value = digit
      }
      sliders()
    },
    unbend,
    /** Whose finger the sliders move first, for a piece about one hand. */
    about(side, digit) {
      if (!poses.size) {
        $('side').value = side
        $('digit').value = digit
      }
      sliders()
    },
    /** What the panel adds to the hands in every picture. */
    pose(seen) {
      const slow = open() && tab === 'hands' && $('slow').checked
      slowed ||= slow
      return {
        ...(touched && { rig: bend(seen.rig) }),
        ...(slowed && {
          physics: { ...seen.physics, timeScale: slow ? 1 / 80 : 1 },
        }),
      }
    },
  }
}
