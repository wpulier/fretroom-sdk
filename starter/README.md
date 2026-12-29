# Fretroom music player

A 3D guitar that plays your saved music in a browser. It runs on this computer, without an account and
without the internet. You need Python 3.9 or newer.

**Open it:** run `python3 start.py` in this folder (`py start.py` on Windows) and open the
address it prints. From then on you can double-click **Open Fretroom** here.

**Organize your music** with _New set_. Add a piece, drag to reorder it or import an SDK score with _Import_. The title menu has _Save a copy_ and _Download set_. Changes are saved automatically.

**Play a loop** by selecting _Whole piece_ or a section. You can adjust the view while it plays. To save a score from an assistant in one call, keep the page visible and use `python3 control.py save_music - < score.json`. You can also place a new SDK score file directly in `lessons/` before starting the app. The [assistant guide](lessons/README.md#connected-assistants) covers MCP, editing and previews.

**Your sets** are the files in `lessons/`. Copy that folder to keep them safe. A set that you
delete goes to `lessons/deleted/`.

**Update:** unpack the newer version somewhere else, then copy your sets, the `.json` files,
into its `lessons/`. Do not drag it over this folder: that can replace your sets. Your agent can
unpack it over this one with `unzip -o`, and then they stay. `python3 start.py version` says which
version you have.

**Build your own app:** `example/` is a small one with the same guitar. Open `/example/` at the
address above, and read the [SDK guide](sdk/README.md).

The code is under the [MIT license](sdk/LICENSE). The guitars, sounds and fonts have
[credits and terms of their own](sdk/credits/index.html).
