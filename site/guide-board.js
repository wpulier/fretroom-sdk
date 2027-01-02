import { pitch, played } from './guide-analysis.js'
import { degreeOf } from './harmony.js'

const svg = (tag, attrs, text) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  if (text !== undefined) node.textContent = text
  return node
}
const str = (action, s) => action?.contacts[6 - s]
const validShapes = new Map()
// One check per distinct grip. Drop work for a previous load or preview.
// An unavailable worker must never block the real notes or the player.
export function prepareShapes(model, ready) {
  const waiting = new Map()
  let worker
  function stop() {
    worker?.terminate()
    worker = undefined
    waiting.clear()
  }
  try {
    for (const [a, info] of model.info) {
      const { chord } = info
      if (
        !chord?.shape?.length ||
        info.scale ||
        a.rest ||
        !a.contacts.some((c) => c.silent) ||
        !a.contacts.some((c) => !c.silent)
      )
        continue
      const last = (a.instrument === 'electric' ? 22 : 20) - a.capo
      const start = Math.max(1, Math.min(info.start, last - 5))
      const count = Math.min(last, 6)
      const { instrument, capo, tuning, contacts } = a
      const key = [
        instrument,
        capo,
        tuning,
        contacts.map((c) => c.display),
        contacts.map((c) => c.finger),
        chord.root,
        chord.shape,
        start,
        count,
      ].join('/')
      if (validShapes.has(key)) {
        info.ghosts = validShapes.get(key)
        continue
      }
      if (waiting.has(key)) {
        waiting.get(key).push(info)
        continue
      }
      if (!worker) {
        const url = new URL('./guide-shapes.js', import.meta.url)
        url.search = new URL(import.meta.url).search
        worker = new Worker(url, { type: 'module' })
        worker.onerror = worker.onmessageerror = stop
        worker.onmessage = ({ data: { key, ghosts } }) => {
          const matches = waiting.get(key)
          if (!matches) return
          if (validShapes.size >= 256)
            validShapes.delete(validShapes.keys().next().value)
          validShapes.set(key, ghosts)
          for (const match of matches) match.ghosts = ghosts
          waiting.delete(key)
          if (!waiting.size) stop()
          if (ghosts.length) ready(matches)
        }
      }
      waiting.set(key, [info])
      worker.postMessage({
        key,
        grip: { instrument, capo, tuning, contacts },
        chord,
        start,
        count,
      })
    }
  } catch {
    stop()
  }
  return stop
}

