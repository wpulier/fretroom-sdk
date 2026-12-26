// The TAB under the guitar, and the choice of a finger for each of its notes.
import { planFingerings } from './sdk/guitar.js?v=119e95d1fa68'
import { gestures, grips, refinger, written } from './fingering.js?v=119e95d1fa68'

const $ = (id) => document.getElementById(id)
const line1 = 19, // The first string, the first finger number and the steps between.
  finger1 = 123,
  steps = { string: 16, finger: 18 },
  pace = 0.17 // Pixels to a millisecond.
const lineOf = (s) => line1 + (s - 1) * steps.string
const rowOf = (row) => finger1 + row * steps.finger

/**
 * `app` lends what is on: `current`, `program`, `chosen` with the fingers that somebody
 * has asked for, and `refit(made)` to play the piece with other ones.
 */
export function createTab(app) {
  const canvas = $('tab'),
    pen = canvas.getContext('2d')
  let notes = [],
    moves = [],
    marks = [],
    shapes = [],
    picked,
    drawn = 0,
    rows = 1

  /* ------------------------------------------------------- the picture */

  // Where the beat stands that is heard now.
  const now = () => Math.min(240, canvas.clientWidth * 0.28)
  function draw(time = drawn) {
    drawn = time
    if (canvas.parentElement.hidden) return
    const ratio = devicePixelRatio || 1,
      w = canvas.clientWidth,
      h = rowOf(rows) + 1,
      beat = now()
    if (canvas.width !== Math.round(w * ratio))
      canvas.width = Math.round(w * ratio)
    if (canvas.height !== Math.round(h * ratio))
      canvas.height = Math.round(h * ratio)
    pen.setTransform(ratio, 0, 0, ratio, 0, 0)
    pen.clearRect(0, 0, w, h)
    pen.fillStyle = '#d4d6da'
    for (let s = 1; s <= 6; s++) pen.fillRect(0, lineOf(s) - 0.5, w, 1)
    pen.fillStyle = '#17181a'
    pen.fillRect(beat - 0.75, 8, 1.5, 102)
    pen.font = '600 13px ui-monospace, Menlo, monospace'
    pen.textAlign = 'center'
    pen.textBaseline = 'middle'
    const span = app.current?.duration ?? 1
    // A piece that plays once has nothing before its start.
    const laps = app.current?.once ? [0] : [-1, 0, 1]
    const shown = (list, paint) => {
      for (const lap of laps)
        for (const n of list) {
          const x = beat + (n.at + lap * span - time) * pace
          if (x > -20 && x < w + 20) paint(n, x, lap)
        }
    }
    shown(notes, (n, x) => {
      const heard = x <= beat + 1
      const fresh = heard && beat - x < 34
      if (n.sweep) {
        const lines = n.strings.map(lineOf)
        const top = Math.min(...lines)
        pen.fillStyle = '#b9bcc2'
        pen.fillRect(x + 11, top, 1, Math.max(...lines) - top)
        return
      }
      const ink = fresh ? '#fff' : heard ? '#a5a8ae' : '#17181a'
      const text = (n.how ?? '') + n.fret
      chip(text, x, lineOf(n.s), fresh ? '#17181a' : '#fff', ink)
    })
    shown(moves, (n, x) =>
      chip(
        n.text,
        x,
        lineOf(n.s),
        '#fff',
        x <= beat + 1 ? '#a5a8ae' : '#17181a',
      ),
    )
    pen.font = '600 12px DM, system-ui, sans-serif'
    shown(marks, (n, x, lap) => {
      const mine = n === picked && !lap
      const ink = mine ? '#fff' : x <= beat + 1 ? '#8b8e95' : '#17181a'
      chip(String(n.finger), x, rowOf(n.row), mine ? '#3066c2' : '#eceef1', ink)
    })
  }
  function chip(text, x, y, paper, ink) {
    const half = 5 + 4 * text.length
    pen.fillStyle = paper
    pen.beginPath()
    pen.roundRect(x - half, y - 8, 2 * half, 16, 5)
    pen.fill()
    pen.fillStyle = ink
    pen.fillText(text, x, y + 0.5)
  }

  /** Writes down another piece, for the hands on this guitar. */
  function write({ cues, duration, once }, kind) {
    // A diagram that nobody plays has no TAB.
    const played = duration > 0 && cues.some((c) => c.actions?.length)
    canvas.parentElement.hidden = !played
    const end = once ? duration + 1 : duration
    shapes = played ? grips(cues, kind, planFingerings) : []
    notes = played ? written(cues, end, shapes) : []
    moves = played ? gestures(cues, end) : []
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
    rows = Math.max(1, ...marks.map((n) => n.row + 1))
    canvas.parentElement.style.setProperty('--rows', rows)
    $('fingers').hidden = !marks.length || !app.handed
    if (!picked) return
    const { at, strings } = picked
    const same = marks.find(
      (n) => n.at === at && n.strings.includes(strings[0]),
    )
    if (same) show(same)
    else close()
  }

  // The number or the note under a pointer.
  function under({ offsetX: x, offsetY: y }) {
    const span = app.current?.duration ?? 1
    let best,
      least = 20
    for (const lap of [-1, 0, 1])
      for (const n of marks) {
        const aside = Math.abs(now() + (n.at + lap * span - drawn) * pace - x)
        const off = Math.min(
          Math.abs(rowOf(n.row) - y),
          ...n.strings.map((s) => Math.abs(lineOf(s) - y)),
        )
        if (off > 10 || aside + off >= least) continue
        least = aside + off
        best = n
      }
    return best
  }
  let aim
  canvas.onpointerdown = (e) => (aim = under(e))
  canvas.onclick = () => aim && pick(aim)
  canvas.onpointermove = (e) =>
    (canvas.style.cursor = under(e) ? 'pointer' : 'default')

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
    draw(app.program.snapshot().time)
    tryAll(note)
  }
  function close() {
    if (!picked) return
    picked = undefined
    $('finger').hidden = true
    $('fingers').setAttribute('aria-expanded', 'false')
    draw()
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
  return { write, draw, close }
}
