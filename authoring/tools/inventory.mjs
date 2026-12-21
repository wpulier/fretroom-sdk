// Compact index for editors. The exported JSON files retain full pivot data.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const authoring = fileURLToPath(new URL('../', import.meta.url))
const read = (name) => JSON.parse(readFileSync(authoring + name, 'utf8'))
const version = read('../sdk-manifest.json').version
const index = { version, units: 'mm', instruments: {} }
for (const model of ['acoustic', 'electric']) {
  const standard = read('public/models/' + model + '.json')
  const studio = read('public/models/' + model + '-studio.json')
  const all = { ...standard.parts, ...studio.parts }
  const summarize = (id, p) => ({
    id,
    material: p.material,
    ...(p.axis
      ? { axis: p.axis, limits: p.limits, unit: p.unit, neutral: p.neutral }
      : {}),
  })
  index.instruments[model] = {
    capabilities: standard.capabilities,
    frames: Object.keys(standard.frames).length,
    study: Object.keys(standard.parts),
    studioReplaces: studio.replace,
    studioMeshes: Object.keys(studio.parts),
    controls: Object.keys(all)
      .filter((id) => all[id].axis)
      .map((id) => summarize(id, all[id])),
  }
}
writeFileSync(authoring + 'parts.json', JSON.stringify(index, null, 2) + '\n')
