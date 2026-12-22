import { resolveMusic } from './guitar.js'

self.onmessage = ({ data: { id, args } }) => {
  self.postMessage({ id, result: resolveMusic(...args) })
}
