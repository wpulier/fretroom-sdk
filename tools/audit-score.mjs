// Exercise the packaged import worker on an evaluator's private machine.
// The parent only receives the parsed data, never exception text or paths.
import { parentPort, workerData } from 'node:worker_threads'

globalThis.self = {
  postMessage: (value) => parentPort.postMessage(value.error ? null : value),
}
await import('../dist/import-worker.js')
await self.onmessage({ data: workerData })
