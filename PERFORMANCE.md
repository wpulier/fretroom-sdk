# Fretroom Guitar 3.14.2 performance report

## Preparing an edit in 3.14.2

The planner indexes nearby attacks and hand positions. A velocity-only change rechecks the affected contacts and their neighbours. A new grip, note timing, instrument or technique invalidates that shortcut. A change confined to camera cues or teaching text reuses the prepared player.

Run `npm run benchmark:session` after building with Node 24. It changes the dynamics of four bars within a 512-note fingerstyle exercise, warms up three times and measures twenty passes. One Linux run gave a median of 143 ms and a 95th percentile of 261 ms for resolving the music and scoring the take. Timing varies with load. These figures exclude browser drawing, worker messaging, audio startup, disk writes and the wait for a playback boundary.

In a comparison against 3.13.0, the optimized planner matched the original at 4,378 sampled times across nine pieces and scale exercises. `npm test` also compares cached and uncached attacks after a dynamics edit and a grip change.

## Strumming in lessons in 3.14.1

The default **Strumming** example uses a different spread on upstrokes, accelerates across the strings and caps the spread at high tempo. The earlier evenly spaced test missed an abrupt lift just outside the first and last strings. The pick now has room to turn beyond those strings. A full sweep enters and leaves at a speed derived from the actual release spacing. The shoulder anticipates and settles over a stroke, evaluated from the score at the requested time. A single note or an unplayed string beside a partial sweep still calls for the tighter lift.

These are peak wrist accelerations in m/s² on the looping pattern `D - D U - U D U` over `0 2 2 0 0 0`. The same probe measured both builds with body follow at 1. The central differences use 4 ms on either side, centred every 1 ms including across the loop.

| BPM | Electric 3.13.0 | Electric 3.14.1 | Acoustic 3.13.0 | Acoustic 3.14.1 |
| ---: | ---: | ---: | ---: | ---: |
| 60 | 59.33 | 28.12 | 57.84 | 26.97 |
| 96 | 59.67 | 28.37 | 58.19 | 27.19 |
| 140 | 60.80 | 28.98 | 59.34 | 27.81 |
| 180 | 65.35 | 34.82 | 63.48 | 32.23 |
| 220 | 80.40 | 40.84 | 78.76 | 40.43 |

At 96 BPM the electric elbow goes from 16.56 to 16.00 m/s² and the acoustic from 14.65 to 13.63. Peak picking shoulder acceleration goes from 0.42 and 0.47 to 0.09 on each. Across the ten default loops the largest elbow reading is 18.67 and the largest shoulder reading is 0.13. In the held-chord checks the chest travels 0.7 mm and the opposite shoulder 0.1 mm.

After building, run `SHOW=1 npm run test:lesson-strum`. It tests the pattern above, mixed bass and strums, and repeated partial upstrokes at all five tempos on both instruments. Five short patterns at 220 BPM bring the total to 858 releases. It checks their order and contact, both at scoring and in the loop. A loop shorter than the score's 400 ms look-ahead now supplies enough adjacent copies for the arm to rehearse without adding sound events. A single downstroke at 220 BPM previously jumped 0.725 mm at the shoulder with the new motion. After extending the rehearsal, all tested seam differences are below 0.000004 mm. Acceleration limits of 45, 20 and 0.2 apply to the default pattern only. Repeated full downstrokes and rapid bass-to-strum returns can still exceed those limits. Keep `test:strum`, `test:body`, `test:arms`, `test:pick-motion`, `test:grip` and `test:pluck` as separate checks. See the [reference coverage](authoring/guitar-motion-research.md#strumming-evidence-for-3140) for what has actually been measured on players.

## Drawing and playback

CPU drawing uses an embedded 5,107-byte WebAssembly SIMD module for whole-hand skinning, lighting, colour and area-weighted normals. It uses double arithmetic and preserves the order of additions and the rounding of each buffer write. One scratch area serves both hands and all instruments. The picking hand finishes painting and reads nail pressure before normals reuse its surface. The fretting hand retains a separate surface for painting across frames. Contact probes retain their patch order. The JavaScript fallback uses mesh order for whole hands and the same equations. Neither path changes body motion, frame cadence, skin density, contact sampling, lighting detail, shutter or render quality. WebGPU compute is unchanged.

On Node 24, run `BASELINE=/path/to/3.13.0 CHECK=1 npm run benchmark:strum` with dependencies installed in both checkouts. Both versions play the same default pattern with the player visible and follow set to 1. The test warms one bar per build and alternates which version updates first on every frame for the next five bars. It measures 750 updates per build per guitar at the same score times. It checks for a 20% reduction in mean main-thread CPU time per update and no increase in median or p95 elapsed time. The CPU mean includes all updates including expensive chord and lighting refreshes. It avoids relying on the median of a coarse thread clock.

The following comparison ran on shared Linux with concurrent browser and test jobs. All times are milliseconds per update. The measurements cover `Hands.update` including the body, both hands and pick. They exclude browser rendering, the rest of the instrument, canvas copies and audio.

| Guitar | Mean CPU 3.13.0 | Mean CPU 3.14.1 | Saved | Median elapsed, old → new | p95 elapsed, old → new |
| --- | ---: | ---: | ---: | ---: | ---: |
| Electric | 31.61 | 22.25 | 29.6% | 44.72 → 28.15 | 85.68 → 67.53 |
| Acoustic | 34.11 | 24.64 | 27.7% | 60.33 → 43.23 | 130.98 → 107.03 |

Before removing the picking surface copies, a separate paired run against the earlier 3.14.0 candidate also passed. Electric CPU time went from 31.02 to 24.19 ms (22.0% saved) and acoustic from 31.56 to 24.19 ms (23.4% saved). The elapsed median and p95 fell in both comparisons.

### Inside the downloadable lesson

Run `PREVIOUS_DIST=/path/to/3.13.0/dist CHECK=1 npm run benchmark:instrument`. The check verifies both ZIP digests, unpacks the archives and imports each copy of `sdk/instrument.js` in the same Chromium page. It calls the public `updateAt` API for the full instrument with CPU hands, the body visible and a shutter of 1/60 second. After one warm-up bar it measures five bars, alternating the order every 15 updates. It reads the renderer main thread's CPU clock (`ThreadTime`) around each batch. The threshold is 20% on each guitar. This includes the guitar, strings, player and contacts. It excludes GPU rendering, display and audio.

