// Where lessons live. The website keeps them in the browser. `start.py` keeps each one in
// a file of its own, where an agent can write one too. `space.json` says which it is.

import { cloudKeep } from './cloud.js'

const key = 'fretroom.lessons'

/** What the browser keeps, or nothing where it is switched off. */
function shelf() {
  try {
    return globalThis.localStorage
  } catch {}
}

/**
 * `list()` gives every lesson as `{ id, name, created, items, rev }`. `put(lesson)` keeps
 * one and gives back its new `rev`, or `{ conflict: true }` when somebody else has
 * changed it since that `rev` was read. `earlier(id)` gives the versions of a lesson as
 * `{ by, name, items, rev }`, the oldest first. They are `by` a `page`, or by any `other`.
 */
export async function openKeep({
  fetch = (...asked) => globalThis.fetch(...asked),
  storage = shelf(),
  onUnavailable,
} = {}) {
  // Revalidate the ZIP version and digest on every visit, including after a release.
  const place = await fetch('space.json', { cache: 'no-cache' }).then(
    (answer) => answer.json(),
  )
  if (place.cloud && !place.files) {
    try {
      const cloud = await cloudKeep(place)
      if (cloud) return cloud
    } catch {
      await onUnavailable?.()
      place.offline = true
    }
  }
  if (!place.files) {
    // With storage disabled an incoming score should still be playable.
    // Never substitute a blank shelf for an existing read-only library.
    let existing
    try {
      existing = storage.getItem(key)
      if (!existing) {
        storage.setItem('fretroom.probe', '1')
        storage.removeItem?.('fretroom.probe')
      }
    } catch {
      if (!existing) {
        const memory = new Map()
        storage = {
          getItem: (k) => memory.get(k) ?? null,
          setItem: (k, v) => memory.set(k, v),
        }
        place.temporary = true
      }
    }
  }
  return {
    prefs: preferences(storage),
    place,
    files: place.files,
    ...(place.files ? files(fetch) : browser(storage)),
  }
}

export function preferences(storage = shelf(), prefix = 'fretroom.studio.') {
  return {
    get(key, fallback) {
      try {
        return JSON.parse(storage.getItem(prefix + key)) ?? fallback
      } catch {
        return fallback
      }
    },
    set(key, value) {
      try {
        storage.setItem(prefix + key, JSON.stringify(value))
        return true
      } catch {
        return false
      }
    },
  }
}

const most = 20
function files(get) {
  const fetch = (...asked) =>
    get(...asked).catch(() => {
      throw Object.assign(
        Error('Fretroom has stopped. Open it again to keep your changes.'),
        { stopped: true },
      )
    })
  return {
    async list() {
      const answer = await fetch('lessons')
      if (!answer.ok) throw Error('Your lessons could not be read.')
      return answer.json()
    },
    async put({ id, rev, file, broken, ...lesson }) {
      const body = JSON.stringify(lesson, null, 2) + '\n'
      const answer = await fetch('lessons/' + id, {
        method: 'PUT',
        headers: rev ? { 'If-Match': rev } : {},
        body,
        // It arrives even when the page is closed. Browsers do that up to 64 kB.
        keepalive: body.length < 20000,
      })
      if (answer.status === 409) return { conflict: true }
      if (!answer.ok) throw Error('This lesson could not be saved.')
      return answer.json()
    },
    async remove(id) {
      const answer = await fetch('lessons/' + id, { method: 'DELETE' })
      if (!answer.ok && answer.status !== 404) throw Error('This file could not be deleted.')
    },
    async earlier(id) {
      const answer = await fetch('lessons/' + id + '/earlier')
      return answer.ok ? answer.json() : []
    },
  }
}

