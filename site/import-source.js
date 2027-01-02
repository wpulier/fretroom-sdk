// Raw uploads can contain comments and private chat text. Keep them off the
// assistant, sync and export paths. One object per upload, shared by revisions.
const temporary = new Map()
export async function sourceFile(key, blob) {
  if (!key) return
  if (temporary.has(key)) return temporary.get(key)
  try {
    return await new Promise((resolve, reject) => {
      const request = indexedDB.open('fretroom.originals', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('files')
      request.onerror = request.onblocked = () =>
        reject(Error('Storage unavailable'))
      request.onsuccess = () => {
        const db = request.result
        try {
          const tx = db.transaction('files', blob ? 'readwrite' : 'readonly')
          const files = tx.objectStore('files')
          const op = blob ? files.add(blob, key) : files.get(key)
          tx.oncomplete = () => resolve(blob || op.result)
          tx.onabort = () => reject(tx.error)
        } catch (e) {
          reject(e)
        } finally {
          db.close()
        }
      }
    })
  } catch {
    if (blob) temporary.set(key, blob)
  }
}

export async function parseUpload(text, signal, choice) {
  if (signal.aborted) throw Error('Import canceled.')
  const binary = text instanceof Blob
  // Some local browser hosts disable workers. Keep a bounded text-only
  // path for ordinary pieces on these hosts.
  if (typeof Worker !== 'function') {
    if (binary || text.length > 64000)
      throw Error(
        'Choose a shorter piece or open this file in a browser with worker support.',
      )
    const [{ importMusic, checkBudget }, { parseTextTab }] = await Promise.all([
      import('./import-music.js'),
      import('./sdk/guitar.js'),
    ])
    const result = importMusic(text, parseTextTab)
    checkBudget(result.data)
    return result
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./import-worker.js', import.meta.url), {
      type: 'module',
    })
    function finish(result) {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      worker.terminate()
      if (result.error) reject(Error(result.error))
      else resolve(result)
    }
    const timer = setTimeout(
      () => finish({ error: 'Reading took too long. Try a smaller section.' }),
      10000,
    )
    const abort = () => finish({ error: 'Import canceled.' })
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = (e) => finish(e.data)
    worker.onerror = worker.onmessageerror = () =>
      finish({
        error:
          'Could not start the music reader. Reopen the studio and try again.',
      })
    worker.postMessage(binary ? { file: text, choice } : text)
  })
}
