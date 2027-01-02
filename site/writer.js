// TAB that somebody writes on the strings. They click where a note goes and type its fret,
// and where it stands is when it is played.
import {
  countAt,
  linked,
  noteAt,
  noteBefore,
  perBeat,
  put,
  quarter,
  readTab,
  slots,
  spell,
  writeTab,
} from './grid.js'

const $ = (id) => document.getElementById(id)
const step = 12, // From string to string, in pixels at 100%.
  over = 12,
  inset = 15, // From a bar line to the first note.
  high = over + 5 * step + 22,
  cell = 17
const draw = (tag, attributes, text) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [name, value] of Object.entries(attributes))
    el.setAttribute(name, value)
  if (text !== undefined) el.textContent = text
  return el
}
const between = (low, n, most) => Math.max(low, Math.min(n, most))
const named = ({ tab = '', rhythm }) => tab + '\n' + (rhythm ?? '')
const finger = matchMedia('(pointer: coarse)')
// A keyboard on the glass only says that something is gone when there was something.
const blank = '\u00a0'

/**
 * `app` lends what is on: `state` and `current`, `seek(ms)`, `play()`, `done()` when
 * somebody has had enough, and `wrote(fields)`, which takes the TAB and its rhythm.
 */
export function createWriter(app) {
  const page = $('written'),
    field = $('cell')
  let open = false,
    place,
    tab,
    // The cursor, and what has been typed since it is there. `aim` is set while that is
    // the fret which a slide or a bend goes to.
    here = { at: 0, string: 1 },
    typed = '',
    aim = false,
    per = 2,
    past = [],
    later = [],
    // The TAB as the page got it last, and as it was before.
    sent,
    before,
    fault,
    zoom = 1,
    plan

  const most = () => (app.state.kind === 'electric' ? 22 : 20)
  const note = () => noteAt(tab, here.at)?.on[here.string]
  const leads = () => noteBefore(tab, here.at)?.on[here.string]

  /* ------------------------------------------------------------ the picture */

  function lay() {
    if (!open) return
    // A finger needs more room than a mouse.
    const large = finger.matches ? 2.1 : 1.6,
      scale = large * zoom,
      width = page.clientWidth / scale
    if (width < 40) return
    const count = tab.bars + 1,
      free = [],
      { bar } = tab
    const bars = (n) => (free[n] ??= slots(tab, n, quarter / per))
    let least = quarter / per
    for (let n = 0; n < count; n++)
      bars(n).forEach((at, i, all) => {
        if (i) least = Math.min(least, at - all[i - 1])
      })
    const usual = inset + (bar / least) * cell,
      across = [4, 2, 1].find((n) => n * usual <= width) ?? 1,
      wide = Math.min(width / across, usual * 1.9),
      // The last line goes on until its end, and there is always a bar to go on in.
      shown = Math.ceil(count / across) * across
    for (let n = 0; n < shown; n++) bars(n)
    plan = { scale, across, wide, free, lines: shown / across }
    page.replaceChildren()
    page.setAttribute('viewBox', `-1 0 ${width} ${plan.lines * high}`)
    page.style.height = plan.lines * high * scale + 'px'

    const cursor = spot(here.at)
    page.append(
      draw('rect', {
        ...{ x: cursor.x - 8, y: cursor.top - 7, width: 16 },
        ...{ height: 5 * step + 14, rx: 3, class: 'column' },
      }),
    )
    for (let n = 0; n < shown; n++) {
      const x = (n % across) * wide,
        top = Math.floor(n / across) * high + over,
        g = draw('g', n < tab.bars ? {} : { class: 'later' })
      for (let s = 1; s <= 6; s++)
        g.append(
          draw('path', {
            d: `M${x} ${top + (s - 1) * step}h${wide}`,
            ...{ class: 'string', 'data-string': s },
          }),
        )
      g.append(
        draw('path', {
          d: `M${x} ${top}v${5 * step}M${x + wide} ${top}v${5 * step}`,
          class: 'barline',
        }),
      )
      for (const at of free[n]) {
        const said = countAt(at % bar, tab.meter)
        g.append(
          draw(
            'text',
            {
              ...{ x: spot(at).x, y: top + 5 * step + 16 },
              class: /\d/.test(said) ? 'count beat' : 'count',
              'data-count': at,
            },
            said,
          ),
        )
      }
      page.append(g)
    }
    plan.line = draw('path', { d: `M0 -6v${5 * step + 12}`, class: 'cursor' })
    plan.line.style.display = 'none'
    page.append(plan.line)
    plan.under = draw('rect', { ...box('  '), rx: 3, class: 'under' })
    plan.under.style.display = 'none'
    page.append(plan.under)
    tab.notes.forEach(({ at, on }, i) => {
      for (const [s, what] of Object.entries(on)) {
        const text = linked(tab.notes[i - 1]?.on[s], what) + spell(what),
          { x, top } = spot(at),
          y = top + (s - 1) * step
        const g = draw('g', {
          transform: `translate(${x} ${y})`,
          'data-note': '',
          ...(fault?.at === at && { 'data-wrong': '' }),
        })
        g.append(
          draw('rect', { ...box(text), rx: 3 }),
          draw('text', { y: 3.8 }, text),
        )
        page.append(g)
      }
    })
    const now = note(),
      size = box(now ? linked(leads(), now) + spell(now) : '  ', 2),
      y = cursor.top + (here.string - 1) * step
    page.append(
      draw('rect', {
        ...{ ...size, x: cursor.x + size.x, y: y + size.y },
        ...{ rx: 3, class: 'cell' },
      }),
    )
    // The field is where the cursor is, for a keyboard on the glass and for who listens.
    Object.assign(field.style, {
      left: (cursor.x + size.x) * scale + 'px',
      top: (y + size.y) * scale + 'px',
      width: size.width * scale + 'px',
      height: size.height * scale + 'px',
    })
    tell()
  }
  function box(text, more = 0) {
    const half = 1.8 + 3.4 * text.length + more / 2
    const tall = 10 + more
    return { x: -half, y: -tall / 2, width: 2 * half, height: tall }
  }
  function spot(at) {
    const { bar } = tab,
      n = Math.floor(at / bar),
      line = Math.floor(n / plan.across)
    return {
      ...{ n, line, top: line * high + over },
      x:
        (n % plan.across) * plan.wide +
        inset +
        ((at - n * bar) / bar) * (plan.wide - inset),
    }
  }
  /** What somebody can do here, and what is wrong. */
  function tell() {
    const now = note(),
      bar = Math.floor(here.at / tab.bar)
    field.ariaLabel =
      `String ${here.string}, bar ${bar + 1}, ` +
      `beat ${Math.floor((here.at % tab.bar) / quarter) + 1}` +
      (now ? `, fret ${now.fret}` : ', empty')
    for (const b of $('perBeat').children)
      b.ariaPressed = String(+b.dataset.per === per)
    const hint = aim
      ? now.move === 'bend'
        ? 'Type the fret that it should sound like.'
        : 'Type the fret that it slides to.'
      : now
        ? ''
        : tab.notes.length
          ? 'Type a fret number. The arrow keys move on.'
          : `${finger.matches ? 'Tap' : 'Click'} a string and type a fret number, or paste TAB.`
    $('tabNote').textContent = fault?.message ?? hint
    $('tabNote').toggleAttribute('data-wrong', !!fault)
    $('touches').hidden = !now
    if (!now) return
    const from = leads(),
      way = linked(from, { ...now, link: true }),
      dead = now.fret === 'x',
      open = !now.fret
    const can = {
      link: !!way,
      slide: !dead && !open,
      bend: !dead && !open,
      shake: !dead,
    }
    const is = {
      link: !!way && !!now.link,
      slide: now.move === 'slide',
      bend: now.move === 'bend',
      shake: !!now.shake,
      dead,
    }
    for (const b of $('touches').children) {
      const { touch } = b.dataset
      b.disabled = can[touch] === false
      if (touch in is) b.ariaPressed = String(is[touch])
    }
    $('touches').querySelector('[data-touch=link]').textContent =
      way === 'p' ? 'Pull-off' : 'Hammer-on'
  }

  /* ------------------------------------------------------------- the notes */

  function change(next) {
    past.push(tab)
    later = []
    turn(next)
  }
  function turn(next) {
    tab = next
    fault = undefined
    const fields = writeTab(tab),
      now = named(fields)
    lay()
    if (now === sent) return
    before ??= sent
    sent = now
    app.wrote({ tab: fields.tab, rhythm: fields.rhythm })
  }
  const set = (what) => change(put(tab, here.at, here.string, what))
  function undo(from, to) {
    if (!from.length) return
    to.push(tab)
    typed = ''
    aim = false
    turn(from.pop())
  }
  function type(c) {
    const now = note()
    if (/\d/.test(c)) {
      typed = +(typed + c) > most() ? c : typed + c
      const n = +typed
      if (!aim) return set({ fret: n, ...(now?.link && { link: true }) })
      const fits =
        now.move === 'bend'
          ? n > now.fret && n <= now.fret + 2
          : n > 0 && n !== now.fret
      if (fits) set({ ...now, to: n })
      return
    }
    const id = {
      ...{ h: 'link', p: 'link', '/': 'slide', '\\': 'slide', s: 'slide' },
      ...{ b: 'bend', '~': 'shake', v: 'shake', x: 'dead', r: 'back' },
    }[c.toLowerCase()]
    if (id === 'dead' && !now) return set({ fret: 'x' })
    if (id && now) touch(id)
  }
  function touch(id) {
    const now = note()
    if (!now) return
    const { move, to, back, was, ...plain } = now
    typed = ''
    if (id === 'gone') return remove()
    if (id === 'back') return move === 'bend' && set({ ...now, back: now.fret })
    if (id === 'dead')
      return now.fret === 'x'
        ? set({ fret: was ?? 0 })
        : ((aim = false), set({ fret: 'x', was: now.fret }))
    if (now.fret === 'x') return
    if (id === 'slide' || id === 'bend') {
      if (!now.fret) return
      aim = move !== id
      const up = now.fret + 2
      return set(
        aim
          ? {
              ...{ ...plain, move: id },
              to: id === 'slide' && up > most() ? now.fret - 2 : up,
            }
          : plain,
      )
    }
    if (id === 'link' && !linked(leads(), { ...now, link: true })) return
    set({ ...now, [id]: !now[id] || undefined })
  }
  function remove() {
    if (!note()) return move(-1)
    typed = ''
    aim = false
    set()
  }

  /* ------------------------------------------------------------ the cursor */

  function go(at, string = here.string) {
    here = { at, string }
    typed = ''
    aim = false
    lay()
    heard()
    app.reveal(field)
  }
  // The hands are where the cursor is.
  function heard() {
    const { duration, tempo } = app.current,
      ms = (here.at / quarter) * (60000 / tempo)
    if (ms < duration && !app.playing()) app.seek(ms)
  }
  function move(by) {
    const n = Math.floor(here.at / tab.bar),
      near = [n - 1, n, n + 1].flatMap((i) => plan?.free[i] ?? [])
    const at =
      by > 0 ? near.find((x) => x > here.at) : near.findLast((x) => x < here.at)
    if (at !== undefined) go(at)
  }
  // The nearest place on the nearest string.
  function under(e) {
    const { left, top } = page.getBoundingClientRect(),
      { scale, across, wide, free, lines } = plan
    const x = (e.clientX - left) / scale - 1,
      y = (e.clientY - top) / scale,
      line = between(0, Math.floor(y / high), lines - 1),
      n = line * across + between(0, Math.floor(x / wide), across - 1)
    const off = (at) => Math.abs(spot(at).x - x)
    return [
      free[n].reduce((a, b) => (off(b) < off(a) ? b : a)),
      between(1, Math.round((y - line * high - over) / step) + 1, 6),
    ]
  }
  page.onpointermove = (e) => {
    if (e.pointerType === 'touch' || !plan) return
    const [at, string] = under(e),
      { x, top } = spot(at)
    plan.under.style.display = ''
    plan.under.setAttribute(
      'transform',
      `translate(${x} ${top + (string - 1) * step})`,
    )
  }
  page.onpointerleave = () => plan && (plan.under.style.display = 'none')
  // The field keeps the keyboard, whatever is clicked beside it.
  const stay = (e) => e.preventDefault()
  page.onmousedown = $('touches').onmousedown = $('perBeat').onmousedown = stay
  page.onclick = (e) => {
    if (!plan) return
    go(...under(e))
    focus()
  }
  function focus() {
    field.focus({ preventScroll: true })
    // On a phone the strings are further down the page.
    const { top, bottom } = field.getBoundingClientRect()
    if (top < 60 || bottom > innerHeight - 60)
      page.scrollIntoView({ block: 'center' })
  }

  const keys = {
    ArrowLeft: () => move(-1),
    ArrowRight: () => move(1),
    Enter: () => move(1),
    ArrowUp: () => go(here.at, Math.max(1, here.string - 1)),
    ArrowDown: () => go(here.at, Math.min(6, here.string + 1)),
    Home: () => go(0),
    End: () => go(tab.notes.at(-1)?.at ?? 0),
    Backspace: remove,
    Delete: remove,
    Escape: () => app.done(),
    ' ': () => app.play(),
  }
  field.onkeydown = (e) => {
    const act =
      e.metaKey || e.ctrlKey
        ? e.key.toLowerCase() === 'z' &&
          (() => (e.shiftKey ? undo(later, past) : undo(past, later)))
        : !e.altKey && keys[e.key]
    if (!act) return
    e.preventDefault()
    e.stopPropagation()
    act()
  }
  field.oninput = () => {
    const { value } = field
    field.value = blank
    if (!value.includes(blank) && value.length < 2) return remove()
    for (const c of value.replace(blank, '').trim()) type(c)
  }
  field.onpaste = (e) => {
    e.preventDefault()
    const text = e.clipboardData.getData('text/plain')
    if (/^\s*\d+\s*$/.test(text)) return [...text.trim()].forEach(type)
    const { meter } = tab
    let next
    try {
      next = readTab({ tab: text, meter, each: app.state.fields.each })
    } catch {}
    if (!next?.notes.length) {
      fault = {
        message: 'This is not TAB. It has six lines, one for each string.',
      }
      return tell()
    }
    here = { at: 0, string: 1 }
    typed = ''
    aim = false
    change(next)
  }
  for (const b of $('touches').children)
    b.onclick = () => {
      touch(b.dataset.touch)
      focus()
    }
  for (const b of $('perBeat').children)
    b.onclick = () => {
      per = +b.dataset.per
      // The cursor is somewhere that is still there.
      const n = Math.floor(here.at / tab.bar)
      const at = slots(tab, n, quarter / per).findLast((x) => x <= here.at)
      go(at ?? n * tab.bar)
      focus()
    }
  field.value = blank

  return {
    lay,
    focus,
    heard,
    /** How high one line of it is, in pixels. */
    get line() {
      return high * (plan?.scale ?? 1)
    },
    get open() {
      return open
    },
    set zoom(times) {
      zoom = times
    },
    /** Takes the TAB of a piece, or goes on with it when it is the one that is there. */
    show(fields, slot) {
      const now = named(fields),
        mine = tab && place === slot && (now === sent || now === before)
      open = true
      $('writer').hidden = false
      if (mine) {
        if (tab.practice && !fields.rhythm) {
          const next = readTab(fields)
          if (next.practice !== tab.practice && next.notes.length) {
            here.at = Math.round(here.at * next.practice / tab.practice)
            tab = next
            lay()
          }
        }
        return
      }
      ;[place, sent, before] = [slot, now, undefined]
      tab = readTab(fields)
      per = perBeat(tab)
      past = []
      later = []
      typed = ''
      aim = false
      fault = undefined
      const [first] = tab.notes
      here = first
        ? { at: first.at, string: +Object.keys(first.on)[0] }
        : { at: 0, string: 1 }
      lay()
    },
    hide() {
      open = false
      $('writer').hidden = true
    },
    /** Which note cannot be played, and why. Without that it is on, as it stands there. */
    say(wrong) {
      if (!wrong) {
        if (!tab || named(app.state.fields) !== sent) return
        before = fault = undefined
      } else fault = { ...wrong, at: tab.notes[wrong.event]?.at }
      if (open) lay()
    },
    /** What stands there is not what the page plays. */
    get wrong() {
      return !!fault && before !== undefined
    },
    /** Follows the music, and says which line it is in. */
    draw(time) {
      if (!plan) return
      const at = (time / (60000 / app.current.tempo)) * quarter,
        { x, top, line } = spot(at)
      const aside = Math.abs(at - here.at) > 2
      plan.line.style.display = aside ? '' : 'none'
      plan.line.setAttribute('transform', `translate(${x} ${top})`)
      return {
        ...{ line, left: plan.lines - line },
        ...{ top: line * high * plan.scale, high: high * plan.scale },
      }
    },
  }
}
