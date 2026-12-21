# Fretroom Guitar SDK

[**Fretroom SDK**](https://wpulier.github.io/fretroom-sdk/) · [**Copy for your agent**](https://wpulier.github.io/fretroom-sdk/#agent) · [Docs](https://wpulier.github.io/fretroom-sdk/guide.html) · [Download v3.5.0](https://wpulier.github.io/fretroom-sdk/downloads/fretroom-guitar-3.5.0.tgz)

Turn chords, note events and timed gestures into a playable guitar in a browser. Drive an acoustic or electric instrument, position fingers, bend and pick strings, overlay intervals and respond to taps or MIDI messages. The SDK provides rendering and playback. Your app decides what to teach, what to score and when to advance.

## Play it in a minute

[Download the starter ZIP](https://wpulier.github.io/fretroom-sdk/downloads/fretroom-starter-3.5.0.zip). Both 3D guitars, detailed variants, animated hands, textures, lighting and local samples are included. There are no runtime package installs or API keys.

1. Verify your download against [SHA256SUMS](SHA256SUMS) before unpacking.
2. Extract the ZIP and run `python3 -m http.server 8000 --bind 127.0.0.1` inside the extracted Fretroom folder.
3. Visit [the starter](http://127.0.0.1:8000/). Strum a chord, switch instruments or zoom out to see the full guitar. To customize the app, edit `app.js`.

## Build with an agent

Open [Copy for your agent](https://wpulier.github.io/fretroom-sdk/#agent), press **Copy for your agent** and paste into your coding assistant. Add a short request such as “Show me a slide, then have me tap the two notes back in order.” The instructions include the public package, an HTML starter and input and playback examples.

## Start with JavaScript

Download the [SDK archive](https://wpulier.github.io/fretroom-sdk/downloads/fretroom-guitar-3.5.0.tgz), then extract it into your web root.

```sh
mkdir -p public/sdk
tar -xzf fretroom-guitar-3.5.0.tgz --strip-components=1 -C public/sdk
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

TypeScript projects can install the archive locally with `npm install ./fretroom-guitar-3.5.0.tgz`. See the [integration notes](SDK.md) for asset paths, events, MIDI and cleanup. The package includes its own type declarations. It is distributed here as a tarball.

## Explore

- [Travis picking in E](https://wpulier.github.io/fretroom-sdk/editor.html?program=motion&clip=Pattern&style=travis) uses the SDK's picking planner, hand rig, wire contact and sample player. Isolate the bass, inspect the thumb on strings 6 and 4, or change the fourth string from E3 to open D3.

- [Touch studies](examples/performance-lab/README.md#touch-studies) lets you vary arm weight, finger pressure and attack in six performances. It uses the public Three.js entry point and starts silently.

- [Playground](https://wpulier.github.io/fretroom-sdk/editor.html) edits shapes, hand poses, motion cues and camera angles. Copy the JavaScript or export lesson JSON.
- [Examples](https://wpulier.github.io/fretroom-sdk/examples.html) opens editable presets for chords, motion, lessons and MIDI.
- [API guide](https://wpulier.github.io/fretroom-sdk/guide.html) covers playback, chord grids, overlays, input and scoring.

3D hands require WebGPU or WebGL 2. The automatic fallback keeps a playable 2D fretboard. Sound starts after a user gesture. The MIDI adapter accepts note messages. The host application controls hardware access.

## Develop

Use Node 24 and Python 3.9 or newer. Run `npm ci --ignore-scripts`, `npm run build`, then `npm test`. Run `npm run test:regression` with Chrome installed to test the generated tarball without starting a server or enabling audio. Run `npm run preview` to serve [the built website](http://127.0.0.1:5193/). With Chrome installed, run `npm run test:browser` in another terminal. The website is built in `dist/` with a checked list of files. Only that directory belongs on the Pages branch.

## License

Original SDK and website code and documentation use the [MIT license](LICENSE). Original Fretroom 3D assets are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Commercial use, modification and resale are permitted with attribution. See [scope and a credit you can copy](ASSETS.md). Third-party materials retain their own terms. Keep the [asset credits](https://wpulier.github.io/fretroom-sdk/sdk/credits/) with the distribution.


## Editable source and independent Three.js host

Use the [Blender source guide](authoring/README.md) to rebuild the two guitars, studio detail levels and skinned hands. The [standalone hand review](examples/hand-review/README.md) exercises an app-owned scene, renderer, camera and clock using the experimental `@fretroom/guitar/three` export. The original embed still works on its own.

The [performance lab](examples/performance-lab/README.md) plays editable TAB sheets on both guitars. Generate chord progressions and scale runs, step through individual attacks, play with a metronome or backing track, and inspect hand contact and travel in eight views.
