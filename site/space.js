// The sidebar can browse My Pieces or Examples independently from playback.
import { catalog, own, rowOf, titleOf } from './pieces.js'
import { content, fromFile, named, toFile, variation } from './lesson-file.js'
import { catchUp, openKeep } from './keep.js'
import { invitation } from './ask.js'
import { installLibrary, copyText } from './library.js'

const $ = (id) => document.getElementById(id)
const make = (tag, props = {}, ...inside) => {
  const { data, ...rest } = props
  const el = Object.assign(document.createElement(tag), rest)
  if (tag === 'button') el.type = 'button'
  Object.assign(el.dataset, data)
  el.append(...inside.filter((x) => x !== undefined && x !== false))
  return el
}
const icon = (d) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', d)
  svg.append(path)
  return svg
}
const cross = 'M6 6l12 12M6 18L18 6',
  plus = 'M12 5v14M5 12h14',
  chevron = 'M9 6l6 6-6 6',
  pencil = 'M4 20l1-4L16.5 4.5l3 3L8 19z'
// On a small screen the list folds away again once something is chosen.
const phone = matchMedia('(max-width: 700px)')
const short = () => Math.random().toString(36).slice(2, 8)
// The list counts the steps. An agent may have counted them in their names as well.
export const nameOf = (item) =>
  String(item.title ?? '').replace(/^\d+[.)]\s+/, '') || titleOf(item)

/* --------------------------------------------------------------- the files */

// The items of a file as far as they are any, each with an id. `versions` are earlier ones.
const itemsOf = (l, versions) =>
  named(
    (l.items ?? []).filter((x) => x && typeof x === 'object'),
    versions,
  )
const lessonName = (l) => String(l.name || 'Untitled set')
const how = { content, title: (item) => nameOf(fromFile(item)) }
/**
 * `app` lends `play(piece, slot)`, which puts a piece on the stage, `way()`, the way of
 * playing that is on, and `toLesson()`, the piece as somebody has set it by now. `keep()`
 * hands that piece to the `keep` below, and `busy()` says that it is still changing.
 */
