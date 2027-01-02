# Fretroom Guitar SDK

[**Fretroom SDK**](https://wpulier.github.io/fretroom-sdk/) · [**Copy guitar guide**](https://wpulier.github.io/fretroom-sdk/#agent) · [Docs](https://wpulier.github.io/fretroom-sdk/guide.html) · [Download v3.23.0](https://wpulier.github.io/fretroom-sdk/downloads/fretroom-guitar-3.23.0.tgz)

Turn chords, note events and timed gestures into a playable guitar in a browser. Drive an acoustic or electric instrument, position fingers, bend and pick strings, overlay intervals and respond to taps or MIDI messages. The SDK provides rendering and playback. Your app decides what to teach, what to score and when to advance.

## Play it in a minute

[Upload song](https://fretroom-b4428cdf.firebaseapp.com/playground.html#paste) reads Fretroom JSON, six-line TAB and chord sheets up to 1 MB. Choose Guitar Pro, partwise MusicXML or standard MIDI files up to 8 MB. The readers run locally. Select a part if prompted. Choose **Adjust** to review estimates. For PDF or photo input, choose **Copy instructions** and attach the file in your agent chat.

1. Choose **Copy for agent** on the [Fretroom homepage](https://fretroom-b4428cdf.firebaseapp.com/).
2. Paste it into your agent and tell it which song to add.
3. A connected agent can fill the version directly. Otherwise copy the returned music block, open **Paste into this version** in the same browser and confirm the update.

The [SDK page](https://wpulier.github.io/fretroom-sdk/#agent) also offers a [guitar guide](https://fretroom-b4428cdf.firebaseapp.com/SKILL.md) for new chats. You can paste a reply into the studio or drop in a music file without installing anything or signing in.

## Keep practicing

[Open My Pieces](https://fretroom-b4428cdf.firebaseapp.com/playground.html#my-music) to sign in with Google and sync across devices. Choose **Sign in → Continue with Google** in the tab with your piece to choose **Save to My Pieces** or **Keep in browser**. Chat links work without an account. On supported browsers, **Account → Connect assistant** lets you approve live editing for the current tab. Sign-in alone gives no assistant access.

The studio opens your last version or a blank **Untitled** file. Tap a fret to place a finger, drag a dot to move it, and tap it again to lift it. Choose a finger or leave it on Auto. Release away from the neck or press Escape to cancel a drag.

Choose **New song** and type a name. A **No TAB** row is ready for a song. Drag across the guitar or the empty TAB to strum without recording. Tap a TAB line for one open string. On an empty TAB choose **Copy for agent**. For a song you already opened, find it in the title menu. Paste it into your chat and describe what you want to play or change. **Add version** makes an editable copy under the original. Click the selected name or press F2 to rename it. **Upload song** accepts a reply or file. Open the title menu to write TAB or pick an example. **Examples** is at the bottom left. Choose **Back to workspace** to return to your open file or version. Use the three-dot menu on a row to rename or delete it.

Type a tempo in **BPM** or use **−** and **+**. To play a 60 BPM piece at half speed, enter 30. Choose **Notes**, **Intervals**, **Fingers** or **All** beside the tempo to label the fretboard. Choose **None** to hide the labels. The written music stays unchanged.

Use the repeat arrows to turn looping on or off. Choose **Set range** to repeat bars or set the start and end as you listen. **Zoom** changes the size of the sheet. Open **Guitar layers** to show or hide the strings, frets, labels, guitar, hands or player. Playback waits for your tap. Sound can continue in the background where the browser allows it.

Open the piece title menu to find **Copy for agent** and **History**. **Copy for agent** copies the selected music and practice settings. When you open or paste a revision with the same title, confirm **Update this piece**, **Save as new version** or **Keep both**. If the title changed, open the original, paste your reply into the studio and select **Update this piece** before confirming. **History** restores an earlier version. The studio validates changes before saving.

Signed-out web music is stored in this browser on this site. Clearing site data can erase it. Open the title menu and choose **Download file** for a portable copy. A saved bookmark depends on that library. An original music link contains the notes in its fragment, so share it only with the intended recipients. Browser history and chat providers may retain links.

## Practise a change

Choose **Examples → Techniques → G to C** and **Fingers**. Fold TAB and watch the solid dot for the pluck, the outlined destination and the short mark under a held finger. Numbers inside the dots are fretting fingers. Numbers along the lower edge are frets. The diagram opens on the full neck. Turn off **Full neck** for a closer view of the current grip. The guide remembers that choice for this piece. Tap a pattern step to move to it. Shift-click a second step to extend the selection.

Choose **Lesson** to step through the movement, inspect the harmony, practise with fewer hints or preview a different location or key. **Return to piece** restores the saved setup. **Guides** lets you pin or hide individual cues, set a personal default and optionally share a layout. For unmarked TAB, **Practice rhythm** changes the spacing without writing a rhythm into your music.

Run `npm run test:guides`, `npm run test:guide-browser` and `npm run benchmark:guides` after a build. The [guitar trial sheet](PRACTICE-TRIALS.md) includes two example passages and a place to record observations.

## Optional live editing

The downloaded player runs on your computer without sign-in. [Download the player](https://wpulier.github.io/fretroom-sdk/downloads/fretroom-lessons-3.23.0.zip), verify [SHA256SUMS](SHA256SUMS), extract it and run `python3 start.py` in Fretroom-lessons. It needs Python 3.9 or newer. Open the printed address and leave the tab open. The local player stores scores in `lessons/`. To bring over a web piece, download it and open the file in the local player.

Use the [assistant connection guide](starter/lessons/README.md#connected-assistants). For a new piece, `save_music` needs only `music`. The player chooses fingers, timing, sound and motion and returns the saved location, revision and piece link. Send the existing set, piece ID and current revision to change the same music during playback. The same score can benefit from future player updates.

[Google sign-in and private sync](google/README.md) are available in the optional Firebase deployment. [Remote HTTP assistant setup](cloud/README.md) uses a separate deployment. The default web build and offline player never send a library to an account service. [Release checks](STUDIO-TESTING.md) cover the handoff and rehearsal journey.

To export a local lesson after building, install FFmpeg and Chrome or set `CHROME` to a Chromium executable. Run `npm run export:video -- examples/session-study.json study.mp4 --item thirds --height 1080 --fps 30`. Choose 2160 for 4K. The renderer uses local samples and writes timed captions into the film. Use `--no-captions` for a clean take, `--seconds 2` for a short proof or `--flat` for the 2D board. Rendering can take longer than playback. Keep asset attribution with the finished film as described in [ASSETS.md](ASSETS.md).

## Work on the hands

[**Blender workflow**](authoring/HANDS.md) · [Download the four Blender files](https://github.com/wpulier/fretroom-sdk/releases/download/v3.13.0/fretroom-hands-3.13.0.zip) · [Runtime modules](src/hands/)

Edit [hand.blend](authoring/art/hand.blend). One hand serves both sides. With Blender 4.5 LTS and the [development dependencies](#develop), run `npm run hands:export` and `npm run dev`. The [acoustic](authoring/art/player-acoustic.blend) and [electric](authoring/art/player-electric.blend) scenes show how the rigs sit on the instruments.

## Build with an agent

The [music authoring guide](starter/lessons/README.md) shows how to describe music or a lesson. The local player checks files with `python3 start.py check`.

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

Download the [SDK archive](https://wpulier.github.io/fretroom-sdk/downloads/fretroom-guitar-3.23.0.tgz), then extract it into your web root.

```sh
mkdir -p public/sdk
tar -xzf fretroom-guitar-3.23.0.tgz --strip-components=1 -C public/sdk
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

TypeScript projects can install the archive locally with `npm install ./fretroom-guitar-3.23.0.tgz`. See the [integration notes](SDK.md) for asset paths, events, MIDI and cleanup. The package includes its own type declarations. It is distributed here as a tarball.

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
