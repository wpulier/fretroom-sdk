# Fretroom starter

This folder contains a complete static guitar app. No package install, API key, account, or remote asset service is required. It includes the acoustic and electric guitars, detailed models, rigged hands, lighting, fonts, sound samples and SDK.

## Run

Open a terminal in this folder. With Python 3 installed, run the following command.

    python3 -m http.server 8000 --bind 127.0.0.1

Open [the starter](http://127.0.0.1:8000/). A local web server is necessary because browsers restrict module imports and asset requests from file URLs. Any static HTTP server can serve this directory.

Choose a guitar or chord and press **Strum chord**. On a browser with 3D support, try **Full guitar** and **Hide hands**. The 2D fallback preserves notes and sound.

The lesson menu also plays A minor pentatonic, a four-chord progression or a pasted six-line TAB. Change note labels or show the hands while playback continues. Press **Change to Dm** during the progression to replace the next reachable chord. After pasting TAB, choose BPM and a subdivision to adjust the inferred rhythm. A malformed line keeps Play disabled until you fix it.

## Change it

Edit `app.js` to change the chord, instrument or hand pose. Edit `index.html` to change the page. Keep the `sdk/` directory together. The [SDK guide](sdk/README.md) and [type declarations](sdk/guitar.d.ts) document the API.

The starter code and SDK code are MIT licensed. Keep the [license](sdk/LICENSE) and [asset credits](sdk/credits/index.html) with your copy. See the asset credits for separate rights and terms.
