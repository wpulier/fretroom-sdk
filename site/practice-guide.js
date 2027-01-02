import { guides, modes, preferences } from './guide-layout.js'
import {
  prepareGuide,
  pitch,
  movement,
  explain,
  played,
} from './guide-analysis.js'
import { drawBoard, prepareShapes } from './guide-board.js'
import { degreeOf } from './harmony.js'
import { explore } from './explore.js'
import { toFile } from './lesson-file.js'

const $ = (id) => document.getElementById(id)
const button = (name, click) => {
  const el = document.createElement('button')
  el.type = 'button'
  el.textContent = name
  el.onclick = click
  return el
}
function lines(host, values) {
  host.replaceChildren(
    ...values.filter(Boolean).map((value) => {
      const row = document.createElement('div')
      row.textContent = value
      return row
    }),
  )
}
const short = { thumb: 'T', index: 'I', middle: 'M', ring: 'R', little: 'L' }
const technique = {
  hammer: 'Hammer-on',
  pull: 'Pull-off',
  harmonic: 'Harmonic',
  dead: 'Mute',
  palmMute: 'Palm mute',
}
function actionName(a, picking = true, compact = false) {
  if (a.rest) return 'Rest'
  if (!a.strikes.length)
    return a.muted.length ? 'Mute ' + a.muted.join('·') : 'Hold shape'
  const stroke = a.strikes.find((s) => s.stroke)
  if (stroke) {
    const arrow = stroke.direction === 'up' ? '↑' : '↓'
    return compact
      ? arrow
      : arrow +
          (arrow === '↓' ? ' Down ' : ' Up ') +
          a.strikes
            .map((s) => s.string + (s.type === 'dead' ? '×' : ''))
            .join('·')
  }
  return a.strikes
    .map((hit) => {
      const c = a.contacts[6 - hit.string]
      const pluck = hit.missed
        ? 'Miss'
        : (technique[hit.type] ??
          (hit.player === 'pick'
            ? hit.direction === 'up'
              ? '↑'
              : '↓'
            : hit.player))
      if (
        compact &&
        !picking &&
        a.strikes.length === 1 &&
        a.strikes[0].direction
      )
        return (hit.direction === 'up' ? '↑' : '↓') + hit.string
      if (compact)
        return (picking ? (short[hit.player] ?? '') : '') + hit.string
      const label =
        (picking || technique[hit.type] || hit.missed) && pluck
          ? pluck[0].toUpperCase() + pluck.slice(1)
          : 'String'
      const path = hit.path.find((p) => p.bend || p.fret !== c.fret)
      const move = path?.bend
        ? ' · bend to ' + pitch(Math.round(hit.midi + path.bend))
        : path
          ? ' · slide to ' + (path.fret - a.capo)
          : ''
      return (
        label +
        ' ' +
        hit.string +
        (a.strikes.length > 1
          ? ''
          : c.display
            ? ' · fret ' + c.display
            : ' · open') +
        move
      )
    })
    .join(' + ')
}

const titleCase = (text) => text[0].toUpperCase() + text.slice(1)
function viewOf(choices, info, display, hint) {
  const on = (k) =>
    choices[k] === 'pin' ||
    (choices[k] === 'auto' &&
      (['placement', 'next', 'phrase', info.auto].includes(k) ||
        (k === 'chord' && info.chord?.name) ||
        (k === 'scale' && info.scale) ||
        (k === 'notes' && !info.chord?.name && !info.scale)))
  const view = Object.fromEntries(Object.keys(guides).map((k) => [k, !!on(k)]))
  if (hint === 'landing')
    for (const k of Object.keys(view)) view[k] = k === 'next'
  const label = display.label ?? (view.intervals ? 'intervals' : 'fingers')
  return {
    ...view,
    label: label !== 'fingers' && choices[label] === 'hide' ? 'fingers' : label,
    full: !!display.full,
  }
}

