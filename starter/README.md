# Fretroom music player

A 3D guitar that plays your saved music in a browser. It runs on this computer, without an account and
without the internet. You need Python 3.9 or newer.

**Open it:** run `python3 start.py` in this folder (`py start.py` on Windows) and open the
address it prints. From then on you can double-click **Open Fretroom** here.

**Start playing** by choosing an example or using **New piece → Paste reply or import file** to paste an AI reply or choose a music file. Switch between Acoustic and Electric and select a camera angle above the guitar. Press **Play**. If you need the one-line prompt for a new chat, use **Copy for AI** on the [Fretroom homepage](https://wpulier.github.io/fretroom-sdk/).

Use **New piece** in the sidebar to start or import music. **Examples** sits beside **Docs**. Choose **All pieces** to return from an example or set. **Search** finds pieces, variations and sets by name. Select a variation count to browse without interrupting playback. Choose **Original** or a variation, then **Add variation** to work on a copy. Hover over a row or focus it to reveal **Rename**. On touchscreens, select the piece first. Find recent plays, favorites and collections under **Organize**. Use **Loop passage** to select bars or mark A and B. Your practice settings, favorites and collections live in this browser. The music files live in the `lessons/` folder. Use **History** to recover an earlier version.

**Live editing** works with a local assistant while the player is open. See the [assistant guide](lessons/README.md#connected-assistants). A local assistant can save a score with `python3 control.py save_music - < score.json`. The page may be in the background. Your browser can restrict background audio.

**Your sets** are the files in `lessons/`. Copy that folder to keep them safe. A set that you
delete goes to `lessons/deleted/`.

**Update:** unpack the newer version somewhere else, then copy your sets, the `.json` files,
into its `lessons/`. Do not drag it over this folder: that can replace your sets. `python3 start.py version` says which
version you have.

**Build your own app:** `example/` is a small one with the same guitar. Open `/example/` at the
address above, and read the [SDK guide](sdk/README.md).

The code is under the [MIT license](sdk/LICENSE). The guitars, sounds and fonts have
[credits and terms of their own](sdk/credits/index.html).