The table shows mean CPU milliseconds per update over 750 updates per instrument on Linux Chromium 156. A separate software rendering test ran concurrently.

| Model | 3.13.0 CPU ms | 3.14.1 CPU ms | Saved |
| --- | ---: | ---: | ---: |
| Electric | 36.45 | 27.20 | 25.4% |
| Acoustic | 32.00 | 24.03 | 24.9% |

An earlier build still copied each picking surface out of and back into WebAssembly. In two separate comparisons with 3.13.0 it saved 26.7% and 27.8% on electric and 30.5% and 22.0% on acoustic. Against the faster unpublished 3.14.0 candidate, it missed the 20% target on electric by 0.05 percentage points. With those copies removed, the same comparison against 3.14.0 passed on both guitars.

| Model | 3.14.0 CPU ms | Final 3.14.1 CPU ms | Saved |
| --- | ---: | ---: | ---: |
| Electric | 30.55 | 24.02 | 21.4% |
| Acoustic | 33.45 | 25.98 | 22.3% |

## Local verification

- `FULL=1 npm run test:skin-parity` compared 1,920 hand meshes across both guitars and pick, hybrid and fingerstyle modes, including held chords, seeks, loop boundaries and still pictures. The accelerated and blocked-WebAssembly runs matched byte for byte on positions, normals and colours. Joint reports, nail pressure, finger bends and scene transforms also matched. The Blender reference check measured a worst difference of 0.002 mm. A separate comparison in Chromium against the 3.14.0 candidate also found identical joint reports and mesh values on 600 hand meshes. The WebAssembly memory occupied 7.56 MiB for the whole module.
- The WebGPU readback check rendered into an offscreen target because this Chromium software adapter cannot present a swap-chain image. All 96 samples passed the existing limits. The largest differences were 0.000184 mm in position, 0.00178 in a normal component and 0.00000433 in colour, rounded up.
- All 484 skin contact samples passed on 3.13.0 and 3.14.1 with the corrected checks. They measure the opposed grip, staggered finger curl, independent moving shoulders, fixed widths with follow off, and skin clearance on the string held during a tap. The older check expected a 59–60° index joint even though the released grip already measured 88.95°.
- The built homepage, clipboard, saved Markdown, ZIP and SHA-256 agreed. In separate installations, upgrading 3.13.0 and the earlier 3.14.0 candidate kept an agent lesson byte for byte. The offline fallback played and sought through the new strum. Both the homepage and the lesson editor revalidate the download metadata when opened.
- The WebGL starter suite passed with `STARTER_MODE=webgl STARTER_TIMEOUT_MS=120000` on Chromium with SwiftShader. The default 15.5 second startup and 3.5 second lesson detection timeouts were too short here. These overrides only affect the test harness. The separate fresh app check installed and type-checked the archive, built an app and played it with the 2D fallback.
- The rig measurements alone cannot establish a 16.7 ms budget for the full page. Physical laptop and phone playback checks are still outstanding.

## Verification before release

- Use `PREVIOUS_DIST=/path/to/3.13.0/dist npm run test:starter` to check a real upgrade, the agent-written strum, playback and seeking with external requests blocked. Test the browser clipboard against the archive advertised by `space.json`. The ZIP must include the same SDK as the website. Keep the old pair of archives and their matching site available together for rollback.
- Use `npm run benchmark:lesson` with the extracted ZIP workflow and `HOSTED=1 npm run benchmark:lesson` for the built site. Pass another dist directory after `--` to compare versions. Set `MODEL=electric` or `acoustic`, `RENDERER=webgpu` or `webgl` and repeat from a cold browser. Each run warms one loop, then measures 60 seconds. The benchmark counts completed 3D frames copied to the visible canvas. Display scanout can differ. `PHONE=1` selects a phone viewport. Physical iOS and Android playback still needs a device run. For laptop and phone review target 60 and 30 frames per second respectively, with p95 frame intervals within 5% of the frame budget. Check startup, stalls, plucks and seeks as well. Software rendering cannot establish those targets.
- Use `MODEL=electric BPM=220 npm run review:strum -- old/dist dist test-results/fast` to make a silent, randomized left/right comparison with the same camera, score times and frame count. This needs Chrome and FFmpeg. Keep `key.json` private until the reviews are recorded. Repeat with acoustic, slow and default speeds, `VIEW=pick`, mixed `STRINGS` and stops. Watch a loop at speed first, then slow it down. Have a guitarist judge stroke timing, string choice and grip, and an animator judge wrist reversals, elbow support, chest motion and clipping. Record independent preferences and 10-point scores on the [review sheet](authoring/strum-review.md) before revealing the key. Keep any rating pending until both reviews and player-independent validation are in.

## Earlier reports

## What changed in 3.13.0

Version 3.13.0 changes how both arms move, and how the waiting fingers of the picking hand lie. The fretting fingers and their notes are those of 3.12.1.

| Even strums, 90 to 220 beats a minute | 3.12.1 | 3.13.0 |
| --- | ---: | ---: |
| How far the elbow slides along the body with a stroke | 22 to 27 mm | 5 to 16 mm |
| Push on the elbow | 5 to 8 g | up to 1.2 g |
| Push on the wrist | 6 to 9 g | up to 4.3 g |

The faster the strums, the less the elbow slides now. At 60 beats a minute it still slides up to 24 mm on the electric guitar. In film of players the elbow goes 0.1 to 0.2 times as far as the wrist, and ours now does too. That film has two to three strokes a second, and we have none of faster playing.

From chord to chord, the elbow of the fretting arm goes 0.70 to 0.74 times as far as the wrist, where it went 0.48. In film of five players it goes 0.63 to 1.12 times as far. It gets half a g at most, where it got two.

With a pick, the waiting fingers lie together with 2 to 3.5 mm of light between them, where they stood 5 to 8 mm apart.

Fresh reviewers saw the arm before and after without knowing which was which. They gave the fast strums 7.5 of 10, and 5.5 to 6 before. A song that mixes bass notes and strums got 7, and 6.5 before.

### Checks of 3.13.0

