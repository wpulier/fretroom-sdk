// The sheet under the guitar. It shows the TAB, the chords or the notes of a teacher,
// whichever somebody wants to read, and follows what is played.
import { different, follows, harmony, pretty, readSheet } from './harmony.js'
import { mapOf, viewOf } from './pieces.js'
import { blankFrets, needsSong } from './lesson-file.js'

const $ = (id) => document.getElementById(id)
const make = (tag, props = {}, ...inside) => {
  const el = Object.assign(document.createElement(tag), props)
  if (tag === 'button') el.type = 'button'
  el.append(...inside)
  return el
}
const draw = (tag, attributes, text) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [name, value] of Object.entries(attributes))
    el.setAttribute(name, value)
  if (text !== undefined) el.textContent = text
  return el
}

/* ------------------------------------------------------------- one diagram */

/** Six strings and a few frets. `dots` are { string, fret, text }, fret 0 is an open one. */
function diagram(dots, { muted = [], bars = [] } = {}) {
  const held = dots.map((d) => d.fret).filter(Boolean),
    high = Math.max(...held, 0),
    low = high <= 4 ? 1 : Math.min(...held),
    rows = Math.max(4, high - low + 1)
  const x = (string) => 14 + (6 - string) * 9,
    y = (fret) => 14 + (fret - low + 0.5) * 12,
    end = 14 + rows * 12
  const svg = draw('svg', { viewBox: `0 0 66 ${end + 3}`, 'aria-hidden': true })
  for (let s = 1; s <= 6; s++)
    svg.append(draw('path', { d: `M${x(s)} 14V${end}`, class: 'line' }))
  for (let r = 0; r <= rows; r++)
    svg.append(
      draw('path', {
        d: `M${x(6)} ${14 + r * 12}H${x(1)}`,
        class: !r && low === 1 ? 'nut' : 'line',
      }),
    )
  if (low > 1) svg.append(draw('text', { x: 5, y: y(low) + 2.4 }, low))
  for (const [from, to, fret] of bars)
    svg.append(
      draw('path', { d: `M${x(from)} ${y(fret)}H${x(to)}`, class: 'bar' }),
    )
  for (const s of muted)
    svg.append(
      draw('path', { d: `M${x(s) - 2} 5l4 4m0-4l-4 4`, class: 'mark' }),
    )
  for (const { string, fret, text } of dots) {
    const g = draw('g', { 'data-note': string + ':' + fret })
    if (fret) {
      g.append(draw('circle', { cx: x(string), cy: y(fret), r: 4.6 }))
      if (text)
        g.append(
          draw('text', { x: x(string), y: y(fret) + 2.3, class: 'in' }, text),
        )
    } else
      g.append(draw('circle', { cx: x(string), cy: 7, r: 2.3, class: 'mark' }))
    svg.append(g)
  }
  return svg
}
function chordDiagram({ frets, fingers = {} }) {
  const dots = [],
    muted = []
  frets.forEach((fret, i) =>
    fret === null
      ? muted.push(6 - i)
      : dots.push({ string: 6 - i, fret, text: fret ? fingers[6 - i] : '' }),
  )
  // One finger over several strings.
  const bars = [1, 2, 3, 4].flatMap((finger) => {
    const under = dots.filter((d) => d.fret && fingers[d.string] === finger)
    return under.length > 1
      ? [[under[0].string, under.at(-1).string, under[0].fret]]
      : []
  })
  return diagram(dots, { muted, bars })
}

/* --------------------------------------------------------------- the sheet */

/**
 * `app` lends what is on: `current`, `state`, `worn` with what somebody has switched,
 * `seek(ms)`, `keep()` to save, and `rewrite(text)` to play another chord sheet. `tab` is
 * the TAB, `writer` the one that somebody writes, and `pane` the room that somebody has given to all of this.
 */
