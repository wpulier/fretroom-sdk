import {
  collection,
  doc,
  getDocsFromServer,
  onSnapshot,
  runTransaction,
  writeBatch,
} from 'firebase/firestore'

// Preserve the SDK's document format, including nested arrays, rests and fingerings.
export function encode(value, limit) {
  const text = JSON.stringify(value)
  if (text === undefined || new TextEncoder().encode(text).length > limit)
    throw Error(
      'Too large to sync. Download a backup and split the set into smaller parts.',
    )
  return text
}
const keyFor = (key) => 'k-' + encodeURIComponent(key)
function unpack(id, row) {
  const body = JSON.parse(row.body)
  if (!Array.isArray(body?.items) || !row.rev)
    throw Error('Couldn’t read this file. Your saved music is unchanged.')
  return { ...body, id, rev: row.rev, by: 'page' }
}
const musicRow = ({ name, created, items }, prior) => ({
  body: encode({ name, created, items }, 960000),
  rev: crypto.randomUUID(),
  sequence: (prior?.sequence ?? 0) + 1,
})

export function storage(db, uid, status) {
  if (!uid || uid.includes('/')) throw Error('Sign in again.')
  const music = collection(db, 'users', uid, 'music')
  const settings = collection(db, 'users', uid, 'preferences')
  const ref = (id) => doc(music, keyFor(id))
  const history = (id, slot) => doc(ref(id), 'history', String(slot))
  const memory = new Map(),
    dirty = new Map()
  let loaded = new Map()
  const stop = []
  const failedMusic = new Set()
  let writing,
    timer,
    closed = false,
    active = 0,
    queued = false,
    failed = false,
    disconnected = false,
    notify,
    changed = false
  const offline = new Set()
  function requireSession() {
    if (closed) throw Error('Sign in again.')
  }

  // A failed music write stays pending between retries, even after the
  // preference queue drains. Sign-out and beforeunload must agree.
  const pending = () => !!(queued || active || dirty.size || failedMusic.size)
  const syncState = () => {
    if (failed || disconnected || failedMusic.size)
      return 'Couldn’t sync · Download a backup'
    if (offline.size) return 'Waiting for connection…'
    return pending() ? 'Syncing…' : 'Synced'
  }
  const report = () => {
    if (!closed) status(syncState())
  }
  function readMusic(snap) {
    requireSession()
    // A failed decode must not replace the last known revision of any file.
    const next = new Map()
    const result = snap.docs.map((doc) => {
      const id = decodeURIComponent(doc.id.slice(2))
      const row = doc.data()
      next.set(id, row)
      return unpack(id, row)
    })
    loaded = next
    return result
  }
  function applySettings(snap) {
    const present = new Set()
    for (const doc of snap.docs) {
      const key = decodeURIComponent(doc.id.slice(2))
      present.add(key)
      if (!dirty.has(key)) memory.set(key, doc.data().value)
    }
    for (const key of memory.keys())
      if (!present.has(key) && !dirty.has(key)) memory.delete(key)
  }
  function musicChanged(snap) {
    if (snap.docs.length === loaded.size && snap.docs.every((row) =>
      row.data().rev === loaded.get(decodeURIComponent(row.id.slice(2)))?.rev,
    )) return
    if (notify) notify()
    else changed = true
  }
  // The first server snapshot is the initial read. Keep the same listeners
  // through player setup so edits from other devices cannot fall in a gap.
  function watch(source, initial, update) {
    return new Promise((resolve, reject) => {
      let ready = false
      const interrupted = (error) => {
        if (closed) return
        if (!ready) reject(error)
        else {
          disconnected = true
          report()
        }
      }
      const receive = (snap) => {
        if (closed) return
        if (snap.metadata.fromCache) {
          if (ready) {
            offline.add(source)
            report()
          }
          return
        }
        if (offline.delete(source)) report()
        if (snap.metadata.hasPendingWrites) return
        try {
          if (ready) update(snap)
          else {
            resolve(initial(snap))
            ready = true
          }
        } catch (error) {
          interrupted(error)
        }
      }
      stop.push(onSnapshot(source, { includeMetadataChanges: true }, receive, interrupted))
    })
  }
  async function flush() {
    clearTimeout(timer)
    timer = undefined
    if (writing) return writing
    if (closed || !dirty.size) return
    const rows = Array.from(dirty).slice(0, 30)
    const batch = writeBatch(db)
    for (const [key, value] of rows)
      batch.set(doc(settings, keyFor(key)), { value })
    writing = batch
      .commit()
      .then(() => {
        for (const [key, value] of rows)
          if (dirty.get(key) === value) dirty.delete(key)
        if (!dirty.size) failed = false
      })
      .catch(() => {
        failed = true
      })
      .finally(() => {
        writing = null
        if (closed) return
        report()
        if (dirty.size) timer = setTimeout(flush, failed ? 5000 : 50)
      })
    await writing
  }
  const prefs = {
    get(key, fallback) {
      try {
        if (memory.has(key)) return JSON.parse(memory.get(key))
      } catch {}
      return structuredClone(fallback)
    },
    set(key, value) {
      if (closed) return false
      let text
      try {
        text = encode(value, 256000)
      } catch {
        return false
      }
      if (memory.get(key) === text) return true
      memory.set(key, text)
      dirty.set(key, text)
      // Checkpoint the playhead without issuing a database write every second.
      if (!writing) {
        if (!key.startsWith('practice.')) {
          clearTimeout(timer)
          timer = setTimeout(flush, 300)
        } else timer ??= setTimeout(flush, 5000)
      }
      report()
      return true
    },
  }
  return {
    prefs,
    syncState,
    // Include edits from the moment the studio schedules them through the
    // final transaction, even when another save is ahead of them in the queue.
    setStudioPending(value) {
      if (queued === value) return
      queued = value
      report()
    },
    async start() {
      requireSession()
      const [initial] = await Promise.all([
        watch(music, readMusic, musicChanged),
        watch(settings, applySettings, applySettings),
      ])
      requireSession()
      return initial
    },
    async settle(flushEdits) {
      do {
        await flush()
      } while (dirty.size && !failed)
      // The studio may still have a debounced edit. Start its write before
      // checking for sign-out, without resending an active transaction.
      if (!active && !dirty.size && !failedMusic.size) flushEdits?.()
      if (pending())
        throw Error('Wait for sync to finish, then try again.')
    },
    pending,
    flush,
    subscribe(change) {
      requireSession()
      notify = change
      report()
      if (changed) change()
    },
    close() {
      closed = true
      notify = undefined
      clearTimeout(timer)
      for (const cancel of stop) cancel()
      memory.clear()
      dirty.clear()
      loaded.clear()
    },
    async list() {
      requireSession()
      return readMusic(await getDocsFromServer(music))
    },
    async earlier(id) {
      requireSession()
      const current = loaded.get(id)
      if (!current) return []
      if (current.sequence === 1) return [unpack(id, current)]
      const rows = await getDocsFromServer(collection(ref(id), 'history'))
      requireSession()
      return [
        ...rows.docs
          .map((row) => row.data())
          .filter((r) => r.sequence < current.sequence),
        current,
      ]
        .sort((a, b) => a.sequence - b.sequence)
        .map((row) => unpack(id, row))
    },
    async put(piece) {
      requireSession()
      active++
      report()
      try {
        const row = await runTransaction(db, async (tx) => {
          const target = ref(piece.id)
          const previous = (await tx.get(target)).data()
          requireSession()
          if (!previous && piece.rev)
            throw Error(
              'This set was removed on another device. Download a copy to keep your edits.',
            )
          if (previous?.rev !== piece.rev) return null
          const next = musicRow(piece, previous)
          if (previous)
            tx.set(history(piece.id, previous.sequence % 20), previous)
          tx.set(target, next)
          return next
        })
        requireSession()
        if (!row) return { conflict: true }
        loaded.set(piece.id, row)
        failedMusic.delete(piece.id)
        return { rev: row.rev }
      } catch (error) {
        failedMusic.add(piece.id)
        if (!error.code) throw error
        const retry = ['unavailable', 'aborted', 'deadline-exceeded'].includes(
          error.code,
        )
        throw Object.assign(
          Error(
            retry
              ? 'Connection interrupted. Retrying your save…'
              : 'Couldn’t sync this music. Download a backup before closing.',
          ),
          { stopped: retry },
        )
      } finally {
        active--
        report()
      }
    },
    async remove(id) {
      requireSession()
      active++
      report()
      try {
        await runTransaction(db, async (tx) => {
          const target = ref(id)
          const prior = (await tx.get(target)).data()
          requireSession()
          if (!prior) return
          if (prior.rev !== loaded.get(id)?.rev)
            throw Error(
              'This set changed on another device. Review it before deleting.',
            )
          for (let i = 1; i <= Math.min(prior.sequence - 1, 20); i++)
            tx.delete(history(id, i % 20))
          tx.delete(target)
        })
        loaded.delete(id)
        failedMusic.delete(id)
      } finally {
        active--
        report()
      }
    },
  }
}
