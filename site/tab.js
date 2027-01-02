// The TAB under the guitar, in lines of bars like on paper, and the choice of a finger for
// each of its notes.
import { planFingerings } from './sdk/guitar.js'
import { gestures, grips, refinger, written } from './fingering.js'

const $ = (id) => document.getElementById(id)
const inset = 13, // From a bar line to the first note.
  stems = 20, // Room for the rhythm under the strings.
  finger = 13
// From the first string down.
const rests = {
  w: ['M-3.5 10h7v3h-7z'],
  h: ['M-3.5 17h7v3h-7z'],
  q: ['M-1.6 15l3.4 5l-3 3.6l3.2 5q-4.6 -2 -3.6 1.4q.4 1.4 2 2.4'],
  e: ['M-2.6 21a1.5 1.5 0 1 1 .1 0q3.4 1.2 5 -1.8l-2.8 11'],
  s: [
    'M-2 19a1.5 1.5 0 1 1 .1 0q3.4 1.2 5 -1.8l-4 15.6',
    'M-3.4 25a1.5 1.5 0 1 1 .1 0q3 1.2 4.9 -1.8',
  ],
}
const put = (tag, attributes, text) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [name, value] of Object.entries(attributes))
    el.setAttribute(name, value)
  if (text !== undefined) el.textContent = text
  return el
}

/**
 * `app` lends what is on: `current`, `program`, `chosen` with the fingers that somebody
 * has asked for, and `refit(made)` to play the piece with other ones.
 */
