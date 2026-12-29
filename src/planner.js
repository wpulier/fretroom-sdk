import { checkPerformance, resolveMusic } from './guitar.js'

let models
self.onmessage = ({ data: { id, args, base, specs } }) => {
  if (specs) {
    models = specs
    return
  }
  const result = resolveMusic(...args)
  if (base && models && result.ok) {
    try {
      const issues = checkPerformance(result.arrangement, base, models)
      if (issues.length)
        return self.postMessage({ id, result: { ok: false, issues } })
      // The main thread still builds its sampler, but need not pose every
      // attack again. Never skip probing on fallback or for another score.
      result.checked = true
    } catch (error) {
      return self.postMessage({
        id,
        result: {
          ok: false,
          issues: [{ code: 'SCORE', message: error.message, applied: false }],
        },
      })
    }
  }
  self.postMessage({ id, result })
}
