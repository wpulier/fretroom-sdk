// A sound on its way holds the clock. That is no reason to turn an edit down:
// it waits as well, and only the player's own play, pause or seek calls it off.
import assert from 'node:assert/strict'
import { specs } from './hand-fixture.mjs'
const { initial } = await import('../src/program.ts')
const { transport } = await import('../src/score.ts')
const { prepareMusic } = await import('../src/live.ts')
const { resolveMusic } = await import('../src/authoring.ts')

let now = 0,
  next
globalThis.requestAnimationFrame = (f) => {
  next = f
  return 1
}
globalThis.cancelAnimationFrame = () => (next = undefined)
const settle = () => new Promise((r) => setTimeout(r, 0))

/** Four chords, two seconds each. The sounds of the second arrive with `arrive`. */
async function lesson() {
  now = 0
  next = undefined
  const bank = new Map()
  let arrive, answer
  const gate = new Promise((r) => (arrive = r))
  const thought = new Promise((r) => (answer = r))
  let owner
  const sound = {
    bank,
    get now() {
      return now / 1000
    },
    ctx: { resume: async () => {} },
    live: [],
    unlock() {},
    stop() {},
    cut() {},
    failure: () => assert.fail('the sound failed'),
    sample: (kind, s, f) => ({ file: s + ':' + f }),
    async load(kind, s, f) {
      if (s === 5 && f === 3) await gate
      bank.set(s + ':' + f, true)
    },
    note() {},
  }
  const state = initial()
  state.instrument = 'acoustic'
  let edits = 0
  const made = await prepareMusic(
    {
      guitar: {
        snapshot: () => state,
        prepareInstrument: async () => {},
        set() {},
      },
      resolve: async (...args) => {
        if (args[0].kind === 'events' && edits++ === 0) await thought
        return resolveMusic(...args)
      },
      specs,
      guard() {},
      sound: () => sound,
      owns: (p) => p === owner,
      transport: (seq) =>
        (owner = transport(seq, {
          progressive: true,
          sound,
          claim: (cancel) => cancel(),
          owns: () => true,
          guard() {},
          render() {},
        })),
    },
    {
      kind: 'progression',
      chords: ['Em', 'C', 'Em', 'G'],
      beatsPerChord: 4,
      bpm: 120,
      instrument: 'acoustic',
    },
  )
  assert.ok(made.ok, JSON.stringify(made.issues))
  const { player } = made
  async function until(at) {
    for (; now < at; now += 16) {
      const draw = next
      next = undefined
      draw?.()
      await settle()
    }
  }
  await player.play()
  return { player, until, arrive, answer }
}

// Asked for while the clock stands.
{
  const { player, until, arrive, answer } = await lesson()
  answer()
  await until(2600)
  assert.equal(player.snapshot().buffering, true, 'the late sound holds it')
  const change = player.changeChord('Am', { when: 'nextBeat' })
  await until(3200)
  arrive()
  await until(3400)
  const { ok, issues, at } = await change
  assert.ok(
    ok,
    'turned down while a sound was on its way: ' + issues[0]?.message,
  )
  assert.ok(at > player.snapshot().time, 'it comes before it is due')
}
// Asked for before, and worked out only once the clock goes on.
{
  const { player, until, arrive, answer } = await lesson()
  await until(1200)
  const change = player.changeChord('Am', { when: 'nextBeat' })
  await until(2600)
  assert.equal(player.snapshot().buffering, true)
  arrive()
  await until(2900)
  answer()
  await until(3000)
  const { ok, issues } = await change
  assert.ok(ok, 'called off by a sound that came late: ' + issues[0]?.message)
}
// Even an immediate edit of a future grip must leave the ringing step
// before it intact. The same path is used if a current edit misses its slot.
{
  const { player, until, arrive, answer } = await lesson()
  arrive()
  answer()
  await until(600)
  const before = player.arrangement.events
  const target = before.find((event) => event.at === 1000)
  const change = await player.edit(target.id, { chord: 'Am' }, { when: 'now' })
  assert.ok(change.ok, JSON.stringify(change.issues))
  assert.equal(change.at, target.at)
  assert.deepEqual(
    player.arrangement.events.map(({ at, duration }) => [at, duration]),
    before.map(({ at, duration }) => [at, duration]),
  )
}
// The player's own hand on the transport still calls it off.
for (const act of ['pause', 'seek', 'play']) {
  const { player, until, arrive, answer } = await lesson()
  answer()
  await until(2600)
  const change = player.changeChord('Am', { when: 'nextBeat' })
  await until(2700)
  if (act === 'seek') player.seek(500)
  else void player[act]()
  arrive()
  await until(2800)
  const { ok, issues } = await change
  assert.equal(ok, false, act)
  assert.equal(issues[0].code, 'CANCELLED', act)
}
console.log('PASS an edit waits for a sound that is late')
