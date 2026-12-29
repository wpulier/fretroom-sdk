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
const unpack = (id, row) => ({
  ...JSON.parse(row.body),
  id,
  rev: row.rev,
  by: 'page',
})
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
  const loaded = new Map()
  const stop = []
  const failedMusic = new Set()
  let writing,
    timer,
    closed = false,
    active = 0,
    failed = false,
    disconnected = false

  // A failed music write stays pending between retries, even after the
  // preference queue drains. Sign-out and beforeunload must agree.
  const pending = () => !!(active || dirty.size || failedMusic.size)
  const report = () =>
    status(
      failed || disconnected || failedMusic.size
        ? 'Couldn’t sync · Download a backup'
        : active || dirty.size
          ? 'Syncing…'
          : 'Synced',
    )
  const apply = (snap) => {
    for (const change of snap.docChanges()) {
      const key = decodeURIComponent(change.doc.id.slice(2))
      if (dirty.has(key)) continue
      if (change.type === 'removed') memory.delete(key)
      else memory.set(key, change.doc.data().value)
    }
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
      return memory.has(key)
        ? JSON.parse(memory.get(key))
        : structuredClone(fallback)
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
  const interrupted = () => {
    disconnected = true
    report()
  }
  return {
    prefs,
    async start() {
      apply(await getDocsFromServer(settings))
    },
    async settle(flushEdits) {
      do {
        await flush()
      } while (dirty.size && !failed)
      // The studio may still have a debounced edit. Start its write before
      // checking for sign-out, without resending an active transaction.
      if (!pending()) flushEdits?.()
      if (pending())
        throw Error('Wait for sync to finish, then try again.')
    },
    pending,
    flush,
    subscribe(change) {
      stop.push(onSnapshot(settings, apply, interrupted))
      stop.push(
        onSnapshot(
          music,
          { includeMetadataChanges: true },
          (snap) => {
            if (snap.metadata.hasPendingWrites || snap.metadata.fromCache)
              return
            if (
              snap.docs.length !== loaded.size ||
              snap.docs.some(
                (row) =>
                  row.data().rev !==
                  loaded.get(decodeURIComponent(row.id.slice(2)))?.rev,
              )
            )
              change()
          },
          interrupted,
        ),
      )
    },
    close() {
      closed = true
      clearTimeout(timer)
      for (const cancel of stop) cancel()
      memory.clear()
      dirty.clear()
      loaded.clear()
    },
    async list() {
      const rows = await getDocsFromServer(music)
      const result = []
      loaded.clear()
      for (const row of rows.docs) {
        const id = decodeURIComponent(row.id.slice(2))
        loaded.set(id, row.data())
        result.push(unpack(id, row.data()))
      }
      return result
    },
    async earlier(id) {
      const current = loaded.get(id)
      if (!current) return []
      if (current.sequence === 1) return [unpack(id, current)]
      const rows = await getDocsFromServer(collection(ref(id), 'history'))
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
      if (closed) throw Error('Sign in again.')
      active++
      report()
      try {
        const row = await runTransaction(db, async (tx) => {
          const target = ref(piece.id)
          const previous = (await tx.get(target)).data()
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
      if (closed) throw Error('Sign in again.')
      active++
      report()
      try {
        await runTransaction(db, async (tx) => {
          const target = ref(id)
          const prior = (await tx.get(target)).data()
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
