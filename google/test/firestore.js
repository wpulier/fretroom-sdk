// Browser fixture only. Vite injects this into the Playwright response in memory.
// Simulates snapshots and transaction conflicts, never authentication or rules.
const listeners = new Map()
const database = () => JSON.parse(localStorage.getItem('db') || '{}')
export function connectFirestoreEmulator() {}
export const getFirestore = () => ''
export const collection = (...paths) => paths.join('/')
export const doc = collection
function row(path, obj) {
  return { id: path.split('/').at(-1), data: () => obj }
}
function snapshot(path) {
  const docs = Object.entries(database())
    .filter(([key]) => key.slice(0, key.lastIndexOf('/')) === path)
    .map(([key, value]) => row(key, value))
  return {
    docs,
    metadata: {},
    docChanges: () => docs.map((doc) => ({ type: 'added', doc })),
  }
}
export const getDocsFromServer = async (path) => snapshot(path)
export const onSnapshot = (path, options, next) => {
  const cb = typeof options === 'function' ? options : next
  listeners.set(path, cb)
  return () => listeners.delete(path)
}
export function writeBatch() {
  const changes = new Map()
  return {
    get: async (path) => row(path, database()[path]),
    set: (path, value) => changes.set(path, value),
    delete: (path) => changes.set(path, undefined),
    async commit() {
      if (globalThis.failSave)
        throw Object.assign(Error('offline'), { code: 'unavailable' })
      const data = database()
      for (const [key, value] of changes) data[key] = value
      if (!changes.size) return
      localStorage.setItem('db', JSON.stringify(data))
      for (const [path, cb] of listeners) cb(snapshot(path))
    },
  }
}
export async function runTransaction(db, fn) {
  const tx = writeBatch()
  const result = await fn(tx)
  await tx.commit()
  return result
}