function browser(storage) {
  const read = () => {
    try {
      const raw = storage.getItem(key)
      const all = raw == null ? [] : JSON.parse(raw)
      if (
        !Array.isArray(all) ||
        all.some(
          (x) => !x || typeof x.id !== 'string' || !Array.isArray(x.items),
        )
      )
        throw Error()
      return all
    } catch {
      throw Error(
        'This browser’s saved library could not be read. Your original data has been left in place.',
      )
    }
  }
  const write = (all) => {
    try {
      storage.setItem(key, JSON.stringify(all))
    } catch {
      throw Error(
        'There isn’t enough browser storage. Download your music before freeing space and trying again.',
      )
    }
  }
  // Only this page and its other windows write here.
  const known = new Map(),
    wrote = new Map()
  const history = preferences(storage, 'fretroom.history.')
  function note({ id, name, items, rev }) {
    const versions = known.get(id) ?? history.get(id, [])
    known.set(id, versions)
    if (versions.at(-1)?.rev === rev) return
    const next = { by: 'page', name, items, rev }
    const saved = [...versions, next].slice(-most)
    known.set(id, saved)
    // The current document is already durable. Keep only the earlier snapshots.
    const past = saved.slice(0, -1)
    while (past.length && !history.set(id, past)) past.shift()
    if (!past.length) history.set(id, [])
  }
  return {
    async list() {
      const all = read()
      all.forEach(note)
      return all
    },
    earlier: async (id) => known.get(id) ?? [],
    /**
     * It is there at once, so that whoever leaves takes it along. Another window that
     * writes at the same moment goes over it, and that shows a moment later.
     */
    async put(lesson, leaving) {
      const kept = put(lesson)
      if (kept.conflict || leaving) return kept
      await new Promise((done) => setTimeout(done, 100))
      const { id } = lesson,
        there = read().find((l) => l.id === id)
      // Somebody may have deleted it by now, but not when it is new.
      if (there ? there.rev === wrote.get(id) : lesson.rev)
        return { rev: wrote.get(id) }
      known.set(
        id,
        known.get(id).filter((v) => v.rev !== kept.rev),
      )
      return { conflict: true }
    },
    remove: async (id) => write(read().filter((l) => l.id !== id)),
  }
  function put({ id, rev, ...lesson }) {
    const all = read(),
      at = all.findIndex((l) => l.id === id)
    // This page may have written it again before it heard of the last time.
    // Two first links can open in separate tabs before either sees My Music.
    // A missing revision must not allow replacing the other tab's new library.
    if (all[at] && ![rev, wrote.get(id)].includes(all[at].rev))
      return { conflict: true }
    const next = Math.random().toString(36).slice(2, 10)
    all.splice(at < 0 ? all.length : at, 1, { id, ...lesson, rev: next })
    write(all)
    wrote.set(id, next)
    note({ ...lesson, id, rev: next })
    return { rev: next }
  }
}

/* ------------------------------------------------ what a person and an agent change */

// What becomes of one thing that both can change. `past` is what it was in each version.
// `kept` is somebody's own over a copy that is older than what they made of it.
function judge({ mine, theirs, past, by }) {
  if (mine === theirs) return 'same'
  const saved = past.at(-1)?.what,
    last = past.findLastIndex((v) => v.by === 'other')
  const touched = past.slice(last + 1).some((v) => v.what !== past[last]?.what)
  // Another window has always seen the newest version. An agent may not have.
  const old =
    by === 'other' &&
    (theirs === undefined || past.slice(0, -1).some((v) => v.what === theirs))
  if (mine === saved) return old && touched ? 'kept' : 'theirs'
  if (theirs === saved) return 'mine'
  return old || theirs === undefined ? 'kept' : 'both'
}
/** The name of a lesson that has one here and another one there. */
export const sameName = (mine, theirs, versions, by = 'other') => {
  const past = versions.map((v) => ({ by: v.by, what: v.name }))
  const all = { mine, theirs, past, by }
  return ['theirs', 'same'].includes(judge(all)) ? theirs : mine
}

/**
 * The pieces of a lesson that has changed here and in its file. `versions` are the ones
 * before `theirs`, which is by an agent or whoever else, or by another window: `page`.
 * `content` says what is in a piece, without its id. Every item has one. `bad` says of one
 * of `mine` that it cannot be played. Any other takes its place then, and is `repaired`.
 *
 * `changes` says what happened to which piece, for whoever wants it otherwise.
 */