export function createGuide(app, space, controls) {
  const prefs = preferences(space.prefs)
  const coach = $('coach'),
    board = $('guideBoard'),
    steps = $('guideSteps')
  let timeline,
    model,
    display,
    selected,
    last,
    study,
    hint,
    active,
    source,
    version = 0
  let selectionEnd, sharing, shownPart, shownPicking
  let cancelShapes
  // In a narrow panel the full-size dots need more room than the viewport.
  // Leave the neck still while the grip fits. If a jump spans more than
  // one screen, keep the active note in view before the next destination.
  function revealGrip() {
    if (
      !display?.full ||
      !board.clientWidth ||
      board.scrollWidth <= board.clientWidth
    )
      return
    const box = board.getBoundingClientRect()
    let left = Infinity,
      right = -Infinity
    for (const kind of ['.attack, .dead', '.quiet', '.target']) {
      for (const dot of board.querySelectorAll(kind)) {
        const rect = dot.getBoundingClientRect()
        const low = Math.min(left, rect.left - 3)
        const high = Math.max(right, rect.right + 3)
        if (high - low > box.width) continue
        left = low
        right = high
      }
    }
    if (left < box.left || right > box.right)
      board.scrollLeft += (left + right - box.left - box.right) / 2
  }
  new ResizeObserver(revealGrip).observe(board)

  function index() {
    cancelShapes?.()
    cancelShapes = undefined
    timeline = app.program.timeline
    try {
      model = prepareGuide(
        timeline,
        app.current,
        app.state.fields,
        controls.phrases(),
      )
    } catch {
      // The exact grip and strokes remain available if interpretation fails.
      const actions = timeline.actions
      model = {
        actions,
        info: new Map(
          actions.map((a, i) => [
            a,
            {
              i: i % 8,
              part: actions.slice(i - (i % 8), i - (i % 8) + 8),
              start: 1,
              phrase: 'Actions',
            },
          ]),
        ),
      }
    }
    last = undefined
  }
  function bind(keepSelection) {
    source = app.current
    index()
    const remap = (old) =>
      keepSelection && old
        ? model.actions.find(
            (a) =>
              a.id === old.id &&
              a.sourceId === old.sourceId &&
              a.section === old.section &&
              a.contacts.every((c, i) => c.fret === old.contacts[i].fret) &&
              a.strikes.map((t) => t.string).join() ===
                old.strikes.map((t) => t.string).join(),
          )
        : undefined
    selected = remap(selected)
    selectionEnd = selected && remap(selectionEnd)
    active = undefined
    const id = source.slot ?? app.state.guideId
    prefs.open(id, app.state.includedGuides)
    display = prefs.display()
    sharing = false
    $('includeGuides').checked = false
    $('guideLink').hidden =
      !!space.lesson ||
      (!['pattern', 'strum', 'scale', 'arpeggio', 'chords'].includes(
        source.key,
      ) &&
        !app.state.guideLink)
    $('guideMessage').textContent = ''
    $('learn').hidden = !source.duration
    visible()
  }
  function visible() {
    const empty =
      !model.actions.length ||
      (!source.duration &&
        !model.actions.some((a) => a.contacts.some((c) => !c.silent)))
    coach.hidden = empty || !!display.closed
    $('openGuide').hidden = empty || !coach.hidden
    $('ensemble').toggleAttribute(
      'data-expanded',
      !coach.hidden && !!display.expanded,
    )
    $('expandGuide').textContent = display.expanded ? '↙' : '⤢'
    $('expandGuide').title = $('expandGuide').ariaLabel = display.expanded
      ? 'Show guitar'
      : 'Expand diagram'
    $('fullNeck').ariaPressed = String(!!display.full)
    refresh()
  }
  function show(patch) {
    display = { ...display, ...patch }
    prefs.remember(display)
    visible()
  }
  $('closeGuide').onclick = () => {
    finish()
    show({ closed: true })
  }
  $('openGuide').onclick = () => show({ closed: false })
  $('expandGuide').onclick = () => show({ expanded: !display.expanded })
  $('fullNeck').onclick = () => show({ full: !display.full })
  $('guideLabel').onchange = (e) => show({ label: e.target.value })

  function refresh() {
    last = undefined
    if (!timeline) return
    const needed = !coach.hidden && prefs.get().chord !== 'hide'
    if (needed && !cancelShapes) {
      cancelShapes = prepareShapes(model, (matches) => {
        // While playing, add optional shapes on the next action boundary.
        const clock = app.program.snapshot()
        if (!clock.playing && matches.includes(model.info.get(active))) {
          last = undefined
          render(clock)
        }
      })
    } else if (!needed && cancelShapes) {
      cancelShapes()
      cancelShapes = undefined
    }
    render(app.program.snapshot())
  }
  function configure() {
    const choices = prefs.get()
    for (const b of $('guideModes').querySelectorAll('button'))
      b.ariaPressed = String(b.value === choices[b.dataset.name])
    refresh()
  }
  for (const [key, label] of Object.entries(guides)) {
    const row = document.createElement('div')
    const title = document.createElement('span')
    title.textContent = label
    row.append(title)
    for (const mode of [...modes, undefined]) {
      const el = button(mode ? titleCase(mode) : '↺', () => {
        prefs.change(key, mode)
        configure()
      })
      el.value = mode ?? ''
      el.dataset.name = key
      el.ariaLabel = el.title =
        label + ' · ' + (mode ? titleCase(mode) : 'Inherit')
      row.append(el)
    }
    $('guideModes').append(row)
  }
  $('guideMenu').onbeforetoggle = (e) => {
    if (e.newState === 'open') configure()
  }
  $('saveDefaults').onclick = () => {
    prefs.saveDefault()
    $('guideMessage').textContent = 'Saved as your default.'
    configure()
  }
  $('resetGuides').onclick = () => {
    prefs.reset()
    $('guideMessage').textContent = 'Using your defaults.'
    configure()
  }
  $('includeGuides').onchange = (e) => {
    sharing = e.target.checked
  }
  $('guideDownload').onclick = () => {
    const piece = controls.piece()
    if (!piece) return
    const item = toFile(piece)
    if (sharing) item.guides = { ...item.guides, ...prefs.get() }
    else delete item.guides
    const name = $('title').textContent.trim() || 'Practice'
    const data = JSON.stringify(
      { name, items: [{ ...item, title: name }] },
      null,
      2,
    )
    const link = document.createElement('a')
    link.download = name.replace(/[^A-Za-z0-9-]/g, '-') + '.json'
    link.href = URL.createObjectURL(
      new Blob([data], { type: 'application/json' }),
    )
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  }
  $('guideLink').onclick = async () => {
    const url = new URL(location.href)
    url.hash = ''
    url.searchParams.delete('flat')
    url.searchParams.delete('gl')
    url.searchParams.delete('guides')
    if (sharing) url.searchParams.set('guides', JSON.stringify(prefs.get()))
    try {
      await navigator.clipboard.writeText(url.href)
      $('guideMessage').textContent = 'Link copied.'
    } catch {
      const field = document.createElement('input')
      field.value = url.href
      $('guideMessage').replaceChildren(field)
      field.select()
    }
  }
  function select(at, extend = false) {
    if (!timeline || !source.duration) return
    const entry = timeline.at(at).current
    if (!entry || !model.info.has(entry)) return
    if (extend && selected) selectionEnd = entry
    else {
      selected = entry
      selectionEnd = undefined
    }
    refresh()
  }
  function jump(a, extend) {
    if (!a || !source.duration) return
    select(a.at, extend)
    app.seek(a.at, true)
  }
  board.onclick = (e) => {
    const target = e.target.closest('[data-action]')
    if (target) jump(timeline.actions[+target.dataset.action], e.shiftKey)
  }
  board.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      board.onclick(e)
    }
  }

  function render(clock) {
    if (!timeline || coach.hidden || source !== app.current || clock.buffering)
      return
    const { time, loop } = clock
    if (timeline !== app.program.timeline) return
    const frame = timeline.at(time, loop)
    let a = frame.current
    const lead =
      !model.info.has(a) ||
      (loop && time >= loop[0] && time < loop[1] && a.at < loop[0])
    if (lead) a = frame.next
    if (!a || !model.info.has(a)) {
      active = undefined
      last = undefined
      $('guideContent').hidden = true
      return
    }
    const key = [
      a.index,
      lead,
      loop,
      hint,
      selected?.index,
      selectionEnd?.index,
    ].join('/')
    if (key === last) return
    last = key
    active = a
    if (!$('previewTab').hidden) {
      for (const b of $('previewTab').children)
        b.ariaCurrent = String(+b.dataset.at === a.at)
    }
    const info = model.info.get(a)
    const next = lead
      ? a
      : model.info.has(frame.next)
        ? frame.next
        : frame.next && loop && time >= loop[0] && time < loop[1]
          ? model.actions.find((x) => x.at >= loop[0] && x.at < loop[1])
          : undefined
    const change = model.info.has(frame.change) ? frame.change : undefined
    const choices = prefs.get()
    const view = viewOf(choices, info, display, hint)
    const { chord, scale, part, beat } = info
    $('guideContent').hidden = hint === 'none'
    coach.toggleAttribute('data-no-hints', hint === 'none')
    if (hint === 'none') return
    const chordText = chord?.name
      ? (chord.written ? '' : 'Likely ') + chord.name
      : 'Notes'
    $('guideChord').textContent = view.chord
      ? chordText
      : view.scale && scale
        ? scale.name
        : a.section || 'Placement'
    $('guideChord').title = chord?.reason ?? ''
    $('guideLabel').value = view.label
    for (const option of $('guideLabel').options)
      option.disabled = choices[option.value] === 'hide'
    const diagram = view.placement || view.chord || view.scale || view.next
    board.hidden =
      $('guideKey').hidden =
      $('guideLabel').hidden =
      $('fullNeck').hidden =
        !diagram
    if (diagram) {
      drawBoard(board, a, next, change, info, view)
      revealGrip()
    }
    const moves = movement(a, change)
    const upcoming = model.info.get(change)?.beat
    const harmony = view.chord && model.info.get(change)?.chord
    const label =
      (upcoming ? 'Beat ' + +upcoming.toFixed(2) + ' · ' : '') +
      (harmony?.written ? harmony.name + ' · ' : '')
    $('guideMove').hidden = !view.next || !source.duration
    $('guideMove').textContent = change
      ? label + (moves.join(' · ') || 'Change position')
      : next
        ? a.contacts.some((c) => c.finger)
          ? 'Keep the grip'
          : 'Open strings'
        : 'End of passage'
    $('guidePhrase').hidden = !view.phrase || !source.duration
    $('guideSection').textContent = [info.phrase, info.repeat]
      .filter(Boolean)
      .join(' · ')
    $('guideBeat').textContent =
      (beat ? 'Beat ' + +beat.toFixed(2) + ' · ' : '') +
      (info.i + 1) +
      ' / ' +
      part.length
    if (!$('guidePhrase').hidden) {
      if (shownPart !== part || shownPicking !== view.picking) {
        shownPart = part
        shownPicking = view.picking
        const focus =
          steps.contains(document.activeElement) &&
          document.activeElement.dataset.step
        steps.replaceChildren(
          ...part.map((step) => {
            const el = button(actionName(step, view.picking, true), (e) =>
              jump(step, e.shiftKey),
            )
            el.ariaLabel = el.title =
              'Step ' + (step.index + 1) + ' · ' + actionName(step)
            el.dataset.step = step.index
            return el
          }),
        )
        if (focus)
          steps
            .querySelector('[data-step="' + focus + '"]')
            ?.focus({ preventScroll: true })
      }
      for (const [i, step] of part.entries()) {
        const el = steps.children[i]
        el.setAttribute('aria-current', String(step === a && !lead))
        el.toggleAttribute(
          'data-selected',
          !!selected &&
            step.index >=
              Math.min(selected.index, selectionEnd?.index ?? selected.index) &&
            step.index <=
              Math.max(selected.index, selectionEnd?.index ?? selected.index),
        )
      }
      const on = steps.children[info.i]
      if (
        on &&
        (on.offsetLeft < steps.scrollLeft ||
          on.offsetLeft + on.offsetWidth > steps.scrollLeft + steps.clientWidth)
      )
        steps.scrollLeft = Math.max(0, on.offsetLeft - steps.clientWidth / 2)
    }
    const notes = played(a).map((s) => s.midi)
    const root = chord?.root ?? scale?.root
    const known = notes.length
      ? notes
      : a.contacts.filter((c) => !c.silent).map((c) => c.midi)
    const details = [
      a.capo ? 'Frets from capo ' + a.capo : '',
      view.picking && choices.picking === 'pin' && 'Picking · ' + actionName(a),
      view.rhythm &&
        'Rhythm · ' +
          part
            .map((s) =>
              s.rest
                ? '–'
                : s.strikes.some((t) => t.type === 'dead')
                  ? '×'
                  : s.strikes[0]?.direction === 'up'
                    ? '↑'
                    : s.strikes[0]?.direction === 'down'
                      ? '↓'
                      : '●',
            )
            .join('  '),
      view.notes && known.length && 'Notes · ' + known.map(pitch).join(' · '),
      view.intervals &&
        (root === undefined
          ? 'Intervals · root uncertain'
          : 'Intervals · ' + known.map((n) => degreeOf(n - root)).join(' · ')),
      view.chord &&
        (choices.chord === 'pin' || !chord?.written) &&
        (chord?.reason ?? 'No chord evidence'),
      view.scale &&
        (scale
          ? 'Scale · ' + scale.name + ' · R marks the root'
          : 'Scale · not enough pitches'),
      view.chord &&
        chord?.alternatives?.length &&
        'Also possible · ' + chord.alternatives.map((c) => c.name).join(', '),
    ]
    lines($('guideDetails'), details)
  }

  // Lessons own a temporary selection. Transport changes during a lesson
  // never replace the saved practice position or the editable music.
  function previewSheet(range) {
    const sheet = $('previewTab')
    sheet.hidden = !range
    sheet.closest('.room').toggleAttribute('data-preview', !!range)
    if (!range) return sheet.replaceChildren()
    const list = model.actions.filter(
      (a) => a.at >= range[0] && a.at < range[1],
    )
    sheet.replaceChildren(
      ...list.map((a) => {
        const notes = [...a.contacts].reverse().map((c) => {
          const hit = a.strikes.find((s) => s.string === c.string)
          return !hit || hit.missed
            ? '─'
            : hit.type === 'dead'
              ? '×'
              : c.display
        })
        const tab = button(notes.join('\n'), () => jump(a))
        tab.ariaLabel = actionName(a)
        tab.dataset.at = a.at
        return tab
      }),
    )
  }
  function finish(resume = true) {
    ++version
    if (!study) return
    const before = study
    study = hint = undefined
    $('study').hidden = true
    $('learn').ariaPressed = 'false'
    previewSheet()
    controls.restore(before.snapshot, resume)
    index()
    selected = before.selected
    selectionEnd = before.selectionEnd
    display = before.display
    prefs.remember(display)
    visible()
  }
  $('endStudy').onclick = () => finish()
  $('learn').onclick = () => {
    if (study) return finish()
    if (!active) return
    const snapshot = controls.capture()
    const { loop } = snapshot.clock
    const range =
      loop && (loop[0] > 0 || loop[1] < source.duration) ? loop : undefined
    const target = selected ?? active
    const dest = timeline.at(target.at).change
    const lastIndex = model.actions.at(-1).index
    const firstIndex = model.actions[0].index
    const bounds = selectionEnd
      ? [target.index, selectionEnd.index].sort((a, b) => a - b)
      : !selected && range
        ? [
            model.actions.find((a) => a.at >= range[0])?.index ?? firstIndex,
            model.actions.findLast((a) => a.at < range[1])?.index ?? lastIndex,
          ]
        : [target.index, Math.min(dest?.index ?? target.index + 1, lastIndex)]
    study = {
      snapshot,
      display,
      selected,
      selectionEnd,
      firstIndex,
      lastIndex,
      original: timeline,
      info: model.info,
      ...{ from: bounds[0], end: bounds[1] },
    }
    app.program.pause()
    $('learn').ariaPressed = 'true'
    $('study').hidden = false
    mode('show')
  }
  $('studyModes').onclick = (e) => {
    if (e.target.value) mode(e.target.value)
  }
  function selectStep(name, prop) {
    const label = document.createElement('label')
    label.append(name)
    const el = document.createElement('select')
    el.ariaLabel = name
    const { firstIndex, lastIndex } = study
    for (let i = firstIndex; i <= lastIndex; i++)
      el.add(new Option(String(i - firstIndex + 1), i))
    el.value = study[prop]
    el.onchange = () => {
      study[prop] = +el.value
      if (study.end < study.from)
        study[prop === 'from' ? 'end' : 'from'] = +el.value
      mode(study.mode)
    }
    label.append(el)
    return label
  }
  function mode(value) {
    if (!study) return
    const ticket = ++version
    previewSheet()
    controls.original(study.snapshot)
    if (timeline !== study.original) index()
    const { from, end, firstIndex, original, info } = study
    const list = original.actions
    const lead = list[Math.max(firstIndex, from - 1)]
    const a = list[from],
      b = list[end]
    const compare = from === end ? lead : a
    const stop = Math.min(source.duration, list[end + 1]?.at ?? source.duration)
    const range = [lead.at, stop]
    selected = a
    selectionEnd = b
    study.mode = value
    hint = 'full'
    $('studyTitle').textContent =
      'Steps ' + (from - firstIndex + 1) + '–' + (end - firstIndex + 1)
    for (const el of $('studyModes').children)
      el.ariaPressed = String(el.value === value)
    const options = $('studyOptions')
    const tell = (...values) => lines($('studyNote'), values)
    options.replaceChildren(
      selectStep('From', 'from'),
      selectStep('Through', 'end'),
    )
    app.program.loop(false)
    $('loop').checked = false
    app.program.seek(lead.at)
    if (value === 'show') {
      const step = (n) => {
        app.program.pause()
        const now = original.at(app.time).current
        const index = Math.max(
          lead.index,
          Math.min(end, (now?.index ?? from) + n),
        )
        app.program.seek(list[index].at)
        tell(
          actionName(list[index]),
          ...movement(list[Math.max(lead.index, index - 1)], list[index]),
        )
      }
      options.append(
        button('Previous', () => step(-1)),
        button('Next step', () => step(1)),
      )
      tell(...movement(compare, b), 'Select a hand above to inspect it.')
    } else if (value === 'explain') {
      app.program.seek(b.at)
      tell(...explain(compare, b, info))
      options.append(
        button('Why these notes?', () => {
          const c = info.get(b)?.chord
          tell(
            ...explain(compare, b, info),
            ...b.contacts
              .filter((x) => !x.silent)
              .map(
                (x) =>
                  'String ' +
                  x.string +
                  ' · ' +
                  pitch(x.midi) +
                  (c?.root === undefined
                    ? ''
                    : ' · ' + degreeOf(x.midi - c.root) + ' of ' + c.name),
              ),
          )
        }),
      )
    } else if (range[1] - range[0] < 50) {
      tell('Choose a longer passage to repeat.')
    } else if (value === 'practice') {
      controls.loop(range)
      const cues = ['Full guide', 'Next landing', 'No hints'].map((label, i) =>
        button(label, () => {
          hint = ['full', 'landing', 'none'][i]
          for (const el of cues) el.ariaPressed = String(el === cues[i])
          refresh()
        }),
      )
      cues[0].ariaPressed = 'true'
      options.append(
        button('Half speed', () => controls.speed(0.5)),
        button('At tempo', () => controls.speed(1)),
        ...cues,
      )
      tell(
        'Loop starts at step ' +
          (lead.index - firstIndex + 1) +
          '. Press Play to repeat.',
      )
    } else {
      const preview = async (amount) => {
        if (ticket !== version) return
        const request = ++study.request
        try {
          const cues = explore(app.cast, original, lead.at, stop, amount)
          const ready = await controls.prepare(cues)
          if (ticket !== version || request !== study.request) return
          controls.preview(ready, range)
          index()
          previewSheet(range)
          selected = selectionEnd = undefined
          refresh()
          tell(
            'Temporary preview · ' +
              (amount
                ? (amount > 0 ? '+' : '') + amount + ' semitones'
                : 'Same pitches, new position') +
              '. Press Play.',
          )
        } catch (error) {
          if (ticket === version && request === study.request)
            tell(error.message)
        }
      }
      study.request = 0
      options.append(
        button('Same pitches', () => preview(0)),
        button('+2 frets', () => preview(2)),
        button('−2 frets', () => preview(-2)),
        button('Original', () => mode('explore')),
      )
      tell('Try a different position or key. Your piece stays unchanged.')
    }
    refresh()
    $('guideBody').scrollTop = 0
  }
  return {
    bind,
    regrip() {
      index()
      // Keep the tap coordinates fixed while entering a new grip.
      if (coach.hidden) display = { ...display, closed: true }
      visible()
    },
    render,
    select,
    refresh,
    finish,
    get studying() {
      return !!study
    },
  }
}
