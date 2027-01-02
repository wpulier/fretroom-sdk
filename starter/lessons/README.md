# Save music

For a new piece, write one SDK `MusicInput`. The player supplies the hands, strings, audio, loop controls, note labels and camera. Include fingering, timing or other musical details when they matter. No camera track, instructions, IDs or generated cues are required.

With the local player open, call **save_music** once with `music` set to the score. The command line also accepts the score itself over stdin.

```sh
python3 control.py save_music '{"kind":"scale","root":"C","family":"major","bpm":80}'
python3 control.py save_music - < score.json
```

Run these from the application folder. The app checks playability, saves the editable score, opens it and returns the file, set, piece ID, revision and local link. Report where it was saved. The player handles playback when the user presses Play. Music alone fills the selected blank lesson or saves a standalone piece. Use `folderName` for a new folder or pass an existing folder ID in `set` to append a lesson. Supply `title` to name it. To replace a score, include its `set`, `pieceId` and latest `rev` together. To keep a variation alongside the original, pass `set`, `variationOf` (the source piece ID) and the latest `rev`, omitting `pieceId`. A conflict leaves the existing file intact.

With the app closed, a new file here such as `warmup.json` can contain just the score. The filename gives it a name. It opens as a folder with one lesson named by the file and ID `score`. Opening the file leaves the source intact. Saving a change from the player writes the normal set format. Use `python3 start.py check` for file structure. The player checks playability on load.

Choose the shortest representation that keeps the intended music.

- `{"kind":"chord","chord":"Am"}` for a chord. Use `progression` with `chords` for changes.
- `{"kind":"sheet","text":"[C:2] [G:2]\n[Am]"}` for a chord sheet. Each symbol lasts one bar unless you give its duration in quarter notes. Bracketed chords may sit over words.
- `textTab` with six lines in `text` for ASCII TAB. Use `tab` with `events` for exact rhythm and fingering.
- `notes` with a list of pitches for an arpeggio, or `events` for timed attacks and rests. An individual note can specify `string`, `fret`, `finger`, picking `player`, velocity and technique.
- `song` with `sections` for a whole piece. Each section has a name, music and an optional repeat count. Fretroom builds the loop menu from these.

For interval labels, keep the chord symbols when you know them. An event can include both `"chord":"G/B"` and `frets` to show an exact inversion. For melodic or arpeggiated notes, give the passage or event a `root`. For example, `{"root":"G","notes":[{"pitch":"A3","role":"9"}]}` teaches A as the ninth of G. Without a written root or chord, the player infers the harmony from recognizable grips and starts from C until it finds one.

