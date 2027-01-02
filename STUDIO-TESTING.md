# Practice Studio release checks

Use the shipped homepage and the final deployment URL. Run the ordinary-chat trials on every prompt or notation change. Save the exact prompt version, assistant and client version, request, first response, elapsed time to audible music and reason for each failure. Use original exercises and test accounts. Keep personal music and credentials out of test records.

## Performance realism

Version 3.16.36 is an early release for hands-on evaluation. Its four-performance and hardware reviews remain open.

For full realism acceptance, complete the [four-performance review](authoring/realism-review.md) and run `npm run review:evidence -- /path/to/private/completed-review.json` against the frozen builds. The public test suite exercises the checker with synthetic controls. Keep the release on hold until the private comparison, independent reviews, hardware budgets and normal release checks pass.

## Fresh conversations

Start with the exact one-line clipboard message. Check that the assistant can read the public SKILL.md and returns the Practice Studio link without setup. Repeat with browsing disabled, using **Copy full instructions** or the downloaded guide. Record link access failures separately from failures to play the returned music.

For **each** of ChatGPT, Claude and Codex, run 20 fresh conversations without a connector or repository context. Use each case twice. Start from a clean browser profile. Include desktop and mobile chat clients. Test both pasting just the prompt and appending a request. In the former case expect the studio link and one musical question, then ask for the example. The first musical answer should work without repairs. A file or paste is appropriate for an arrangement too long for a link.

| Case | Musical check |
| --- | --- |
| Slow fingerpicking | Four bars, comfortable position, consistent thumb |
| C major | One octave and correct note names |
| Chord changes | Four beats per chord and matching labels |
| Two-note arpeggio | Repeated pattern in time |
| Single chord | The requested shape sounds and displays |
| Bass and melody | Simultaneous attacks line up |
| Rests | The silence falls in the right place |
| Two named sections | Both appear in the loop menu |
| Longer original arrangement | File or single pasted reply opens in full |
| A lesson with three exercises | Three separate playable pieces in the intended order |

Record first-pass success separately for each assistant. Target at least 19 of 20 correct first answers per assistant and a median under 60 seconds from Copy to first sound on supported hardware. Fail any flow requiring installation, code, account creation, a technical explanation or a different score to achieve first play. Compare the requested notes, duration and rhythm against actual TAB and sound. Never count the fallback demo as success.

## The full practice session

1. Ask for four original bars of fingerpicking, open the answer and press Play. Compare the heard notes, hand contacts, cursor and TAB.
2. Ask to simplify bars 3 and 4. In ordinary chat open the revised link and accept the update. In a connected session switch to chat while the music plays and leave the player running. Verify one revision of the same piece, unchanged bars 1 and 2 and no interruption where background audio is available.
3. Select the fretting-hand camera and intervals, loop bars 3 and 4 and set speed to 60%. Verify the boundaries and effective BPM by ear.
4. Ask for a harder variation, check the view, speed and selection, then Undo. Inspect the saved notes. Close every tab, reopen the same browser profile the next day and choose Continue practicing. Verify the simplified revision, cursor, loop, speed, camera and labels. Sound waits for Play.
5. Repeat with an authorized local client and on a staged cloud account. Test conflicting edits, a dropped reply, reconnect, expired credentials, two accounts, two devices, denial, disconnect and sign-out. A revoked client must lose access immediately. Signed-out use must never upload a library.

Exercise Chromium, Firefox and Safari, touch devices and keyboard navigation. Include slow startup, 2D fallback, denied clipboard and storage, blocked links, malformed notes, interrupted imports, a missing bookmark, restoring a backup and an older score in an upgraded player. Block release on music loss, a wrong piece, an unauthorized read or change, a silent playback failure or a required technical detour.

## Repeatable checks

After `npm run build` run `npm test`, `npm run test:studio`, `npm run test:starter`, `npm run test:control` and `npm run test:browser`. The tests can use `CHROME` for a local Chromium executable. Use `FLAT=1` with the studio and control tests to exercise 2D and additional editing scenarios. Use `SOFTWARE_GL=1` for software WebGL in the graphics checks. Account checks are documented in [cloud/README.md](cloud/README.md).

The studio checks replay [scores from a single fresh Codex sub-agent conversation](tools/chat-replies.json). They include the original link, simpler and harder revisions, a two-section exercise, a three-piece lesson and one changed exercise in that lesson. Replaying these scores is a regression test. It does not count as a new assistant conversation.

The tests measure audio samples at the browser output, exercise a local assistant protocol client and restart the browser. The 2D run also opens a revision in a second tab and verifies playback moves only after pressing Play. Separate account tests check isolated database policies. None of these checks certifies model behavior, real account consent, overnight retention or speakers on another device.

## Music import

`npm run test:imports` checks the editable interpretation and the ordinary upload dialog. The release check also runs `npm run test:song-import` for actual scheduled attacks, visible contacts and reopening. Use `npm run test:sync` for a separate ten-minute browser run. This checks the buffered audio period, score cursor and audio interruptions in a continuous practice loop. It does not certify physical output latency or device frame rates.

Follow the independent import review in [the performance guide](authoring/realism-review.md#independent-import-acceptance). Keep production on the accepted version until the frozen build passes that review. Publish and verify each approved milestone separately. Preserve the previous archives and revert the candidate commit on top of current main if verification fails.

### Reproducing playback load

Run `npm run test:sync:load` after building. Use the same audio device, Chrome and CPU allocation for baseline and candidate. Two workers run 80 ms out of every 100 ms and the foreground blocks for 24 ms every 150 ms. The ten-minute measurement uses the same synchronization and interruption gates as the unloaded run. It also verifies that foreground work actually ran. Preserve the audio and wall durations, maximum phase error, interruption count and reported device latency. A virtual sink measures scheduling only. Run the separate physical-device and picture timing reviews before approval.

### Score readers

`npm run test:formats` covers the shipped readers and a guest browser. It runs as part of `test:imports`. The XML fixture deliberately omits the MIDI program in one variant. Read the fretting finger independently of playback instrument metadata. The legacy Guitar Pro fixtures were generated using PyGuitarPro 0.11. The GP7 sample uses alphaTab for both writing and reading. Test additional independent GP6–8 writers and real arrangements privately before sign-off.

File readers run locally in a cancellable worker. Files are limited to 8 MB, ZIP directories to 128 entries and expanded contents to 16 MiB total and 8 MiB per file. Only the selected document and archive manifest are decompressed. The worker also bounds XML structure, MIDI events, repeat expansion and returned score size. The ten-second timeout ends the worker. These limits bound inputs and intermediate representations, not the browser's total heap. Test invalid files, unsupported techniques and cancellation with the prior song loaded.

The shipped Guitar Pro module is the unmodified alphaTab core under MPL-2.0. The app uses its import model and supplies its own player. No alphaTab renderer, soundfont or engraving font is used. Read `reader-licenses.txt` in the built studio and starter for terms, source availability and notices for alphaTab, saxes, xmlchars and fflate.
