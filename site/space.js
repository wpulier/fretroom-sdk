// The sidebar can browse My Pieces or Examples independently from playback.
import { catalog, own, rowOf, titleOf } from './pieces.js'
import { content, displayName, emptyLesson, emptyTab, fromFile, named, needsSong, placeholderTitle, toFile, variation, versionTitle } from './lesson-file.js'
import { catchUp } from './keep.js'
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
const plus = 'M12 5v14M5 12h14',
  chevron = 'M9 6l6 6-6 6',
  pencil = 'M4 20l1-4L16.5 4.5l3 3L8 19z'
// On a small screen the list folds away again once something is chosen.
const phone = matchMedia('(max-width: 700px)')
const short = () => Math.random().toString(36).slice(2, 8)
// Older files sometimes include a step number in the title.
export function nameOf(item) {
  const title = String(item.title ?? '').replace(/^\d+[.)]\s+/, '') || titleOf(item)
  // Earlier imports kept the automatic draft name even after filling it.
  // Distinguish those scores from blank files without changing saved titles.
  const label = item.key === 'music' ? title.replace(/^Untitled(?= \d+$|$)/, 'Saved music') : title
  return displayName(item.rest?.variationOf ? versionTitle(label) : label)
}

/* --------------------------------------------------------------- the files */

// The items of a file as far as they are any, each with an id. `versions` are earlier ones.
const itemsOf = (l, versions) =>
  named(
    (l.items ?? []).filter((x) => x && typeof x === 'object'),
    versions,
  )
const lessonName = (l) => String(l.name || 'Untitled folder')
const how = { content, title: (item) => nameOf(fromFile(item)) }
/**
 * `app` lends `play(piece, slot)`, which puts a piece on the stage, `way()`, the way of
 * playing that is on, and `toLesson()`, the piece as somebody has set it by now. `keep()`
 * hands that piece to the `keep` below, and `busy()` says that it is still changing.
 */
