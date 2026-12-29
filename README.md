# Fretroom Guitar SDK

[**Fretroom SDK**](https://wpulier.github.io/fretroom-sdk/) · [**Copy for your agent**](https://wpulier.github.io/fretroom-sdk/#agent) · [Docs](https://wpulier.github.io/fretroom-sdk/guide.html) · [Download v3.14.3](https://wpulier.github.io/fretroom-sdk/downloads/fretroom-guitar-3.14.3.tgz)

Turn chords, note events and timed gestures into a playable guitar in a browser. Drive an acoustic or electric instrument, position fingers, bend and pick strings, overlay intervals and respond to taps or MIDI messages. The SDK provides rendering and playback. Your app decides what to teach, what to score and when to advance.

## Play it in a minute

[Download the music player](https://wpulier.github.io/fretroom-sdk/downloads/fretroom-lessons-3.14.3.zip). It is the [Playground](https://wpulier.github.io/fretroom-sdk/playground.html) on your own computer, where every set is a file that you or your coding agent can write. Both 3D guitars, hands, lighting and sounds are included. It needs Python 3.9 or newer, and no package, account or API key.

1. Verify your download against [SHA256SUMS](SHA256SUMS) before unpacking.
2. Extract the ZIP and run `python3 start.py` inside the Fretroom-lessons folder.
3. Open the address that it prints. Play an example, or press **New set**.

For an app of your own, start from the small one in `example/`. The same address shows it at `/example/`.

## Save and loop music

A **set** holds pieces in the order you choose. A **piece** can be a song, an arpeggio, a riff, a progression or an exercise. Choose **New set** and **Music loop**, or choose **Import** for SDK JSON. Play **Whole piece** or select a section. Move the camera or switch between notes, intervals and finger numbers as the loop repeats. Open the piece title menu to **Save a copy** or **Download set**. Local saves still use the existing `lessons/` folder.

A new piece only needs the notation. Give the connected assistant the `save_music` tool or run `python3 control.py save_music - < score.json` with the local player visible. The reply includes the saved file, piece link and revision. With the app closed, a new `lessons/warmup.json` can contain the same raw SDK score.

Connect an assistant to the local app with [the command and MCP guide](starter/lessons/README.md#connected-assistants). Developers can use [the same controls from JavaScript](SDK.md#direct-a-performance). Try [two versions of String crossings](examples/string-crossings.json), or [an example with timed directions](examples/session-study.json).

To export a local lesson after building, install FFmpeg and Chrome or set `CHROME` to a Chromium executable. Run `npm run export:video -- examples/session-study.json study.mp4 --item thirds --height 1080 --fps 30`. Choose 2160 for 4K. The renderer uses local samples and writes timed captions into the film. Use `--no-captions` for a clean take, `--seconds 2` for a short proof or `--flat` for the 2D board. Rendering can take longer than playback. Keep asset attribution with the finished film as described in [ASSETS.md](ASSETS.md).

## Work on the hands

[**Blender workflow**](authoring/HANDS.md) · [Download the four Blender files](https://github.com/wpulier/fretroom-sdk/releases/download/v3.13.0/fretroom-hands-3.13.0.zip) · [Runtime modules](src/hands/)

Edit [hand.blend](authoring/art/hand.blend). One hand serves both sides. With Blender 4.5 LTS and the [development dependencies](#develop), run `npm run hands:export` and `npm run dev`. The [acoustic](authoring/art/player-acoustic.blend) and [electric](authoring/art/player-electric.blend) scenes show how the rigs sit on the instruments.

## Build with an agent

Open [Copy for your agent](https://wpulier.github.io/fretroom-sdk/#agent), press **Copy for your agent**, paste it into your coding agent and say what you want to learn, such as “Teach me a blues lick in A.” It sets up the lesson space on your computer and writes the lesson. The page shows it within two seconds. [How a lesson is written](starter/lessons/README.md) fits on one page, and `python3 start.py check` says what is wrong with one.

For an app with the guitar in it, give your agent the [integration notes](SDK.md) instead. They come with the package as `sdk/README.md`.

[Local performance results and reproducible benchmarks](PERFORMANCE.md) cover launch time, camera control, contact planning and playback.

## Describe a lesson

Install the local archive and serve its assets as shown below. A single definition can drive the diagram, both hands and the sound. The same resolver works in your Three.js app.

```js
import { createGuitar } from '@fretroom/guitar'
const guitar = await createGuitar(mount, { assets: '/sdk/', audio: true, loading: 'auto' })
const lesson = await guitar.prepare({
  kind: 'scale', root: 'A', family: 'minor pentatonic', position: 5, bpm: 80
})
if (lesson.ok) {
  const { player } = lesson
  player.show({ map: 'full', labels: 'interval', hands: 'both' })
  playButton.onclick = () => player.play()
  hideButton.onclick = () => player.view({ labels: 'none' })
} else {
  console.warn(lesson.issues)
}
```

Try [songs, chords, structured events, pasted TAB and live edits](SDK.md#from-a-musical-idea-to-a-playable-lesson). The small app in `example/` of the lesson space has a lesson menu and a TAB editor. Everything runs locally.

## Start with JavaScript

Download the [SDK archive](https://wpulier.github.io/fretroom-sdk/downloads/fretroom-guitar-3.14.3.tgz), then extract it into your web root.

```sh
mkdir -p public/sdk
tar -xzf fretroom-guitar-3.14.3.tgz --strip-components=1 -C public/sdk
```

Save this as `public/index.html` and run `python3 -m http.server 8000 --bind 127.0.0.1 --directory public`. Open [the local demo](http://127.0.0.1:8000/).

```html
<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>First chord</title>
<div id="neck" style="height:380px"></div>
<button id="play" disabled>Strum</button>
<script type="module">
  import { createGuitar } from './sdk/guitar.js'
  const g = await createGuitar(document.querySelector('#neck'), { audio: true })
  g.show(g.chart.chord('Db', 'm7♭5', 5))
  g.set({ hands: 'both', labels: 'interval', camera: { horizontal: true } })
  const play = document.querySelector('#play')
  play.onclick = () => g.strum('down', 40)
  play.disabled = false
</script>
```

TypeScript projects can install the archive locally with `npm install ./fretroom-guitar-3.14.3.tgz`. See the [integration notes](SDK.md) for asset paths, events, MIDI and cleanup. The package includes its own type declarations. It is distributed here as a tarball.

## Explore

- The [Playground](https://wpulier.github.io/fretroom-sdk/playground.html) plays nine pieces with a pick, with pick and fingers, and with bare fingers. It also makes scales, arpeggios and chord exercises in any key, and shows single techniques and chord shapes. Every other tab is a lesson of your own, with TAB, chord sheets and notes beside the guitar. Everything opens with somebody who plays it. Switch the player, the hands, the guitar, labels, frets and strings on or off, down to a bare diagram, while the camera stays where it is. Open **Code** on any of them to change its cues or a finger, copy the JavaScript or export a lesson. Click a finger number under the TAB to play that note with another finger. See [how they are written](examples/songs/README.md).

- [Travis picking in E](https://wpulier.github.io/fretroom-sdk/playground.html?program=motion&clip=Pattern&style=travis) uses the SDK's picking planner, hand rig, wire contact and sample player. Play the thumb alone, look at it on strings 6 and 4, or change the fourth string from E3 to open D3.

- [Touch studies](examples/performance-lab/README.md#touch-studies) lets you vary arm weight, finger pressure and attack in six performances. It uses the public Three.js entry point and starts silently.

- [API guide](https://wpulier.github.io/fretroom-sdk/guide.html) covers playback, chord grids, overlays, input and scoring.

3D hands require WebGPU or WebGL 2. The automatic fallback keeps a playable 2D fretboard. Sound starts after a user gesture. The MIDI adapter accepts note messages. The host application controls hardware access.

## Develop

Use Node 24 and Python 3.9 or newer. Run `npm ci --ignore-scripts`, `npm run build`, then `npm test`. Run `npm run benchmark:session` to measure warm edits. Run `npm run test:control` with Chrome for the packaged assistant workflow, or use `CHROME=/path/to/chromium FLAT=1 npm run test:control` for the 2D fallback. Run `npm run test:install` to check the packed SDK inside a new app. [The hand checks](authoring/HANDS.md#make-a-first-edit) need no browser. Run `npm run test:regression` with Chrome installed to test the generated tarball without starting a server or enabling audio. Run `npm run preview` to serve [the built website](http://127.0.0.1:5193/). With Chrome installed, run `npm run test:browser` in another terminal. The website is built in `dist/` with a checked list of files. Only that directory belongs on the Pages branch.

## License

Original SDK and website code and documentation use the [MIT license](LICENSE). Original Fretroom 3D assets are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Commercial use, modification and resale are permitted with attribution. See [scope and a credit you can copy](ASSETS.md). Third-party materials retain their own terms. Keep the [asset credits](https://wpulier.github.io/fretroom-sdk/sdk/credits/) with the distribution.


## Editable source and independent Three.js host

Use the [Blender source guide](authoring/README.md) to rebuild the two guitars, studio detail levels and skinned hands. The [standalone hand review](examples/hand-review/README.md) exercises an app-owned scene, renderer, camera and clock using the experimental `@fretroom/guitar/three` export. The original embed still works on its own.

The [performance lab](examples/performance-lab/README.md) plays editable TAB sheets on both guitars. Generate chord progressions and scale runs, step through individual attacks, play with a metronome or backing track, and inspect hand contact and travel in eight views.
