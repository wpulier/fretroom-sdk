// The text that somebody copies for their agent, word for word.
import assert from 'node:assert/strict'
import { invitation, request } from '../site/ask.js'

const offer = { version: '3.11.0', zip: 'https://x.test/a.zip', sha256: 'abc' }
const text = `Set up Fretroom for me. It plays my music in a browser. Organize pieces into sets that I can save and reopen.

1. Look for the folder ~/Fretroom-lessons. If it is there, run: python3 ~/Fretroom-lessons/start.py version
   If it is missing or older than 3.11.0, download https://x.test/a.zip
   Its SHA-256 must be abc. Stop if it is not.
   Unpack it in my home folder with unzip -o. That makes or updates the folder, and my saved sets stay.
   If you may not write there, use the folder you are in.
2. Start it in the background and leave it running: python3 ~/Fretroom-lessons/start.py
   Give me the address it prints, and tell me to double-click "Open Fretroom" in that folder next time.
3. Read ~/Fretroom-lessons/lessons/README.md. If I have not said what I want to play, ask me.
   Write the music in Fretroom's MusicInput format. With the local page open, call save_music once with the score in music. Report the saved file and piece link.
   With the player closed, save the score JSON directly as a new file in lessons/. Keep the original when making a variation.
   Preserve any fingering and technique in the music. Fretroom handles the hands, sound, animation, looping and camera. Only direct the camera if I ask.
4. The page is finished. Do not change it, and do not build another one.

If I ask for an app of my own with the guitar in it, read ~/Fretroom-lessons/sdk/README.md instead.

`
const checks = {
  'the text of the home page'() {
    assert.equal(invitation(offer), text + 'What I want to play:')
  },
  'a lesson that somebody has begun on the website'() {
    const lesson = {
      ...{ id: 'lesson-x1', rev: '7', name: 'Blues', created: 1 },
      items: [{ play: 'scale', root: 'A', title: 'A “```” scale' }],
    }
    const copied = invitation({ ...offer, lesson, words: 'Add a solo.' })
    const start = `${text}Start with this set from the website. Save it as lesson-x1.json, or under another name if that one is taken.\n\n`
    assert.ok(copied.startsWith(start), copied)
    const end = '\n\nWhat I want to play: Add a solo.'
    assert.ok(copied.endsWith(end))
    // Only what belongs into the file, and exactly that.
    assert.deepEqual(JSON.parse(copied.slice(start.length, -end.length)), {
      ...{ name: 'Blues', created: 1 },
      items: lesson.items,
    })
  },
  'what the page says about a lesson on the website'() {
    const copied = invitation({
      ...{ ...offer, words: 'Repair “Lick”.' },
      lesson: { id: 'lesson-x1', name: 'Blues', items: [{ play: 'tab' }] },
      trouble: [{ title: 'Lick', message: 'There is no chord H.' }],
    })
    const end =
      '\n\nThe page says about “Lick”: There is no chord H.\n\nWhat I want to play: Repair “Lick”.'
    assert.ok(copied.endsWith(end), copied)
  },
  'a lesson without anything in it is only its name'() {
    const lesson = { id: 'lesson-x1', name: 'Blues', items: [] }
    assert.equal(
      invitation({ ...offer, lesson, words: 'Teach me a lick.' }),
      `${text}Put it into a set called “Blues”.\n\nWhat I want to play: Teach me a lick.`,
    )
  },
  'a lesson on the computer'() {
    assert.equal(
      request({
        words: 'Add a solo.',
        file: '/Users/sam/Fretroom-lessons/lessons/blues.json',
      }),
      'Add a solo.\n\nThe set is /Users/sam/Fretroom-lessons/lessons/blues.json. /Users/sam/Fretroom-lessons/lessons/README.md explains save_music. Send the score once and report where it was saved. For file edits run: python3 /Users/sam/Fretroom-lessons/start.py check blues\n',
    )
  },
  'what the page says about it goes along'() {
    const copied = request({
      words: 'Repair it.',
      file: '/a/lessons/blues.json',
      trouble: [
        { title: 'Lick', message: 'There is no chord H.' },
        { title: 'Solo', message: 'Unplayable.' },
      ],
    })
    assert.ok(
      copied.endsWith(
        ' check blues\nThe page says about “Lick”: There is no chord H.\nThe page says about “Solo”: Unplayable.\n',
      ),
      copied,
    )
  },
  'a folder with a space in its name, and Windows'() {
    assert.match(
      request({ words: 'x', file: '/Users/s m/F/lessons/my blues.json' }),
      /python3 "\/Users\/s m\/F\/start\.py" check "my blues"\n$/,
    )
    assert.match(
      request({ words: 'x', file: 'C:\\Users\\sam\\F\\lessons\\a.json' }),
      /C:\\Users\\sam\\F\\lessons\\README\.md explains .* run: py C:\\Users\\sam\\F\\start\.py check a\n$/,
    )
  },
}
for (const [name, check] of Object.entries(checks)) {
  try {
    check()
  } catch (e) {
    e.message = `${name}: ${e.message}`
    throw e
  }
}
console.log(`PASS ${Object.keys(checks).length} texts for an agent`)
