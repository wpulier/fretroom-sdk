// Where the page keeps lessons: in the browser on the website, and as files when
// starter/start.py serves it. No page and no server are needed for this.
import assert from 'node:assert/strict'
import { catchUp, merge, openKeep, sameName } from '../site/keep.js'

const checks = []
const check = (name, run) => checks.push([name, run])
const shelf = () => {
  const all = new Map()
  return {
    getItem: (k) => all.get(k) ?? null,
    setItem: (k, v) => all.set(k, String(v)),
  }
}
const web = async (url, options) => {
  assert.equal(url, 'space.json')
  assert.equal(options.cache, 'no-cache')
  return new Response('{"files":false,"version":"1.2.3"}')
}

check('a browser keeps lessons from one visit to the next', async () => {
  const storage = shelf()
  const keep = await openKeep({ fetch: web, storage })
  assert.equal(keep.files, false)
  assert.equal(keep.place.version, '1.2.3')
  assert.deepEqual(await keep.list(), [])
  const { rev } = await keep.put({ id: 'a', name: 'A', created: 1, items: [] })
  assert.ok(rev)
  const again = await openKeep({ fetch: web, storage })
  assert.deepEqual(await again.list(), [
    { id: 'a', name: 'A', created: 1, items: [], rev },
  ])
  await again.remove('a')
  assert.deepEqual(await again.list(), [])
})

check('an older copy does not go over a newer one', async () => {
  const storage = shelf()
  const [one, two] = [
    await openKeep({ fetch: web, storage }),
    await openKeep({ fetch: web, storage }),
  ]
  const { rev } = await one.put({ id: 'a', name: 'A', items: [] })
  const next = await two.put({ id: 'a', name: 'B', items: [], rev })
  assert.notEqual(next.rev, rev)
  assert.deepEqual(await one.put({ id: 'a', name: 'C', items: [], rev }), {
    conflict: true,
  })
  assert.equal((await one.list())[0].name, 'B')
})

check(
  'first links opened in two tabs cannot silently replace My Music',
  async () => {
    const storage = shelf()
    const one = await openKeep({ fetch: web, storage })
    const two = await openKeep({ fetch: web, storage })
    const first = { id: 'music', name: 'My Music', items: [{ id: 'first' }] }
    const second = { ...first, items: [{ id: 'second' }] }
    const saving = one.put(first)
    assert.deepEqual(await two.put(second), { conflict: true })
    await saving
    assert.deepEqual((await two.list())[0].items, first.items)
  },
)

check('whoever leaves right after a change takes it along', async () => {
  const storage = shelf(),
    kept = () => JSON.parse(storage.getItem('fretroom.lessons'))[0].name
  const keep = await openKeep({ fetch: web, storage })
  const first = keep.put({ id: 'a', name: 'A', items: [] })
  assert.equal(kept(), 'A')
  // The page goes away before it has heard back.
  const last = keep.put({ id: 'a', name: 'B', items: [] }, true)
  assert.equal(kept(), 'B')
  // Or it stays after all, and both are the same lesson.
  const { rev } = (await keep.list())[0]
  assert.deepEqual([await first, await last], [{ rev }, { rev }])
  const again = keep.put({ id: 'a', name: 'C', items: [], rev })
  keep.put({ id: 'a', name: 'D', items: [], rev }, true)
  assert.equal(kept(), 'D')
  assert.deepEqual(await again, { rev: (await keep.list())[0].rev })
})

