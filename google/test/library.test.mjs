import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { publicSettings } from '../build.mjs'

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'firebase/firestore')
      return {
        url: new URL('firestore.js', import.meta.url).href,
        shortCircuit: true,
      }
    return next(specifier, context)
  },
})
const { storage, encode } = await import('../library.js')
hooks.deregister()
const data = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key) => data.get(key) || null,
    setItem: (key, value) => data.set(key, value),
  },
})
const store = (status = () => {}, id = 'one') => storage('', id, status)
const first = {
  id: 'music',
  created: 123,
  name: 'My Music',
  items: [
    {
      id: 'p1',
      title: 'Exercise',
      music: { meter: [4, 4], events: [{ notes: ['C4', 'D4'] }] },
    },
  ],
}

test('only the public web app settings may reach the browser', () => {
  const settings = {
    apiKey: 'AIza' + 'x'.repeat(35),
    authDomain: 'fretroom-test.firebaseapp.com',
    projectId: 'fretroom-test',
    appId: '1:123:web:abcdef',
  }
  assert.deepEqual(
    publicSettings({ ...settings, privateKey: 'redacted' }),
    settings,
  )
  for (const change of [
    { projectId: 'demo-project' },
    { apiKey: 'secret' },
    { authDomain: 'example.github.io' },
    { appId: '' },
  ])
    assert.throws(() => publicSettings({ ...settings, ...change }))
  assert.throws(() => encode('🎸', 5), /Too large/)
})

test('two studios reject stale writes and deletes and retain twenty earlier revisions', async () => {
  const a = store(),
    b = store(),
    other = store(undefined, 'two')
  const { rev } = await a.put(first)
  assert.equal((await b.list())[0].rev, rev)
  assert.deepEqual(await other.list(), [])
  let before = rev
  for (let i = 0; i < 23; i++) {
    const next = await a.put({ ...first, rev: before, name: 'Revision ' + i })
    assert.ok(next.rev)
    before = next.rev
  }
  const snapshots = await a.earlier(first.id)
  assert.equal(snapshots.length, 21)
  assert.deepEqual(snapshots[0].items, first.items)
  assert.equal(snapshots.at(-1).name, 'Revision 22')
  assert.deepEqual(await b.put({ ...first, rev }), { conflict: true })
  assert.deepEqual(await b.put(first), { conflict: true })
  await assert.rejects(b.remove(first.id), /changed/)
  await a.remove(first.id)
  await assert.rejects(b.put({ ...first, rev }), /removed/)
  assert.deepEqual(await a.list(), [])
  assert.deepEqual(JSON.parse(data.get('db')), {})
  a.close()
  b.close()
  other.close()
})

test('queued edits stay unsynced between transactions and flush on sign-out', async () => {
  const states = []
  const a = store(status => states.push(status), 'queued')
  a.setStudioPending(true)
  assert.equal(a.syncState(), 'Syncing…')
  assert.equal(a.pending(), true)
  const { rev } = await a.put(first)
  let deletion
  await assert.rejects(a.settle(() => {
    deletion = a.put({ ...first, rev, items: [] })
  }), /Wait for sync/)
  assert.ok((await deletion).rev)
  assert.ok(states.every(s => s === 'Syncing…'))
  a.setStudioPending(false)
  assert.equal(states.at(-1), 'Synced')
  assert.equal(a.pending(), false)
  await a.remove(first.id)
  a.close()
})

test('failed practice saves block sign-out, retry, then reopen with exact settings', async () => {
  const statuses = []
  const a = store((s) => statuses.push(s))
  const key = 'practice.music/p1'
  const practice = {
    speed: 0.6,
    loop: [0, 4000],
    bars: [1, 2],
    view: 'fret',
    labels: 'intervals',
  }
  a.prefs.set(key, practice)
  globalThis.failSave = true
  await assert.rejects(a.settle(), /Wait for sync/)
  assert.equal(a.pending(), true)
  globalThis.failSave = false
  await a.settle()
  assert.equal(a.pending(), false)
  assert.equal(statuses.at(-1), 'Synced')
  const b = store()
  await b.start()
  assert.deepEqual(b.prefs.get(key), practice)
  a.close()
  assert.equal(a.prefs.set(key, {}), false)
  b.close()
})

test('a failed music revision blocks sign-out even after other saves succeed', async () => {
  const statuses = []
  const a = store((s) => statuses.push(s), 'retry')
  const { rev } = await a.put(first)
  const edit = { ...first, rev, name: 'Updated' }
  globalThis.failSave = true
  await assert.rejects(a.put(edit), (error) => error.stopped === true)
  globalThis.failSave = false
  a.prefs.set('library', { favorites: [] })
  await a.put({ ...first, id: 'other' })
  await assert.rejects(a.settle(), /sync/i)
  assert.equal(a.pending(), true)
  assert.match(statuses.at(-1), /Couldn’t sync/)
  await a.put(edit)
  await a.settle()
  assert.equal(a.pending(), false)
  assert.equal(statuses.at(-1), 'Synced')
  a.close()
  const b = store(undefined, 'retry')
  assert.equal((await b.list()).find((s) => s.id === first.id).name, edit.name)
  b.close()
})

test('startup uses both server snapshots and catches edits made before the player is ready', async () => {
  const a = store(undefined, 'boot')
  const other = store(undefined, 'boot')
  const { rev } = await other.put(first)
  other.prefs.set('opened', ['music'])
  await other.settle()
  const now = await a.start()
  assert.equal(now.length, 1)
  assert.equal(now[0].rev, rev)
  assert.deepEqual(a.prefs.get('opened'), ['music'])
  await other.put({ ...first, name: 'Edited elsewhere', rev })
  let changes = 0
  a.subscribe(() => changes++)
  assert.equal(changes, 1)
  assert.equal((await a.list())[0].name, 'Edited elsewhere')
  assert.equal((await a.earlier(first.id))[0].rev, rev)
  a.close()
  assert.equal(a.prefs.get('opened'), undefined)
  await assert.rejects(a.list(), /Sign in/)
  await assert.rejects(a.earlier(first.id), /Sign in/)
  await assert.rejects(a.put(first), /Sign in/)
  other.close()
})

test('a malformed remote document cannot clear the last known revision', async () => {
  const a = store(undefined, 'damaged')
  const { rev } = await a.put(first)
  const valid = data.get('db')
  try {
    const rows = JSON.parse(valid)
    rows['/users/damaged/music/k-music'].body = '{}'
    data.set('db', JSON.stringify(rows))
    await assert.rejects(a.list(), /Couldn’t read/)
    assert.equal((await a.earlier(first.id))[0].rev, rev)
    const b = store(undefined, 'damaged')
    await assert.rejects(b.start(), /Couldn’t read/)
    b.close()
  } finally {
    data.set('db', valid)
    a.close()
  }
})
