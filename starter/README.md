# Fretroom music player

A 3D guitar that plays your saved music in a browser. It runs on this computer, without an account and
without the internet. You need Python 3.9 or newer.

**Open it:** run `python3 start.py` in this folder (`py start.py` on Windows) and open the
address it prints. From then on you can double-click **Open Fretroom** here.

**Start playing** by choosing an example, pasting an AI reply or dropping a music file onto the studio. Switch between Acoustic and Electric and select a camera angle above the guitar. Press **Play**. To have an agent fill a version, select **Copy for agent**, paste into your agent and tell it which song to add. For the general guide, use **Copy guitar guide** on the [Fretroom homepage](https://wpulier.github.io/fretroom-sdk/).

Choose **New song** and type a name. A **No TAB** row is ready for a song. Choose **Upload song** for Fretroom JSON or six-line text TAB, or **Copy for agent** to ask for music. **Add version** makes an editable copy under the original. Click the selected name or press F2 to rename it. **Upload song** accepts a reply or file. Open the title menu to write TAB or pick an example. **Examples** is at the bottom left. Choose **Back to workspace** to return. Use **Loop passage** to select bars or mark A and B. Your practice settings, favorites and folder links live in this browser. The music files live in the `lessons/` folder. Use **History** to recover an earlier version.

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
