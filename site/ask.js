// What somebody copies for their agent. It is the only thing that an agent gets to know
// before it has the folder, so every word counts. `ask-test.mjs` has it word for word.

const home = '~/Fretroom-lessons'
const said = ({ title, message }) =>
  `The page says about ${title ? `“${title}”` : 'the file'}: ${message}`

/**
 * Sets everything up and has a lesson written. `zip` is where the folder is, `lesson` what
 * somebody has begun on the website, and `words` what they want. `trouble` is what the page
 * cannot play of it, as `{ title, message }`.
 */
export function invitation({
  version,
  zip,
  sha256,
  lesson,
  words,
  trouble = [],
}) {
  const { id, rev, ...begun } = lesson ?? {}
  return [
    `Set up Fretroom for me. It is a guitar that plays lessons in my browser, and you write the lessons.

1. Look for the folder ${home}. If it is there, run: python3 ${home}/start.py version
   If it is missing or older than ${version}, download ${zip}
   Its SHA-256 must be ${sha256}. Stop if it is not.
   Unpack it in my home folder with unzip -o. That makes or updates the folder, and my lessons stay.
   If you may not write there, use the folder you are in.
2. Start it in the background and leave it running: python3 ${home}/start.py
   Give me the address it prints, and tell me to double-click "Open Fretroom" in that folder next time.
3. Read ${home}/lessons/README.md. If I have not said what I want to learn, ask me.
   Write it as a lesson in that folder. Then run: python3 ${home}/start.py check
   When it says that all is fine, you are done.
4. The page is finished. Do not change it, and do not build another one.

If I ask for an app of my own with the guitar in it, read ${home}/sdk/README.md instead.`,
    ...(lesson?.items.length
      ? [
          `Start with this lesson from the website. Save it as ${id}.json, or under another name if that one is taken.`,
          JSON.stringify(begun, null, 2),
        ]
      : lesson
        ? [`Put it into a lesson called “${lesson.name}”.`]
        : []),
    ...(trouble.length ? [trouble.map(said).join('\n')] : []),
    ['What I want to learn:', ...(words ? [words] : [])].join(' '),
  ].join('\n\n')
}

/**
 * More for a lesson that is a file on this computer. Trouble without a title is about the
 * whole file.
 */
export function request({ words, file, trouble = [] }) {
  const slash = file.includes('\\') ? '\\' : '/'
  const folder = file.split(slash).slice(0, -1)
  const name = file
    .split(slash)
    .at(-1)
    .replace(/\.json$/, '')
  const quoted = (path) => (/\s/.test(path) ? `"${path}"` : path)
  const start = quoted([...folder.slice(0, -1), 'start.py'].join(slash))
  const run = `${slash === '/' ? 'python3' : 'py'} ${start} check ${quoted(name)}`
  const readme = [...folder, 'README.md'].join(slash)
  return [
    `${words}\n`,
    `The lesson is ${file}. ${readme} says how a lesson is written. Then run: ${run}`,
    ...trouble.map(said),
    '',
  ].join('\n')
}