export function createTab(app) {
  const page = $('tab')
  let step = 10, // From string to string, in pixels at 100%.
    over = 17, // Room for chord names and any picking instructions.
    notes = [],
    moves = [],
    marks = [],
    shapes = [],
    names = [],
    picked,
    // Of finger numbers.
    rows = 0,
    // How long everything lasts, in a TAB that says so.
    rhythm = [],
    zoom = 1,
    // Where everything stands: bars in lines, and the moments at which something is played.
    plan,
    beats = [],
    on

  /* ------------------------------------------------------- the picture */

  // How far apart the notes stand, how wide that makes a bar, and how many there are. Music
  // that knows no bars is all one.
  function measure() {
    const { bar, duration } = app.current
    const times = [...new Set(notes.map((n) => n.at))].sort((a, b) => a - b)
    const least = times
      .slice(1)
      .reduce((min, at, i) => Math.min(min, at - times[i]), 1000)
    const spacing = 17 / Math.max(90, least)
    let pace = spacing
    if (!bar) {
      pace = Math.max(0.06, Math.min(0.17, pace))
      // Give short exercises room without stretching isolated notes across
      // the page. Note positions and the playhead share this time scale.
      const usual = inset + duration * pace
      const most = app.current.directed
        ? Math.max(usual, Math.min(usual * 2.75, 160 * times.length))
        : usual
      return { pace, usual, most, spacing, count: 1 }
    }
    pace = Math.max(pace, 96 / bar)
    const count = Math.ceil((duration - 1) / bar)
    return { pace, usual: inset + bar * pace, count }
  }
  // A bar gets this much more than it needs, where there is room.
  const loose = 1.9
  /**
   * Bars of one width, as many to a line as there is room for. Music that knows no bars
   * goes on until the line is full.
   */
  function arrange(width) {
    const { bar, duration } = app.current,
      { pace, usual, most, spacing, count } = measure()
    if (!bar) {
      if (app.current.directed) {
        // Balance the lines on phones so a short tail doesn't get a row of
        // its own. Keep at least the space needed by the fastest notes.
        const minPace = Math.min(pace, Math.max(0.05, spacing))
        const lines = Math.max(
          1,
          Math.ceil((duration * minPace) / (width - inset)),
        )
        return { bar: duration / lines, wide: Math.min(width, most), across: 1 }
      }
      const all = Math.min(duration, (width - inset) / pace)
      return { bar: all, wide: inset + all * pace, across: 1 }
    }
    const room = Math.max(1, Math.floor(width / usual))
    // Four bars and eight read best, or a number that comes out even.
    let across = Math.min(room, count)
    while (count % across && ![8, 4, 2, 1].includes(across)) across--
    const wide = Math.min(width / across, usual * loose)
    return { bar, wide, across, count }
  }
  const under = () => (rhythm.length ? stems : 0)
  const high = () =>
    over + 5 * step + under() + (rows ? 7 + rows * finger : 0) + 11
  const label = (n) => n.text ?? (n.dead ? 'x' : (n.how ?? '') + n.fret)
  const radius = (text) => 1.5 + step * 0.34 * text.length
  // Leave room for hammers and grace notes on a dense line. Every symbol
  // at the same instant stays in one column. Playback, tapping, fingering
  // and the cursor all use the same mapping. Musical time never changes.
  function columns() {
    const lines = new Map()
    for (const n of [...notes, ...moves]) {
      if (n.sweep || n.shake) continue
      const { line, x } = place(n.at)
      if (!lines.has(line)) lines.set(line, new Map())
      const row = lines.get(line)
      const width = radius(label(n)) + 1
      row.set(n.at, {
        at: n.at,
        x,
        width: Math.max(width, row.get(n.at)?.width ?? 0),
      })
    }
    const layout = new Map()
    for (const [line, values] of lines) {
      const row = [...values.values()].sort((a, b) => a.at - b.at)
      // First reserve the right edge, then make space on the left.
      let right = plan.wide - 2
      for (let i = row.length - 1; i >= 0; i--) {
        const c = row[i]
        c.max = right - c.width
        right = c.max - c.width
      }
      if (right < 0) return
      let left = 0
      for (const c of row) {
        c.center = Math.min(c.max, Math.max(left + c.width, c.x))
        left = c.center + c.width
      }
      if (row.some((c) => c.center !== c.x)) layout.set(line, row)
    }
    return layout
  }
  function place(at) {
    const { bar, wide, across } = plan,
      n = Math.floor((at + 0.5) / bar),
      line = Math.floor(n / across)
    let x =
      (n % across) * wide + inset + ((at - n * bar) / bar) * (wide - inset)
    const row = plan.columns?.get(line)
    if (row) {
      const j = row.findIndex((c) => c.at >= at)
      const a = row[j < 0 ? row.length - 1 : j - 1]
      const b = row[j]
      const from = a?.at ?? line * bar
      const to = b?.at ?? (line + 1) * bar
      const start = a?.center ?? Math.min(inset, b.center)
      const end = b?.center ?? wide
      x = to <= from ? end : start + ((at - from) / (to - from)) * (end - start)
    }
    return { line, x, top: line * high() + over }
  }
  /** Writes it down again, for this much room. */
  function lay() {
    const width = page.parentElement.clientWidth / zoom
    page.replaceChildren()
    beats = []
    plan = on = undefined
    if (!notes.length || width < 40) return
    plan = arrange(width - 2)
    if (app.current.directed && !app.current.bar) {
      for (let attempt = 0; attempt < 4; attempt++) {
        plan.columns = columns()
        if (plan.columns) break
        plan.bar *= 0.8
      }
    }
    const { duration } = app.current,
      { bar, wide, across, count } = plan,
      bars = count ?? Math.ceil((duration - 1) / bar)
    plan.lines = Math.ceil(bars / across)
    const tall = plan.lines * high()
    page.setAttribute('viewBox', `-1 0 ${width} ${tall}`)
    page.style.height = tall * zoom + 'px'

    for (let line = 0; line < plan.lines; line++) {
      const first = line * across,
        last = Math.min(bars, first + across),
        top = line * high() + over,
        // The last bar ends where the music does.
        end =
          last === bars
            ? (last - first - 1) * wide +
              inset +
              ((duration - (last - 1) * bar) / bar) * (wide - inset)
            : (last - first) * wide
      let d = ''
      for (let s = 0; s < 6; s++) d += `M0 ${top + s * step}H${end}`
      page.append(put('path', { d, class: 'string' }))
      d = ''
      for (let n = 0; n < last - first; n++)
        if (count || !n) d += `M${n * wide} ${top}v${5 * step}`
      d += `M${end} ${top}v${5 * step}`
      page.append(put('path', { d, class: 'barline' }))
      if (last === bars)
        page.append(
          put('path', {
            d: `M${end + -3} ${top}v${5 * step}`,
            class: 'barline',
          }),
        )
      if (count && first)
        page.append(
          put('text', { x: 0, y: top - over + 11, class: 'number' }, first + 1),
        )
    }
    for (const { at, name } of names) {
      const { x, top } = place(at)
      page.append(
        put('text', { x: x - 4, y: top - over + 10, class: 'over' }, name),
      )
    }
    // Behind the numbers, so that the one that is played can be read.
    plan.cursor = put('path', { d: `M0 -6v${5 * step + 12}`, class: 'cursor' })
    page.append(plan.cursor)
    const chip = (at, y, text, props = {}) => {
      const { x, top } = place(at),
        half = radius(text),
        g = put('g', props)
      g.append(
        put('rect', {
          x: x - half,
          y: top + y - (step + 1) / 2,
          width: 2 * half,
          height: step + 1,
          rx: 3,
        }),
        put('text', { x, y: top + y + 3.8 }, text),
      )
      page.append(g)
      return g
    }
    drawRhythm()
    drawArcs()
    if (over > 17) drawPalmMutes()
    const played = new Map()
    for (const n of notes) {
      if (n.sweep) continue
      const text = label(n)
      const el = chip(n.at, (n.s - 1) * step, text)
      if (n.palmMute) {
        el.setAttribute('data-palm-mute', '')
        el.append(put('title', {}, 'Palm mute'))
      }
      if (!played.has(n.at)) played.set(n.at, [])
      played.get(n.at).push(el)
    }
    for (const n of moves)
      if (n.shake) drawShake(n)
      else chip(n.at, (n.s - 1) * step, n.text)
    beats = [...played]
      .map(([at, all]) => ({ at, all }))
      .sort((a, b) => a.at - b.at)
    if (rows)
      marks.forEach((n, i) =>
        chip(n.at, 5 * step + under() + 13 + n.row * finger, String(n.finger), {
          class: 'finger',
          'data-mark': i,
          ...(n === picked && { 'data-picked': '' }),
        }),
      )
  }
  // One bracket for each run on a line. Keep the fret numbers and
  // fingering readable even where the player picks very close together.
  function drawPalmMutes() {
    let run
    const finish = () => {
      if (!run) return
      const { first, last, top } = run
      const y = top - 11
      const x = Math.min(first, page.viewBox.baseVal.width - 12)
      page.append(put('text', { x, y, class: 'palmMute' }, 'P.M.'))
      if (last > x + 12)
        page.append(
          put('path', {
            d: `M${last} ${y + 1}v-4H${x + 11}`,
            class: 'palmLine',
          }),
        )
      run = undefined
    }
    for (const note of notes) {
      if (!note.palmMute) {
        finish()
        continue
      }
      const { x, top } = place(note.at)
      if (run && top !== run.top) finish()
      run ??= { first: x, top }
      run.last = x
    }
    finish()
  }
  // From a note to what a finger makes of it without another stroke: one that is hammered
  // on or pulled off, and a string that is bent or let go.
  function drawArcs() {
    const before = {}
    for (const n of [...notes, ...moves].sort((a, b) => a.at - b.at)) {
      if (n.sweep || n.shake) continue
      const from = before[n.s] && place(before[n.s].at),
        { x, line, top } = place(n.at),
        y = top + (n.s - 1) * step - 5.5
      if (from?.line === line && (n.how || /^[br]/.test(n.text)))
        page.append(
          put('path', {
            d: `M${from.x + 1} ${y}Q${(from.x + x) / 2} ${y - 6} ${x} ${y}`,
            class: 'arc',
          }),
        )
      before[n.s] = n
    }
  }
  function drawShake({ at, s }) {
    const { x, top } = place(at)
    page.append(
      put('path', {
        d: `M${x + 7} ${top + (s - 1) * step - 3.5}q1.5 -3 3 0t3 0t3 0t3 0`,
        class: 'shake',
      }),
    )
  }
  // A stem for every note: a short one for a half, a flag for an eighth, two for a
  // sixteenth. Where nothing sounds a rest stands between the strings.
  function drawRhythm() {
    let three = []
    for (const { at, mark, beats } of rhythm) {
      const { x, top } = place(at),
        [, rest, length, dot, triplet] = /^(r?)(.)(\.?)(t?)$/.exec(mark),
        foot = top + 5 * step + 18
      const flags = { e: 1, s: 2 }[length] ?? 0
      if (rest) {
        const g = put('g', {
          class: 'rest',
          transform: `translate(${x} ${top})`,
        })
        // The strings make room for a sign that is hard to read on them.
        if (!'wh'.includes(length))
          g.append(put('rect', { x: -5, y: 11, width: 10, height: 28 }))
        for (const d of rests[length]) g.append(put('path', { d }))
        if (dot)
          g.append(
            put('circle', {
              cx: 6.5,
              cy: 'wh'.includes(length) ? 15 : 24,
              r: 1.1,
            }),
          )
        page.append(g)
      } else if (length !== 'w') {
        let d = `M${x} ${foot}V${foot - (length === 'h' ? 5 : 11)}`
        for (let n = 0; n < flags; n++) d += `M${x} ${foot - 4 * n}l4.5 -3`
        page.append(put('path', { d, class: 'stem' }))
      }
      if (dot && !rest)
        page.append(put('circle', { cx: x + 3.5, cy: foot - 9, r: 1.1 }))
      if (!triplet) continue
      // One number for all that belong together.
      three.push({ x, beats, top })
      const all = three.reduce((sum, m) => sum + m.beats, 0) * 2
      if (Math.abs(all - Math.round(all)) > 0.01) continue
      const [first, last] = [three[0], three.at(-1)],
        half = (first.x + last.x) / 2
      if (first.top === last.top)
        page.append(
          put('path', {
            d: `M${first.x} ${foot + 2}v2.5H${half - 5}M${half + 5} ${foot + 4.5}H${last.x}v-2.5`,
            class: 'bracket',
          }),
        )
      page.append(
        put(
          'text',
          {
            x: first.top === last.top ? half : last.x,
            y: foot + 7,
            class: 'three',
          },
          3,
        ),
      )
      three = []
    }
  }
  /** Follows the music. Gives back where the line is that is played, in pixels. */
  function draw(time) {
    if (!plan) return
    const { x, line, top } = place(
      Math.max(0, Math.min(time, app.current.duration - 1)),
    )
    plan.cursor.setAttribute('transform', `translate(${x} ${top})`)
    const beat = beats.findLast((b) => b.at <= time + 1)
    if (beat !== on) {
      for (const el of on?.all ?? []) el.removeAttribute('data-on')
      for (const el of beat?.all ?? []) el.setAttribute('data-on', '')
      on = beat
    }
    const left = plan.lines - line
    return { top: line * high() * zoom, high: high() * zoom, line, left }
  }

  /**
   * Another piece, for the hands on this guitar, with the numbers of the fingers under it
   * or without. Gives back what it has found out about the piece.
   */
  function write(made, kind, fingers) {
    const { cues, duration, once, rhythm: said, muted = [] } = made
    step = made.directed ? 12 : 10
    page.toggleAttribute('data-directed', !!made.directed)
    rhythm = said ?? []
    // A diagram that nobody plays has no TAB.
    const played = duration > 0 && cues.some((c) => c.actions?.length)
    const end = once ? duration + 1 : duration
    shapes = grips(cues, kind, planFingerings)
    notes = played ? written(cues, end, shapes) : []
    // An empty draft doesn't run the TAB layout pass. Release the previous
    // score and its hit targets as soon as we leave it.
    if (!played && page.childElementCount) {
      page.replaceChildren()
      beats = []
      plan = on = undefined
    }
    over = notes.some((n) => n.palmMute) ? 32 : 17
    moves = [
      ...(played ? gestures(cues, end) : []),
      ...muted.map(({ at, string: s }) => ({ at, s, text: 'x' })),
    ]
    // A number stands under every fretted note. A barre is one finger and one number.
    marks = []
    let beat = []
    const stack = () => {
      beat.sort((a, b) => Math.min(...a.strings) - Math.min(...b.strings))
      beat.forEach((n, row) => marks.push(Object.assign(n, { row })))
      beat = []
    }
    for (const { at, s, fret, finger, grip } of notes) {
      if (!finger) continue
      if (beat[0] && beat[0].at !== at) stack()
      const barre = beat.find((n) => n.finger === finger && n.fret === fret)
      if (barre) barre.strings.push(s)
      else beat.push({ at, fret, finger, grip, strings: [s] })
    }
    stack()
    const fingered = marks.length > 0
    rows = fingers && fingered ? Math.max(...marks.map((n) => n.row + 1)) : 0
    $('fingers').hidden = !rows || !app.handed
    follow()
    return { played, fingered, shapes, notes }
  }
  // The finger that somebody is changing is still there, or it is not.
  function follow() {
    if (!picked) return
    if (!rows) return close()
    const { at, strings } = picked
    const same = marks.find(
      (n) => n.at === at && n.strings.includes(strings[0]),
    )
    if (same) show(same)
    else close()
  }

  // A finger number is there to be changed. Anywhere else is where to go.
  page.onclick = (e) => {
    const mark = e.target.closest('[data-mark]')
    if (mark && app.handed) return pick(marks[mark.dataset.mark])
    if (!plan) return
    const box = page.getBoundingClientRect(),
      x = (e.clientX - box.left) / zoom,
      line = Math.floor((e.clientY - box.top) / zoom / high())
    const near = beats
      .map(({ at }) => ({ at, ...place(at) }))
      .filter((b) => b.line === line)
      .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0]
    if (near) app.seek(near.at)
  }

  /* ------------------------------------------------------- one finger */

  const digits = [...$('digits').children],
    list = new Intl.ListFormat('en')
  function pick(note) {
    app.program.pause()
    app.program.seek(note.at)
    show(note)
    focus()
  }
  function focus() {
    const held = digits.find((b) => +b.dataset.finger === picked?.finger)
    ;(held ?? digits[0]).focus({ preventScroll: true })
  }
  function show(note) {
    picked = note
    wishes.clear()
    const { frets } = shapes.find((g) => g.index === note.grip)
    const times = shapes.filter(
      (g) => g.at < app.current.duration && String(g.frets) === String(frets),
    ).length
    $('which').textContent =
      (note.strings.length > 1 ? 'Strings ' : 'String ') +
      list.format([...note.strings].sort().map(String)) +
      ', fret ' +
      note.fret
    for (const b of digits) {
      b.setAttribute('aria-pressed', String(+b.dataset.finger === note.finger))
      b.disabled = false
    }
    $('repeats').hidden = times < 2
    $('repeats').lastElementChild.textContent =
      times === 2 ? 'Both times' : `All ${times} times`
    $('original').hidden = !app.refingered
    $('finger').hidden = false
    advise('')
    $('fingers').setAttribute('aria-expanded', 'true')
    choose()
    tryAll(note)
  }
  function close() {
    if (!picked) return
    picked = undefined
    $('finger').hidden = true
    $('fingers').setAttribute('aria-expanded', 'false')
    choose()
  }
  function choose() {
    for (const el of page.querySelectorAll('[data-mark]'))
      el.toggleAttribute('data-picked', marks[el.dataset.mark] === picked)
  }
  function advise(text) {
    $('advice').textContent = text
    $('advice').hidden = !text
  }
  // Which fingers a hand can use here. Most are known at once, and an unusual chord
  // is tried away from the page, so that the page never stands still.
  let helper,
    serial = 0
  const tries = new Map(),
    wishes = new Map()
  function ask(cues, wish) {
    return new Promise((done) => {
      const here = () => done(refinger(cues, { ...wish, plan: planFingerings }))
      if (helper === null) return here()
      try {
        helper ??= hire()
        tries.set(++serial, { done, here })
        helper.postMessage({ id: serial, cues, wish })
      } catch {
        dismiss()
      }
    })
  }
  function hire() {
    const url = new URL('./fingering-worker.js', import.meta.url)
    url.search = new URL(import.meta.url).search
    const worker = new Worker(url, { type: 'module' })
    worker.onmessage = ({ data: { id, result } }) => {
      tries.get(id)?.done(result)
      tries.delete(id)
    }
    worker.onerror = worker.onmessageerror = dismiss
    return worker
  }
  function dismiss() {
    helper?.terminate()
    helper = null
    const left = [...tries.values()]
    tries.clear()
    for (const { here } of left) here()
  }
  function wish(finger) {
    if (!wishes.has(finger))
      wishes.set(
        finger,
        ask(app.current.cues, {
          index: picked.grip,
          strings: picked.strings,
          finger,
          everywhere: $('everywhere').checked,
          duration: app.current.duration,
          instrument: app.state.kind,
          chosen: app.chosen,
        }),
      )
    return wishes.get(finger)
  }
  const impossible = 'The hand can’t hold this with a dimmed finger.'
  async function tryAll(note) {
    for (const b of digits) {
      const finger = +b.dataset.finger
      if (finger === note.finger) continue
      const possible = await wish(finger)
      if (picked !== note) return
      // A button that goes dim or away must not take the keyboard with it.
      if (!possible && b === document.activeElement) focus()
      b.disabled = !possible
      if (!possible) advise(impossible)
    }
  }
  let turn = 0
  async function give(finger) {
    const note = picked,
      mine = ++turn
    if (!note || finger === note.finger) return
    const slow = setTimeout(() => advise('Trying it…'), 200)
    const made = await wish(finger)
    clearTimeout(slow)
    if (mine !== turn || picked?.at !== note.at) return
    advise(made ? '' : impossible)
    if (made) await app.refit(made)
  }
  for (const b of digits) b.onclick = () => app.work(give(+b.dataset.finger))
  $('everywhere').onchange = () => wishes.clear()
  const beside = (by) => {
    const next = marks[marks.indexOf(picked) + by]
    if (next) pick(next)
  }
  $('earlier').onclick = () => beside(-1)
  $('later').onclick = () => beside(1)
  $('original').onclick = () => {
    focus()
    app.work(app.refit())
  }
  $('done').onclick = () => {
    close()
    $('fingers').focus({ preventScroll: true })
  }
  $('fingers').onclick = () => {
    if (picked) return close()
    const { time } = app.program.snapshot()
    pick(marks.findLast((n) => n.at <= time + 1) ?? marks[0])
  }
  $('finger').onkeydown = (e) => {
    const act = {
      Escape: () => $('done').click(),
      ArrowLeft: () => beside(-1),
      ArrowRight: () => beside(1),
    }
    const digit = digits.find((b) => b.dataset.finger === e.key)
    if (!digit && !act[e.key]) return
    e.preventDefault()
    // Escape would close the editor as well.
    e.stopPropagation()
    if (digit) digit.click()
    else act[e.key]()
  }
  return {
    write,
    draw,
    close,
    lay,
    /** The room that the rhythm takes under the strings, at 100%. */
    get under() {
      return under()
    },
    /** The names over the bars: `{ at, name }`. */
    set names(list) {
      names = list
    },
    set zoom(times) {
      zoom = times
    },
    /** How wide all of it is in one line: at least, and with room to spare. */
    get wide() {
      const { usual, most, count } = measure(),
        least = (usual * count + 2) * zoom
      return {
        least,
        most: app.current.bar ? least * loose : (most + 2) * zoom,
      }
    },
    /** How high one line is on the page. */
    get line() {
      return high() * zoom
    },
  }
}