export async function createSpace(keep, app) {
  let lessons = [],
    open = 'examples',
    view = 'library',
    workspace,
    starter,
    expanded,
    addingTo,
    filling,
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
  const oneFamily = (l) =>
    l?.items.length && l.items.slice(1).every((x) => x.rest?.variationOf === l.items[0].id)
  // Copying a browser library to a signed-in account prefixes its file IDs.
  const singleFile = (l) =>
    /^(?:local-[a-f0-9]{8}-)?file-[a-f0-9-]{36}$/.test(l?.id) && oneFamily(l)
  // Early Google sign-ins copied an individual piece into a UUID-named
  // document. Keep its bookmark, history and settings at their original IDs.
  const standalone = (l) =>
    singleFile(l) ||
    l?.id === 'music' ||
    (keep.cloud && /^local-[a-z0-9]{8}-music$/.test(l?.id)) ||
    (keep.place.cloud?.settings &&
      /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(
        l?.id,
      ) &&
      oneFamily(l) && l.name === l.items[0].title)
  function viewFor(l) {
    expanded = standalone(l) ? undefined : l.id
    return 'library'
  }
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
    sending = new Map(),
    unsaved = new Set()
  let sent = 0,
    stopped = false,
    // What is wrong with keeping is said once.
    failed
  function remember(l, x) {
    if (!x || l === starter || l.broken) return
    const last = keep.prefs.get('lastPiece')
    if (last?.lesson !== l.id || last.item !== x.id)
      keep.prefs.set('lastPiece', { lesson: l.id, item: x.id })
  }
  function acceptDraft(l) {
    if (l !== starter) return
    starter = undefined
    if (l === lesson()) {
      remember(l, item())
      app.bookmark()
    }
  }
  function save(l, soon = 350) {
    // Nothing goes over a file that could not be read.
    if (l.broken) return toast(unread)
    clearTimeout(waiting.get(l.id))
    waiting.set(
      l.id,
      setTimeout(() => write(l), soon),
    )
    keep.setStudioPending?.(true)
  }
  // One after the other, or a page would meet its own changes.
  function queue(id, job, now) {
    sent++
    keep.setStudioPending?.(true)
    const before = !now && sending.get(id),
      going = before ? before.then(job) : job()
    sending.set(id, going)
    going.then(() => {
      if (sending.get(id) !== going) return
      sending.delete(id)
      if (!waiting.size && !sending.size) keep.setStudioPending?.(false)
    })
  }
  function write(l, leaving) {
    clearTimeout(waiting.get(l.id))
    waiting.delete(l.id)
    queue(l.id, () => send(l, leaving), leaving && !keep.files && !keep.cloud)
  }
  /** Whoever leaves takes nothing with them that is not written down. */
  function leave() {
    // A browser keeps it at once, also what still waits for its turn.
    const all = [...waiting.keys(), ...(keep.files || keep.cloud ? [] : sending.keys())]
    for (const id of new Set(all)) if (lesson(id)) write(lesson(id), true)
  }
  addEventListener('beforeunload', (e) => stopped && e.preventDefault())
  async function send(l, leaving) {
    if (!lessons.includes(l)) return
    try {
      const made = { ...l, items: l.items.map(toFile) }
      const kept = await keep.put(made, leaving)
      if (kept.conflict) await meet(l)
      else {
        Object.assign(l, kept)
        unsaved.delete(l.id)
        acceptDraft(l)
      }
      failed = undefined
      if (stopped) $('toast').hidden = true
      stopped = false
    } catch (e) {
      unsaved.add(l.id)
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
      list.length === 1 ? `“${displayName(list[0].title)}”` : `${list.length} pieces`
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
  // A cloud notification can arrive just once, including while a name is
  // being typed or a save is in flight. Coalesce it until edits have settled.
  let retryLook, reading = false
  function later() {
    if (keep.cloud) retryLook ??= setTimeout(() => {
      retryLook = undefined
      look()
    }, 500)
  }
  async function look() {
    if (reading || document.querySelector('.rename')) return later()
    settle()
    if (busy()) return later()
    reading = true
    const since = sent,
      seen = (l) => (lesson(l.id)?.broken ?? lesson(l.id))?.rev === l.rev
    let now, versions
    try {
      now = await keep.list()
      versions = await past(now.filter((l) => !seen(l)))
    } catch {
      return
    } finally {
      reading = false
    }
    if (document.querySelector('.rename')) return later()
    settle()
    if (busy() || since !== sent) return later()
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
  const unread = 'Not saved: the file of this folder cannot be read.'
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
    const label = el.querySelector('[data-piece]')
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
      if (label) field.replaceWith(label)
      else field.remove()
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
    if (label) label.replaceWith(field)
    else el.replaceChildren(field)
    field.focus()
    field.select()
  }
  function nameLesson(l, el) {
    rename(el, displayName(l.name), (name) => {
      if (name !== displayName(l.name)) {
        if (lesson(l.id)) {
          l.name = name
          save(l, 0)
        } else api.renameGroup(l.id, name)
      }
      side()
      if (lesson() === l && !item()) $('title').textContent = displayName(name)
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
  function backToWorkspace() {
    // Browsing categories alone should never restart the playing file.
    const previous = open === 'examples' && workspace && lesson(workspace.id)
    if (previous && !previous.broken) show(previous.id, workspace.folder)
    else {
      if (open === 'examples' && example.key !== blank.key) {
        app.keep()
        example = app.start(blank)
        app.play(example)
      }
      browse('library')
    }
    workspace = undefined
    const target = currentRow() ?? $('newPiece')
    target.focus({ preventScroll: true })
  }
  $('library').onclick = backToWorkspace
  $('examples').onclick = () => {
    // The editor takes the sidebar's place on smaller laptops.
    const visible = $('list').getClientRects().length > 0
    if (!visible && !$('editor').hidden && !$('fold').getClientRects().length)
      $('closeTools').click()
    browse('examples')
    $('library').focus({ preventScroll: true })
    $('list').scrollIntoView({ block: 'nearest' })
  }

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
        if (item() === x) $('title').textContent = nameOf(x)
        save(l, 0)
      }
      api.refreshLibrary()
    })
  }
  const search = $('searchPieces')
  function resetSearch() {
    search.value = ''
    $('librarySearch').hidden = true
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
  $('startSearch').onclick = startSearch
  $('endSearch').onclick = endSearch
  search.oninput = () => {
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
  function reveal() {
    const row = currentRow()
    const group = row?.closest('.pieceGroup')
    // Keep Add version in reach, unless the file is taller than the list.
    const target = group && group.offsetHeight <= $('pieceRows').clientHeight ? group : row
    target?.scrollIntoView({ block: 'nearest', container: 'nearest' })
  }

  function pick(l, x, folder) {
    if (l === lesson() && x === item()) {
      browse('library')
    } else {
      on[l.id] = x.id
      show(l.id, folder)
    }
    currentRow()?.focus({ preventScroll: true })
  }

  // A folder can own lessons or link to lessons in another file. Resolve
  // links to their original coordinates so editing never creates a copy.
  function folders() {
    const { favorites = [], groups = [], archived = [] } = keep.prefs.get('library', {})
    const map = new Map()
    for (const l of lessons)
      if (!standalone(l)) map.set(l.id, { id: l.id, name: displayName(l.name), l, links: [] })
    for (const group of [...groups, { id: 'favorites', name: 'Favorites', pieces: favorites }]) {
      const folder = map.get(group.id) ?? { id: group.id, name: displayName(group.name) }
      folder.links = group.pieces
        .filter((key) => !archived.includes(key))
        .map(pieceAt)
        .filter((p) => p && p.l !== folder.l)
      if (folder.id !== 'favorites' || folder.links.length) map.set(folder.id, folder)
    }
    return [...map.values()]
  }
  const fileMenu = make('div', { id: 'fileMenu', popover: 'auto', role: 'menu' })
  $('list').append(fileMenu)
  const dismissActions = () => {
    if (fileMenu.matches(':popover-open')) fileMenu.hidePopover()
  }
  $('pieceRows').addEventListener('scroll', dismissActions)
  addEventListener('scroll', dismissActions)
  addEventListener('resize', dismissActions)
  function fileActions(l, x, label, kind) {
    const trigger = make('button', {
      className: 'fileActions',
      ariaLabel: 'Actions for ' + label,
      ariaHasPopup: 'menu',
      ariaExpanded: 'false',
      popoverTargetElement: fileMenu,
    }, icon('M5 12h.01M12 12h.01M19 12h.01'))
    trigger.onclick = (e) => {
      e.preventDefault()
      if (trigger.ariaExpanded === 'true') return dismissActions()
      // A click can also finish an inline rename. Use the freshly named
      // row, even if its position in search results has changed.
      if (late.delete(side)) {
        side()
        const next = [...$('pieceRows').querySelectorAll('[data-piece]')].find(
          (b) => b.dataset.file === l.id && b.dataset.piece === x.id,
        )
        return next?.parentElement.querySelector('.fileActions')?.click()
      }
      dismissActions()
      const rename = row('Rename', () => {
        dismissActions()
        namePiece(l, x, trigger.parentElement)
      })
      const trash = row('Delete ' + kind, () => {
        dismissActions()
        deleteFromSidebar(l, x, kind)
      })
      fileMenu.replaceChildren(rename, trash)
      fileMenu.ariaLabel = trigger.ariaLabel
      fileMenu.onbeforetoggle = ({ newState }) => {
        trigger.ariaExpanded = String(newState === 'open')
      }
      fileMenu.onfocusout = ({ relatedTarget }) => {
        if (relatedTarget && relatedTarget !== trigger && !fileMenu.contains(relatedTarget))
          dismissActions()
      }
      menuKeys(trigger, fileMenu, dismissActions)
      fileMenu.showPopover({ source: trigger })
      const box = trigger.getBoundingClientRect()
      const height = fileMenu.offsetHeight
      const below = box.bottom + 4
      fileMenu.style.top = (below + height < innerHeight - 8 ? below : box.top - height - 4) + 'px'
      fileMenu.style.left = Math.max(8, box.right - fileMenu.offsetWidth) + 'px'
      rename.focus({ preventScroll: true })
    }
    return trigger
  }
  // A manually placed grip still has no song. Keep the starting controls
  // available, but only an entirely empty grip can be filled in place.
  const blankRow = (x) => needsSong(x) && emptyTab(toFile(x))
  function catalogRow(l, x, label, selected, nested = false, folder) {
    const title = nameOf(x)
    const issue = trouble(l, x)
    const button = make(
      'button',
      {
        className: folder ? 'piece' : nested ? 'partName' : 'musicName',
        title,
        ariaCurrent: String(selected),
        data: { file: l.id, piece: x.id, ...(folder && { item: x.id }) },
        onclick: () => {
          if (selected && !l.broken && !search.value) namePiece(l, x, row)
          else pick(l, x, folder?.id)
        },
      },
      make('span', { className: nested || folder ? '' : 'label' }, label),
      news.has(placeOf(l, x)) && make('i', { className: 'dot', title: 'New' }),
      issue && make('small', {}, issue),
    )
    if (!issue && !l.broken && needsSong(x)) {
      button.dataset.empty = 'No TAB'
      button.ariaLabel = label
      button.ariaDescription = 'No TAB'
    }
    button.classList.toggle('fault', !!issue)
    const row = make('div', { className: 'catalogRow' }, button)
    if (!l.broken) {
      const kind = x.rest?.variationOf ? 'version' : standalone(l) ? 'file' : 'lesson'
      row.append(fileActions(l, x, label, kind))
      button.setAttribute('aria-keyshortcuts', 'F2')
      button.onkeydown = (event) => {
        if (event.key !== 'F2') return
        event.preventDefault()
        namePiece(l, x, row)
      }
    }
    if (folder?.l === l && !l.broken) draggable(row, l, x)
    return row
  }
  function pieceGroup(l, root, children, hits, folder) {
    const title = nameOf(root)
    const selected = (x) => l === lesson() && x === item() &&
      (folder ? folder.id === expanded : !listedInFolder(l, x))
    const active = [root, ...children].find(selected)
    const group = make('div', {
      className: 'pieceGroup',
      data: { active: !!active },
    })
    group.append(catalogRow(l, root, title, selected(root), false, folder))
    const parts = hits ?? children
    const canAdd = active && !l.broken && !active.raw && !needsSong(active) && !search.value.trim()
    if (parts.length || canAdd) {
      const branch = make('div', { className: 'branches', role: 'group', ariaLabel: title })
      const prefix = title + ' · '
      for (const part of parts) {
        const full = nameOf(part)
        const label = full.startsWith(prefix) ? full.slice(prefix.length) || full : full
        branch.append(catalogRow(l, part, label, selected(part), true, folder))
      }
      if (canAdd) branch.append(make('button', {
        className: 'addVersion',
        onclick: () => newVersion(l, active),
      }, 'Add version'))
      group.append(branch)
    }
    return group
  }
  function grouped(l, items, matches, folder) {
    const rows = []
    const roots = new Map(
      items.filter((x) => !x.rest?.variationOf).map((x) => [x.id, []]),
    )
    for (const x of items) roots.get(x.rest?.variationOf)?.push(x)
    for (const x of items) {
      if (roots.has(x.rest?.variationOf)) continue
      const children = roots.get(x.id) ?? []
      const hits = matches(nameOf(x))
        ? undefined
        : children.filter((part) => matches(nameOf(part)))
      if (!hits || hits.length) rows.push(pieceGroup(l, x, children, hits, folder))
    }
    return rows
  }
  let shownLinks = new Set()
  const listedInFolder = (l, x) => shownLinks.has(placeOf(l, x))

  function folderRow(folder, matches, query) {
    const { l, id, name, links } = folder
    const visible = l ? visibleItems(l) : []
    const byName = matches(name)
    const filter = (x) => byName || matches(nameOf(x))
    if (!byName && !visible.some(filter) && !links.some(({ x }) => filter(x))) return
    const isOpen = query ? !byName || expanded === id : expanded === id
    const head = make(
      'button',
      {
        className: 'category',
        ariaExpanded: String(isOpen),
        data: { file: id },
        onclick: () => {
          expanded = isOpen ? undefined : id
          adding = undefined
          if (query) resetSearch()
          side()
          folderButton(id)?.focus({ preventScroll: true })
          folderButton(id)?.scrollIntoView({ block: 'nearest', container: 'nearest' })
        },
      },
      make('span', { className: 'label' }, name),
      icon(chevron),
    )
    const section = make('section', { className: 'folder' },
      make('div', { className: 'folderHeading' }, head))
    if (!isOpen) return section
    const body = make('div', { className: 'folderBody' })
    if (l) body.append(...grouped(l, visible, (title) => byName || matches(title), folder))
    for (const { l: source, x } of links) {
      if (!filter(x)) continue
      if (expanded === id) shownLinks.add(placeOf(source, x))
      body.append(pieceGroup(source, x, [], undefined, folder))
    }
    if (l?.broken)
      body.append(make('p', { className: 'unread' }, 'Unable to read this folder. Your file is unchanged.'))
    const faults = l?.broken ? [{ message: l.broken.why }] :
      visible.filter((x) => trouble(l, x)).map((x) => ({ title: nameOf(x), message: trouble(l, x) }))
    if (faults.length) body.append(repair(l, faults))
    if (id !== 'favorites' && !query) {
      const more = make('button', {
        className: 'more',
        ariaHasPopup: 'dialog',
        onclick: () => {
          if (adding) return ask()
          addingTo = l ?? create([], name, id)
          filling = undefined
          ask('choose')
        },
      }, 'Add lesson')
      const actions = make('select', {
        className: 'folderActions',
        ariaLabel: 'Folder actions for ' + name,
      })
      actions.add(new Option('Edit', ''))
      if (!l?.broken) actions.add(new Option('Rename folder', 'rename'))
      if (l?.items.length) actions.add(new Option('Download folder', 'download'))
      if (!l?.broken) actions.add(new Option('Delete folder', 'delete'))
      actions.onchange = () => {
        const action = actions.value
        actions.value = ''
        if (action === 'rename') nameLesson(l ?? folder, head.parentElement)
        if (action === 'download') downloadSet(l)
        if (action === 'delete' && confirm('Delete “' + name + '”? Lessons stored here will be deleted. Linked music stays in its original location.')) {
          const restoreLinks = api.removeGroup(id)
          if (l) drop(l, restoreLinks)
          else toast('Folder removed. Linked lessons are still saved.', 'Undo', restoreLinks)
        }
      }
      body.append(make('div', { className: 'folderTools' }, !l?.broken && more, actions))
    }
    section.append(body)
    return section
  }
  const folderButton = (id) =>
    [...$('pieceRows').querySelectorAll('.folder .category')].find((b) => b.dataset.file === id)

  function catalogRows() {
    const query = search.value.trim().toLowerCase()
    const matches = (name) => name.toLowerCase().includes(query)
    shownLinks = new Set()
    const rows = folders().map((f) => folderRow(f, matches, query)).filter(Boolean)
    for (const l of lessons) {
      if (!standalone(l)) continue
      const items = visibleItems(l)
      const parents = new Set(items.map((x) => x.rest?.variationOf))
      // Don't repeat a single lesson immediately below its open folder.
      const rest = items.filter((x) => parents.has(x.id) || !listedInFolder(l, x))
      rows.push(...grouped(l, rest, matches))
    }
    const shelfLink = (filter, title) => make(
      'button',
      { className: 'shelfLink', ariaHasPopup: 'dialog', onclick: () => api.openShelf(filter) },
      title,
    )
    if (!query && !$('librarySearch').hidden)
      rows.unshift(shelfLink('all', 'All music'), shelfLink('recent', 'Recently played'))
    if (!query && keep.prefs.get('library', {}).archived?.length)
      rows.push(shelfLink('archived', 'Archived'))
    if (rows.length) return rows
    if (query)
      return [
        make('div', { className: 'noResults', role: 'status' },
          make('strong', {}, 'No matches'),
          make('button', { onclick: clearSearch }, 'Clear search')),
      ]
    return [
      make(
        'div',
        { id: 'emptyCatalog' },
        make('button', { onclick: () => api.importMusic() }, 'Upload song'),
        make('button', { onclick: () => {
          show(newFile(true).id)
          api.askAboutPiece()
        } }, 'Copy for agent'),
        keep.place.temporary &&
          make('p', {}, 'Download your work before closing this tab.'),
      ),
    ]
  }
  function newVersion(l, x) {
    app.keep()
    const source = toFile(x)
    const items = l.items.map(toFile)
    let title
    if (singleFile(l)) {
      const names = new Set(l.items.map(nameOf))
      let n = 1
      do title = 'Version ' + n++
      while (names.has(title))
    }
    const copy = variation(items, source, structuredClone(source), title)
    view = viewFor(l)
    const added = insert(l, fromFile(copy))
    const row = currentRow()
    if (row) namePiece(l, added, row.parentElement)
  }
  function drop(l, restoreLinks) {
    app.keep()
    const at = lessons.indexOf(l)
    const unsavedPreview = starter === l && !sending.has(l.id)
    if (starter === l) starter = undefined
    lessons = lessons.filter((x) => x !== l)
    clearTimeout(waiting.get(l.id))
    waiting.delete(l.id)
    if (!unsavedPreview) queue(l.id, () => keep.remove(l.id).catch((e) => {
      if (!lesson(l.id)) {
        lessons.splice(at, 0, l)
        restoreLinks?.()
        api.refreshLibrary()
      }
      toast(e.message)
    }))
    if (open === l.id) {
      example = app.start(blank)
      show('examples')
    }
    browse('library')
    api.refreshLibrary()
    deleted(l, at, restoreLinks)
  }
  function deleted(l, at, restoreLinks) {
    toast(`Deleted “${displayName(l.name)}”.`, 'Undo', () => {
      // An agent may have made one with that name since. Then both go together.
      lessons = lessons.filter((x) => x.id !== l.id)
      // A pending save on the old object must not put its revision on the
      // restored document after the queued delete has finished.
      const restored = { ...l }
      delete restored.rev
      delete restored.broken
      lessons.splice(at, 0, restored)
      restoreLinks?.()
      save(restored, 0)
      show(l.id)
      api.refreshLibrary()
    })
  }
  function create(items = [], baseName = 'Untitled folder', id = 'lesson-' + short()) {
    const names = folders().filter((f) => f.id !== id).map((f) => f.name)
    let name = baseName
    for (let n = 2; names.includes(name); n++) name = baseName + ' ' + n
    const l = { id, name, created: Date.now(), items }
    lessons.push(l)
    save(l, 0)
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
      download: displayName(l.name).replace(/[^a-zA-Z0-9_-]+/g, '-') + '.json',
    })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  function blankLesson(l) {
    let n = 1
    while (l?.items.some((x) => nameOf(x) === 'Lesson ' + n)) n++
    return fromFile({
      id: 'item-' + short(), title: 'Lesson ' + n, draft: true,
      play: 'notes', frets: Array(6).fill(null),
    })
  }
  function newFile(preview = false) {
    // A file starts as its own playable draft. Its versions keep their own
    // bookmarks and share the same document as the original.
    const names = new Set(lessons.flatMap((l) => [displayName(l.name), ...l.items.map(nameOf)]))
    let title = 'Untitled'
    for (let n = 2; names.has(title); n++) title = 'Untitled ' + n
    const draft = { ...blankLesson(), title }
    const id = 'file-' + crypto.randomUUID()
    // Opening an empty workspace alone must not create files in storage.
    if (preview) {
      starter = { id, name: title, created: Date.now(), items: [draft] }
      lessons.push(starter)
      return starter
    }
    return create([draft], title, id)
  }
  $('newPiece').onclick = () => {
    // A first edit can still be waiting for its save. Only reuse a draft
    // if it is still empty after capturing what is on the fretboard.
    app.keep()
    const l = [starter, lesson()].find((file) =>
      singleFile(file) && !file.broken && file.items.length === 1 &&
      placeholderTitle(toFile(file.items[0])),
    ) ?? newFile()
    const draft = l.items[0]
    if (l === starter) save(l, 0)
    show(l.id)
    namePiece(l, draft, currentRow().parentElement)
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
    if (lesson()) {
      const linked = item() && listedInFolder(lesson(), item())
      workspace = { id: open, folder: linked ? expanded : undefined }
    }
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
    const x = l === lesson() ? item() : undefined
    return invitation({
      words,
      trouble: faults.filter((f) => !x || !f.title || f.title === nameOf(x)),
      piece: x && toFile(x),
      target: { set: l.id, folderName: l.name, rev: l.rev, pieceId: x?.id },
    })
  }
  function draggable(box, l, x) {
    box.draggable = true
    box.ondragstart = (e) => {
      e.dataTransfer.setData('application/x-fretroom-lesson', placeOf(l, x))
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
        (y) => placeOf(l, y) === e.dataTransfer.getData('application/x-fretroom-lesson'),
      )
      if (from < 0) return side()
      const [moved] = l.items.splice(from, 1)
      if (moved !== x) l.items.splice(l.items.indexOf(x) + under(e), 0, moved)
      else l.items.splice(from, 0, moved)
      save(l)
      side()
    }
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
      ? `Repair the file of my folder “${displayName(l.name)}”.`
      : `Repair ${all} in my folder “${displayName(l.name)}”.`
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
          filling ? 'Add music to “' + nameOf(filling) + '”' : 'Add a lesson to “' + displayName(l.name) + '”',
        ),
        ...(!filling ? [choice('blank', 'Blank lesson', '', () => {
          const x = insert(l, blankLesson(l))
          openAdded(l, x)
          const row = currentRow()
          if (row) namePiece(l, x, row.parentElement)
        })] : []),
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
            api.importMusic(filling ? undefined : l.id)
            ask()
          },
        ),
        ...own.map((entry) =>
          choice(entry.id, entry.title, entry.note, () => add(l, entry)),
        ),
        ...(filling && standalone(l) ? [] : [
          choice('agent', 'Ask AI', 'Describe what you want to learn', () => ask('agent'), true),
        ]),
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
            item() && l === lesson() ? 'Includes this lesson only.' : 'No private music included.',
          ),
          words,
          copying('Copy request', () => textFor(l, words.value.trim(), [])),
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
  function openAdded(l, x) {
    if (l === lesson()) return
    on[l.id] = x.id
    show(l.id)
  }
  function add(l, entry) {
    const was = on[l.id]
    const draft = filling
    let x
    if (draft) {
      if (item() !== draft || !blankRow(draft)) return ask()
      app.keep()
      x = { ...pieceOf(entry), id: draft.id }
      if (draft.rest?.variationOf) x.rest = { ...x.rest, variationOf: draft.rest.variationOf }
      if (!placeholderTitle(toFile(draft))) x.title = draft.title
      l.items[l.items.indexOf(draft)] = x
      adding = undefined
      save(l, 0)
      stage(x.id)
    } else {
      x = insert(l, pieceOf(entry))
      openAdded(l, x)
    }
    if (own.includes(entry)) return ($('toast').hidden = true)
    toast('Added “' + nameOf(x) + '”.', 'Undo', () => {
      const at = l.items.indexOf(x)
      if (at < 0) return
      if (l === lesson()) app.keep()
      l.items.splice(at, 1, ...(draft ? [draft] : []))
      save(l)
      if (open === l.id && on[l.id] === x.id) stage(was)
      else side()
    })
  }
  function startLesson(what) {
    addingTo = lesson()
    filling = item()
    ask(what)
  }
  $('fillLesson').onclick = () => api.importMusic()
  function ask(what) {
    adding = what
    question()
    if (!what) return (filling ? $('fillLesson') : $('list').querySelector('.more'))?.focus()
    panel
      .querySelector(what === 'agent' ? 'textarea' : 'button')
      .focus({ preventScroll: true })
  }
  // What it says is only written anew for another question, so that nothing gets lost that
  // somebody has begun.
  let asked
  function question() {
    const l = addingTo
    if (!l || l.broken || lesson(l.id) !== l || (filling && filling !== item())) adding = undefined
    const what = adding,
      now = what && [l.id, what, filling?.id].join()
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
    const button = !filling && $('list').querySelector('.more')?.getBoundingClientRect(),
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
    dismissActions()
    const entering = $('list').dataset.mode !== view
    const top = entering ? 0 : $('pieceRows').scrollTop
    $('list').dataset.mode = view
    $('pieceRows').replaceChildren(...(view === 'examples' ? examples() : catalogRows()))
    $('examplesTitle').hidden = view !== 'examples'
    $('libraryFoot').hidden = view === 'examples'
    $('newPiece').hidden = view === 'examples'
    $('libraryTools').hidden = !$('librarySearch').hidden
    $('startSearch').hidden = view !== 'library' || !lessons.length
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

  }

  /* ----------------------------------------------------- what is on the stage */

  const pieceOf = ({ key, fields, sheet }) => app.start({ key, fields, sheet })
  const blank = { key: 'board.empty', style: 'pick', kind: 'acoustic' }
  function show(id, folder) {
    app.keep()
    open = id
    view = id === 'examples' ? 'examples' : viewFor(lesson())
    if (folder) expanded = folder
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
    remember(l, x)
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
  function deleteFromSidebar(l, x, kind) {
    // A version can be undone in place. A file can hold other versions,
    // including archived ones that aren't in the current search results.
    if (kind === 'version') return remove(l, x)
    const versions = l.items.filter((y) => y.rest?.variationOf === x.id)
    const dialog = $('deleteChoice')
    const count = versions.length
    const name = nameOf(x)
    $('deleteTitle').textContent = 'Delete “' + name + '”?'
    $('deleteDetail').textContent = count
      ? `This also deletes ${count === 1 ? 'the version saved under it' : 'all ' + count + ' versions'}.`
      : `This will remove the ${kind} from your workspace.`
    $('confirmDelete').textContent = 'Delete ' + kind
    $('cancelDelete').onclick = () => dialog.close()
    $('confirmDelete').onclick = () => {
      dialog.close()
      if (
        lesson(l.id) !== l || l.broken || !l.items.includes(x) || nameOf(x) !== name ||
        l.items.some((y) => y.rest?.variationOf === x.id && !versions.includes(y))
      )
        return toast('This ' + kind + ' changed. Review it before deleting.')
      // Older libraries keep multiple unrelated files in a single document.
      if (kind === 'file' && l.items.every((y) => y === x || versions.includes(y))) drop(l)
      else remove(l, x, versions)
    }
    dialog.showModal()
  }
  function remove(l, x, versions = []) {
    app.keep()
    const before = l.items
    const removed = new Set([x, ...versions])
    const active = item()
    l.items = before.filter((y) => !removed.has(y))
    save(l, 0)
    if (removed.has(active)) {
      const visible = visibleItems(l)
      const parent = visible.find((y) => y.id === x.rest?.variationOf)
      const after = new Set(before.slice(before.indexOf(x) + 1))
      const next = parent ?? visible.find((y) => after.has(y)) ?? visible.at(-1)
      select(next?.id)
    }
    api.refreshLibrary()
    toast(`Removed “${nameOf(x)}”.`, 'Undo', () => {
      if (lesson(l.id) !== l || l.broken) return toast('The original file is unavailable.')
      before.forEach((y, at) => {
        if (removed.has(y) && !l.items.some((z) => z.id === y.id)) l.items.splice(at, 0, y)
      })
      save(l, 0)
      if (open === l.id && removed.has(active)) select(active.id)
      api.refreshLibrary()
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
    menuKeys(button, list, fold)
    addEventListener('pointerdown', (e) => {
      if (!list.contains(e.target) && !button.contains(e.target)) fold()
    })
    return fold
  }
  function menuKeys(button, list, fold) {
    list.onkeydown = (e) => {
      const all = [...list.querySelectorAll('button')],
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
    const first = l.items.length === 1 && l.items[0]
    let x
    if (first && emptyLesson(toFile(first))) {
      x = { ...piece, id: first.id }
      if (!/^Lesson \d+$/.test(first.title)) x.title = first.title
      l.items[0] = x
      save(l, 0)
    } else x = insert(l, piece)
    toast(`Added to “${displayName(l.name)}”.`, 'Open', () => {
      on[l.id] = x.id
      show(l.id)
    })
  }
  const foldLessons = menu($('keep'), $('lessons'), () => [
    row('My Pieces', () => api.saveExample()),
    ...lessons.filter((l) => singleFile(l) &&
      l.items.length === 1 && emptyLesson(toFile(l.items[0])))
      .map((l) => row(nameOf(l.items[0]), () => put(l))),
    ...folders()
      .filter((f) => f.id !== 'favorites' && !f.l?.broken)
      .map(({id, name, l}) => row(name, () => put(l ?? create([], name, id)))),
    last(plus, 'New folder', () => put(create())),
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
        ...(item() ? [last(pencil, 'Rename this', renameItem)] : []),
        ...(item() && !l.broken
          ? [
              ...(blankRow(item())
                ? [
                    row('Write TAB or pick an example', () => startLesson('choose')),
                    row('Add version', () => newVersion(l, item())),
                  ]
                : [
                    row('Upload song', () => api.importMusic()),
                    row('Copy for agent', api.askAboutPiece),
                  ]),
              row('History', api.showHistory),
              last(plus, 'Save a copy', () => {
                app.keep()
                const x = item()
                const copy = { ...structuredClone(x), title: nameOf(x) + ' (copy)' }
                if (standalone(l)) {
                  if (copy.rest) delete copy.rest.variationOf
                  const doc = create([copy], copy.title, 'file-' + crypto.randomUUID())
                  show(doc.id)
                } else insert(l, copy)
              }),
              standalone(l)
                ? row('Download file', () => downloadSet(singleFile(l)
                    ? l : { name: nameOf(item()), items: family(l, item()) }))
                : row('Delete lesson', () => remove(l, item())),
            ]
          : []),
        ...(l.items.length && !standalone(l) && !l.broken
          ? [row('Download folder', () => downloadSet(l))]
          : []),
      ]
    return [
      ...($('play').hidden ? [] : [row('Copy example for agent', api.askAboutPiece)]),
      ...catalog.flatMap((c) => [
        make('h3', {}, c.title),
        ...c.items.map((entry) =>
          row(entry.title, () => choose(entry), entry.id === now),
        ),
      ]),
    ]
  })
  function renameItem() {
    const l = lesson(),
      x = item()
    $('choose').hidden = true
    rename($('naming'), nameOf(x), (name) => {
      $('naming').replaceChildren()
      $('choose').hidden = false
      if (name === nameOf(x)) return
      if (standalone(l) && l.items[0] === x && l.name === x.title) l.name = name
      x.title = name
      if (item() === x) $('title').textContent = nameOf(x)
      save(l)
      side()
    })
  }

  // The lessons that are there already, now that everything else is.
  try {
    // Firebase has already read complete, current documents. Older revisions
    // are only needed to undo an edit or merge changes into an open file.
    const now = keep.initial ?? await keep.list()
    const versions = keep.initial ? null : await past(now)
    delete keep.initial
    const changes = now.flatMap((l) => adopt(l, versions ? versions.get(l.id) : [l]))
    // What else has changed is what they have asked for.
    say(changes.filter((c) => ['kept', 'both'].includes(c.kind)))
  } catch (e) {
    if (keep.cloud) throw e
    toast(e.message)
  }

  const api = {
    displayName,
    prefs: keep.prefs,
    temporary: keep.place.temporary,
    cloud: keep.cloud,
    syncState: keep.syncState,
    earlier: keep.earlier,
    isStandalone: (id) => standalone(lesson(id)),
    folders,
    // The same map for the sidebar and connected assistants. Linked lessons
    // always carry their source IDs and revision, even when titles coincide.
    directory() {
      const sets = api.library()
      const files = new Map(sets.map((s) => [s.id, s]))
      const { archived = [] } = keep.prefs.get('library', {})
      const address = (file, piece) => ({
        set: file.id, pieceId: piece.id, rev: file.rev, title: piece.title,
        play: piece.play,
        ...piece.description,
        ...(piece.empty && { empty: true }),
        ...(piece.variationOf && { variationOf: piece.variationOf }),
        ...(file.id === open && piece.id === on[open] && { current: true }),
      })
      const contents = (file) => file.pieces
        .filter((p) => !archived.includes(file.id + '/' + p.id))
        .map((p) => address(file, p))
      return {
        folders: folders().filter((f) => f.id !== 'favorites').map(({ id, name, l, links }) => ({
          set: id, name, rev: l ? l.rev : 'links:' + name,
          lessons: [
            ...(l ? contents(files.get(id)) : []),
            ...links.map(({l, x}) => {
              const file = files.get(l.id)
              return address(file, file.pieces.find((p) => p.id === x.id))
            }),
          ],
        })),
        standalone: sets.filter((s) => api.isStandalone(s.id)).flatMap(contents),
        sets, ...api.collections(),
      }
    },
    folderNames: () => lessons.filter((l) => !standalone(l)).map(({ id, name }) => ({ id, name: displayName(name) })),
    download: downloadSet,
    async start() {
      await installLibrary(api, app, keep)
      // Reveal the bookmark after the library has finished loading.
      side()
      reveal()
      keep.subscribe?.(look)
    },
    /** Explicit destinations win over the user's most recent workspace. */
    first(query, link) {
      if (keep.place.resumeLocal && !keep.cloud)
        query = new URLSearchParams(keep.place.resumeLocal)
      // Also for whoever comes to the examples from a lesson.
      example = link ? app.start(link) : pieceOf(catalog[0].items[0])
      let l = lesson(query.get('lesson'))
      let selected = query.get('item')
      const home = !location.hash || ['#my-music', '#my-pieces'].includes(location.hash)
      if (!link && !query.has('lesson') && !query.has('item') && !keep.place.importing &&
        (keep.place.openUpload || (location.hash === '#paste' && !lessons.length))) {
        l = newFile(true)
      } else if (!link && home && !query.has('lesson') && !query.has('item') && !keep.place.importing) {
        const last = keep.prefs.get('lastPiece')
        let newest = -1
        for (const doc of lessons) {
          if (doc.broken) continue
          for (const piece of visibleItems(doc)) {
            const exact = doc.id === last?.lesson && piece.id === last.item
            const time = exact ? Infinity : keep.prefs.get('played.' + placeOf(doc, piece), 0)
            if (time > newest) {
              newest = time
              l = doc
              selected = piece.id
            }
          }
        }
        if (!l) l = newFile(true)
      }
      if (
        !link &&
        (!l ||
          (query.has('item') &&
            !l.items.some((x) => x.id === query.get('item'))))
      ) {
        if (query.has('lesson') || query.has('item'))
          toast(
            'This music isn’t saved here. Try the original browser or open a backup.',
            'Open backup',
            () => api.importMusic(),
            true,
          )
        unfolded = undefined
        example = app.start(blank)
        return [example]
      }
      if (l) {
        open = l.id
        view = viewFor(l)
        if (l !== starter) seen(l.id)
        const x = l.items.find((y) => y.id === selected) ?? l.items[0]
        on[open] = x?.id
        remember(l, x)
        return x ? [x, placeOf(l, x)] : [{ ...blank, style: 'pick' }]
      }
      view = 'examples'
      if (!phone.matches)
        unfolded = catalog.find((c) =>
          c.items.some((x) => x.id === rowOf(example)),
        )?.id
      return [example]
    },
    showLibrary: () => view === 'examples' && workspace ? backToWorkspace() : browse('library'),
    draw: side,
    leave,
    toast,
    get local() {
      return keep.files
    },
    library() {
      return lessons.map((l) => ({
        id: l.id,
        name: displayName(l.name),
        rev: l.rev,
        pieces: l.items.map((x) => ({
          id: x.id,
          title: nameOf(x),
          play: toFile(x).play,
          ...(x.fields?.music && { description: {
            kind: x.fields.music.kind,
            root: x.fields.music.root,
            family: x.fields.music.family,
            bpm: x.fields.music.bpm,
          } }),
          ...(blankRow(x) && { empty: true }),
          ...(x.rest?.variationOf && { variationOf: x.rest.variationOf }),
        })),
      }))
    },
    async openPiece(id, selected) {
      const l = lesson(id)
      if (!l || l.broken) throw Error('Unknown or unavailable folder')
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
    async finishSave(id) {
      if ((starter?.id === id || unsaved.has(id)) && !sending.has(id) && lesson(id))
        save(lesson(id), 0)
      if (waiting.has(id) && lesson(id)) write(lesson(id))
      await sending.get(id)
      if (waiting.has(id) || !lesson(id)?.rev || unsaved.has(id))
        throw Error('Couldn’t save this version. Retry before continuing.')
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
        acceptDraft(next)
        if (!display) {
          if (open === doc.id) $('title').textContent = item() ? nameOf(item()) : displayName(next.name)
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
      if (written(x) === was || (starter === l && emptyLesson(toFile(x)))) return
      if (x.rest?.draft && !blankRow(x)) delete x.rest.draft
      else if (blankRow(x) && x.rest?.draft !== false)
        x.rest = { ...x.rest, draft: true }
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
    get preview() {
      return !!starter && starter === lesson()
    },
    address() {
      return { lesson: open, ...(on[open] && { item: on[open] }) }
    },
  }
  return api
}
