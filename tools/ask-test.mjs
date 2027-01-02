import assert from 'node:assert/strict'
import { invitation, setup } from '../site/ask.js'
import { instructions, parseLink, readReply, starterFile, startAt, studio } from '../site/handoff.js'
import { resolveMusic } from '../sdk/guitar.js'
import { boundaries, practiceEvents } from '../site/practice-state.js'

// The clock must see a live tempo edit and an undo without cloning a
// full arrangement on every animation frame.
{
  let reads = 0, revise, beatMs = 500
  const player = {
    get arrangement() {
      reads++
      return { events: [{ at: 0, beat: 1, beatMs, section: 'Start' }] }
    },
    onRevision(handler) {
      assert.equal(revise, undefined)
      revise = handler
    },
  }
  for (let n = 0; n < 5000; n++)
    assert.equal(practiceEvents(player)[0].beatMs, 500)
  assert.equal(reads, 1)
  beatMs = 400
  revise()
  assert.deepEqual(boundaries(practiceEvents(player), 3200), [0, 1600, 3200])
  const other = { arrangement: { events: [{ at: 0, beatMs: 750 }] } }
  assert.equal(practiceEvents(other)[0].beatMs, 750)
  assert.equal(practiceEvents(player)[0].beatMs, 400)
  assert.equal(reads, 2)
}
const offer = {
  version: '3.16.37',
  zip: 'https://example.test/player.zip',
  sha256: 'digest',
}
const short = invitation(offer)
const plain = instructions(offer)
const guide = starterFile()
// Import a file as the six strings the player received. Leave all technique
// and timing decisions to the same SDK as a typed textTab score.
const plainTab = ['e|0-2-|', 'B|----|', 'G|----|', 'D|----|', 'A|----|', 'E|0---|'].join('\r\n')
const tabInput = { kind: 'textTab', text: plainTab }
assert.deepEqual(readReply(plainTab), tabInput)
assert.deepEqual(readReply('\x60\x60\x60tab\n' + plainTab + '\n\x60\x60\x60'), tabInput)
assert.equal(resolveMusic(readReply(plainTab + '\n\n' + plainTab)).arrangement.events.length, 4)
assert.equal(resolveMusic(readReply(plainTab.replace('2-', '?-'))).ok, false)
assert.equal(resolveMusic(readReply(plainTab.split('\r\n').slice(1).join('\n'))).ok, false)
assert.throws(() => readReply('Some notes\n' + plainTab))
assert.equal(
  short,
  'Teach me guitar with Fretroom. Read https://fretroom-b4428cdf.firebaseapp.com/SKILL.md',
)
assert.ok(guide.includes(plain))
assert.equal(startAt('https://wpulier.github.io/fretroom-sdk/playground.html'), studio)
assert.equal(startAt('https://custom.example/playground.html'), 'https://custom.example/playground.html')
for (const intent of ['my-music','connect','reconnect'])
  assert.ok(guide.includes(studio + '#' + intent + ')'))
assert.match(guide, /Never request credentials/)
assert.match(guide, /Verify capabilities/)
assert.match(guide, /call rename with name, set and latest rev/)
const add = invitation({ target: { folderName: 'Warmups', set: 'practice' } })
assert.match(add, /new lesson in this folder/)
assert.ok(add.includes('"set":"practice"'))
assert.doesNotMatch(instructions({url:'http://localhost:5193/'}), /connect_fretroom|Google sign-in/)
assert.match(guide, /^---\nname: fretroom\n/)
assert.throws(() => readReply(short), /instructions for your AI/)
assert.throws(() => readReply(guide), /instructions for your AI/)
assert.throws(() => readReply(new URL('SKILL.md', studio).href), /instructions for your AI/)
const account = 'https://music.example/playground.html'
assert.ok(invitation({ url: account }).endsWith('https://music.example/SKILL.md'))
assert.ok(starterFile(account).includes('[Open Practice Studio](' + account + ')'))
assert.doesNotMatch(starterFile(account), /github\.io/)
const local = 'http://127.0.0.1:5500/'
assert.equal(invitation({ url: local }), instructions({ url: local }))
assert.ok(invitation({ url: local }).includes('[Open Practice Studio](' + local + ')'))
assert.ok(invitation({ piece: { title: 'Exercise' } }).includes('#v1=TYPE/'))
assert.doesNotMatch(guide, /Exercise in private|localhost|127\.0|player\.zip/)
assert.throws(() => readReply(plain), /instructions for your AI/)
assert.ok(plain.includes('[Open Practice Studio](' + studio + ')'))
assert.doesNotMatch(plain, /python|home\/|localhost|127\.0|player.zip|digest/i)
assert.match(setup(offer), /digest/)
const offline = setup({ ...offer, connect: false })
assert.match(offline, /verify SHA-256 digest/)
assert.match(offline, /start.py/)
assert.doesNotMatch(offline, /control.py|save_music/)
assert.match(
  invitation({ demo: 'https://example.test/scale' }),
  /example.test\/scale/,
)
assert.doesNotMatch(
  invitation({ lesson: { items: [{ title: 'private' }] } }),
  /private/,
)
assert.match(invitation({ words: 'Go slower' }), /Go slower/)
const links = guide.match(/^#v1=\S+/gm)
assert.equal(links.length, 4)
for (const link of links) {
  const piece = parseLink(link)
  assert.deepEqual(readReply('[Open](' + studio + link + ')'), piece)
  const r = resolveMusic(piece.music)
  assert.equal(r.ok, true, JSON.stringify(r.issues))
  const { events, duration } = r.arrangement
  if (piece.music.kind === 'scale') {
    assert.equal(duration, 8000)
    assert.ok(events.every((e) => e.notes.every((n) => n.fret <= 5)))
    assert.deepEqual(boundaries(events, duration, piece.music), [0, 4000, 8000])
  }
}
for (const line of plain.split('\n').filter((s) => s.startsWith('{'))) {
  const score = readReply(
    'Here you go\n```json\n' + line + '\n```\nPress Play.',
  )
  assert.deepEqual(score, JSON.parse(line))
  assert.deepEqual(readReply('Here it is\n' + line + '\nPress Play.'), score)
  assert.equal(resolveMusic(score).ok, true)
}
const url = studio + links[1]
for (const reply of [
  '**' + url + '**',
  url + '?utm_source=chatgpt.com',
  url + '\n' + '[Open in Fretroom](' + url + ')',
  url.replaceAll(',', '%2C'),
  '“' + url + '”',
])
  assert.deepEqual(readReply(reply), parseLink(links[1]))
assert.equal(
  readReply('#v1=fingers4/60/C/5.3%2B1.0,r,2.1,r/Duet').music.events[0].notes
    .length,
  2,
)
assert.throws(() => readReply(url + '\n' + studio + links[2]), /one music link/)
assert.throws(
  () => readReply('Open in Fretroom\nPress Play'),
  /Copy link address/,
)
assert.throws(() => readReply('#v1=pick4/60/C/%E2%'), /full link address/)
assert.throws(() => readReply('#v2=pick4/60/C/C4'), /different version/)
for (const bad of [
  '#v1=x',
  '#v1=pick8/60/G/7.2',
  '#v1=pick4/99/C/0.1',
  '[]',
  '[{"kind":"chord","chord":"G"}]',
  'Here\n{"a":1} and {"b":2}',
  'alert(1)',
  '```json\n{}\n```\n```\n{}\n```',
])
  assert.throws(() => readReply(bad))
console.log(
  'Verified the ordinary chat contract and every prompt example with the SDK.',
)