// Each window has a copy of what the browser keeps. It hears a little later of the others.
function windows(late) {
  const all = []
  const window = () => {
    const own = shelf()
    all.push(own)
    return {
      getItem: own.getItem,
      setItem(key, text) {
        own.setItem(key, text)
        setTimeout(() => {
          for (const x of all) setTimeout(() => x.setItem(key, text), late)
        }, late)
      },
    }
  }
  return [window(), window()]
}
check('two windows that write at the same moment', async () => {
  const [a, b] = await Promise.all(
    windows(5).map((storage) => openKeep({ fetch: web, storage })),
  )
  const items = (x, y) => [
    { id: 'x', is: x },
    { id: 'y', is: y },
  ]
  const { rev } = await a.put({ id: 'l', name: 'L', items: items(1, 1) })
  await b.list()
  const [one, two] = await Promise.all([
    a.put({ id: 'l', name: 'L', items: items(2, 1), rev }),
    b.put({ id: 'l', name: 'L', items: items(1, 2), rev }),
  ])
  // Only one of them is there, and the other one hears about it.
  assert.deepEqual([!!one.conflict, !!two.conflict].sort(), [false, true])
  const [lost, theirs] = one.conflict ? [a, two] : [b, one]
  assert.equal((await lost.list())[0].rev, theirs.rev)
  // What did not get there is no version of the lesson.
  assert.deepEqual(
    (await lost.earlier('l')).map((v) => v.rev),
    [rev, theirs.rev],
  )
  // A new lesson of one does not get lost over a change of the other.
  const [made] = await Promise.all([
    a.put({ id: 'new', name: 'N', items: [] }),
    b.put({ id: 'l', name: 'M', items: [], rev: theirs.rev }),
  ])
  const there = (await b.list()).some((l) => l.id === 'new')
  assert.equal(!!made.conflict, !there)
})

check(
  'an unreadable browser library cannot be overwritten by an incoming link',
  async () => {
    const storage = shelf()
    for (const text of ['[', '{}', '[null]']) {
      storage.setItem('fretroom.lessons', text)
      const keep = await openKeep({ fetch: web, storage })
      await assert.rejects(keep.list(), /could not be read/)
      await assert.rejects(
        keep.put({ id: 'music', items: [] }),
        /could not be read/,
      )
      assert.equal(storage.getItem('fretroom.lessons'), text)
    }
  },
)

check('a browser that keeps nothing says so', async () => {
  const full = {
    getItem: () => null,
    setItem() {
      throw new DOMException('full', 'QuotaExceededError')
    },
  }
  for (const storage of [full, undefined]) {
    const keep = await openKeep({ fetch: web, storage })
    assert.deepEqual(await keep.list(), [])
    assert.equal(keep.place.temporary, true)
    await keep.put({ id: 'a', name: 'A', items: [] })
    assert.equal((await keep.list())[0].name, 'A')
    const next = await openKeep({ fetch: web, storage })
    assert.deepEqual(await next.list(), [])
  }
})

check('files go through the server, with the rev that was read', async () => {
  const asked = []
  let status = 200
  let last
  const local = async (path, how = {}) => {
    const { method = 'GET', headers = {}, body } = (last = how)
    asked.push([method, path, headers['If-Match'], body && JSON.parse(body)])
    if (path === 'space.json') return new Response('{"files":true}')
    if (path === 'lessons')
      return new Response('[{"id":"a","name":"A","items":[],"rev":"1"}]')
    return new Response('{"rev":"2","file":"/x/a.json"}', { status })
  }
  const keep = await openKeep({ fetch: local })
  assert.equal(keep.files, true)
  const [a] = await keep.list()
  // Nothing that somebody has put into the file goes missing.
  await keep.put({ ...a, teacher: 'Ann', file: '/x/a.json' })
  assert.deepEqual(asked.at(-1)[3], { name: 'A', items: [], teacher: 'Ann' })
  assert.deepEqual(await keep.put(a), { rev: '2', file: '/x/a.json' })
  assert.deepEqual(asked.at(-1), [
    'PUT',
    'lessons/a',
    '1',
    { name: 'A', items: [] },
  ])
  // A page that is closed still delivers it, as far as browsers do that.
  assert.equal(last.keepalive, true)
  await keep.put({ ...a, items: ['x'.repeat(70_000)] })
  assert.equal(last.keepalive, false)
  status = 409
  assert.deepEqual(await keep.put(a), { conflict: true })
  status = 500
  await assert.rejects(keep.put(a), {
    message: 'This lesson could not be saved.',
  })
  await assert.rejects(keep.remove('a'), /could not be deleted/)
  status = 404
  await keep.remove('a')
  status = 200
  await keep.remove('a')
  assert.deepEqual(asked.at(-1).slice(0, 2), ['DELETE', 'lessons/a'])
})

