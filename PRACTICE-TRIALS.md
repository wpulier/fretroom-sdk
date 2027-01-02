# Fretroom practice trials

Run these checks on the branch build with a guitarist before deciding whether to release. Record one row per passage and layout. No learner observations have been recorded yet.

## First play with the sheet folded

On the built site, open Examples → Techniques → G to C or use `playground.html?program=motion&clip=Anchor&way=fingerstyle&view=neck`. The same route works in the local player. To prepare an equivalent second exercise, import this lesson using Upload song. Try the pair yourself before inviting a learner, then choose two passages they have never practised.

```json
{
  "name": "Keep one finger",
  "items": [
    { "id": "first", "title": "G to C", "play": "technique", "technique": "Anchor", "way": "fingers", "view": "neck" },
    {
      "id": "second", "title": "A to D", "play": "cues", "way": "fingers", "view": "neck",
      "cues": [
        { "at": 0, "caption": "A", "set": { "frets": [null,null,null,6,5,5], "fingers": { "1": 1, "2": 1, "3": 2 } }, "actions": [{ "type": "pluck", "string": 3, "player": "index" }] },
        { "at": 375, "actions": [{ "type": "pluck", "string": 2, "player": "middle" }] },
        { "at": 750, "actions": [{ "type": "pluck", "string": 1, "player": "ring" }] },
        { "at": 1125, "actions": [{ "type": "pluck", "string": 2, "player": "middle" }] },
        { "at": 1500, "caption": "D", "set": { "frets": [null,null,null,7,7,5], "fingers": { "1": 1, "2": 3, "3": 2 } }, "actions": [{ "type": "pluck", "string": 3, "player": "index" }] },
        { "at": 1875, "actions": [{ "type": "pluck", "string": 2, "player": "middle" }] },
        { "at": 2250, "actions": [{ "type": "pluck", "string": 1, "player": "ring" }] },
        { "at": 2625, "actions": [{ "type": "pluck", "string": 2, "player": "middle" }] },
        { "at": 3000 }
      ]
    }
  ]
}
```

1. Alternate which passage and layout each player sees first. Close the guide for the TAB condition. In the other condition, show the guide and fold TAB. Allow the player to reopen it. Keep the camera, hands, 30 seconds of preparation and four repetitions the same.
2. Start both at 50% speed (40 BPM). Repeat at the same comfortable playing tempo, up to 80 BPM. Count the changes reached on time, wrong frets or strings, stops, and returns to TAB. Record the first step that caused trouble.
3. On an extra pass, pause at step 3. Ask for the next string, the landing fret on step 5, and the finger that stays. In the first passage the B string is next, the middle finger lands on G string fret 5, and the index keeps high E fret 3.
4. Separately try Examples → Techniques → Picking pattern → Travis with Fingers at 92 BPM. At step 5 listen for thumb and middle together on strings 6 and 2, with the grip still in place. Record the two strings separately.

## Recall and transfer

Use a different unseen pair for the first trial if you plan to test transfer from G to C to A to D with the same learner. The example above would reveal the answer.

Select the change and open Lesson. Use Show me, then Explain it, then Practice it. Fade Full guide to Next landing and No hints. Ask the player to repeat from memory, move the relationship two frets higher and name which chord tones they played. Check with Explore it → +2 frets only afterwards. Return to piece and compare the setup with the starting position. Offer a new passage with both displays available and record which they choose first.

| Passage | BPM | Layout and order | On time / attempts | Wrong string or fret | Stops | Reopened TAB at | Recall and transfer | First choice | Cue to improve |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | |

Look for more changes on time without more wrong notes, successful recall and a voluntary return to the guide. If players reopen TAB at the same place, identify the missing cue, change it and rerun that comparison.

## Engineering observations for 3.17.0

Before the learner trials, we checked the two passages above in Chromium with the sheet folded. At step 3, the guide showed the next pluck on string 2 and the change at step 5. The G-to-C landing was fret 5 on string 3. The A-to-D landing was fret 7. The index stayed on string 1 in both passages. The Travis check at 92 BPM showed thumb on 6 and middle on 2 together at 1,467 ms.

Two changes came from inspecting the player during these checks. The guide labels the picking action separately from the fretting move, and phone camera controls have their own space above the neck. The free fretboard also refreshes the diagram after tapping a new note.

### Playback sample

Run `npm run benchmark:guides` after building. This run used the 2D player in headless Chromium 156 at 1366 × 870 on Linux. Each run used the same 64 alternating strokes, 125 ms apart, eight seeks and about three seconds of monitored audio.

| Guide layout | Prepare (ms) | Median seek (ms) | Frames/s | Estimated missed frames | Frames over 50 ms | Audio interruptions |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Hidden | 1,087 | 16.7 | 59.7 | 2 | 0 | 0 |
| Placement and next movement | 795 | 16.7 | 58.9 | 4 | 1 | 0 |
| All pinned | 753 | 16.7 | 56.6 | 13 | 3 | 0 |

These are single runs in the order shown. The first page can pay for more startup work. Repeat on the target device before drawing conclusions about preparation time. A second 2D run with Mesa software compositing averaged 21–22 frames/s across the three layouts, also with zero audio interruptions. Neither run measures a learner's ability to follow the guide.
