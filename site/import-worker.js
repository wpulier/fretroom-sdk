import { importMusic, checkBudget } from './import-music.js'
import { parseTextTab } from './sdk/guitar.js'

self.onmessage = async ({ data }) => {
  try {
    let result
    if (data.file) {
      const { readScore } = await import('./score-reader.js')
      const bytes = new Uint8Array(await data.file.arrayBuffer())
      result = await readScore(bytes, data.choice, () => import('./gp-reader.js'))
    } else result = importMusic(data, parseTextTab)
    if (!result.choices) checkBudget(result.data)
    self.postMessage(result)
  } catch (e) {
    self.postMessage({ error: e?.message?.slice(0, 480) || 'Could not read the score.' })
  }
}
