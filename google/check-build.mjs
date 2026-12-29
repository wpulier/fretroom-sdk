import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { publicSettings } from './build.mjs'
import { starterFile } from '../site/handoff.js'

export function checkBuild(project, path = 'web') {
  const read = (name) => readFileSync(path + '/' + name, 'utf8')
  const space = JSON.parse(read('space.json'))
  const { settings, origin } = space.cloud
  assert.deepEqual(publicSettings(settings), settings)
  assert.equal(
    project,
    settings.projectId,
    'Wrong Firebase project for this build',
  )
  assert.equal(origin, 'https://' + settings.authDomain)
  assert.equal(read('SKILL.md'), starterFile(origin + '/playground.html'))
  const tools = JSON.parse(read('tools.json'))
  const save = tools.find((tool) => tool.name === 'save_music')
  assert.deepEqual(save?.inputSchema.required, ['music'])
  assert.equal(save.inputSchema.properties.variationOf?.type, 'string')
  for (const file of [
    'cloud.js',
    'account.js',
    'playground.html',
    'space.json',
  ]) {
    assert.doesNotMatch(
      read(file),
      /demo-fretroom|127\.0\.0\.1:(?:8189|9191)|\bPRIVATE KEY\b|supabase\.co/i,
    )
  }
  assert.match(read('playground.html'), /https:\/\/firestore\.googleapis\.com/)
  return space
}

if (import.meta.main) checkBuild(process.env.GCLOUD_PROJECT)