`test:arms` and `test:strum` are new. `test:strum` looks at how the forearm swings from 60 to 220 beats a minute, and whether the pick is on each string at the moment it lets go. The checks that fail are those that failed before, listed under [Checks that fail in 3.7.0](#checks-that-fail-in-370).

## What changed in 3.12.1

A step of a lesson that could not be played, and that an agent put back exactly as it was before, came back broken when the page was opened again. The page took the repair for an old copy. Now it writes the repair down. `test:space` checks that. Nothing else has changed since 3.12.0.

## What changed in 3.12.0

Version 3.12.0 makes the Playground a place for lessons, on the website and as a folder on your own computer. The hands move and the guitars sound as in 3.11.0. In the SDK only the labels have changed: they write G instead of G3 unless a cue has `octaves: true`.

### Checks of 3.12.0

`test:space` is new and uses the page as a person would: examples, lessons, writing TAB on the strings, chord sheets, a phone, and an agent that writes the same lesson at the same moment. `test:rhythm`, `test:lesson`, `test:keep`, `test:links`, `test:ask` and `test:server` check its parts without a browser.

The checks of the packages, the pages, the drawing, the layers and live playing passed in Chrome on a Mac. `test:live` allows a page to stand still for half a second at most, and goes over that when the computer is busy with something else. The files that move the hands are unchanged, so the checks of playing were not all repeated. Those that failed before are listed under [Checks that fail in 3.7.0](#checks-that-fail-in-370).

## What changed in 3.11.0

Version 3.11.0 lays the labels on the neck and makes hands and player come and go faster. The hands move and the guitars sound as in 3.10.0.

| Switching hands or player on or off | 3.10.0 | 3.11.0 |
| --- | ---: | ---: |
| First change in the picture after a click | 100 to 200 ms | 20 to 60 ms |
| Picture complete | up to 600 ms, with a hard cut | 200 to 250 ms, faded |
| Longest pause of the page | up to 180 ms | mostly 18 to 45 ms |

Measured on one desktop Mac in Chrome. The first time the player leaves a chord, the page can still pause for 110 ms. The skin used to be prepared again each time the player came or went, and now it stays ready. The labels are drawn in at most two calls. Playing "Greensleeves" with all labels on was as smooth as without them.

### Checks of 3.11.0

`test:labels` is new and makes sure that every label stays on its own string and in its own fret. `test:layers` now also checks that the light stays when somebody leaves, that whoever comes back fades in without anything being prepared again, and that fingers cover labels or let them through.

## What changed in 3.10.0

Version 3.10.0 can hide the strings, the frets and the guitar, and it has one Playground instead of three pages. The hands move and the guitars sound as in 3.9.0. `guitar.js` is as large as before, 1.94 MB compressed.

Hands without a player used to end in a cut below the elbow. Now the forearm fades out. A fret that is lit or tinted used to look like the others when hands were on. Now it keeps its look. Nothing else changes in a picture that hides nothing.

### Checks of 3.10.0

`test:layers` is new. It takes a diagram and a song apart down to nothing and puts them together again. It also makes sure that the camera stays where it is while layers are switched, follows it from view to view, and repeats sixteen faults that a review of the new page had found. `test:regression` measures that each layer draws something and that nothing is left without them, with WebGPU, WebGL 2 and the flat fretboard, and that a lit fret shows beside a hand. `test:camera` also checks every way from one view to another.

The checks of the packages, the pages, the drawing, the skin and the sound passed, and so did `test:thumb`, `test:pick-motion`, `test:body`, `test:posture` and `test:scales`. `tools/quiet-hand.mjs` fails with the same words and numbers as in 3.9.0, and is listed under [Checks that fail in 3.7.0](#checks-that-fail-in-370). The files of the hands' motion are unchanged, so the other checks of playing were not repeated.

## What changed in 3.9.0

Version 3.9.0 changes the player's body, not how you use the SDK. [The write-up](authoring/hands-history.md#done-in-390-the-body) has the reasons. The public API and the sound are the same as in 3.8.1, and so are the palms and fingers.

| Measurement | 3.8.1 | 3.9.0 |
| --- | ---: | ---: |
| Travel of the chest while a pick strums one chord | 13.6 mm | 1.2 mm |
| Its fastest moment | 184 mm/s | 9 mm/s |
| Largest bend of the strumming wrist, acoustic, one chord | 6.2 degrees | 8.4 degrees |
| `guitar.js`, compressed | 2.05 MB | 1.94 MB |
| From an empty page to the first picture with the player | 986 ms | 936 ms |

The first picture is the middle of six cold starts each, in turns, on one desktop Mac with the files on the same computer. The whole download shrinks less, by 0.2 of 38 MB, because most of it is models and sound.

Drawing is as fast as in 3.8.1. Both versions played the 77 scenarios one after the other on one desktop Mac, with WebGPU at 60 pictures a second at most. Both drew 60 in the middle and 57.5 in the slowest, with 8.2 ms of work a picture.

The shoulder of the picking arm no longer goes along with a stroke, so the wrist does a little more of it. Both forearms hang a little differently. From far away the player is plainly a figure without a head.

### Checks of 3.9.0

The checks of the hands ran on both guitars in 126 parts, and 116 passed. Nine of the other ten fail in 3.8.1 too and are listed under [Checks that fail in 3.7.0](#checks-that-fail-in-370). Seven of them print the same words and numbers. `test:barres` differs in one speed, 0.011 against 0.013 m/s, and `test:contact` in the places of elbow and shoulder. The tenth compares the packages with the published checksums, and passes in the finished release. The checks of the packages, the pages, the camera and the sound passed on the final build.

`test:body` is new. It wants the chest, the shoulders and the legs to keep still while one chord is strummed, bounds how far they go in the nine songs, and wants nothing to be seen of a head. No limit was loosened.

`test:shade` now says where its camera stands in two pictures, because the camera of the Songs page lets the fretting hand roam. The limits and the readings are the same.

## What changed in 3.8.1

Version 3.8.1 changes the sound of both guitars, not how you use the SDK. The public API, the hands and the drawing are the code of 3.8.0.

| Measurement | 3.8.0 | 3.8.1 |
| --- | ---: | ---: |
| Notes that fall silent before the next one, of 553 on each guitar | 125 | 0 |
| Recordings that start more than 10 ms late, of 192 | 111 | 0 |
| Electric recordings, all that lies above 1 kHz against the whole note | -41 dB | -27 dB |
| Level 25 ms after a note ends | -26 dB | -5 to -8 dB |
| Swell of a held note | up to 5.9 dB | 0.2 dB |

A note used to stop as soon as the finger set off for the next grip. Now it rings until that grip sounds, or for 200 ms after the finger has left if the way is long. The electric recordings are new, and [the authoring guide](authoring/README.md#instrument-sound) says how they are made.

### Checks of 3.8.1

The checks of the packages, the pages and the sound passed on the final build, and so did the 77 scenarios with WebGPU. The code of the hands is unchanged, so the full round of 3.8.0 was not repeated. Of 20 checks of playing and timing 17 passed. `test:shapes`, `test:barres` and `test:fingers` fail with the same words and numbers as in 3.8.0, and are listed under [Checks that fail in 3.7.0](#checks-that-fail-in-370).

`test:sound` is new. It plays the nine songs and a scale through the real mixer on both guitars. It wants no silence between notes, notes that die away instead of stopping, no swell in a held note, and 192 recordings that start on time and in tune.

One check allows more than before. `test:touch` accepts up to 4% of an electric note after it is damped, where the limit was 1%, because the room still answers for a moment. The acoustic keeps the limit of 1%.

## What changed in 3.8.0

Version 3.8.0 changes how the fretting hand moves in scales, arpeggios and melodies, not how you use the SDK. [The write-up](authoring/hands-history.md#done-in-380-scales) has the reasons and the measurements of a player that it follows. The public API and the motion between chords are the same as in 3.7.2.

| Measurement, on the notes a professional played | 3.7.2 | 3.8.0 | Player |
| --- | ---: | ---: | ---: |
| All four fingers move at once, share of the time | 66% | 11% | 4% |
| Pose of the fretting hand in a scale, the usual picture | 1.00 ms | 0.82 ms | |
| The same, one picture in twenty | 7.0 ms | 2.6 ms | |
| Working out a passage before it plays | 1.9 ms | 2.6 ms | |

### Checks of 3.8.0

The final code ran 439 separate checks of the hands on both guitars, then the checks of the packages and the pages, and the 77 scenarios with WebGPU, with WebGL and at phone size. 427 of the 439 passed. The other 12 fail in 3.7.2 too, with the same words and the same numbers to a millionth, and are listed under [Checks that fail in 3.7.0](#checks-that-fail-in-370). No limit was loosened. Everything else passed.

Three checks are new. `test:scales` compares the hand in 31 scales and drills with a player's: how far the waiting fingers and the palm go, how often all fingers move at once, that the palm is never quite still, and that nothing jumps after a pause or a long note. `test:order` draws every piece from the front and from the back and wants the same hand. `test:heard` asks each of 16,878 notes whether it is heard.

One check measures something else than before. In a line of single notes `tools/idle-fingers.mjs` now compares a waiting finger with the finger beside it even while that one is on its way up or down.

## What changed in 3.7.2

Version 3.7.2 changes how the hands look and move, not how you use the SDK. [The write-up](authoring/hands-history.md#done-in-372) has the reasons. The public API and the motion of a hand with a pick are the same as in 3.7.1.

| Measurement | 3.7.1 | 3.7.2 |
| --- | ---: | ---: |
| Bare thumb against the strings, from the front, over one passage | 29 to 46 degrees | 27 to 44 degrees |
| Sideways bend of the wrist behind a bare hand | 28 to 30 degrees | 17 to 19 degrees |
| Middle eight tenths of a move between two chords | 90 to 120 ms | 100 to 140 ms |

Drawing is as fast as in 3.7.1. Both versions played the 77 scenarios in turns on one desktop Mac, one round each, with WebGPU at 60 pictures a second at most. Both drew 60 in the middle and 58.3 in the slowest, with 8.4 ms of work a picture.

### Checks of 3.7.2

The checks of the hands, the packages and the pages ran again on both guitars. Every check that fails also fails in 3.7.1, and is listed under [Checks that fail in 3.7.0](#checks-that-fail-in-370). `tools/quiet-hand.mjs` now finds 8 restless pieces, where it found 11. The numbers that bound reach, contact and posture are the same.

Two checks allow more than before, because the hand now does something else on purpose:

- `tools/songs-test.mjs` wanted a bare fingertip to be seen exactly where it sounds. Now it may be 4 mm away, or 5 for the thumb on string 6. The sound is the same.
- `test:holding` wanted the palm to be quiet until a chord ends. Now the palm may set off for the next chord up to 360 ms before. The tip of a finger that lies over several strings is no longer measured there, because it doesn't press with its tip.

Three are stricter. `test:thumb` also plays one string again and again, watches the gap between thumb and index in every fingerstyle song, and stops a wrist that bends more than 21 degrees. `test:holding` also times the moves between chords and wants the waiting fingers to trail behind the hand after a slide. Automatic fingering refuses crossed fingers in chords.

## What changed in 3.7.1

Version 3.7.1 changes how the bare picking thumb moves in fingerstyle. It swings and lifts from its big joint, where it used to fold and rise from its root by the wrist. [The write-up](authoring/hands-history.md#done-in-371) has the reasons and the measurements. The public API and the joints of a hand with a pick are the same as in 3.7.0.

| Bare thumb, one stroke | 3.7.0 | 3.7.1 |
| --- | ---: | ---: |
| Largest angle between the two bones at the big joint | 42 degrees | 19 degrees |
| Travel of the big joint, as a share of the tip's | 0.64 to 0.90 | 0.15 to 0.17 |

Drawing is as fast as in 3.7.0. Both versions played the 77 scenarios in turns on one desktop Mac with other work on it, with WebGPU at 60 pictures a second at most.

| Pictures per second, median and slowest | 3.7.0 | 3.7.1 |
| --- | ---: | ---: |
| First round, busy | 48.3 and 38.3 | 48.6 and 35.7 |
| Second round | 60 and 48.6 | 60 and 51.6 |

### Checks of 3.7.1

The checks of the hands, the packages and the pages ran again on both guitars. Every check that fails also fails in 3.7.0, with the same report, and is listed under [Checks that fail in 3.7.0](#checks-that-fail-in-370). No limit was loosened. `test:thumb` is stricter: it now also fails when the thumb lifts from its root, folds at the big joint or keeps its end joint stiff.

The known limits of 3.7.0 below still hold.

## What changed in 3.7.0

Version 3.7.0 replaces both hands with one new hand, a new rig and new playing motion. The skin has 60,765 points a hand, and the hand file is 1.67 MB before it is packed. Contact, posture and motion are now tested on every barre, single note and lab chord, and through whole pieces of music.

### Speed against 3.6.0

Both versions ran in turns on one desktop Mac in installed Chrome 159, which draws at most 60 pictures a second. Other work was running on the Mac, so read the pairs, not the single numbers.

| Measurement | 3.6.0 | 3.7.0 |
| --- | ---: | ---: |
| 77 scenarios, WebGPU, pictures per second, median and slowest | 60 and 50.2 | 60 and 35.7 |
| Same with the final build on a busy Mac, median and slowest | 58.1 and 36.8 | 60 and 44.1 |
| Same at phone size on that Mac, median and slowest | 60 and 55.4 | 60 and 56 |
| Same with WebGL 2, one round, median and slowest | 43.2 and 19.4 | 50.9 and 33.4 |
| Nine whole pieces, WebGPU, median of each of three rounds | 35.8, 45.1, 34.5 | 52.3, 48.1, 59.7 |
| Six demos with a moving camera, WebGPU, slowest | 56.4 | 58.1 |
| p95 gap between pictures in that demo | 25.2 ms | 20.8 ms |
| Paused orbit, median draw callback, acoustic and electric | 1.1 and 1.7 ms | 1.5 and 1.1 ms |
| Acoustic Fingerstyle, median draw callback | 7.0 ms | 7.8 ms |
| Electric Fingerstyle, median draw callback | 6.5 ms | 8.4 ms |
| Posing and deforming both hands once on the processor, median of three runs | 26 ms | 13 ms |
| First contact pass over the fixed 20-second passage, two runs | 386 and 296 ms | 136 and 122 ms |
| Preparing that passage for the first time, two runs | 970 and 494 ms | 1,314 and 875 ms |
| A scenario is ready to play, final build, median and 95 % | 32 and 291 ms | 26 and 383 ms |
| Cold start on the acoustic over a simulated slow connection, two runs | 5.3 and 5.0 s, 12.5 MB | 4.4 and 4.4 s, 11.4 MB |
| Package size, packed | 39.7 MB | 37.4 MB |

A long score that you write as cues takes longer to prepare than in 3.6.0, because the fretting hand now reads ahead. Fingerstyle takes longer to draw too, see the [limits](#known-limits-of-370). The slowest scenario of the first row, 35.7 in the song Rising Sun, did not repeat. In three more rounds in turns the same song drew 46.4, 48.1 and 59.7 pictures a second. On a rented virtual Mac without a slow connection the cold start took longer too, 4.7 against 3.5 seconds at the median of five runs.

### Waiting for a live change

What an app waits for while people use it, on both guitars, median of six runs a version with other work on the Mac.

| Call | 3.6.0 | 3.7.0 |
| --- | ---: | ---: |
| First chord after loading | 1,861 ms | 273 ms |
| Chord over another bass | 309 ms | 13 ms |
| Two-octave scale, electric. 3.6.0 refused it on the acoustic | 592 ms | 10 ms |
| Eight chords | 516 ms | 86 ms |
| Four chords, fingerstyle | 806 ms | 304 ms |
| Eight single notes | 418 ms | 32 ms |
| Eight chords with a capo at fret 3 | 4,560 ms | 3,031 ms |
| Your own fret shape, first time | 39 ms | 851 ms |
| Another chord for one event during playback | 130 ms | 40 ms |
| `changeChord` during playback | 293 ms | 106 ms |

The verdict on every single note and chord by name now comes with the SDK. With a capo, or for your own shape, the hand still has to try the grip first.

### Checks of 3.7.0

The final code ran 433 separate checks on both guitars. 420 passed. The rest are listed under [Checks that fail in 3.7.0](#checks-that-fail-in-370).

| Check | Covers | Result |
| --- | --- | --- |
| `test:skin` | No digit crosses itself at rest. Skin against the Blender master, six poses, 183 points each | Within 0.002 mm. No crossing. 24 looks at the skin around a held pick pass |
| `test:anatomy` | Joints on every digit | 9 passages a guitar and 1,100 reaches. Every digit stays in its socket and inside its limits |
| `test:posture` | Every barre, single note and lab chord, both guitars | 1,748 grips pass |
| `test:playing` | Whole pieces and exercises, both guitars | 576 clips, 6,155 seconds. One exercise fails for 45 ms, see below |
| `test:pluck`, `test:pick-motion` | String contact and picking motion | 19 plucks and 20 pick strokes a guitar meet the string and let it ring |
| `test:songs` | Nine pieces and 270 exercises | 833 strokes, all playable |
| `test:techniques` | Every finger assignment and crossing, seed 2371 | 3,320 attacks in 5,518 frames, no faults |
| `test:grips` | The verdict on every single note and chord by name that comes with the SDK, tried again on the hand | All 4,423 agree |
| `test:late-edit` | A chord changed while a sound is still loading | The edit waits. Only pause, seek or play calls it off |
| `test:rare` | Unusual settings: no brush spread, a pick without travel, a body that moves during a held grip, a clock that runs for a month | 7 cases a guitar pass |
| `tools/scenarios.mjs` | 77 things the SDK can be asked to play, in a browser: scales, chords, progressions, arpeggios, TAB, sections, whole pieces and edits during playback | All play with WebGPU, WebGL and at phone size |

### Checks that fail in 3.7.0

Every limit on contact, posture and motion from 3.6.0 is still in its test. None was loosened to make a check pass.

| Check | What fails | Why |
| --- | --- | --- |
| `test:playing` | Acoustic G maj7 arpeggio, fingerstyle, at 2.4 seconds | The index passes 3.9 mm from the edge of the neck for 45 ms. The limit is 5 mm. The skin under the tip can crease in that moment |
| `test:contact` | 3 bounds on each guitar | They describe the pick angle of the 3.6.0 strum, the curl of its free fingers and the exact spot where its index tapped |
| `test:shapes` | 2 bounds on the acoustic, 3 on the electric | They describe how the little finger of the 3.6.0 hand trailed its ring finger. The third is the distance to a reference photo |
| `test:barres`, `test:fingers`, `test:performance`, `test:generated` | Acoustic barres at fret 12: E, E minor and A minor | The body stops the palm, and the index misses one to three strings. The planner refuses these shapes when `requireBodyClearance` is on, as in 3.6.0 |
| `test:fingers` | Electric barres at fret 16 | The index presses 0.31 mm deep. The limit is 0.30 mm |
| `test:automatic` | Expects the E barre at fret 12 on the electric to be refused | The new hand clears the body there, so the planner allows it |
| `tools/quiet-hand.mjs` | Some chord changes, most of all A minor to G | The wrist and thumb travel further than the 3.7.0 target. Films show less |

### Known limits of 3.7.0

- The hand still reads as a rendered model close up, above all in finger creases, nail edges and the forearm.
- Fingerstyle takes more time a picture than in 3.6.0, because the fretting hand now moves in every frame instead of holding still.
- The first `updateAt` after `program` works out the whole first position and can take from 0.1 to a few seconds. Use `guitar.prepareProgram(cues)` or call it before the music starts.
- Changing a chord in a long progression while it plays keeps the page busy for about 0.3 seconds. The sound goes on. `test:live` allows 0.5 seconds and can exceed that on a busy or slow computer.
- Automatic fingering refuses barres that the body leaves no room for: from fret 18 on the electric and past fret 14 on the acoustic.
- Physical phones, sustained thermal performance and output-device latency remain unverified.

Everything below was measured on 3.6.0 or earlier. It is kept for comparison and does not describe the new hand.

## Release 3.6.0

Fretroom 3.6.0 starts the homepage with the acoustic Study model, both hands and Bend selected. Sound is enabled and waits for Play. Slide, Fingerstyle, instrument switching, orbit and zoom remain available. Existing SDK callers keep eager loading unless they opt in with `loading: 'auto'`.

## Hand and contact revision in 3.6.0

See [SHA256SUMS](SHA256SUMS) for the shipped package and starter. Timing results below were measured on the 3.6.0 candidate before the final module split and Blender round trip. Re-run on target hardware before relying on a particular frame rate.

### Published build verification

A fresh checkout reproduced the SDK archive, starter, offline Blender kit and both hand binaries. The complete technique run covered 3,320 attacks across 5,518 frames plus 2,941 grip-transition samples per instrument with seed 2371. No contact faults were reported. Separate coverage included 484 skin contact samples and 48 transpositions. Run `npm run hands:review` to compare [the six reference sheets](authoring/HANDS.md) by sight.

Two desktop WebGPU reruns on a busy machine gave these draw rates. The short demo windows do not establish sustained frame rates or physical display timing.

| Guitar | Demo | First run | Second run |
| --- | --- | ---: | ---: |
| Acoustic | Bend | 57.5 | 52.5 |
| Acoustic | Slide | 60.1 | 51.7 |
| Acoustic | Fingerstyle | 60.0 | 60.1 |
| Electric | Bend | 60.3 | 39.7 |
| Electric | Slide | 51.6 | 49.1 |
| Electric | Fingerstyle | 60.0 | 60.1 |

Paused orbit and zoom remained within 59.9–60.1 draws/s. Physical mobile hardware remains unverified. Earlier development results below are retained for comparison.

### Contact and teaching

- Plucked attacks use the posed fingertip surface or pick bevel against the displaced string. Pinches evaluate each target. A missed contact suppresses the new voice and wave while leaving a ringing note alone. The SDK plans contacts on the score clock so a dropped display frame cannot decide which notes sound. This is a constrained model with sampled sound. It does not infer the entire performance by simulating muscle forces or a continuously colliding string.
- The thumb loads the bass strings from the side. The wrist shares wide reaches, free fingers lift and separate through crossings, and the grip transitions preserve link lengths. The electric pickups and vibrato arm have more clearance.
- A lesson retains chord spelling, including ♭♭7, ♯9 and ♯5. Velocity edits retain the preceding legato note, beat numbers accumulate across tempo changes and the current scale position has one interval badge. The first call to prepare a scale on the packaged WebGPU page returned its promise in 0.3 ms. Cold completion took 1,695 ms in that run. A local worker does the planning where supported.
- The rig review covers neutral reach, pinch, open and closed grips and a rotated blade. The diagnostic now reads actual bind lengths and treats the embedded nail and its own nail bed as attached. The picking check measures the blade face and individual curl ranges. Loop samples use a half-open interval so the next attack belongs to the next loop. These fixture changes affect comparisons to historical failures.
- The technique suite ran in separate processes by instrument, technique and pattern using seed 2371. It checked 3,320 attacks in 5,518 frames, including manual digit assignments, automatically planned combinations, crossings and studies. Both grip transitions were additionally sampled at 1 ms spacing. The largest joint movement was under 1.5 mm in a single step. All nine example scores kept all 197 expected attacks on each guitar. These figures describe the selected passages.
- WebGPU computes normals and shading for both hands, plus picking mesh smoothing. Fretting geometry and collision decisions stay on the CPU. The CPU fallback remains available. In 96 mesh comparisons spanning both guitars, joints and contact reports matched. Fretting vertices matched exactly. Maximum picking position difference was below 0.000062 mm.
- The hand still reads as a rendered model. The curled ring finger in a hybrid grip and the nail transitions at very close range need further visual review. Physical phones, display presentation, sustained thermal performance and output-device latency remain unverified.

### Scope of the comparison

The SDK, starter and both local consumers were rebuilt. The GPU and CPU runs above share positions for fretting. The actual pick and pad geometry drives plucked releases, while hammer-ons and pull-offs have separate legato logic. The earlier comparison measured a smaller set of contact checks. Raw compilation times are therefore not directly comparable.

The six previously failing command groups now pass on this candidate. `test:techniques` was split by model and pattern while retaining the assertions. `test:contact` covered 484 skin samples, 112 generated attacks and 48 transpositions. `test:thumb` covered pad loading, brush, recovery, grip reuse and silent stops. The remaining groups were `test:picking`, `test:fingerstyle` and `test:picking-rig`. The procedures below are available to reproduce the checks.

```sh
npm run build
npm test
for suite in contact picking-rig thumb fingerstyle picking techniques
do
  npm run test:$suite || exit 1
done
```

### Timing on the revised package

Three paired cold processes per build used a fixed 20-second acoustic passage, with the order reversed in the middle pair. Nine repeat timings per build covered the same passage again. These local medians compare the starting 3.6.0 working tree to the revised 3.6.0 working tree, including the wider release checks.

| Operation | Starting build | Revised build |
| --- | ---: | ---: |
| Attack decisions per compilation | 52 | 58 |
| Scheduled attacks | 41 | 41 |
| First compilation | 330.90 ms | 327.64 ms |
| Repeat compilation | 22.53 ms | 20.70 ms |
| Cached contact work within a repeat | 0.43 ms | 0.41 ms |
| Studio acoustic orbit / zoom | 2.4 / 2.2 ms | 2.1 / 1.4 ms |
| Studio electric orbit / zoom | 4.6 / 4.9 ms | 3.5 / 4.0 ms |

The Studio comparison used one paired WebGPU run. Camera timings are median JS draw callbacks while paused. All four revised camera cases reached about 60 draws/s. The first, cached, uncached and reference-mesh calculations agreed on the attack schedule in each run. Individual times varied with other activity on this Mac. A separate heavily loaded acoustic compilation took 1,091 ms. There is no hard real-time bound.

The moving-camera rows give draws/s and p95 draw gap in milliseconds. The first run measured this build before the starting build. The second reversed the order. The third ran the revised build alone.

| WebGPU | Revised 1 | Revised 2 | Revised 3 |
| --- | ---: | ---: | ---: |
| Acoustic Bend | 45.5 / 27.5 | 59.3 / 21.7 | 59.0 / 18.8 |
| Acoustic Slide | 41.0 / 26.5 | 59.3 / 18.4 | 60.1 / 17.7 |
| Acoustic Fingerstyle | 59.5 / 20.7 | 60.0 / 17.8 | 60.0 / 17.7 |
| Electric Bend | 35.7 / 29.3 | 60.2 / 17.6 | 60.2 / 17.7 |
| Electric Slide | 45.7 / 23.6 | 60.0 / 17.9 | 60.0 / 17.7 |
| Electric Fingerstyle | 60.2 / 18.5 | 60.1 / 17.7 | 60.0 / 17.5 |

The starting build measured 60.3 and 60.5 draws/s on moving Electric Bend. The revised build's first run fell below both. The final run cleared 58 draws/s and a 20 ms p95 gap on every demo. These measurements cannot exclude a performance regression under load.

The original live-edit fixture occasionally entered its immediate-change step after the 1,000 ms deadline had already elapsed. The prior quantized change could legally move from 500 to 1,000 ms. The fixture now starts the immediate-edit scenario at 600 ms on every backend. Cancellation and the 1,000 ms deadline are still enforced. The revised fixture passed in 2D, WebGPU and WebGL 2. The packaged starter also passed in all three modes.

Cold acoustic startup reached the first Study draw in 5.44 s after 12.57 MB with 25 Mbps bandwidth and 40 ms latency. Including the immediate Studio upgrade took 10.14 s total. Median native decoding for both hands was 1.0 ms over seven trials with byte comparisons. The fallback took 8.4 ms and the old decoder took 118.4 ms.

## Earlier measurements for 3.5.0 and the initial 3.6.0 build

These historical results cover the earlier 3.6.0 archive beginning `730f479f`, before the hand, audio gating and GPU changes above. The current package has different contents.

The largest gains are in paused camera work, hand decoding and repeating a previously checked passage. Cold startup took 47% less time and transferred 61% fewer bytes in this test. Active playback still depends on the device and technique.

The comparison uses the built 3.5.0 site from `f400424` and the initial 3.6.0 archives. Hardware was an Apple M3 Max with Chrome 159, a 1280 × 850 viewport and device pixel ratio 1. The harness used headless Chrome with output muted. Numbers below are paired observations on this machine. Background load, graphics backend and detail level all affect them.

**Camera.** These are median JavaScript draw callback durations from 32 measured frames per movement. The guitar was paused with both hands visible at Studio detail in both builds. A projected fret had to move in screen space. Reusing a pose cuts the work required per callback. A 60 Hz screen still refreshes at most 60 times per second.

| Paused movement | 3.5.0 | 3.6.0 | Callback speedup |
| --- | ---: | ---: | ---: |
| Acoustic orbit | 19.8 ms | 1.6 ms | 12.4× |
| Acoustic zoom | 20.6 ms | 1.6 ms | 12.9× |
| Electric orbit | 22.7 ms | 2.4 ms | 9.5× |
| Electric zoom | 22.8 ms | 2.4 ms | 9.5× |

**Initial view.** Chrome network emulation used 25 Mbps down and 40 ms latency on loopback. JavaScript, HTML, CSS, SVG and JSON were gzipped. Models and other binaries were served as built. The measured endpoint is the first live draw after the poster leaves. These are resource transfer totals through that moment. Both hands remain visible. 3.5.0 included Studio immediately. 3.6.0 loads the selected base guitar, fetches optional detail on demand and waits for an instrument switch before fetching the other model.

| Cold acoustic start | Time | Transferred |
| --- | ---: | ---: |
| Original homepage | 11.53 s | 32.02 MB |
| New homepage | 6.13 s | 12.57 MB |
| New homepage with Studio requested immediately afterward | 10.86 s total | 26.33 MB total |

**Decoding.** Both hands together took 140.7 ms using the old character callback, 10.6 ms using the fallback byte loop and 1.1 ms using native `Uint8Array.fromBase64`. Medians cover seven trials. Every byte matched in both alternatives.

**Contact calculations.** One fixed 20-second passage produced 44 pose evaluations, 52 contact checks and 41 scheduled attacks. For a fair comparison this experiment used the same score compiler with each hand implementation in turn. All 210 independent contact decisions matched, including 130 touches and 80 misses. The reduced mesh also has a full-mesh reference check in the test suite.

| Measurement | 3.5.0 hand path | 3.6.0 hand path |
| --- | ---: | ---: |
| First contact pass | 908.0 ms | 235.1 ms |
| First score including contact | 932.7 ms | 250.3 ms |
| Identical repeat, contact only | 560.6 ms | 0.34 ms |
| Identical repeat, whole score | 577.2 ms | 14.7 ms |

Repeat numbers use medians of three recompilations. They include cache hits for unchanged contacts. A changed grip, attack, tuning or neighbouring gesture may require a fresh pose. In a separate run with the order reversed the new path took 329.9 ms for first contact and 22.9 ms for a repeated whole score. The cache is bounded to 512 contact groups per instrument specification and stores boolean results. Editing a passage still runs the score planner.

### Earlier playback and limitations

The table measures completed canvas draws between 120 and 1,700 ms of each demo. The first two columns keep Studio detail fixed. The moving tests use the shipped automatic configuration while varying orbit and zoom and confirming the projected fret moves. A draw interval includes JavaScript and browser scheduling. Draw counts are a proxy for smoothness. They do not establish how many frames were presented by a physical display.

| Guitar and clip | Studio 3.5.0 draws/s | Studio 3.6.0 draws/s | Moving WebGPU draws/s | p95 gap, ms | Moving WebGL 2 draws/s | p95 gap, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Acoustic Bend | 36.6 | 55.4 | 43.9 | 28.1 | 44.5 | 25.2 |
| Acoustic Slide | 34.7 | 56.2 | 42.7 | 25.2 | 40.5 | 27.2 |
| Acoustic Fingerstyle | 46.6 | 60.2 | 60.1 | 18.3 | 42.5 | 25.0 |
| Electric Bend | 34.3 | 57.3 | 36.8 | 29.7 | 45.0 | 24.7 |
| Electric Slide | 32.6 | 58.7 | 44.8 | 23.7 | 41.8 | 24.6 |
| Electric Fingerstyle | 42.0 | 60.0 | 60.1 | 17.8 | 56.4 | 19.3 |

The moving WebGPU column above is the first of three runs on the same package. The next table shows **draws per second / p95 gap in ms**. The two repetitions reached about 60 draws per second on all six examples. In the first run Bend and Slide fell as low as 36.8. The cause of the variation is unconfirmed. A paused orbit also moved the projected fret without submitting another WebGPU hand compute pass.

| Moving WebGPU | Run 1 | Run 2 | Run 3 |
| --- | ---: | ---: | ---: |
| Acoustic Bend | 43.9 / 28.1 | 60.4 / 18.0 | 60.4 / 17.9 |
| Acoustic Slide | 42.7 / 25.2 | 60.0 / 17.7 | 60.0 / 17.7 |
| Acoustic Fingerstyle | 60.1 / 18.3 | 60.1 / 17.7 | 60.0 / 17.6 |
| Electric Bend | 36.8 / 29.7 | 60.3 / 17.9 | 60.3 / 17.5 |
| Electric Slide | 44.8 / 23.7 | 60.0 / 17.6 | 60.0 / 17.6 |
| Electric Fingerstyle | 60.1 / 17.8 | 60.0 / 17.5 | 60.1 / 17.6 |

The targets are at least 58 presented frames/s with p95 intervals at most 20 ms on the fast tier and at least 29 with p95 at most 40 ms on the slower tier. Earlier runs also showed variability, including a 57.5 draws/s Studio electric Slide and a 45 ms WebGL 2 acoustic Bend p95. Treat 60 fps as a target. This release has no physical phone, headphone latency, long thermal run or ten-minute drift certification.

WebGPU accelerates picking-hand smoothing, normals and color. The fretting hand still uses CPU deformation with grip reuse. Authoritative contact stays on the CPU. A test-only readback compared 48 poses including reverse seeks on the two guitars. Joint and contact reports were identical. The maximum position error was 0.000062 mm or less, the maximum normal component difference was below 0.001 and color component differences were below 0.000004. Production does no readback. WebGL 2 uses CPU hands. Adaptive quality reduces resolution and shadows while preserving requested hands.

With samples ready, 30 calls each produced p95 scheduled onsets of 45.1 ms for Play and 0.4 ms for audition. This measures API entry to scheduled Web Audio start, excluding speaker and hardware latency. The six-note scale played at 375 ms intervals and ended at 2,250 ms. The delayed-sample fixture exercised buffering without a missing or doubled attack.

### Earlier release checks

The package passed the API checks, musical fixtures, browser regression suite, starter ZIP, live edits, touch, practice clock, automatic fingering, clearance and GPU comparison. The package and ZIP were rebuilt and matched the tracked checksums. A fresh local install passed strict TypeScript compilation and produced the same scale, TAB and progression from both entry points.

One measurement run stalled during the electric sequence and did not finish. The benchmark now disables background throttling for headless Chrome and still fails on a stalled player. The tables use the completed run and exclude the interrupted attempt. The cause of that interruption was not established.

The triad in the touch study now schedules all 16 attacks in the measured range. The standalone contact test includes a seventeenth voice at the loop boundary. The separate Practice clock study dropped from 24 flags to 0 across 1,023 pad checks. The hybrid exercise has a wider camera so extended fingers stay in frame.

## Reproduce

Use Node 24, Python 3 and installed Chrome. The benchmark prints JSON lines and serves only local builds. Run graphics measurements one at a time. An optional second build directory lets you compare releases. Repeat in reverse order.

```sh
npm run build
npm test
npm run test:decode
npm run test:songs
npm run test:rare
npm run test:live
npm run test:starter
node tools/benchmark-contacts.mjs
AUTO=1 STUDIO=1 node tools/benchmark.mjs dist
AUTO=1 TEST=moving node tools/benchmark.mjs dist
GL=1 TEST=moving node tools/benchmark.mjs dist
TEST=network node tools/benchmark.mjs dist
node tools/scenarios.mjs dist
GL=1 node tools/scenarios.mjs dist
PHONE=1 node tools/scenarios.mjs dist
```

The contact benchmark defaults to a public triad exercise. It asserts that the first, repeated, uncached and full-mesh paths return the same decisions and voice schedules. Supply a JSON array of cues to measure another passage. Time the first run in a new process. For the homepage tests serve `dist` on the preview port with `npm run preview`, then run `npm run test:browser`. For the studies, run `tools/performance-lab.sh test-results/performance` and serve that directory on port 52746. Run `npm run test:practice`, `npm run test:touch` and `npm run test:gpu` against that server using `LAB_URL`. GPU comparison needs WebGPU.

## Integration and rollback

Load the [SDK guide](SDK.md) for the authoring and playback contract. Use `gpuHands: false` for CPU hand rendering, `adaptive: false` for fixed resolution or `reusePose: false` for forced updates. Use `loading: 'eager'` if old synchronous code expects both guitars on first mount. Three.js hosts own the renderer and call `instrument.afterRender(renderer)` after drawing when they opt into GPU hands.

For a release rollback restore the old package and matching static asset directory together, including the old homepage and lesson calls. Avoid mixing versions of the player, generated declarations or assets. Retain the old lesson source and version 2 lesson progress separately from a new arrangement.