/* ------------------------------------------------ what a person and an agent change */

// A lesson in short: `a1 b2` are the pieces a and b, with 1 and 2 as what is in them.
const items = (short) =>
  short
    .split(' ')
    .filter(Boolean)
    .map((x) => ({ id: x[0], title: x[0].toUpperCase(), tab: x.slice(1) }))
const short = (list) => list.map((x) => x.id + x.tab).join(' ')
// `o:` is a version by somebody else, `p:` one by the page.
const past = (...list) =>
  list.map((v) => ({
    by: v[0] === 'p' ? 'page' : 'other',
    name: 'L',
    items: items(v.slice(2)),
  }))
const met = (mine, theirs, versions, more) => {
  const { items: now, changes } = merge({
    ...{ mine: items(mine), theirs: items(theirs), versions, ...more },
  })
  return [short(now), changes.map((c) => c.kind + ' ' + c.id).join()]
}
check('an agent changes a piece', () => {
  assert.deepEqual(met('a1', 'a2', past('o:a1')), ['a2', 'changed a'])
  const { changes } = merge({
    ...{ mine: items('a1'), theirs: items('a2'), versions: past('o:a1') },
  })
  assert.deepEqual(changes, [
    {
      ...{ kind: 'changed', id: 'a', title: 'A' },
      ...{ before: items('a1')[0], theirs: items('a2')[0] },
    },
  ])
  // Also one that somebody has touched before.
  assert.deepEqual(met('a2', 'a3', past('o:a1', 'p:a2')), ['a3', 'changed a'])
})
check('an old copy undoes nothing', () => {
  assert.deepEqual(met('a2', 'a1', past('o:a1', 'p:a2')), ['a2', 'kept a'])
  assert.deepEqual(met('a4', 'a2', past('o:a1', 'p:a2', 'p:a3', 'p:a4')), [
    'a4',
    'kept a',
  ])
  // An agent may go back on what it has done itself.
  assert.deepEqual(met('a2', 'a1', past('o:a1', 'o:a2')), ['a1', 'changed a'])
})
check('a piece that cannot be played makes way for any other', () => {
  const bad = (x) => x === mine[0],
    mine = items('a2 b2')
  const on = (theirs, versions) => {
    const made = merge({ mine, theirs: items(theirs), versions, bad })
    return [short(made.items), made.changes.map((c) => c.kind + ' ' + c.id)]
  }
  // Also for what was there before, which would be an old copy otherwise.
  assert.deepEqual(on('a1 b1', past('o:a1 b1', 'p:a2 b2')), [
    'a1 b2',
    ['changed a', 'kept b'],
  ])
  assert.deepEqual(on('a3 b2', past('o:a1 b2')), ['a3 b2', ['changed a']])
  // It does not go away by itself.
  assert.deepEqual(on('b2', past('o:a1 b2', 'p:a2 b2')), ['a2 b2', ['kept a']])
})
check('what somebody is changing right now stays', () => {
  assert.deepEqual(met('a2', 'a1', past('o:a1')), ['a2', ''])
  assert.deepEqual(met('a3', 'a1', past('o:a1', 'p:a2')), ['a3', 'kept a'])
  const { items: both, changes } = merge({
    mine: items('a2 b1'),
    theirs: items('a3 b1'),
    versions: past('o:a1 b1'),
  })
  assert.deepEqual(
    both.map((x) => [x.id, x.title, x.tab]),
    [
      ['a', 'A', '2'],
      ['a-2', 'A (from your agent)', '3'],
      ['b', 'B', '1'],
    ],
  )
  assert.deepEqual(
    changes.map((c) => [c.kind, c.id]),
    [['both', 'a']],
  )
  // Two who have done the same agree.
  assert.deepEqual(met('a2', 'a2', past('o:a1')), ['a2', ''])
})
check('a piece comes', () => {
  assert.deepEqual(met('a1 b1', 'a1 c1 b1', past('o:a1 b1')), [
    'a1 c1 b1',
    'added c',
  ])
  // And one that somebody has just added is not in the file yet.
  assert.deepEqual(met('a1 d1 b1', 'a1 b1 c1', past('o:a1 b1')), [
    'a1 d1 b1 c1',
    'added c',
  ])
  assert.deepEqual(met('d1 a1', 'a1', past('o:a1')), ['d1 a1', ''])
})
check('a piece goes', () => {
  assert.deepEqual(met('a1 b1', 'a1', past('o:a1 b1')), ['a1', 'removed b'])
  const { changes } = merge({
    ...{ mine: items('a1 b1'), theirs: items('a1') },
    versions: past('o:a1 b1'),
  })
  assert.deepEqual(changes[0].before, items('b1')[0])
  assert.equal(changes[0].at, 1)
  // Not one that somebody has changed since, or is changing now.
  assert.deepEqual(met('a1 b2', 'a1', past('o:a1 b1', 'p:a1 b2')), [
    'a1 b2',
    'kept b',
  ])
  assert.deepEqual(met('b2 a1', 'a1', past('o:b1 a1')), ['b2 a1', 'kept b'])
  // One that somebody made after the agent last wrote.
  assert.deepEqual(met('a1 d1', 'a1', past('o:a1', 'p:a1 d1')), [
    'a1 d1',
    'kept d',
  ])
})
check('a piece that somebody has deleted', () => {
  assert.deepEqual(met('a1', 'a1 b1', past('o:a1 b1')), ['a1', ''])
  assert.deepEqual(met('a1', 'a1 b1', past('o:a1 b1', 'p:a1')), ['a1', ''])
  assert.deepEqual(met('a1', 'a1 b2', past('o:a1 b1', 'p:a1')), [
    'a1 b2',
    'added b',
  ])
  assert.deepEqual(met('a1', 'a1 b2', past('o:a1 b1')), ['a1 b2', 'added b'])
})
check('the order', () => {
  assert.deepEqual(met('a1 b1 c1', 'c1 a1 b1', past('o:a1 b1 c1')), [
    'c1 a1 b1',
    '',
  ])
  // Somebody has moved a piece, and the agent did not know.
  const moved = past('o:a1 b1 c1', 'p:c1 a1 b1')
  assert.deepEqual(met('c1 a1 b1', 'a1 b1 c1 d1', moved)[0], 'c1 d1 a1 b1')
  assert.deepEqual(
    met('c1 a1 b1', 'a1 b1 c1', past('o:a1 b1 c1'))[0],
    'c1 a1 b1',
  )
})
check('another window is somebody too', () => {
  // What it says is never an old copy.
  const versions = past('o:a1 b1', 'p:a2 b1')
  assert.deepEqual(met('a2 b1', 'a1', versions, { by: 'page' }), [
    'a1',
    'changed a,removed b',
  ])
  assert.deepEqual(met('a1 b2', 'a2 b1', past('o:a1 b1'), { by: 'page' }), [
    'a2 b2',
    'changed a',
  ])
})
check('the same comes out when nobody was looking', () => {
  // The person's change, an old copy of the agent, and then a new piece in it.
  const versions = past('o:a1 b1', 'p:a2 b1', 'o:a1 b1', 'o:a1 b3 c1')
  const closed = catchUp(versions)
  assert.equal(short(closed.items), 'a2 b3 c1')
  assert.deepEqual(
    closed.changes.map((c) => c.kind + ' ' + c.id),
    ['kept a', 'changed b', 'added c'],
  )
  let mine = versions[1].items
  for (const i of [2, 3])
    mine = merge({
      ...{ mine, theirs: versions[i].items, versions: versions.slice(0, i) },
    }).items
  assert.deepEqual(mine, closed.items)
  // Nobody has touched it yet.
  assert.equal(short(catchUp(past('o:a1', 'o:a2')).items), 'a2')
  assert.deepEqual(catchUp(past('o:a1', 'o:a2')).changes, [])
  assert.equal(short(catchUp(past('o:a1', 'p:a2')).items), 'a2')
  assert.deepEqual(catchUp([]).items, [])
})
check('an open page takes in what came since it last looked', () => {
  const versions = past('o:a1 b1', 'p:a2 b1', 'o:a1 b1', 'o:a3 b1 c1')
  versions.forEach((v, i) => (v.rev = String(i)))
  const page = (rev, mine) =>
    catchUp(versions, { rev, mine: { name: 'L', items: items(mine) } })
  const seen = page('1', 'a2 b1')
  assert.equal(short(seen.items), 'a3 b1 c1')
  assert.deepEqual(
    seen.changes.map((c) => c.kind + ' ' + c.id),
    ['changed a', 'added c'],
  )
  // Somebody has gone on in the meantime.
  assert.equal(short(page('1', 'a2 b2').items), 'a3 b2 c1')
  assert.equal(short(page('3', 'a3 b2 c1').items), 'a3 b2 c1')
  assert.deepEqual(page('3', 'a3 b2 c1').changes, [])
  // It was away for so long that nobody knows what it saw last.
  assert.equal(short(page('gone', 'a1 b1').items), 'a3 b1 c1')
  // Another window did it.
  const two = past('p:a1 b1', 'p:a2 b1')
  two.forEach((v, i) => (v.rev = String(i)))
  const other = catchUp(two, { rev: '0', mine: two[0] })
  assert.equal(short(other.items), 'a2 b1')
  assert.deepEqual(
    other.changes.map((c) => c.by),
    ['page'],
  )
  const both = catchUp(two, {
    ...{ rev: '0', mine: { name: 'L', items: items('a3 b1') } },
  })
  assert.deepEqual(
    both.items.map((x) => x.title),
    ['A', 'A (from another window)', 'B'],
  )
})
check('the name of a lesson', () => {
  const named = (...list) =>
    list.map((v) => ({
      ...{ by: v[0] === 'p' ? 'page' : 'other', name: v.slice(2), items: [] },
    }))
  assert.equal(sameName('A', 'B', named('o:A')), 'B')
  assert.equal(sameName('B', 'A', named('o:A')), 'B')
  assert.equal(sameName('B', 'A', named('o:A', 'p:B')), 'B')
  assert.equal(sameName('B', 'C', named('o:A', 'p:B')), 'C')
})
check('a browser knows the versions of this visit', async () => {
  const storage = shelf()
  const [one, two] = [
    await openKeep({ fetch: web, storage }),
    await openKeep({ fetch: web, storage }),
  ]
  const { rev } = await one.put({ id: 'a', name: 'A', items: items('a1') })
  await two.list()
  await one.put({ id: 'a', name: 'A', items: items('a2'), rev })
  await two.list()
  await two.list()
  const known = await two.earlier('a')
  assert.deepEqual(
    known.map((v) => [v.by, short(v.items)]),
    [
      ['page', 'a1'],
      ['page', 'a2'],
    ],
  )
  assert.equal(known[0].rev, rev)
  assert.equal(known[1].rev, (await two.list())[0].rev)
  assert.deepEqual(
    (await one.earlier('a')).map((v) => v.rev),
    known.map((v) => v.rev),
  )
  for (let i = 0; i < 30; i++)
    await one.put({ id: 'b', name: 'B', items: items('b' + i) })
  assert.equal((await one.earlier('b')).length, 20)
  assert.deepEqual(await one.earlier('c'), [])
})
check('a server that has stopped says so', async () => {
  let gone = false
  const local = async (path) => {
    if (gone) throw new TypeError('Failed to fetch')
    return path === 'space.json'
      ? new Response('{"files":true}')
      : new Response('[{"by":"other","name":"A","items":[]}]')
  }
  const keep = await openKeep({ fetch: local })
  assert.deepEqual(await keep.earlier('a'), [
    { by: 'other', name: 'A', items: [] },
  ])
  gone = true
  await assert.rejects(keep.put({ id: 'a', name: 'A', items: [] }), {
    message: 'Fretroom has stopped. Open it again to keep your changes.',
    stopped: true,
  })
})

for (const [name, run] of checks) {
  await run()
  console.log('ok', name)
}