export function merge({
  mine,
  theirs,
  versions,
  by = 'other',
  content = ({ id, ...rest }) => JSON.stringify(rest),
  title = (item) => item.title,
  bad = () => false,
}) {
  const find = (list, id) => list.find((x) => x.id === id)
  const what = (list, id) => {
    const item = find(list, id)
    return item && content(item)
  }
  // The order of the pieces that both have.
  const both = new Set(mine.map((x) => x.id).filter((id) => find(theirs, id)))
  const order = (list) =>
    list
      .map((x) => x.id)
      .filter((id) => both.has(id))
      .join(' ')
  const own = judge({
    ...{ mine: order(mine), theirs: order(theirs), by },
    past: versions.map((v) => ({ by: v.by, what: order(v.items) })),
  })
  const [first, second] = ['theirs', 'both'].includes(own)
    ? [theirs, mine]
    : [mine, theirs]
  // What only one of them has stays behind the piece that it stood behind.
  const ids = first.map((x) => x.id)
  for (const [i, { id }] of second.entries()) {
    if (ids.includes(id)) continue
    const before = second.slice(0, i).findLast((x) => ids.includes(x.id))
    ids.splice(before ? ids.indexOf(before.id) + 1 : 0, 0, id)
  }

  const items = [],
    changes = []
  for (const id of ids) {
    const [m, t] = [find(mine, id), find(theirs, id)]
    const judged = judge({
      ...{ mine: what(mine, id), theirs: what(theirs, id), by },
      past: versions.map((v) => ({ by: v.by, what: what(v.items, id) })),
    })
    const verdict =
      ['kept', 'both'].includes(judged) && m && t && bad(m) ? 'theirs' : judged
    const say = (kind, more) =>
      changes.push({ kind, id, title: title(m ?? t), ...more })
    if (verdict === 'theirs' || (verdict === 'both' && !m)) {
      if (t) items.push(t)
      if (!m) say('added')
      else if (t)
        say('changed', {
          ...{ before: m, theirs: t },
          ...(verdict !== judged && { repaired: true }),
        })
      else say('removed', { before: m, at: mine.indexOf(m) })
      continue
    }
    if (m) items.push(m)
    if (verdict === 'kept' && m) say('kept', { ...(t && { theirs: t }) })
    if (verdict !== 'both') continue
    let n = 2
    while (ids.includes(id + '-' + n)) n++
    const next = {
      ...t,
      id: id + '-' + n,
      title: `${title(t)} (from ${by === 'page' ? 'another window' : 'your agent'})`,
    }
    items.push(next)
    say('both', { theirs: next })
  }
  return { items, changes }
}

/**
 * A lesson with everything in it that its `versions` say, one after the other. An open page
 * has `mine`, `{ name, items }`, and has last seen the version `rev`. Where no page was
 * open, `mine` is the last version that a page wrote.
 */
export function catchUp(versions, { rev, mine, ...how } = {}) {
  let from = versions.findLastIndex((v) =>
    mine ? v.rev === rev : v.by === 'page',
  )
  if (!mine && from < 0)
    return { name: '', items: [], ...versions.at(-1), changes: [] }
  // So much has happened that only the last version counts.
  if (from < 0) from = versions.length - 2
  let { name, items } = mine ?? versions[from],
    changes = []
  const known = versions.slice(0, from + 1)
  for (const theirs of versions.slice(from + 1)) {
    const { by } = theirs
    const made = merge({
      ...{ ...how, mine: items, theirs: theirs.items, versions: known, by },
    })
    name = sameName(name, theirs.name, known, by)
    items = made.items
    // An old copy that comes twice is said once.
    const again = (c) =>
      c.kind === 'kept' && made.changes.some((x) => x.id === c.id)
    changes = changes.filter((c) => !again(c))
    changes.push(...made.changes.map((c) => ({ ...c, by })))
    // A page would have written this down by then.
    known.push(theirs, { by: 'page', name, items })
  }
  return { name, items, changes }
}
