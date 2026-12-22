// Export into staging first. Never save over the artist's source or promote
// an unchecked result if Blender rejects the second hand.
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import {
  assets,
  inspectBind,
  manifest,
  sides,
  verifyHandAsset,
} from './check-hand-asset.mjs'

const [mode, side, ...extra] = process.argv.slice(2)
if (
  !['check', 'export'].includes(mode) ||
  (side && !sides.includes(side)) ||
  extra.length
)
  throw Error(
    'Usage: npm run hands:export [-- picking|fretting] or npm run hands:check',
  )
const selected = side ? [side] : sides
const mac = '/Applications/Blender.app/Contents/MacOS/Blender'
const blender = process.env.BLENDER || (existsSync(mac) ? mac : 'blender')
const stage = mkdtempSync(new URL('.build-', assets))
try {
  const command = spawnSync(
    blender,
    [
      '--background',
      '--factory-startup',
      '--disable-autoexec',
      '--python-exit-code',
      '1',
      '-P',
      fileURLToPath(
        new URL('../authoring/tools/export_hands.py', import.meta.url),
      ),
      '--',
      stage,
      ...selected,
    ],
    { stdio: 'inherit' },
  )
  if (command.error)
    throw Error('Set BLENDER to the path of the Blender executable.', {
      cause: command.error,
    })
  if (command.status !== 0)
    throw Error('Export failed. No SDK assets were changed.')
  const records = existsSync(manifest) ? JSON.parse(readFileSync(manifest)) : {}
  for (const id of selected) {
    const file = id + '-hand.bin'
    const bytes = readFileSync(join(stage, file))
    records[id] = inspectBind(id, bytes)
    if (mode === 'check' && !readFileSync(new URL(file, assets)).equals(bytes))
      throw Error(
        'Blender export differs from ' +
          file +
          '. Run npm run hands:export -- ' +
          id,
      )
  }
  if (mode === 'export') {
    writeFileSync(
      join(stage, 'sources.json'),
      JSON.stringify(records, null, 2) + '\n',
    )
    for (const id of selected)
      renameSync(
        join(stage, id + '-hand.bin'),
        new URL(id + '-hand.bin', assets),
      )
    renameSync(join(stage, 'sources.json'), manifest)
  }
  verifyHandAsset()
  console.log(
    'Verified ' + selected.join(' and ') + ' against the saved Blender source.',
  )
} finally {
  rmSync(stage, { recursive: true, force: true })
}
