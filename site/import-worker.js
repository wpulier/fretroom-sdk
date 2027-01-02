import { importMusic, checkBudget } from './import-music.js'
import { parseTextTab } from './sdk/guitar.js'

self.onmessage = ({ data }) => {
  try {
    const result = importMusic(data, parseTextTab)
    checkBudget(result.data)
    self.postMessage(result)
  } catch (e) {
    self.postMessage({ error: e.message })
  }
}
