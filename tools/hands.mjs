// Export into staging first. Never save over the artist's source or promote
// an unchecked result.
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
  handFile,
  inspectHandAsset,
  manifest,
  readRig,
  rigFile,
  rigModule,
  verifyHandAsset,
} from './check-hand-asset.mjs'

const [mode, ...extra] = process.argv.slice(2)
if (!['check', 'export'].includes(mode) || extra.length)
  throw Error('Usage: npm run hands:export or npm run hands:check')
const mac = '/Applications/Blender.app/Contents/MacOS/Blender'
const blender = process.env.BLENDER || (existsSync(mac) ? mac : 'blender')
function run(script, target) {
  const command = spawnSync(
    blender,
    [
      '--background',
      '--factory-startup',
      '--disable-autoexec',
      '--python-exit-code',
      '1',
      '-P',
      fileURLToPath(new URL('../authoring/tools/' + script, import.meta.url)),
      '--',
      target,
    ],
    { stdio: 'inherit' },
  )
  if (command.error)
    throw Error('Set BLENDER to the path of the Blender executable.', {
      cause: command.error,
    })
  if (command.status !== 0)
    throw Error(script + ' failed. No SDK assets were changed.')
}
const stage = mkdtempSync(new URL('.build-', assets))
try {
  run('export_hands.py', stage)
  const bytes = readFileSync(join(stage, 'hand.bin'))
  const joints = JSON.parse(readFileSync(join(stage, 'hand.json')))
  const record = inspectHandAsset(bytes, joints)
  if (mode === 'check') {
    if (JSON.stringify(joints) !== JSON.stringify(readRig()))
      throw Error(
        'Joint axes or limits differ from rig.ts. Run npm run hands:export',
      )
    if (!readFileSync(handFile).equals(bytes))
      throw Error(
        'Blender export differs from hand.bin. Run npm run hands:export',
      )
  } else {
    writeFileSync(
      join(stage, 'sources.json'),
      JSON.stringify(record, null, 2) + '\n',
    )
    writeFileSync(join(stage, 'rig.ts'), rigModule(joints))
    // Points on the skin as Blender poses it, for npm run test:skin.
    run('skin_reference.py', join(stage, 'skin-reference.json'))
    renameSync(join(stage, 'hand.bin'), handFile)
    renameSync(join(stage, 'rig.ts'), rigFile)
    renameSync(join(stage, 'sources.json'), manifest)
    renameSync(
      join(stage, 'skin-reference.json'),
      new URL('skin-reference.json', import.meta.url),
    )
  }
  verifyHandAsset()
  console.log('Verified the hand against the saved Blender source.')
} finally {
  rmSync(stage, { recursive: true, force: true })
}