export function createPaper(app, tab, writer, pane) {
  const paper = $('paper'),
    body = $('onPaper'),
    sections = {
      tab: $('onTab'),
      chords: $('onChords'),
      sheet: $('onSheet'),
      notes: $('onNotes'),
    }
  // What there is to show, what is on, and where the music is.
  let list = [],
    notes = [],
    able = {},
    on = {},
    spot,
    // Another piece opens the sheet as far as it needs, and gives back what it does not.
    fresh = true,
    // The line of the TAB that is played, and the width that it is written for.
    line,
    width,
    // The part that somebody is writing: `sheet` or `notes`.
    writing

  /* ------------------------------------------------- TAB, chords or notes */

  const views = ['tab', 'chords', 'notes'].map((id) => {
    const b = make('button')
    b.dataset.part = id
    b.onclick = () => {
      if (pane.folded) pane.fold(false)
      if (on[id]) return room()
      app.worn.paper.view = id
      changed()
    }
    return b
  })
  $('parts').replaceChildren(...views)
  $('numbered').onchange = (e) => {
    const { paper: wish } = app.worn
    if (e.target.checked) wish.fingers = true
    else delete wish.fingers
    if (pane.folded) pane.fold(false)
    changed()
  }
  function changed() {
    write()
    room()
    app.keep()
  }
  /** Says what there is, which one is on, and what somebody can write. */
  function mark() {
    const { key, mapped } = app.current,
      mine = !!app.state.slot
    // The notes of a scale are no chord.
    const names = {
      tab: 'TAB',
      chords: !mapped
        ? different(list).length === 1
          ? 'Chord'
          : 'Chords'
        : key.startsWith('arpeggio')
          ? 'Arpeggio'
          : 'Scale',
      notes: 'Notes',
    }
    for (const b of views) {
      const { part } = b.dataset
      b.textContent = names[part]
      b.ariaPressed = String(!!on[part])
      b.hidden = !able[part]
    }
    // One thing alone is no choice.
    $('parts').toggleAttribute(
      'data-alone',
      views.filter((b) => !b.hidden).length < 2,
    )
    document.querySelector('.strip').dataset.view =
      views.find((b) => on[b.dataset.part])?.dataset.part ?? ''
    $('numbers').hidden = !on.tab || !able.fingers
    $('numbered').checked = !!app.worn.paper.fingers
    // What is on can be changed, and what is missing can be written.
    const { sheet, notes: said } = app.state
    $('editSheet').hidden = !mine || !on.chords || !!mapped
    $('editSheet').textContent =
      writing === 'sheet' ? 'Done' : sheet ? 'Edit lyrics' : '+ Lyrics'
    $('addNote').hidden = !mine || writing === 'sheet' || (!!said && !on.notes)
    $('addNote').textContent =
      writing === 'notes' ? 'Done' : said ? 'Edit notes' : '+ Notes'
  }

  /* -------------------------------------------------------- what is on it */

  /** Lays out the piece that is on now. */
  function write() {
    const { current, state, worn } = app,
      { cues, duration, key, mapped, root } = current,
      mine = !!state.slot
    const known = tab.write(current, state.kind, !!worn.paper.fingers)
    document.documentElement.style.setProperty('--stems', tab.under + 'px')
    list = harmony(
      cues,
      known.shapes,
      duration,
      current.directed ? current.events : undefined,
    )
    notes = known.notes
    // What a piece does not have cannot be on.
    const usual = viewOf(state),
      wish = worn.paper.view ?? usual
    if (writing === 'notes' && wish !== 'notes') writing = undefined
    able = {
      tab: known.played || key === 'tab',
      fingers: known.fingered,
      chords: !!list.length || !!mapped || !!state.sheet,
      notes: !!state.notes || writing === 'notes',
    }
    const view = [wish, usual, 'tab', 'chords', 'notes'].find((id) => able[id])
    on = view ? { [view]: true } : {}
    if (writing === 'sheet' && !on.chords) writing = undefined
    // Every change of chords in a row, unless the diagrams say as much.
    const few = different(list)
    on.sheet =
      on.chords &&
      (!!state.sheet ||
        writing === 'sheet' ||
        (!mapped && list.length > few.length))
    if (!on.tab) tab.close()
    tab.names = mapped ? [] : list
    // Keep both starting actions together, even on an older saved version
    // or while trying a grip on a free fretboard. A loaded score owns the strip.
    const starting = mine && needsSong(state)
    const blank = starting && !view && blankFrets(cues[0].set?.frets)
    $('lessonStart').hidden = !starting
    // Keep layout decisions local. Searching the entire room for an
    // empty TAB also reruns whenever an unrelated guitar label moves.
    paper.closest('.room').toggleAttribute('data-blank-tab', !!blank)
    $('emptyTab').hidden = $('emptyLabel').hidden = !blank
    body.hidden = blank
    for (const [id, el] of Object.entries(sections)) el.hidden = !on[id]
    body.toggleAttribute('data-one', !!mapped || few.length === 1)
    body.toggleAttribute('data-only', !on.sheet)
    spot = undefined
    if (on.chords) drawChords(mapped && mapOf(cues, root, { words: app.words }))
    if (on.sheet && writing !== 'sheet') drawSheet(state, mine)
    if (on.notes && writing !== 'notes') drawNotes(state, mine)
    mark()
    line = width = undefined
    fit()
    if (fresh) room()
    fresh = false
  }
  function drawChords(map) {
    const boxes = map
      ? [make('div', { className: 'chord' }, diagram(map))]
      : different(list).map((c) => {
          const b = make(
            'button',
            { className: 'chord', title: `Go to ${c.name}` },
            make('b', {}, c.name),
            chordDiagram(c),
          )
          b.dataset.name = c.name
          b.onclick = () => app.seek(c.at)
          return b
        })
    sections.chords.replaceChildren(...boxes)
  }
  function go(i) {
    const chord = list[i]
    if (chord) app.seek(chord.at)
  }
  const playable = (name, i) => {
    const b = make('button', { className: 'name' }, name)
    if (i === undefined) b.tabIndex = -1
    else {
      b.dataset.at = i
      b.onclick = () => go(i)
    }
    return b
  }
  function drawSheet({ sheet }, mine) {
    const box = make('div', { className: 'words' })
    if (sheet) {
      // With other chords than the ones that sound, the sheet stands still.
      const same = follows(sheet, list)
      let n = 0
      for (const { head, gap, parts, bare } of readSheet(sheet)) {
        if (head) box.append(make('h4', {}, head))
        else if (gap) box.append(make('i', { className: 'gap' }))
        else
          box.append(
            make(
              'p',
              { className: bare ? 'bare' : '' },
              ...parts.map(({ chord, text }) =>
                make(
                  'span',
                  { className: 'part' },
                  ...(chord
                    ? [playable(pretty(chord), same ? n++ : undefined)]
                    : []),
                  make('span', {}, text || '\u00a0'),
                ),
              ),
            ),
          )
      }
    } else
      box.append(
        make(
          'div',
          { className: 'chart' },
          ...list.map(({ name }, i) => playable(name, i)),
        ),
      )
    if (mine && sheet) writable(box, 'sheet')
    sections.sheet.replaceChildren(box)
  }
  function drawNotes({ notes: text }, mine) {
    const words = make('p', { className: 'words' }, text)
    if (mine) writable(words, 'notes')
    sections.notes.replaceChildren(words)
  }

  /* ----------------------------------------------------- writing on it */

  const hints = {
    sheet:
      'Put chords in the words like [G]this, or a line of chords over a line of words.',
    notes: 'Anything worth remembering.',
  }
  // Whoever clicks on words of their own wants to write there, unless they mark some of
  // them. A chord is where to go.
  function writable(words, id) {
    words.dataset.write = ''
    words.title = 'Click to change it'
    words.onclick = (e) => {
      if (!e.target.closest('button') && getSelection().isCollapsed) edit(id)
    }
  }
  const button = (id) => () => (writing === id ? done() : edit(id))
  $('addNote').onclick = button('notes')
  $('editSheet').onclick = button('sheet')
  function done() {
    flush()
    writing = undefined
    const { paper: wish } = app.worn
    if (wish.view === 'notes' && !app.state.notes) {
      delete wish.view
      app.keep()
    }
    write()
    room()
  }
  function edit(id) {
    if (writing && writing !== id) flush()
    writing = id
    if (id === 'notes') app.worn.paper.view = id
    if (pane.folded) pane.fold(false)
    write()
    const { state } = app
    const field = make('textarea', {
      value: state[id] ?? '',
      placeholder: hints[id],
      spellcheck: id === 'notes',
      ariaLabel: { sheet: 'Chord sheet', notes: 'Notes' }[id],
    })
    const tall = () => {
      field.style.height = 'auto'
      field.style.height = field.scrollHeight + 2 + 'px'
    }
    // What is wrong with a chord stands under the words, where somebody is writing.
    const note = make('small', {}, hints[id])
    const say = (wrong) => {
      note.textContent = wrong || hints[id]
      note.toggleAttribute('data-wrong', !!wrong)
    }
    let soon,
      { slot } = state
    const save = () => {
      clearTimeout(soon)
      if (slot !== app.state.slot || (state[id] ?? '') === field.value) return
      state[id] = field.value || undefined
      if (id === 'sheet') app.rewrite(field.value).then(say)
      else app.keep()
    }
    field.oninput = () => {
      tall()
      clearTimeout(soon)
      soon = setTimeout(save, 800)
    }
    field.onblur = save
    sections[id].replaceChildren(field, ...(id === 'sheet' ? [note] : []))
    tall()
    room()
    field.focus({ preventScroll: true })
    reveal(sections[id])
  }

  // What somebody has written by now goes into the piece.
  const flush = () =>
    writing && sections[writing].querySelector('textarea')?.onblur()

  /* ------------------------------------------------------------- its size */

  // Its edge gives it more room, and that shows more of it. How large it is written is a
  // matter of its own.
  const roomy = matchMedia('(min-width: 701px) and (min-height: 481px)'),
    sizes = [0.75, 0.9, 1, 1.2, 1.5, 2, 2.6],
    store = 'fretroom.zoom'
  let zoom = 1
  function size(times) {
    zoom = Math.max(sizes[0], Math.min(sizes.at(-1), times || 1))
    document.documentElement.style.setProperty('--zoom', zoom)
    tab.zoom = writer.zoom = zoom
    $('usual').textContent = Math.round(zoom * 100) + '%'
    $('smaller').disabled = zoom <= sizes[0]
    $('larger').disabled = zoom >= sizes.at(-1)
    try {
      localStorage.setItem(store, zoom)
    } catch {}
    width = undefined
    fit()
  }
  $('smaller').onclick = () => size(sizes.findLast((n) => n < zoom - 0.01))
  $('larger').onclick = () => size(sizes.find((n) => n > zoom + 0.01))
  $('usual').onclick = () => size(1)
  // Two fingers on a trackpad, or the wheel with Ctrl.
  paper.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      size(zoom * Math.exp(-e.deltaY / 120))
    },
    { passive: false },
  )
  // The TAB rolls by, or it is written, in the same place.
  const sheet = () =>
    writer.open
      ? { box: $('neck'), line: writer.line }
      : { box: $('lines'), line: tab.line }
  // Opens the sheet as far as what is on it needs, but the guitar keeps 55% of the window,
  // or 45% while somebody writes TAB.
  // Two lines of TAB are enough. It turns the page by itself.
  function room() {
    if (!roomy.matches) return
    const { box, line } = sheet(),
      lines = on.tab ? box.offsetHeight : 0,
      high = body.offsetHeight - lines + Math.min(lines, 2 * line)
    const free = paper.offsetHeight + $('stage').offsetHeight
    pane.atLeast(
      Math.min(
        Math.ceil(high),
        Math.floor(free - (writer.open ? 0.45 : 0.55) * innerHeight),
      ),
    )
  }
  // Where there is more to read than can be seen, the last of it fades.
  const more = () =>
    paper.toggleAttribute(
      'data-more',
      paper.scrollHeight - paper.clientHeight - paper.scrollTop > 8,
    )
  paper.addEventListener('scroll', more)
  new ResizeObserver(more).observe(body)
  /** Writes the TAB again when there is another width for it. */
  function fit() {
    if (!app.current) return
    more()
    const wide = on.tab ? sheet().box.clientWidth : 0
    if (wide === width) return
    width = wide
    if (wide) (writer.open ? writer : tab).lay()
    line = spot = undefined
    at(app.time)
  }
  function reveal(el) {
    const { top, bottom } = el.getBoundingClientRect(),
      seen = paper.getBoundingClientRect()
    if (paper.scrollHeight <= paper.clientHeight + 1) return
    if (top < seen.top) paper.scrollTop -= seen.top - top + 8
    else if (bottom > seen.bottom)
      paper.scrollTop += Math.min(bottom - seen.bottom + 8, top - seen.top - 8)
  }

  /* --------------------------------------------------- following the music */

  // Keeps the line that is played in sight, and the next one with it.
  function turn(here, time) {
    if (!here || here.line === line) return
    const first = line === undefined
    line = here.line
    if ((first && !time) || writing) return
    const start =
        sheet().box.getBoundingClientRect().top -
        paper.getBoundingClientRect().top +
        paper.scrollTop,
      top = start + here.top,
      // The last line has none after it, and ends with a little room.
      end = top + Math.min(1.7, here.left - 0.1) * here.high,
      seen = paper.scrollTop
    if (top >= seen - 2 && end <= seen + paper.clientHeight + 2) return
    // Back at the start, everything over it is in sight again.
    const all = end <= paper.clientHeight
    paper.scrollTo({ top: all ? 0 : top, behavior: 'smooth' })
  }
  /** Marks what is played at this time. */
  function at(time) {
    if (on.tab) turn((writer.open ? writer : tab).draw(time), time)
    if (!on.chords && !on.sheet) return
    const late = (n) => n.at <= time + 1
    if (app.current.mapped) {
      const note = notes.findLast((n) => n.s && late(n)),
        id = note && note.s + ':' + note.fret
      if (id === spot) return
      spot = id
      for (const g of sections.chords.querySelectorAll('[data-note]'))
        g.toggleAttribute('data-on', g.dataset.note === id)
      return
    }
    const i = list.findLastIndex(late)
    if (i === spot) return
    spot = i
    for (const b of sections.chords.querySelectorAll('[data-name]'))
      b.toggleAttribute(
        'data-on',
        list.length > 1 && b.dataset.name === list[i]?.name,
      )
    for (const b of sections.sheet.querySelectorAll('[data-at]')) {
      const here = +b.dataset.at === i
      b.toggleAttribute('data-on', here)
      if (here && time > 0 && !writing && !on.tab) reveal(b)
    }
  }
  try {
    zoom = +localStorage.getItem(store) || 1
  } catch {}
  size(zoom)
  return {
    write,
    fit,
    at,
    flush,
    reveal,
    /** Somebody writes the `sheet` or the `notes`. */
    edit,
    /** Somebody begins to write TAB, or is done with it. */
    turned() {
      width = undefined
      fit()
      room()
    },
    /** Another piece: whatever somebody was writing is theirs, and saved. */
    leave() {
      fresh = true
      flush()
      writing = undefined
    },
  }
}
