# Lessons

Every lesson is one file here, `<name>.json`. The page shows it as a tab within two seconds,
also while it is open. Nothing has to be built or started.

- **Add to a lesson:** put another entry at the end of its `items`. Leave the others alone.
- **Make a lesson:** write a new file, named with small letters, numbers and dashes.
- **Change a piece:** Keep the `"id"` of a piece that is already there.

Read the file again right before you change it. Somebody may have changed it in the page.

When you have written a lesson, run `python3 ../start.py check` in this folder, or
`py ..\start.py check` on Windows. It says what is wrong with it, and where. When it says that
all is fine, you are done.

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