export async function createSpace(app) {
  const keep = await openKeep()
  let lessons = [],
    open = 'examples',
    view = 'library',
    // Which category of the examples is unfolded.
    unfolded = phone.matches ? undefined : 'songs',
    // What is asked about another step: `choose`, `examples` or `agent`.
    adding,
    // The last selection in each file.
    on = {},
    // What somebody has made of each example. It is there when they come back.
    made = new Map(),
    example,
    // The rows that somebody else has added since this lesson was last looked at.
    news = new Set(),
    // What the page has said about pieces that it could not play, as they were then.
    troubles = new Map()
  const written = (x) => JSON.stringify(toFile(x))
  const lesson = (id = open) => lessons.find((l) => l.id === id)
  // Early Google sign-ins copied an individual piece into a UUID-named
  // document. Keep its bookmark, history and settings at their original IDs.
  const standalone = (l) =>
    l?.id === 'music' ||
    (keep.cloud && /^local-[a-z0-9]{8}-music$/.test(l?.id)) ||
    (keep.place.cloud?.settings &&
      /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(
        l?.id,
      ) &&
      l.items.length > 0 &&
      l.name === l.items[0].title &&
      l.items.slice(1).every((x) => x.rest?.variationOf === l.items[0].id))
  const viewFor = (l) => (standalone(l) ? 'library' : 'inside')
  const item = () => lesson()?.items.find((x) => x.id === on[open])
  // Where a piece is. Pieces of two lessons may have the same id: an agent writes none, and
  // whoever copies a lesson copies them.
  const placeOf = (l, x) => `${l.id}/${x.id}`
  // The lessons that somebody has opened in this browser.
  const store = 'fretroom.opened'
  let opened = []
  try {
    opened = keep.cloud
      ? keep.prefs.get('opened', [])
      : (JSON.parse(localStorage.getItem(store)) ?? [])
  } catch {}
  function seen(id) {
    if (opened.includes(id)) return
    opened.push(id)
    try {
      if (keep.cloud) keep.prefs.set('opened', opened)
      else localStorage.setItem(store, JSON.stringify(opened))
    } catch {}
  }
  const pieceAt = (place) => {
    const l = lessons.find((l) => place.startsWith(l.id + '/')),
      x = l?.items.find((x) => placeOf(l, x) === place)
    return x && { l, x }
  }
  const trouble = (l, x) => {
    const said = troubles.get(placeOf(l, x))
    return said?.of === written(x) ? said.message : ''
  }

  /* ------------------------------------------------------------- keeping */

  // A lesson that is to be written down, and one that is on its way.
  const waiting = new Map(),
    sending = new Map()
  let sent = 0,
    stopped = false,
    // What is wrong with keeping is said once.
    failed
  function save(l, soon = 350) {
    // Nothing goes over a file that could not be read.
    if (l.broken) return toast(unread)
    clearTimeout(waiting.get(l.id))
    waiting.set(
      l.id,
      setTimeout(() => write(l), soon),
    )
  }
  // One after the other, or a page would meet its own changes.
  function queue(id, job, now) {
    sent++
    const before = !now && sending.get(id),
      going = before ? before.then(job) : job()
    sending.set(id, going)
    going.then(() => sending.get(id) === going && sending.delete(id))
  }
  function write(l, leaving) {
    clearTimeout(waiting.get(l.id))
    waiting.delete(l.id)
    queue(l.id, () => send(l, leaving), leaving && !keep.files)
  }
  /** Whoever leaves takes nothing with them that is not written down. */
  function leave() {
    // A browser keeps it at once, also what still waits for its turn.
    const all = [...waiting.keys(), ...(keep.files ? [] : sending.keys())]
    for (const id of new Set(all)) if (lesson(id)) write(lesson(id), true)
  }
  addEventListener('beforeunload', (e) => stopped && e.preventDefault())
  async function send(l, leaving) {
    if (!lessons.includes(l)) return
    try {
      const made = { ...l, items: l.items.map(toFile) }
      const kept = await keep.put(made, leaving)
      if (kept.conflict) await meet(l)
      else Object.assign(l, kept)
      failed = undefined
      if (stopped) $('toast').hidden = true
      stopped = false
    } catch (e) {
      if (e.stopped) {
        // It goes on trying, and says so for as long as that takes.
        if (!stopped || $('toast').hidden)
          toast(e.message, undefined, undefined, true)
        stopped = true
        if (!waiting.has(l.id)) save(l, 1500)
      } else if (failed !== e.message) toast((failed = e.message))
    }
  }
  // Somebody else has written this lesson since the page last saw it.
  async function meet(l) {
    // Whoever is in the middle of something finishes that first.
    if (app.busy()) return save(l)
    const theirs = (await keep.list()).find((x) => x.id === l.id)
    if (!theirs) return save(l, 0)
    // Once the file can be read, `look` takes it in, with what is here by then.
    const versions = await past([theirs])
    if (app.busy()) return save(l)
    settle()
    apply([theirs], versions)
    if (l.broken) toast(unread)
  }

  // Takes in what somebody else has written, and gives back what became of what.
  function take(l, theirs, versions) {
    const mine = new Map(l.items.map((x) => [toFile(x), x])),
      own = [...mine.keys()],
      known = []
    for (const v of versions.length ? versions : [{ by: 'other', ...theirs }]) {
      // A piece without an id in the version that this page has seen has got one here.
      const before = v.rev === l.rev ? [...known, { items: own }] : known
      known.push({ ...v, name: lessonName(v), items: itemsOf(v, before) })
    }
    const { rev, name, items } = known.at(-1),
      made = catchUp(known, {
        ...{ ...how, rev: l.rev },
        // What an agent has written to repair a piece may be what was there before.
        bad: (item) => mine.has(item) && !!trouble(l, mine.get(item)),
        ...((l.rev || own.length) && { mine: { name: l.name, items: own } }),
      })
    const { items: _, broken, ...rest } = theirs
    delete l.broken
    Object.assign(l, rest, { name: made.name, rev })
    l.items = made.items.map((x) => mine.get(x) ?? fromFile(x))
    const all = (name, items) =>
      JSON.stringify([name, items.map((x) => [x.id, content(x)])])
    // Later nobody knows any more that a piece could not be played. So a repair is written
    // down as what this page has as well, or it would look like an old copy.
    const repaired = made.changes.some((c) => c.repaired)
    if (repaired || all(made.name, made.items) !== all(name, items)) save(l, 0)
    return made.changes.map((c) => ({ ...c, l }))
  }
  function adopt(theirs, versions) {
    const { id, rev, created, broken, file } = theirs
    let l = lesson(id)
    if (!l) {
      l = { id, name: lessonName(theirs), created, items: [] }
      lessons.push(l)
      lessons.sort((a, b) => (a.created ?? 0) - (b.created ?? 0))
    }
    if (versions) return take(l, theirs, versions)
    // An agent may be in the middle of writing. Until then the last lesson stays.
    if (broken) Object.assign(l, { file, broken: { why: broken, rev } })
    return []
  }
  // `now` are lessons as their files have them, with the versions of those that changed.
  function apply(now, versions) {
    const was = item(),
      at = lesson()?.items.indexOf(was)
    const before = was && content(toFile(was)),
      changes = []
    for (const theirs of now) {
      const { id } = theirs,
        known = lesson(id)
      for (const c of adopt(theirs, versions.get(id))) {
        changes.push({ ...c, staged: c.id === was?.id })
        if (c.kind === 'both') news.add(placeOf(theirs, c.theirs))
        else if (['added', 'changed'].includes(c.kind))
          news.add(placeOf(theirs, c))
      }
      if (!known) for (const x of lesson(id).items) news.add(placeOf(theirs, x))
    }
    say(changes)
    if (open === 'examples') return side()
    const l = lesson()
    if (!l) {
      show('examples')
      return browse('library')
    }
    side()
    const next = item()
    // The first thing in an empty lesson goes straight on the stage.
    if (!next) stage(l.items[was ? Math.min(at, l.items.length - 1) : 0]?.id)
    else if (content(toFile(next)) !== before) stage(next.id)
    else if (news.delete(placeOf(l, next))) side()
  }
  // One message for everything that an agent has changed.
  function say(changes) {
    const of = (...kinds) => changes.filter((c) => kinds.includes(c.kind))
    const which = (list) =>
      list.length === 1 ? `“${list[0].title}”` : `${list.length} pieces`
    // Puts another version of these pieces in their places.
    const swap = (list, version) => () => {
      for (const c of list) {
        const { l, id, at } = c,
          i = l.items.findIndex((x) => x.id === id),
          next = version(c) && [{ ...fromFile(version(c)), id }]
        l.items.splice(i < 0 ? at : i, i < 0 ? 0 : 1, ...(next ?? []))
        save(l, 0)
      }
      const here = list.filter((c) => c.l.id === open)
      if (here.length) side()
      // The guitar stays with what is on, or goes back to it.
      const back = here.find((c) => c.staged || c.id === on[open])
      if (back) stage(back.id)
    }
    const agent = of('changed', 'removed').filter((c) => c.by === 'other'),
      both = of('both'),
      kept = of('kept')
    if (agent.length)
      toast(
        `Your agent ${agent.length > 1 ? 'changed' : agent[0].kind} ${which(agent)}.`,
        'Undo',
        swap(agent, (c) => c.before),
      )
    else if (both.length)
      toast(`You both changed ${which(both)}. Both are here.`)
    else if (kept.length)
      toast(
        `Kept your ${which(kept)}.`,
        'Use your agent’s',
        swap(kept, (c) => c.theirs),
      )
  }
  // What somebody has changed by now is theirs, and on its way first.
  const settle = () => open !== 'examples' && app.keep()
  const busy = () => publishing || waiting.size || sending.size || app.busy()
  // What an agent has written since the last look.
  async function look() {
    // Nobody loses the name that they are typing.
    if (document.querySelector('.rename')) return
    settle()
    if (busy()) return
    const since = sent,
      seen = (l) => (lesson(l.id)?.broken ?? lesson(l.id))?.rev === l.rev
    let now, versions
    try {
      now = await keep.list()
      versions = await past(now.filter((l) => !seen(l)))
    } catch {
      return
    }
    settle()
    if (busy() || since !== sent) return
    const gone = lessons.filter(
      (l) => (l.broken || l.rev) && !now.some((x) => x.id === l.id),
    )
    if (!gone.length && now.every(seen)) return
    lessons = lessons.filter((l) => !gone.includes(l))
    apply(now, versions)
    api.refreshLibrary?.()
    if (gone.length) deleted(gone[0], lessons.length)
  }
  let publishing = false
  setInterval(() => {
    if (!publishing && !keep.cloud) look()
  }, 1500)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !publishing) look()
  })
  // The versions of every lesson that can be read.
  const past = async (list) =>
    new Map(
      await Promise.all(
        list
          .filter((l) => !l.broken)
          .map(async ({ id }) => [id, await keep.earlier(id)]),
      ),
    )

  /* ----------------------------------------------------------- the message */

  let fading
  const unread = 'Not saved: the file of this set cannot be read.'
  function toast(text, action, act, stays) {
    const [words, button] = $('toast').children
    words.textContent = text
    button.hidden = !action
    button.textContent = action ?? ''
    button.onclick = () => {
      $('toast').hidden = true
      act()
    }
    $('toast').hidden = false
    clearTimeout(fading)
    if (stays) return
    fading = setTimeout(() => ($('toast').hidden = true), action ? 12000 : 4000)
  }

  /* -------------------------------------------------------- giving a name */

  // The name itself becomes the field. Enter keeps it, Escape does not.
  function rename(el, value, keep) {
    const field = make('input', {
      className: 'rename',
      value,
      maxLength: 60,
      ariaLabel: 'Name',
    })
    const wide = () =>
      (field.style.width = Math.max(5, field.value.length + 1) + 'ch')
    wide()
    let done
    const end = (kept) => {
      if (done) return
      done = true
      const next = field.value.trim()
      el.replaceChildren()
      keep(kept && next ? next : value)
    }
    field.oninput = wide
    field.onblur = () => end(true)
    field.onclick = field.ondblclick = (e) => e.stopPropagation()
    field.onkeydown = (e) => {
      e.stopPropagation()
      if (e.key === 'Enter') end(true)
      if (e.key === 'Escape') end(false)
    }
    el.replaceChildren(field)
    field.focus()
    field.select()
  }
  function nameLesson(l, el) {
    rename(el, l.name, (name) => {
      if (name !== l.name) {
        l.name = name
        save(l, 0)
      }
      side()
      if (lesson() === l && !item()) $('title').textContent = name
    })
  }

  /* ------------------------------------------------------- sidebar browsing */

  // Nothing is drawn anew under a button that is held down, or the click would be lost.
  // Whoever leaves a field with a click does both at once.
  let held = false
  const late = new Set()
  addEventListener('pointerdown', () => (held = true), true)
  for (const end of ['pointerup', 'pointercancel'])
    addEventListener(
      end,
      () => {
        held = false
        setTimeout(() => {
          const all = [...late]
          late.clear()
          for (const draw of all) draw()
        })
      },
      true,
    )

  // Browsing the catalog doesn't interrupt the music on stage.
  function browse(next) {
    // Programmatic clicks and some touch browsers don't move focus.
    $('pieceRows').querySelector('.rename')?.blur()
    view = next
    resetSearch()
    adding = undefined
    if ($('fold').ariaExpanded === 'false') $('fold').click()
    foldTitles()
    foldLessons()
    side()
    reveal()
  }
  $('library').onclick = () => browse('library')
  $('examples').onclick = () => {
    // The editor takes the sidebar's place on smaller laptops.
    const visible = $('list').getClientRects().length > 0
    if (!visible && !$('editor').hidden && !$('fold').getClientRects().length)
      $('closeTools').click()
    browse(visible && view === 'examples' ? 'library' : 'examples')
    $('list').scrollIntoView({ block: 'nearest' })
  }
  $('fromExample').onclick = () => browse('examples')

  function visibleItems(l) {
    const hidden = new Set(keep.prefs.get('library', {}).archived)
    return l.items.filter((x) => !hidden.has(placeOf(l, x)))
  }
  function family(l, x) {
    const visible = visibleItems(l)
    // An archived or missing original must never hide a surviving variation.
    const root =
      visible.find(
        (y) => y.id === x.rest?.variationOf && !y.rest?.variationOf,
      ) ?? x
    return [
      root,
      ...visible.filter((y) => y !== root && y.rest?.variationOf === root.id),
    ]
  }
  function namePiece(l, x, el) {
    rename(el, nameOf(x), (name) => {
      if (name !== nameOf(x)) {
        if (standalone(l) && l.items[0] === x && l.name === x.title)
          l.name = name
        x.title = name
        if (item() === x) $('title').textContent = name
        save(l, 0)
      }
      api.refreshLibrary()
    })
  }
  function editButton(title, act, text = false) {
    return make(
      'button',
      {
        className: 'editName',
        title: 'Rename',
        ariaLabel: 'Rename ' + title,
        onclick: act,
      },
      text ? 'Rename' : icon(pencil),
    )
  }

  const search = $('searchPieces')
  // A disclosure changes the list only. Picking a score reveals its own branch.
  const expanded = new Map()
  function resetSearch() {
    search.value = ''
    $('librarySearch').hidden = true
    expanded.clear()
  }
  function startSearch() {
    $('librarySearch').hidden = false
    search.oninput()
    search.focus()
  }
  function endSearch() {
    resetSearch()
    side()
    $('startSearch')?.focus()
  }
  $('endSearch').onclick = endSearch
  search.oninput = () => {
    expanded.clear()
    $('pieceRows').scrollTop = 0
    side()
  }
  function clearSearch() {
    search.value = ''
    search.oninput()
    search.focus()
  }
  search.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      endSearch()
    }
  }
  const currentRow = () =>
    $('pieceRows').querySelector(
      '[aria-current="true"], [data-item][aria-pressed="true"]',
    )
  const reveal = () =>
    currentRow()?.scrollIntoView({ block: 'nearest', container: 'nearest' })

  function pick(l, x) {
    if (x && l === lesson() && x === item()) {
      // Revealing the current piece must not restart it.
      browse(standalone(l) ? 'library' : 'inside')
    } else {
      if (x) on[l.id] = x.id
      show(l.id)
    }
    currentRow()?.focus({ preventScroll: true })
  }
  function catalogRow(l, x, label, selected, { nested, toggle } = {}) {
    const title = x ? nameOf(x) : l.name
    const issue = x && trouble(l, x)
    const button = make(
      'button',
      {
        className: nested ? 'partName' : 'musicName',
        title,
        ariaCurrent: String(selected),
        data: { file: l.id, ...(x && { piece: x.id }) },
        onclick: () => pick(l, x),
      },
      make('span', { className: nested ? '' : 'label' }, label),
      issue && make('small', {}, issue),
    )
    const row = make('div', { className: 'catalogRow' }, button)
    const rename = () => (x ? namePiece(l, x, row) : nameLesson(l, row))
    row.append(toggle ?? editButton(title, rename, true))
    return row
  }
  function disclosure(key, title, count, shown) {
    const label = count + (count === 1 ? ' variation' : ' variations')
    return make(
      'button',
      {
        className: 'disclose',
        data: { key },
        ariaExpanded: String(shown),
        title: shown ? 'Hide variations' : 'Show variations',
        ariaLabel: (shown ? 'Hide ' : 'Show ') + label + ' for ' + title,
        onclick() {
          expanded.set(key, !shown)
          side()
          const buttons = $('pieceRows').querySelectorAll('.disclose')
          Array.from(buttons)
            .find((b) => b.dataset.key === key)
            ?.focus({ preventScroll: true })
        },
      },
      label,
    )
  }
  function pieceGroup(l, root, children, hits) {
    const title = root ? nameOf(root) : l.name
    const current = l === lesson() ? item() : undefined
    const active =
      l === lesson() &&
      (!root || root === current || children.includes(current))
    const key = root && placeOf(l, root)
    const versions = root && children.length > 0
    const shown = versions && (expanded.get(key) ?? (active || !!hits))
    const toggle = versions
      ? disclosure(key, title, children.length, shown)
      : undefined
    const group = make('div', { className: 'pieceGroup', data: { active } })
    if (shown) {
      toggle.prepend(make('span', { className: 'label' }, title))
      group.append(toggle)
    } else {
      group.append(catalogRow(l, root, title, active && !hits, { toggle }))
    }
    const branch = make('div', {
      className: 'branches',
      role: 'group',
      ariaLabel: title,
    })
    if (shown || (!root && hits)) {
      if (root)
        branch.append(
          catalogRow(l, root, 'Original', current === root, { nested: true }),
        )
      for (const part of hits ?? children) {
        const full = nameOf(part)
        const prefix = title + ' · '
        const label =
          root && full.startsWith(prefix)
            ? full.slice(prefix.length) || full
            : full
        branch.append(
          catalogRow(l, part, label, current === part, { nested: true }),
        )
      }
    }
    if (root && active && (!versions || shown) && !hits)
      branch.append(...variationButton(l, current))
    if (branch.childElementCount) group.append(branch)
    return group
  }
  function catalogRows() {
    const query = search.value.trim().toLowerCase()
    const matches = (name) => name.toLowerCase().includes(query)
    const pieces = [],
      sets = []
    function include(l, root, children) {
      const hits = matches(root ? nameOf(root) : l.name)
        ? undefined
        : children.filter((x) => matches(nameOf(x)))
      if (hits && !hits.length) return
      const rows = root ? pieces : sets
      rows.push(pieceGroup(l, root, children, hits))
    }
    for (const l of lessons) {
      const visible = visibleItems(l)
      if (!standalone(l)) {
        if (!l.items.length || visible.length) include(l, undefined, visible)
        continue
      }
      // Group by ID within this file. An orphan is still a playable top-level piece.
      const roots = new Map(
        visible.filter((x) => !x.rest?.variationOf).map((x) => [x.id, []]),
      )
      for (const x of visible) roots.get(x.rest?.variationOf)?.push(x)
      for (const x of visible)
        if (!roots.has(x.rest?.variationOf))
          include(l, x, roots.get(x.id) ?? [])
    }
    const rows = []
    function section(title, items) {
      if (!items.length) return
      const heading = make(
        'div',
        { className: 'sectionTitle' },
        make('h3', {}, title),
      )
      if (!rows.length && $('librarySearch').hidden)
        heading.append(
          make('button', { id: 'startSearch', onclick: startSearch }, 'Search'),
        )
      rows.push(heading, ...items)
    }
    section('Pieces', pieces)
    section('Sets', sets)
    if (!query) {
      const { favorites, groups, archived } = keep.prefs.get('library', {})
      const collections = [...(groups ?? [])]
      if (favorites?.some((key) => !archived?.includes(key) && pieceAt(key)))
        collections.unshift({ id: 'favorites', name: 'Favorites' })
      section(
        'Collections',
        collections.map(({ id, name }) =>
          make(
            'button',
            {
              className: 'collection',
              ariaHasPopup: 'dialog',
              onclick: () => api.organize(id),
            },
            name,
          ),
        ),
      )
    }
    if (rows.length) return rows
    if (query)
      return [
        make(
          'div',
          { className: 'noResults', role: 'status' },
          make('strong', {}, 'No matches'),
          make('button', { onclick: clearSearch }, 'Clear search'),
        ),
      ]
    if (lessons.length)
      return [
        make(
          'p',
          { className: 'noResults' },
          'No visible pieces. Open Organize to restore archived music.',
        ),
      ]
    return [
      make(
        'div',
        { id: 'emptyCatalog' },
        make('strong', {}, 'Add your first piece'),
        make(
          'p',
          {},
          'Ask your AI for a song or exercise. Open its Fretroom link or ',
          make(
            'button',
            { onclick: () => $('importSet').click() },
            'paste the reply',
          ),
          '.',
        ),
        keep.place.temporary &&
          make('p', {}, 'Download your work before closing this tab.'),
      ),
    ]
  }
  function inside(l) {
    const label = make('span', { id: 'folderTitle' }, l.name)
    return [
      make(
        'div',
        { className: 'folderHeading' },
        label,
        editButton(l.name, () => nameLesson(l, label)),
        make(
          'button',
          {
            className: 'editName',
            title: 'Delete set',
            ariaLabel: 'Delete ' + l.name,
            onclick: () => drop(l),
          },
          icon(cross),
        ),
      ),
      ...lessonList(l),
      ...variationButton(l, item()),
    ]
  }
  function variationButton(l, x) {
    if (!x || l.broken || x.raw) return []
    return [
      make(
        'button',
        {
          id: 'addVariation',
          title: 'Make a copy of “' + nameOf(x) + '”',
          onclick() {
            app.keep()
            const copy = variation(
              l.items.map(toFile),
              toFile(x),
              structuredClone(toFile(x)),
            )
            const added = insert(l, fromFile(copy))
            const row = currentRow()
            if (row) namePiece(l, added, row.parentElement)
          },
        },
        'Add variation',
      ),
    ]
  }
  function drop(l) {
    const at = lessons.indexOf(l)
    lessons = lessons.filter((x) => x !== l)
    clearTimeout(waiting.get(l.id))
    waiting.delete(l.id)
    queue(l.id, () => keep.remove(l.id).catch((e) => toast(e.message)))
    if (open === l.id) {
      example = app.start(blank)
      show('examples')
    }
    browse('library')
    deleted(l, at)
  }
  function deleted(l, at) {
    toast(`Deleted “${l.name}”.`, 'Undo', () => {
      // An agent may have made one with that name since. Then both go together.
      lessons = lessons.filter((x) => x.id !== l.id)
      lessons.splice(at, 0, l)
      delete l.rev
      delete l.broken
      save(l, 0)
      show(l.id)
    })
  }
  function create(items = [], baseName = 'Untitled set') {
    const names = lessons.map((l) => l.name)
    let name = baseName
    for (let n = 2; names.includes(name); n++) name = baseName + ' ' + n
    const l = { id: 'lesson-' + short(), name, created: Date.now(), items }
    lessons.push(l)
    save(l, 0)
    if (
      !keep.place.temporary &&
      !keep.files &&
      !keep.cloud &&
      lessons.length === 1
    )
      toast('Your set is kept in this browser.')
    return l
  }
  function downloadSet(l) {
    app.keep()
    const json = JSON.stringify(
      { name: l.name, items: l.items.map(toFile) },
      null,
      2,
    )
    const url = URL.createObjectURL(
      new Blob([json], { type: 'application/json' }),
    )
    const a = make('a', {
      href: url,
      download: l.name.replace(/[^a-zA-Z0-9_-]+/g, '-') + '.json',
    })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  $('newLesson').onclick = () => {
    const l = create()
    show(l.id)
    // Its name is the first thing to type.
    nameLesson(l, $('folderTitle'))
  }

  /* -------------------------------------------------------------- the list */

  const line = (title, note) => [
    make('span', {}, title),
    ...(note ? [make('small', {}, note)] : []),
  ]
  // The five words that everything is found under. One of them is unfolded at a time.
  function examples() {
    return catalog.map((c) => {
      const isOpen = unfolded === c.id
      const head = make(
        'button',
        { className: 'category', ariaExpanded: String(isOpen) },
        c.title,
        icon(chevron),
      )
      head.onclick = () => {
        unfolded = isOpen ? undefined : c.id
        side()
        $('list').querySelector(`[data-category="${c.id}"] button`)?.focus()
      }
      const rows = c.items.map((entry) => {
        const b = make(
          'button',
          { data: { row: entry.id } },
          ...line(entry.title, entry.note),
        )
        b.onclick = () => choose(entry)
        return b
      })
      return make(
        'section',
        { data: { category: c.id } },
        head,
        isOpen && make('div', { className: 'pieces' }, ...rows),
      )
    })
  }
  function choose(entry) {
    app.keep()
    open = 'examples'
    view = 'examples'
    resetSearch()
    const was = made.get(entry.id),
      // The root is the same one for every scale.
      { root, ...fields } = was?.fields ?? {}
    example = was?.value
      ? was
      : pieceOf({ ...entry, fields: { ...entry.fields, ...fields } })
    unfolded = phone.matches
      ? undefined
      : catalog.find((c) => c.items.includes(entry)).id
    side()
    return app.play(example)
  }
  function textFor(l, words, faults) {
    const x = item()
    return invitation({
      words,
      trouble: faults.filter((f) => !x || !f.title || f.title === nameOf(x)),
      piece: x && toFile(x),
      target: { set: l.id, rev: l.rev, pieceId: x?.id },
    })
  }
  function lessonList(l) {
    const rows = visibleItems(l).map((x) => {
      const b = make(
        'button',
        { className: 'piece', data: { item: x.id } },
        ...line(nameOf(x), trouble(l, x)),
      )
      b.classList.toggle('fault', !!trouble(l, x))
      if (news.has(placeOf(l, x)))
        b.append(make('i', { className: 'dot', title: 'New' }))
      b.onclick = () => select(x.id)
      const away = make(
        'button',
        { className: 'x', title: 'Remove', ariaLabel: 'Remove ' + nameOf(x) },
        icon(cross),
      )
      away.onclick = () => remove(l, x)
      const grip = make(
        'span',
        { className: 'grip', title: 'Drag to move' },
        icon('M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01'),
      )
      const box = make(
        'div',
        { className: 'row', draggable: true },
        b,
        editButton(nameOf(x), () => namePiece(l, x, box)),
        grip,
        away,
      )
      box.ondragstart = (e) => {
        e.dataTransfer.setData('text/plain', x.id)
        e.dataTransfer.effectAllowed = 'move'
        box.classList.add('moving')
      }
      box.ondragend = () => box.classList.remove('moving')
      // It goes over or under this one, wherever the pointer is.
      const under = (e) => {
        const { top, height } = box.getBoundingClientRect()
        return e.clientY > top + height / 2
      }
      box.ondragover = (e) => {
        e.preventDefault()
        box.classList.toggle('under', under(e))
        box.classList.toggle('over', !under(e))
      }
      box.ondragleave = () => box.classList.remove('over', 'under')
      box.ondrop = (e) => {
        e.preventDefault()
        const from = l.items.findIndex(
          (y) => y.id === e.dataTransfer.getData('text/plain'),
        )
        if (from < 0) return side()
        const [moved] = l.items.splice(from, 1)
        if (moved !== x) l.items.splice(l.items.indexOf(x) + under(e), 0, moved)
        else l.items.splice(from, 0, moved)
        save(l)
        side()
      }
      return box
    })
    const faults = l.broken
      ? [{ message: l.broken.why }]
      : l.items
          .map((x) => ({ title: nameOf(x), message: trouble(l, x) }))
          .filter((x) => x.message)
    const more = make(
      'button',
      { className: 'more', ariaHasPopup: 'dialog' },
      'Add a piece',
    )
    more.onclick = () => ask(adding ? undefined : 'choose')
    return [
      l.broken &&
        make(
          'p',
          { className: 'unread', title: l.broken.why },
          'The file of this set cannot be read right now. Nothing is written over it.',
        ),
      rows.length
        ? make('div', { className: 'rows' }, ...rows)
        : !l.broken && make('p', { className: 'unread' }, 'No pieces yet.'),
      !l.broken && rows.length && more,
      // Something is wrong, and an agent can repair it.
      faults.length && repair(l, faults),
    ].filter(Boolean)
  }
  // What somebody copies for their agent.
  function copying(title, words) {
    const copy = make('button', {}, title)
    copy.onclick = () => copyText(words(), toast)
    return copy
  }
  const paste =
    'Paste into ChatGPT, Claude or Codex. Open the link or paste the reply here.'
  function repair(l, faults) {
    const all = faults.map((x) => `“${x.title}”`).join(', ')
    const words = l.broken
      ? `Repair the file of my set “${l.name}”.`
      : `Repair ${all} in my set “${l.name}”.`
    return make(
      'div',
      { className: 'agent' },
      make('h3', {}, 'Let your agent repair it'),
      make('p', {}, words),
      copying('Copy', () => textFor(l, words, faults)),
      make('small', {}, paste),
    )
  }

  /* ----------------------------------------------------------- another step */

  // One question beside the list: what is the next step? The lesson stays in sight. An
  // empty one has the question in the middle, until there is a first step.
  const panel = $('adder')
  const pages = {
    choose(l) {
      const choice = (id, title, note, act, further) => {
        const b = make(
          'button',
          { className: 'choice', data: { add: id } },
          ...line(title, note),
          further && icon(chevron),
        )
        b.onclick = act
        return b
      }
      return [
        make(
          'h3',
          {},
          l.items.length ? `Add a piece to “${l.name}”` : 'Add the first piece',
        ),
        choice(
          ...['examples', 'Pick an example'],
          'Songs, chords, scales and techniques',
          () => ask('examples'),
          true,
        ),
        choice(
          'paste',
          'Paste or open music',
          'Bring in an AI reply or file',
          () => {
            $('importSet').click()
            if (!standalone(l)) $('destination').value = 'add'
          },
        ),
        ...own.map((entry) =>
          choice(entry.id, entry.title, entry.note, () => add(l, entry)),
        ),
        choice(
          ...['agent', 'Ask your agent', 'It writes what you want to learn'],
          () => ask('agent'),
          true,
        ),
      ]
    },
    examples: (l) => [
      back('Pick an example'),
      ...catalog.map((c) =>
        make(
          'section',
          { data: { category: c.id } },
          make('h3', {}, c.title),
          ...c.items.map((entry) => {
            const b = make('button', {}, ...line(entry.title))
            b.onclick = () => add(l, entry)
            return b
          }),
        ),
      ),
    ],
    agent(l) {
      const words = make('textarea', {
        ariaLabel: 'What you want',
        placeholder: 'What would you like to play?',
        rows: 3,
      })
      return [
        back('Ask your agent'),
        make(
          'div',
          { className: 'agent' },
          make(
            'p',
            {},
            item() ? 'Includes this piece only.' : 'No private music included.',
          ),
          words,
          copying('Copy for AI', () => textFor(l, words.value.trim(), [])),
          make('small', {}, paste),
        ),
      ]
    },
  }
  function back(title) {
    const b = make(
      'button',
      { className: 'back', ariaLabel: `Back from “${title}”` },
      icon('M15 6l-6 6 6 6'),
      title,
    )
    b.onclick = () => ask('choose')
    return b
  }
  function add(l, entry) {
    const was = on[l.id],
      x = insert(l, pieceOf(entry))
    // What somebody writes themselves is right in front of them.
    if (own.includes(entry)) return ($('toast').hidden = true)
    toast(`Added “${nameOf(x)}”.`, 'Undo', () => {
      l.items = l.items.filter((y) => y !== x)
      save(l)
      if (open !== l.id) return
      if (on[l.id] === x.id) select(was)
      else side()
    })
  }
  function ask(what) {
    adding = what
    question()
    if (!what) return $('list').querySelector('.more')?.focus()
    panel
      .querySelector(what === 'agent' ? 'textarea' : 'button')
      .focus({ preventScroll: true })
  }
  // What it says is only written anew for another question, so that nothing gets lost that
  // somebody has begun.
  let asked
  function question() {
    const l = lesson(),
      first = view === 'inside' && !!l && !l.broken && !l.items.length
    if (!l || l.broken) adding = undefined
    const what = adding ?? (first ? 'choose' : undefined),
      now = what && [l.id, what, first].join()
    if (now !== asked) {
      asked = now
      panel.hidden = !what
      panel.replaceChildren(...(what ? pages[what](l) : []))
      panel.scrollTop = 0
    }
    place()
  }
  // Beside its button, or where the guitar will be. On a phone the style sheet says where.
  function place() {
    if (panel.hidden) return
    panel.removeAttribute('style')
    if (phone.matches) return
    const button = $('list').querySelector('.more')?.getBoundingClientRect(),
      scene = $('stage').getBoundingClientRect(),
      { offsetWidth: wide, offsetHeight: high } = panel
    const [left, top] = button
      ? [$('list').getBoundingClientRect().right + 8, button.top - 6]
      : [
          scene.left + (scene.width - wide) / 2,
          scene.top + (scene.height - high) / 2,
        ]
    panel.style.left = Math.max(8, left) + 'px'
    panel.style.top = Math.max(8, Math.min(top, innerHeight - high - 8)) + 'px'
  }
  new ResizeObserver(place).observe($('stage'))
  addEventListener('resize', place)
  addEventListener('pointerdown', (e) => {
    if (adding && !panel.contains(e.target) && !e.target.closest('.more')) {
      adding = undefined
      question()
    }
  })
  panel.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      return ask()
    }
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!by || e.target.matches('textarea')) return
    e.preventDefault()
    const all = [...panel.querySelectorAll('button')],
      at = all.indexOf(document.activeElement)
    all.at((at + by) % all.length).focus()
  }
  function side() {
    if (held) return void late.add(side)
    if ($('pieceRows').querySelector('.rename')) return
    const l = lesson()
    const entering = $('list').dataset.mode !== view
    const top = entering ? 0 : $('pieceRows').scrollTop
    $('list').dataset.mode = view
    $('pieceRows').replaceChildren(
      ...(view === 'examples'
        ? examples()
        : view === 'inside' && l
          ? inside(l)
          : catalogRows()),
    )
    $('libraryTools').hidden = !$('librarySearch').hidden
    $('organize').hidden = view !== 'library'
    $('library').hidden = view === 'library'
    $('examples').ariaPressed = String(view === 'examples')
    $('pieceRows').scrollTop = top
    mark()
    if (entering) reveal()
    question()
  }
  function mark() {
    const now = open === 'examples' && rowOf(example)
    for (const b of $('list').querySelectorAll('[data-row]'))
      b.ariaPressed = String(b.dataset.row === now)
    for (const b of $('list').querySelectorAll('[data-item]'))
      b.ariaPressed = String(b.dataset.item === on[open])
  }

  /* ----------------------------------------------------- what is on the stage */

  const pieceOf = ({ key, fields, sheet }) => app.start({ key, fields, sheet })
  const blank = { key: 'board.empty', style: 'pick', kind: 'acoustic' }
  function show(id) {
    app.keep()
    open = id
    view = id === 'examples' ? 'examples' : viewFor(lesson())
    resetSearch()
    if ($('fold').ariaExpanded === 'false') $('fold').click()
    adding = undefined
    foldLessons()
    foldTitles()
    side()
    if (id === 'examples') return app.play(example)
    const l = lesson()
    seen(id)
    const visible = visibleItems(l)
    select(visible.find((x) => x.id === on[id])?.id ?? visible[0]?.id)
  }
  function select(id) {
    app.keep()
    return stage(id)
  }
  // The same without taking down what is on, which is no longer what the lesson says.
  function stage(id) {
    const l = lesson(),
      x = l.items.find((y) => y.id === id) ?? l.items[0]
    on[open] = x?.id
    resetSearch()
    if (x) news.delete(placeOf(l, x))
    side()
    reveal()
    if (x) return app.play(x, placeOf(l, x))
    return app.play({ ...blank, style: app.way() })
  }
  function insert(l, piece) {
    const x = { ...piece, id: 'item-' + short() }
    // Two things of somebody's own do not have the same name.
    if (x.sheet || own.some((y) => y.key === x.key && !y.sheet)) {
      const [name, names] = [nameOf(x), l.items.map(nameOf)]
      for (let n = 2; names.includes(nameOf(x)); n++) x.title = name + ' ' + n
    }
    l.items.push(x)
    save(l, 0)
    if (l.id !== open) return x
    adding = undefined
    select(x.id)
    return x
  }
  function remove(l, x) {
    const at = l.items.indexOf(x)
    l.items.splice(at, 1)
    save(l)
    if (on[l.id] === x.id) select((l.items[at] ?? l.items[at - 1])?.id)
    else side()
    toast(`Removed “${nameOf(x)}”.`, 'Undo', () => {
      l.items.splice(at, 0, x)
      save(l)
      if (open === l.id) select(x.id)
    })
  }

  /* ----------------------------------------------- from an example to a lesson */

  // A list that unfolds under a button. `fill` says what is in it.
  function menu(button, list, fill) {
    const rows = () => [...list.querySelectorAll('button')]
    const fold = () => {
      list.hidden = true
      button.ariaExpanded = 'false'
    }
    button.onclick = () => {
      if (!list.hidden) return fold()
      if (fill) list.replaceChildren(...fill())
      list.hidden = false
      button.ariaExpanded = 'true'
      const on = list.querySelector('[aria-checked="true"]') ?? rows()[0]
      on.focus({ preventScroll: true })
      list.scrollTop = on.offsetTop - list.clientHeight / 2
    }
    list.onclick = (e) => e.target.closest('button') && fold()
    list.onkeydown = (e) => {
      const all = rows(),
        at = all.indexOf(document.activeElement)
      const next = {
        ArrowDown: all[at + 1] ?? all[0],
        ArrowUp: all[at - 1] ?? all.at(-1),
        Home: all[0],
        End: all.at(-1),
      }[e.key]
      if (!next && e.key !== 'Escape') return
      e.preventDefault()
      // Escape would close the code as well.
      e.stopPropagation()
      if (next) return next.focus()
      fold()
      button.focus()
    }
    addEventListener('pointerdown', (e) => {
      if (!list.contains(e.target) && !button.contains(e.target)) fold()
    })
    return fold
  }
  const row = (title, act, on) => {
    const b = make(
      'button',
      { role: on === undefined ? 'menuitem' : 'menuitemradio' },
      make('span', {}, title),
    )
    if (on !== undefined) b.ariaChecked = String(on)
    b.onclick = act
    return b
  }
  // What stands apart at the end of a list.
  const last = (d, title, act) => {
    const b = row(title, act)
    b.className = 'fresh'
    b.prepend(icon(d))
    return b
  }

  const put = (l) => {
    const piece = app.toLesson()
    if (!piece) return
    const x = insert(l, piece)
    toast(`Added to “${l.name}”.`, 'Open', () => {
      on[l.id] = x.id
      show(l.id)
    })
  }
  menu($('newPiece'), $('newMenu'))
  for (const entry of own)
    $('newLesson').before(
      row(entry.title, () => api.saveExample(pieceOf(entry))),
    )
  const foldLessons = menu($('keep'), $('lessons'), () => [
    row('My Pieces', () => api.saveExample()),
    ...lessons
      .filter((l) => !standalone(l))
      .map((l) => row(l.name, () => put(l))),
    last(plus, 'New set', () => put(create())),
  ])

  /* ---------------------------------------- the name of what is on, and the rest */

  const foldTitles = menu($('choose'), $('titles'), () => {
    const l = lesson(),
      now = rowOf(example)
    if (l)
      return [
        ...(standalone(l) && item() ? family(l, item()) : visibleItems(l)).map(
          (x) => row(nameOf(x), () => select(x.id), x.id === on[open]),
        ),
        last(pencil, 'Rename this', renameItem),
        ...(item() && !l.broken
          ? [
              last(plus, 'Save a copy', () => {
                app.keep()
                const x = item()
                insert(l, {
                  ...structuredClone(x),
                  title: nameOf(x) + ' (copy)',
                })
              }),
            ]
          : []),
        ...(l.items.length && !standalone(l) && !l.broken
          ? [row('Download set', () => downloadSet(l))]
          : []),
      ]
    return catalog.flatMap((c) => [
      make('h3', {}, c.title),
      ...c.items.map((entry) =>
        row(entry.title, () => choose(entry), entry.id === now),
      ),
    ])
  })
  function renameItem() {
    const l = lesson(),
      x = item()
    $('choose').hidden = true
    rename($('naming'), nameOf(x), (name) => {
      $('naming').replaceChildren()
      $('choose').hidden = false
      if (standalone(l) && l.items[0] === x && l.name === x.title) l.name = name
      x.title = name
      if (item() === x) $('title').textContent = nameOf(x)
      save(l)
      side()
    })
  }

  // The lessons that are there already, now that everything else is.
  try {
    const now = await keep.list(),
      versions = await past(now)
    const changes = now.flatMap((l) => adopt(l, versions.get(l.id)))
    // What else has changed is what they have asked for.
    say(changes.filter((c) => ['kept', 'both'].includes(c.kind)))
  } catch (e) {
    toast(e.message)
  }

  const api = {
    prefs: keep.prefs,
    temporary: keep.place.temporary,
    cloud: keep.cloud,
    earlier: keep.earlier,
    isStandalone: (id) => standalone(lesson(id)),
    download: downloadSet,
    async start() {
      await installLibrary(api, app, keep)
      keep.subscribe?.(look)
    },
    /** Only open explicitly requested music. */
    first(query, link) {
      if (keep.place.resumeLocal && !keep.cloud)
        query = new URLSearchParams(keep.place.resumeLocal)
      // Also for whoever comes to the examples from a lesson.
      example = link ? app.start(link) : pieceOf(catalog[0].items[0])
      const l = lessons.find((x) => x.id === query.get('lesson'))
      if (
        !link &&
        (!l ||
          (query.has('item') &&
            !l.items.some((x) => x.id === query.get('item'))))
      ) {
        if (query.has('lesson') || query.has('item'))
          toast(
            'This music isn’t saved here. Try the original browser or open a backup.',
            'Import music',
            () => $('importSet').click(),
            true,
          )
        unfolded = undefined
        example = app.start(blank)
        return [example]
      }
      if (l) {
        open = l.id
        view = viewFor(l)
        seen(l.id)
        const x = l.items.find((y) => y.id === query.get('item')) ?? l.items[0]
        on[open] = x?.id
        return x ? [x, placeOf(l, x)] : [{ ...blank, style: 'pick' }]
      }
      view = 'examples'
      if (!phone.matches)
        unfolded = catalog.find((c) =>
          c.items.some((x) => x.id === rowOf(example)),
        )?.id
      return [example]
    },
    showLibrary: () => browse('library'),
    draw: side,
    leave,
    toast,
    get local() {
      return keep.files
    },
    library() {
      return lessons.map((l) => ({
        id: l.id,
        name: l.name,
        rev: l.rev,
        pieces: l.items.map((x) => ({
          id: x.id,
          title: nameOf(x),
          play: toFile(x).play,
          ...(x.rest?.variationOf && { variationOf: x.rest.variationOf }),
        })),
      }))
    },
    async openPiece(id, selected) {
      const l = lesson(id)
      if (!l || l.broken) throw Error('Unknown or unavailable set')
      const x =
        selected === undefined
          ? l.items[0]
          : l.items.find((x) => x.id === selected)
      if (!x) throw Error('Choose an existing piece')
      settle()
      open = l.id
      view = viewFor(l)
      adding = undefined
      seen(open)
      if (!(await stage(x.id))) throw Error('The piece could not be opened')
    },
    read(id = open) {
      const l = lesson(id)
      return (
        l && {
          id: l.id,
          rev: l.rev,
          created: l.created,
          name: l.name,
          items: l.items.map(toFile),
        }
      )
    },
    async publish(doc, selected, display = true) {
      settle()
      if (busy() || document.querySelector('.rename'))
        throw Error('Still saving a change. Try again in a moment.')
      const l = lesson(doc.id)
      if (l?.broken || l?.rev !== doc.rev)
        throw Error(
          'Your music changed in another window. Check the latest version and try again.',
        )
      if (
        l &&
        standalone(l) &&
        l.items[0] &&
        l.name === l.items[0].title &&
        doc.items[0]?.id === l.items[0].id &&
        doc.items[0].title
      )
        doc.name = doc.items[0].title
      publishing = true
      sent++
      try {
        const saved = await keep.put(doc)
        if (saved.conflict)
          throw Error(
            'Your music changed in another window. Check the latest version and try again.',
          )
        const next = l ?? { id: doc.id }
        if (!l) lessons.push(next)
        Object.assign(next, doc, saved, { items: doc.items.map(fromFile) })
        if (!display) {
          api.refreshLibrary()
          return saved.rev
        }
        open = doc.id
        view = viewFor(next)
        adding = undefined
        seen(open)
        if (!(await stage(selected)))
          throw Error(
            'Lesson saved but could not be displayed. Inspect before retrying.',
          )
        return saved.rev
      } finally {
        publishing = false
      }
    },
    /** Takes down what somebody has made of a piece, in the place that it has. */
    keep(piece, slot) {
      if (!slot) {
        if (open === 'examples' && piece.key !== 'board.empty') {
          example = piece
          made.set(rowOf(piece), piece)
        }
        return mark()
      }
      const { l, x } = pieceAt(slot) ?? {}
      if (!x) return
      const was = written(x)
      Object.assign(x, piece)
      if (written(x) === was) return
      save(l)
      if (l.id === open) side()
    },
    /** What is wrong with a piece of a lesson, or nothing once it plays. */
    trouble(slot, message) {
      const { l, x } = pieceAt(slot) ?? {}
      if (!x || trouble(l, x) === message) return
      if (message) troubles.set(slot, { message, of: written(x) })
      else troubles.delete(slot)
      side()
    },
    get lesson() {
      return lesson()
    },
    get item() {
      return item()
    },
    /** Where a piece of a lesson is. An example has a link of its own. */
    address() {
      return { lesson: open, ...(on[open] && { item: on[open] }) }
    },
  }
  return api
}
