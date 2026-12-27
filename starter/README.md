# Fretroom lessons

A guitar that plays lessons in your browser. It runs on this computer, without an account and
without the internet. You need Python 3.9 or newer.

**Open it:** run `python3 start.py` in this folder (`py start.py` on Windows) and open the
address it prints. From then on you can double-click **Open Fretroom** here.

**Make a lesson:** press _New lesson_ in the page, or ask your coding agent for one. It finds
everything it has to know in [lessons/README.md](lessons/README.md).

**Your lessons** are the files in `lessons/`. Copy that folder to keep them safe. A lesson that you
delete goes to `lessons/deleted/`.

**Update:** unpack the newer version somewhere else, then copy your lessons, the `.json` files,
into its `lessons/`. Do not drag it over this folder: that can replace your lessons. Your agent can
unpack it over this one with `unzip -o`, and then they stay. `python3 start.py version` says which
version you have.

**Build your own app:** `example/` is a small one with the same guitar. Open `/example/` at the
address above, and read the [SDK guide](sdk/README.md).

The code is under the [MIT license](sdk/LICENSE). The guitars, sounds and fonts have
[credits and terms of their own](sdk/credits/index.html).