export function drawBoard(host, a, next, change, info, view) {
  const { chord, scale, part } = info
  const root = (view.chord ? chord?.root : undefined) ?? scale?.root
  const last = (a.instrument === 'electric' ? 22 : 20) - a.capo
  const positions = [a, next, change].flatMap(
    (x) => x?.contacts.filter((c) => c.display).map((c) => c.display) ?? [],
  )
  const span = Math.max(...positions) - Math.min(...positions) + 1
  const count = view.full
    ? last
    : Math.min(last, Math.max(6, info.width || 0, span))
  const start = view.full
    ? 1
    : Math.max(
        1,
        Math.min(
          last - count + 1,
          Math.min(...positions),
          Math.max(info.start, Math.max(...positions) - count + 1),
        ),
      )
  const w = Math.max(32, 258 / count),
    width = 57 + count * w
  const board = svg('svg', {
    viewBox: '0 0 ' + width + ' 172',
    role: 'group',
    'aria-label': 'Fret diagram, string 1 at the top',
  })
  board.style.minWidth = width * 0.86 + 'px'
  const x = (f) => (f === 0 ? 32 : 48 + (f - start + 0.5) * w)
  const y = (s) => 16 + (s - 1) * 26
  const line = (x1, y1, x2, y2, cls) =>
    board.append(svg('line', { x1, y1, x2, y2, class: cls }))
  const text = (x, y, content, cls = '') =>
    board.append(svg('text', { x, y, class: cls }, content))
  for (let i = 0; i <= count; i++) {
    const left = 48 + i * w
    line(left, 12, left, 150, !i && start === 1 ? 'nut' : 'wire')
    if (i < count) text(x(i + start), 164, i + start)
  }
  for (let s = 1; s <= 6; s++) {
    line(48, y(s), width - 9, y(s), 'wire string-' + s)
    text(9, y(s), s)
    if (
      a.muted.includes(s) ||
      a.strikes.some((t) => t.string === s && t.type === 'dead')
    )
      text(32, y(s), '×', 'muted')
    else if (str(a, s).silent) text(32, y(s), '–')
  }
  const inside = (f) => f === 0 || (f >= start && f < start + count)
  function dot(c, kind, label, target) {
    const { string: s, display: f, midi } = c
    if (!inside(f)) return
    const group = svg('g', {
      class: kind,
      transform: 'translate(' + x(f) + ',' + y(s) + ')',
    })
    const title =
      'String ' +
      s +
      ', ' +
      (f ? 'fret ' + f : 'open') +
      ', ' +
      pitch(midi) +
      (c.finger ? ', finger ' + c.finger : '') +
      ', ' +
      kind
    group.append(svg('title', {}, title))
    group.append(
      svg('circle', {
        r: kind === 'target' ? 12 : kind.includes('ghost') ? 7.5 : 10.5,
      }),
    )
    if (c.held && !kind.includes('target'))
      group.append(svg('path', { d: 'M-4 9h8', class: 'hold' }))
    if (label) group.append(svg('text', { x: 0, y: 0 }, label))
    if (target) {
      group.setAttribute('role', 'button')
      group.setAttribute('tabindex', 0)
      group.setAttribute('aria-label', title)
      group.dataset.cell = s + '-' + f
      group.dataset.action = target.index
      group.append(svg('circle', { r: 13, class: 'hit' }))
    }
    board.append(group)
  }
  if (view.scale && scale) {
    const path = []
    for (let s = 1; s <= 6; s++)
      for (let f = start; f < start + count; f++) {
        const midi = a.tuning[6 - s] + f + a.capo
        if (scale.shape.includes(midi % 12))
          dot(
            { string: s, display: f, midi },
            'ghost' + (chord?.shape?.includes(midi % 12) ? ' tone' : ''),
            midi % 12 === scale.root ? 'R' : '',
          )
      }
    for (const event of part)
      for (const hit of played(event)) {
        const c = str(event, hit.string)
        if (inside(c.display)) path.push([x(c.display), y(c.string)].join(','))
      }
    board.append(svg('polyline', { class: 'trace', points: path.join(' ') }))
  } else if (view.chord) {
    for (const c of info.ghosts ?? [])
      dot(c, 'ghost', c.midi % 12 === root ? 'R' : pitch(c.midi))
  }
  const coming = new Map()
  if (view.next)
    for (const dest of [change, next]) {
      if (!dest || dest === a) continue
      for (const c of dest.contacts) {
        const old = str(a, c.string)
        if (
          c.silent ||
          (!dest.strikes.some((t) => t.string === c.string) &&
            (dest === next || (old.fret === c.fret && old.finger === c.finger)))
        )
          continue
        const key = c.string + '/' + c.display
        coming.set(key, [c, dest])
      }
    }
  const label = (c) =>
    view.label === 'notes'
      ? pitch(c.midi)
      : view.label === 'intervals'
        ? root === undefined
          ? '·'
          : degreeOf(c.midi - root)
        : c.display === 0
          ? 'O'
          : (c.finger ?? '·')
  for (const [c, dest] of coming.values()) {
    const same = view.placement && str(a, c.string).display === c.display
    dot(c, 'target', same ? '' : label(c), same ? undefined : dest)
  }
  if (view.placement)
    for (const c of a.contacts) {
      if (c.fret === null || a.muted.includes(c.string)) continue
      const hit = a.strikes.find((t) => t.string === c.string)
      const kind =
        hit?.type === 'dead' ? 'dead' : hit && !hit.missed ? 'attack' : 'quiet'
      const target = hit
        ? a
        : (coming.get(c.string + '/' + c.display)?.[1] ??
          part.find(
            (e) =>
              str(e, c.string).display === c.display &&
              e.strikes.some((t) => t.string === c.string),
          ))
      dot(c, kind, kind === 'dead' ? '×' : label(c), target ?? a)
    }
  const focus = document.activeElement?.dataset.cell
  host.replaceChildren(board)
  if (focus)
    board
      .querySelector('[data-cell="' + focus + '"]')
      ?.focus({ preventScroll: true })
}