See [the SDK music reference](../sdk/README.md#save-music-in-sets) for the full model. The controls below are optional for editing, playback and live views.

## Music folders

The sidebar shows each saved set as a folder and each piece in it as a lesson. Each piece can be a song, riff, arpeggio, or exercise.
The player loops the music and lets you change the camera and labels as you listen.
For new SDK work use `play: "music"` with the editable score. A song supplies its own
loop sections. Camera cues and instructions are optional.

Each set lives in one `<name>.json` file here. Older lesson files still open.
Each file appears as a folder in the sidebar. Expand it to see its lessons.

- Add a piece by appending an entry to `items`.
- To start another set, use a new filename with lowercase letters, numbers and dashes.
- Keep the `id` when editing a piece. Give a variation a new ID to keep both versions.

Read the file again right before you change it. Somebody may have changed it in the page.

When you have written a set, run `python3 ../start.py check` in this folder, or
`py ..\start.py check` on Windows. It says what is wrong with it, and where. This checks file structure. Use the connected tools below to verify playability.

```json
{
  "name": "Blues in A",
  "items": [
    {
      "play": "scale",
      "root": "A",
      "type": "minor pentatonic",
      "way": "pick",
      "bpm": 90
    },
    {
      "title": "First lick",
      "play": "tab",
      "tab": [
        "e|---------------------|",
        "B|---------5---8b10-8--|",
        "G|---5h7-----7---------|",
        "D|-7-------------------|",
        "A|---------------------|",
        "E|---------------------|"
      ],
      "each": "eighth",
      "way": "pick",
      "bpm": 84,
      "notes": "Push the bend up to the note, then let it down slowly."
    },
    {
      "title": "Strum and sing",
      "play": "chords",
      "sheet": [
        "[Verse]",
        "[A]Write the words like this, with the [D]chords where they fall,",
        "[A]one bar for every chord, and the [E]page plays them all"
      ],
      "way": "pick",
      "bpm": 80
    },
    {
      "title": "Every string with a finger of its own",
      "play": "cues",
      "cues": [
        { "at": 0, "set": { "frets": [3, 2, 0, 0, 0, 3] } },
        { "at": 500, "actions": [{ "type": "pluck", "string": 6 }] },
        { "at": 1000, "actions": [{ "type": "pluck", "string": 1 }] },
        { "at": 2000 }
      ],
      "way": "fingers"
    }
  ]
}
```

## What an item can play

| `play`                | With                                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `"play": "music"` | An editable performance. Use the SDK's MusicInput with optional directions and phrases as below. |
| `"play": "tab"`       | `tab`: six lines, high e first, with `"each": "eighth"`, `quarter` or `sixteenth`, or with a `rhythm`. See below            |
| `"play": "chords"`    | `"chords": "G D Em C"`, one bar each, or a `sheet` with the chords in it. See below                                         |
| `"play": "chord"`     | `"root": "B"` and `"quality": "m7"`, which can be `""`, `m`, `7`, `maj7`, `m7`, `m7b5` or `dim7`                            |
| `"play": "scale"`     | `"root": "E"` and `"type": "minor"`, which can be `major`, `minor`, `major pentatonic` or `minor pentatonic`                |
| `"play": "arpeggio"`  | `"root": "A"` and `"type": "m7"`, which can be `major`, `minor`, `maj7`, `7` or `m7`                                        |
| `"play": "strum"`     | `"strings": "D - D U - U D U"` in eighth notes, `"frets": "0 2 2 0 0 0"` from the low E string                              |
| `"play": "pattern"`   | `"strings": "6 3 4 1 6+2 3 4 2"` in eighth notes, `"frets": "0 2 2 1 0 0"`. `"thumb": true` plays the thumb alone           |
| `"play": "technique"` | `"technique": "Bend"`, or `Slide`, `Legato`, `Fret` or `Pick`                                                               |
| `"play": "song"`      | `"song": "romance"`, or `moonrise`, `whiskey`, `motor`, `rising-sun`, `twang`, `blue-hour`, `porch-light` or `greensleeves` |
| `"play": "cues"`      | `cues`: your own Fretroom cues, for what TAB cannot say. `../sdk/README.md` explains them                                   |

Every item can also have a `title`, a `way` to play it (`pick`, `hybrid` or `fingers`), a
`guitar` (`acoustic`, or `electric` when you say so), and `bpm`, which counts quarter notes.
A song has a tempo of its own and is played at that unless you give another one. Techniques and
cues go by the clock, and a single chord has no tempo.

The page plays a piece over and over, and has its BPM beside Play. A scale and an arpeggio
start on the low E string, so in A they start at fret 5. To pick a chord string by string, use
`pattern`: the hand holds the whole chord.

## TAB

- Six lines, high e first, all equally long. A longer piece is several rows of six lines under
  each other, one after the other in the same list.
- `5h7`, `7p5`, `5/7`, `7\5`, `8b10`, `8b10r8`, `7~` and `x` work. In JSON a `\` is written
  `\\`. An `x` in a chord is a string that stays silent.
- Every number starts a column, also the second one of `5h7`. A bend or a slide is one note and
  one column: `7b9`, `8b10r8`, `5/7`. It takes most of that note to get there.
- Numbers that sound together start in the same place.
- What sounds together has to lie under one hand, within four frets or so. The check cannot
  tell whether fingers get there. The page can, and says so on the piece.
- Without a `rhythm` every column lasts one `each`.

A `rhythm` has one mark for every column, in order:

| Mark        | Lasts                                                |
| ----------- | ---------------------------------------------------- |
| `w h q e s` | a whole, half, quarter, eighth and sixteenth note    |
| `q.`        | half as long again                                   |
| `et`        | a triplet: three of them last as long as two eighths |
| `qt et`     | two swung eighths, as in a shuffle                   |
| `rq`        | a rest. It has no column in the TAB                  |

`"meter": "3/4"`, `"6/8"` or `"12/8"` changes the bars, which are 4/4 otherwise. `bpm` still
counts quarter notes: in 12/8, 90 of them are 60 beats. Every bar must add up,
except the last one, and no note goes on over the end of a bar. A `|` between bars may help you
count. `"ring": true` lets every note ring until its string is played again or its finger has
to go, as in fingerpicking.

```json
{
  "title": "Turnaround",
  "play": "tab",
  "tab": [
    "e|----0-----0---------|",
    "B|----1---1---1---0-0-|",
    "G|----0---------0-----|",
    "D|--2-----------------|",
    "A|3---------------2---|",
    "E|--------------------|"
  ],
  "rhythm": "q e e rq q | et et et q. q.",
  "ring": true,
  "way": "fingers",
  "bpm": 72
}
```

## Chords

- `"chords": "G D:2 Em:2 C"`: every chord lasts one bar, or as many quarter notes as stand
  after the `:`. Every bar must add up.
- In a sheet the lengths stand in the same place:
  `"[G]One bar, then [D:2]half and [Em:2]half"`.
- `"strum": "D - D U - U D U"` has one stroke for every eighth of a bar: `D` down, `U` up, `-`
  a rest. Leave it out and the page picks a pattern that suits `way` and `meter`. With two chords
  in a bar the first gets the start of the pattern, and the second the rest.
- `"meter": "3/4"` or `"6/8"` changes the bars.

## What stands on the sheet

Under the guitar lies a sheet to read from. The page draws it, and it follows the music.

| Field   | Shows                                                                                                                                                                      |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sheet` | A chord sheet: `[G]words with [D]chords`, or a line of chords over a line of words. `[Verse]` on its own line is a heading. With `"play": "chords"` its chords are played. |
| `notes` | A few plain words for the player: what to do, and what to listen for.                                                                                                      |
| `show`  | What lies there at first, if the page's own choice does not fit: `["tab"]`, `["chords"]`, `["notes"]`, or `["tab", "fingers"]` for finger numbers under the TAB.           |

`sheet` and `notes` can be one string or a list of lines. One switch turns between the TAB,
the chords (their diagrams, and the chord sheet when there is one) and the notes, and only one of
them is there at a time. Leave `show` out and the page starts with what fits: the chords for
chords and chord sheets, and TAB for the rest. Diagrams and TAB come from what is played, so
never write them out.

A chord without a shape gets one from `shapes`, six frets from the low E string:
`"shapes": { "E7#9": "076780" }`. Give a chord its own shape in the same way.

The page works out the fingers by itself. Choose others in `fingers` where they make the music
easier. This is an open G with ring, middle and little finger, which moves to C more easily:

```json
{
  "title": "Easy change",
  "play": "chords",
  "chords": "G C",
  "fingers": [
    { "column": 1, "string": 6, "fret": 3, "finger": 3 },
    { "column": 1, "string": 5, "fret": 2, "finger": 2 },
    { "column": 1, "string": 1, "fret": 3, "finger": 4 }
  ]
}
```

`column` counts the columns of the TAB. In `chords` every `D` and `U` is one, and a `-` is none.
A choice lasts until the hand changes its grip. When the chord comes back, it needs its entries
again. What the player chooses in the page stands there too, so leave the entries that you find.
A choice whose note has moved or gone falls away.

## Saved music

A set is an ordered list of pieces. Each piece can be a song, a scale, an arpeggio or anything else you want to loop. Keep a fixed score, give its sections names and IDs, and leave the camera to the player by default. Captions, timed shots and teaching instructions are optional. Paste SDK JSON into the studio or drop in the file. The title menu offers **Save a copy** and **Download folder**. Your existing files stay in this folder.

With a connected assistant, use `python3 control.py list` to find the IDs, then `python3 control.py open '{"set":"my-set","pieceId":"my-piece"}'` to reopen a piece. The names `lesson`, `item` and `itemId` continue to work with inspect and editing commands. For a song without custom phrases, the player derives the loop list from the sections. Use `transport` with `{"action":"play","section":"b"}` to loop one section, or `{"action":"play","loop":true,"at":0}` for the whole piece.

Use `direct` to adjust the camera or labels without changing the saved music. For example, send `{"shot":{"view":"fret","labels":"interval"}}` and then `{"shot":{"camera":{"orbit":[-0.56,-0.26],"zoom":0.6}}}`. The second command keeps the interval labels. Send `{"shot":null}` to clear all overrides. Use **Reset camera** in the app to restore just the camera.

## Connected assistants

Call `list` to find folders and standalone lessons. Each lesson carries its source `set`, `pieceId` and `rev`, even when linked to another folder. Confirm the intended folder if titles repeat. Call `rename` with `name`, `set` and the latest `rev` to rename a folder. Include `pieceId` to rename a lesson. Refresh the revision before the next change. To fill a blank lesson, use `save_music` with that lesson’s IDs and revision. With only music, the tool fills the selected blank lesson or saves a standalone piece. Supply `folderName` to create a folder with music in one call.

Open the local page from `python3 start.py`. For additional controls run `python3 control.py capabilities`. A local assistant can use these commands directly or launch `python3 /absolute/path/to/control.py mcp` as a stdio MCP server. No subscription, network connection or model key is needed by Fretroom. The assistant handles reading supplied scores, recordings and TAB. Write the interpreted notes and flag uncertain passages to the user. Keep source material intact and save a simplified arrangement with a different item ID and title.

Use `open_studio` for the actual link even before the tab opens. Call `inspect` for current notation, revision, playback clock and practice selection. Use a unique `requestId` on a save and reuse it with identical arguments if the reply was lost. The player retains up to 100 recent receipts in this browser. Inspect first if the connection or browser changed. Use `undo` for the last change. Use `collections` to list groups, create one with `action` set to `create` and a `name`, or pass `action` set to `add`, `collection`, `set` and `pieceId` to add an existing piece.

The most recently connected local tab receives the commands, even when you switch to chat. Press Play once to enable browser sound. The following optional example includes timed directions for a user who requested them. The same format works inside a file's `items` list.

```json
{
  "id": "study",
  "title": "A change of view",
  "play": "music",
  "music": {
    "kind": "scale", "root": "C", "family": "major",
    "direction": "up", "octaves": 1, "subdivision": "quarter", "bpm": 80
  },
  "directions": [
    { "at": 0, "view": "front", "caption": "Listen to the whole scale." },
    { "at": { "beat": 5 }, "view": "fret", "labels": "finger", "glide": 350 }
  ],
  "phrases": [
    { "id": "low", "title": "First four", "from": 0, "to": { "beat": 5 },
      "instruction": "Keep an even pulse through the fourth note." }
  ]
}
```

From the local app folder try these commands. Replace the revision string with the exact `document.rev` from inspect before changing an existing set.

```sh
python3 control.py inspect '{"set":"practice","events":true}'
python3 control.py validate '{"set":"practice","piece":{"play":"music","id":"one","music":{"kind":"events","events":[{"id":"a","notes":["C4"]}]}}}'
python3 control.py apply '{"set":"practice","piece":{"play":"music","id":"one","music":{"kind":"events","events":[{"id":"a","notes":["C4"]}]}}}'
python3 control.py apply '{"set":"practice","rev":"REV","pieceId":"one","edits":[{"event":"a","patch":{"notes":["E4"]}}]}'
python3 control.py direct '{"shot":{"view":"pick","labels":"interval"}}'
python3 control.py preview '{"type":"frame","at":0}' --output view.jpg
python3 control.py preview '{"type":"audio","at":0,"duration":1000}' --output sound.wav
python3 control.py transport '{"action":"play","loop":true,"speed":0.5}'
python3 control.py transport '{"action":"pause"}'
python3 control.py direct '{"shot":null}'
python3 control.py undo
```

To make a separate take of the scale above, inspect the set and use the current revision with the following arguments for `validate` and then `apply`. The original stays playable. With `events` enabled, validation returns the resolved pitches, string choices and timing before saving.

```json
{
  "set":"practice", "rev":"REV", "pieceId":"study", "events":true,
  "saveAs":{"id":"gentler","title":"Start softly"},
  "edits":[{"expand":true},{"event":"event-1","patch":{"velocity":0.4}}]
}
```

For supplied six-line TAB use `music.kind` of `textTab` and place the text in `music.text`, high string first. Set `bpm` and `subdivision` or explicit `onsets` if the author supplies rhythm. To edit one note in a generated passage, use `{"expand":true}` before the event edit. Include the section ID for a song. The copy keeps the notes and timing as editable events and drops generated scale diagrams.

For a supplied score, put simultaneous notes in the same event. Use one-based string numbers from the high E and frets relative to the capo. For supplied audio or video use `timebase: "ms"` with zero-based event `at` and `duration` in milliseconds. Use the assistant's own reading and listening capabilities. Fretroom does not fetch or transcribe links. If the user supplies only a video link, ask for the recording or notation they can provide. Keep uncertain timing or fingering explicit in the step notes. Check the candidate with `validate`, compare the resolved notes to the source, then check a frame and a short audio preview after applying it.

Use `-` as the argument to read a JSON object from stdin. Existing sets require their latest revision. Reusing a piece ID replaces it. An unused ID appends a piece. Inspect again on conflict. Invalid proposals never replace a playable item. Audio previews are limited to ten seconds. Pause before requesting a frame at a particular time. The controller never sends media to a third party itself.

Use `music.kind: "song"` and `sections` for a longer arrangement. Supply stable IDs on sections and explicit events. Use a section ID and event ID in edits. Include `occurrence: 2` for only the second repetition. For a whole new phrase, replace the section using `{ "section": "intro", "music": ... }`. To update just the teaching track send an edit with a replacement `directions` or `phrases` list. Use `transport` with `{"mode":"practice","phrase":"low","action":"play"}` to rehearse the example phrase.

The [SDK guide](../sdk/README.md#direct-a-performance) covers camera presets, beat and event anchors, exact timing, fingering and techniques. Use the SDK's `style`, `instrument`, `tuning`, `capo` and `bpm` inside `music`. Choose explicit note events for detailed editing. Keep `play: "cues"` for direct rig or physics work.

### Practice guides

Try `Anchor` for the G to C change on the three highest strings. The
index stays on the first string. Choose Lesson to step through the move,
inspect the note names, loop the change or try it two frets higher.

```json
{
  "id": "anchor",
  "title": "Hold the high G",
  "play": "technique",
  "technique": "Anchor",
  "way": "fingers",
  "view": "neck",
  "guides": { "placement": "pin", "next": "pin", "chord": "auto" }
}
```

The optional `guides` object takes `auto`, `pin` or `hide` for each of
`placement`, `next`, `picking`, `rhythm`, `phrase`, `chord`, `scale`, `notes`
and `intervals`. A learner’s explicit settings for the piece take priority.
For a copy to share, choose Guides, Include my guide layout and Download lesson.
