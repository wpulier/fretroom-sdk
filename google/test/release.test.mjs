import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { productionSettings, releaseCommit, verify } from '../deploy.mjs'

const env = {
  GITHUB_ACTIONS: 'true',
  GITHUB_REPOSITORY_ID: '1503920097',
  GITHUB_REPOSITORY_OWNER_ID: '37934059',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_WORKFLOW_REF:
    'wpulier/fretroom-sdk/.github/workflows/fretroom.yml@refs/heads/main',
  GITHUB_EVENT_NAME: 'push',
  GITHUB_SHA: 'a'.repeat(40),
  FRETROOM_PROJECT: 'fretroom-b4428cdf',
}
const settings = {
  projectId: env.FRETROOM_PROJECT,
  authDomain: env.FRETROOM_PROJECT + '.firebaseapp.com',
  appId: '1:395715575773:web:7b937b46e7b5461d9a0034',
  apiKey: 'AIza' + 'x'.repeat(35),
}
const origin = 'https://' + settings.authDomain

test('out-of-order checks cannot replace a pending production release', () => {
  const file = new URL('../../.github/workflows/fretroom.yml', import.meta.url)
  const { publish } = parse(readFileSync(file, 'utf8')).jobs
  assert.equal(publish.needs, 'check')
  assert.equal(publish.concurrency.group, 'fretroom-production')
  assert.equal(publish.concurrency.queue, 'max')
  assert.equal(publish.concurrency['cancel-in-progress'], false)
  const head = publish.steps.findIndex((step) => step.id === 'head')
  const deploy = publish.steps.findIndex((step) =>
    step.run?.includes('--hosting-only'),
  )
  assert.ok(head >= 0 && deploy > head)
  assert.equal(publish.steps[deploy].if, "steps.head.outputs.current == 'true'")
})

test('release metadata only comes from the production workflow on main', () => {
  assert.equal(releaseCommit({}), undefined)
  assert.equal(releaseCommit(env), env.GITHUB_SHA)
  assert.equal(
    releaseCommit({ ...env, GITHUB_EVENT_NAME: 'workflow_dispatch' }),
    env.GITHUB_SHA,
  )
  for (const [key, value] of Object.entries({
    GITHUB_REPOSITORY_ID: '1',
    GITHUB_REPOSITORY_OWNER_ID: '2',
    GITHUB_REF: 'refs/heads/test',
    GITHUB_WORKFLOW_REF: env.GITHUB_WORKFLOW_REF.replace('fretroom.yml', 'other.yml'),
    GITHUB_EVENT_NAME: 'pull_request_target',
    GITHUB_SHA: 'invalid',
    FRETROOM_PROJECT: 'fretroom-other',
  })) assert.throws(() => releaseCommit({ ...env, [key]: value }), /Only the Fretroom/)
})

test('read public app configuration only from the dedicated project', async (t) => {
  const config = { ...settings, extra: 'unused' }
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, origin + '/__/firebase/init.json')
    assert.equal(opts.redirect, 'error')
    return Response.json(config)
  })
  assert.deepEqual(await productionSettings(), settings)
  config.appId = '1:123:web:aaa'
  await assert.rejects(productionSettings(), /Unexpected Firebase app/)
})

test('verification fails if the live commit or app is stale', async (t) => {
  const local = {
    cloud: { origin, settings },
    version: 'test',
    sha256: 'digest',
    releaseCommit: env.GITHUB_SHA,
  }
  const remote = structuredClone(local)
  t.mock.method(globalThis, 'fetch', async () => Response.json(remote))
  remote.releaseCommit = 'b'.repeat(40)
  await assert.rejects(verify(origin, local), /do not match/)
  remote.releaseCommit = env.GITHUB_SHA
  remote.cloud.settings.appId = '1:123:web:bbb'
  await assert.rejects(verify(origin, local), /do not match/)
})
