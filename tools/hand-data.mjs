// Load the same embedded hand data as the production bundle in the Node test runner.
import { registerHooks } from 'node:module'
import fs from 'node:fs'
registerHooks({
  load(url, ctx, next) {
    if (
      !url.endsWith('hand.bin?url&inline') &&
      !url.endsWith('skin.wasm?url&inline')
    )
      return next(url, ctx)
    const uri =
      'data:application/octet-stream;base64,' +
      fs.readFileSync(new URL(url)).toString('base64')
    return {
      format: 'module',
      shortCircuit: true,
      source: 'export default ' + JSON.stringify(uri),
    }
  },
})
