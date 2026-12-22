// Plain text only. No source inspection, application state or clipboard reads.
const $ = (id) => document.getElementById(id)
const root = new URL('./', import.meta.url)
const url = (path) => new URL(path, root).href
const archive = $('sdkDownload').href
const checksum = $('sdkDownload').dataset.sha256
const filename = new URL(archive).pathname.split('/').pop()
const version = filename.slice('fretroom-guitar-'.length, -4)
const starter = url(`downloads/fretroom-starter-${version}.zip`)
const fence = '```'
const prompt = `Use Fretroom Guitar SDK ${version} to build the guitar feature I describe. Ask what I want to teach or play if I haven't supplied an idea. Use only the public API. Keep the interface, lesson content, scoring and navigation in my app.

Get the SDK
- Download the SDK archive from ${archive}
- Before installing or unpacking, verify that its SHA-256 equals ${checksum}. Stop on any mismatch. Use a fresh directory and keep existing app files intact.
- For a working app with both acoustic and electric 3D models, hands and local audio, the optional ZIP is ${starter}. Verify the ZIP using ${url('downloads/SHA256SUMS')}.
- The public source is https://github.com/wpulier/fretroom-sdk. If the download is blocked, build from source with npm ci --ignore-scripts and npm run build, or ask me to attach the archive. The package isn't on the public npm registry. Read the included README.md, guitar.d.ts, authoring.d.ts, live.d.ts, score.d.ts and lesson.d.ts. Optional web guide ${url('guide.html')}
- For an existing app, install the archive locally, import from '@fretroom/guitar' and copy the installed package directory to public/sdk/ during the build. Use assets:'/sdk/' or adjust both paths for a subdirectory. Preserve the whole package. Code is MIT. Include the original models’ CC BY 4.0 attribution from ASSETS.md and preserve the separate third-party notices in credits/index.html. Serve everything from the app's origin without a runtime connection to the Fretroom website.

To start from scratch, save the HTML below as public/index.html. Run these commands in the directory containing the archive.
${fence}sh
mkdir -p public/sdk
tar -xzf ${filename} --strip-components=1 -C public/sdk
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
${fence}

${fence}html
<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Play a chord</title>
<div id="guitar" style="height:400px"></div>
<button id="play" disabled>Play chord</button>
<output id="hit" aria-live="polite">Tap a fret</output>
<script type="module">
import { createGuitar } from '/sdk/guitar.js'
const g = await createGuitar(document.getElementById('guitar'), {
  assets:'/sdk/', audio:true, loading:'auto', input:'select'
})
g.show(g.chart.chord('Db','m7♭5',5))
g.set({hands:'both', labels:'interval', camera:{horizontal:true}})
const off = g.subscribe(e => {
  if (e.type === 'error') document.getElementById('hit').value = e.message
  if (e.type !== 'position' && e.type !== 'marker') return
  g.fret(e.string, e.fret, true)
  document.getElementById('hit').value = 'String ' + e.string + ', fret ' + e.fret
})
const play = document.getElementById('play')
play.onclick = () => g.strum('down', 40)
play.disabled = false
// On unmount, call off() and g.destroy().
</script>
${fence}

Authoring a performance
- For chords, scales, notes, songs or TAB, prefer g.prepare. Use this in place of the chord chart and strum handler above. No AI service is needed at runtime.
${fence}js
const lesson = await g.prepare({ kind:'scale', root:'A', family:'minor pentatonic', position:5, bpm:80 })
if (lesson.ok) {
  const { player } = lesson
  player.show({ map:'full', labels:'interval', hands:'both' })
  const play = document.getElementById('play')
  play.textContent = 'Play scale'
  play.onclick = () => player.play()
  play.disabled = false
  // To hide overlays mid-song use player.view({labels:'none', map:'current'}).
  // On unmount call player.destroy(), off() and g.destroy().
} else {
  document.getElementById('hit').value = lesson.issues[0].message
}
${fence}
- Pass {kind:'progression', chords:['Am','F','C','G'], bpm:120} or {kind:'textTab', text, bpm:80, subdivision:'eighth'}. Pasted TAB uses six aligned strings, high E first. Tell learners that timing is inferred and let them adjust it. Check issues and preserve explicit instructions. Use authoring.d.ts for grouped events, techniques, custom intervals and song sections.
- Use await player.changeChord('F') for a live chord change. Check the returned beat and any issues. Change just the view with player.view, or audition a single note with g.audition({note:'E4'}). Keep player.arrangement.source and player.exportMusic() for editing. With automatic loading use await g.switchInstrument('electric') before showing a new lesson on that guitar.

Adapt to the lesson
- String 6 is low E and 1 is high E. Frets arrays run 6 to 1, null for muted and 0 for open. Use g.input('fret') for chord editing. Tapping a held dot toggles it off. To repeat notes, use 'select' and g.fret(string, fret, true) as above. Custom markers emit 'marker' instead of 'position'. g.set(patch) changes the pose. g.pluck(string) sounds a held note.
- Use g.program(cues) with strictly increasing times in milliseconds from {at:0}. See lessons/movement.json for bends, slides and picking. Use player.seek(ms), player.speed(0.7) or player.pause(). Call player.play(0) from a user gesture. Its promise resolves on startup. Before playing, register const offEnd = player.onEnd(() => enableAnswers()). This runs once per natural finish, never on seek or pause. Ignore taps during the demo. On an 'error' event, offer replay and reset any busy state. Call offEnd() when changing steps or unmounting.
- For multiple steps import createLesson, use lessons/phrase.json as a version 2 example and call const session = createLesson(g, doc), session.open(stepId), then use session.player. session.submit checks a single contact or an unordered fingering. For ordered phrases, advance your own cursor on each correct position or marker event. Demo plucks are not answers.
- Use g.project(string, fret) for local CSS pixel coordinates, g.performance() for hand joints and strings, and createBoards() for grids. Provide well-spaced touch controls. If g.backend === '2D', keep the lesson playable with note labels and text cues instead of hand visuals.
- For MIDI import createMidiInput and call const midi = createMidiInput(g). Forward complete messages to midi.send(event.data). Test with [144,66,96] and [128,66,0]. Call midi.reset() on disconnect. Hardware access requires user opt-in.

Verify local assets, a silent initial render, gesture-based sound, input, retries and cleanup on desktop and mobile. Tell me how to try it and which files own my lesson.`
const modal = $('agentDialog')
$('prompt').value = prompt
$('savePrompt').href = URL.createObjectURL(
  new Blob([prompt], { type: 'text/markdown' }),
)
function show() {
  if (!modal.open) modal.showModal()
}
$('showPrompt').onclick = show
const label = $('copyLabel')
const originalLabel = label.textContent
let timeout
function resetCopy() {
  clearTimeout(timeout)
  label.textContent = originalLabel
  label.style.removeProperty('inline-size')
  $('copied').textContent = ''
}
async function copy() {
  try {
    await navigator.clipboard.writeText(prompt)
    if (modal.open) modal.close()
    $('copied').textContent =
      'Copied. Paste into your agent and add your idea. The public SDK link is included.'
    // Reserve exactly the measured label width while showing the shorter confirmation.
    label.style.inlineSize = label.getBoundingClientRect().width + 'px'
    label.textContent = 'Copied ✓'
    clearTimeout(timeout)
    timeout = setTimeout(resetCopy, 2200)
  } catch {
    resetCopy()
    show()
    $('copyTip').textContent =
      'Clipboard unavailable. Copy the selected text or save the Markdown file.'
    $('prompt').focus()
    $('prompt').select()
  }
}
window.addEventListener('pagehide', resetCopy)
$('copyAgent').onclick = $('copyInside').onclick = copy
if (new URL(location.href).hash === '#agent') show()
