# Fretroom performance review

Version 3.22.0 is a development candidate. Follow the [private listening protocol](audio-review.md) before the visual panel. The independent performance and device reviews remain open. Keep the reference recordings, music, and review notes private.

**Full realism acceptance requires independent review, device tests and normal release checks on the same build.** Keep the accepted build available. For subsequent releases, complete this review before pushing realism changes to main. Main still publishes automatically. This review is a pre-push procedure for this work and does not change repository permissions, branch rules or the deployment workflow.

## What to look for

Watch at normal speed before pausing. Look at the same attack from the front, down the strings and over each hand. A relaxed finger approaches, seats, deflects a wire and slips free. The release sets the audible onset. The wire rings while the digit clears it. A return to that string absorbs vibration. A missed stroke can move through the air without loading the pad, moving the wire, dampening the previous note or playing a new one. Check the fretting finger as it arrives, changes pressure and leaves. On a sustained chord, check wrist support and whether the hand still has weight.

| Required take | Check throughout |
| --- | --- |
| Acoustic fingerstyle | Independent bass, gentle attacks, finger recovery, clearance during pinches |
| Acoustic rhythm | Dynamics, strum direction, wrist rotation, muting and recovery between strokes |
| Electric lead | Bend pitch and lateral wire displacement, vibrato, slides and phrasing |
| Electric rhythm or hybrid | Fast alternation, string skips, palm damping and independent fingers |

Use four distinct guitarists and works. An independent evaluator keeps one performance and its exact TAB private before development. The team sees three pairs only. The evaluator records the final archive hash before opening the fourth. Retire any revealed holdout after a failure or a candidate change. Preserve the failed case for future regression review and get a fresh unseen take. Keep the holdout, identifying metadata, media and private assessments outside the repository.

Each performer or arranger must confirm that the TAB is the version used in that take. Record source, permission, take ID and local file digests. Check tuning, capo, instrument, fingering, string choice, ornaments and tempo changes against the entire recording. A similar online tab or a synthetic performance cannot qualify. Keep any conversion and timing map alongside the original. Reject an unsupported articulation or a change in fingering instead of silently dropping it.

## Review the hands during each iteration

Before changing the solver, capture the actual skinned hands on the current main revision, the original release and the best accepted build. Keep the same instrument, input, camera, clock and framing. Record a failed automatic import as a failure. Label a replay of matched cues separately, since it bypasses the earlier build's finger choices.

1. Play the whole imported arrangement at its original tempo. Watch both hands in context. Compare close views against the real performance and all three baselines, including holds and releases. Use the player's normal camera, a view down the strings and a reverse angle. Review the rendered skin, including the palm, thumb and wrist. Joint coordinates alone can miss a visibly collapsed hand.
2. Inspect every changed grip and each transition into and out of it. Include the largest changes in wrist or fingertip travel, repeated shapes, quiet fingers, unfamiliar passages and a fresh sample away from the largest differences. Compare the last frame before contact, the landing, a held frame and the recovery. Watch the sequence again at tempo.
3. For repeated frets, inspect what each finger does next. Compare independent pads, a partial or full barre and a thumb-over grip when visible. Check for a ringing neighbour, a moving bass, a bend, hammer or pull, and whether the guitarist keeps a finger down through an unplayed voice. Record uncertainty when a digit is hidden. Preserve explicit choices in the music. A different fingering needs a playable musical reason.
4. Keep a private log with the build identities, time ranges, labeled comparisons, alternative grips and decisions. Record failures with the frames on both sides and make a transposed exercise that reproduces each one. Repeat the comparison after every adjustment. A visible regression blocks acceptance. Recheck the full song after an edit changes the planner's choices elsewhere.

For the independent evaluation, attach a separate visual record to each cover. Include start-to-end coverage, moving and stationary views of each hand, a review of finger assignments and barres, and the open visual defects. The release validator checks for these records. Only the reviewers can establish whether the playing looks convincing.

## Reference decisions

* [Astra Hand, pinned source](https://github.com/petergpt/astra-hand/tree/7be9becab8ea78a50ce5594f9100606ff50e9790) and [motion study](https://hand-movement.petergostev.chatgpt.site/) separate pose, contact deformation and appearance. Watch the loaded fingertip, last joint and wrist around breakaway in the snap study. In the pressure code a localized patch drives mechanical response and slower color recovery. For Fretroom, the scored contact result gates pressure. Evaluate the brief mechanical release and longer nail color tail from elapsed score time so seeks are deterministic. Keep the existing mesh, joint constraints and real-time path. No reference assets are bundled.
* [Pérez-Carrillo, Fig. 9](https://www.frontiersin.org/journals/computer-science/articles/10.3389/fcomp.2019.00008/full) and [McGill fingertip study](https://www.cs.mcgill.ca/~sandre17/fingertip/) inform the order of loading, separation and rebound. Use the recorded transient to anchor release. Check the string and pad independently. The response coefficients and durations in this candidate remain adjustable artistic estimates.
* [Russell, plucked strings](https://www.acs.psu.edu/drussell/Demos/Pluck-Fourier/Pluck-Fourier.html) and the [shot and motion references](guitar-motion-research.md#visual-references-by-shot) help distinguish actual oscillation, exposure blur and rolling-shutter artifacts. Check high-speed blade escape across strings. Never fit the simulation to the apparent wiggles in a phone frame.

## First watch the automatic performance

Start in a fresh guest profile. Load the exact file through **Import music → Choose file**. Record its hash, the build hash, the original setup, all source conversions and the automatically selected fingering. Play the whole arrangement at normal speed with no corrections or manual directions. Reopen it and check that the saved source is unchanged. Log this first viewing before adjusting the camera or inspecting the matched take. Include the log in `studioImportReport`. A hand-authored cue sequence or a repaired second run cannot stand in for this observation.

For plain TAB, keep every six-line system in order. Dashes only separate symbols. The studio assumes even eighth notes at 100 BPM. If the source includes a different rhythm, keep its original file and put the same text in a `textTab` score with the documented BPM, subdivision or explicit onsets. Record any necessary conversion. Never infer timing from the video and then use that timing to claim the player matched it automatically. If the source lacks the necessary timing, mark timing unverified. Compare both hands against the guitarist. Preserve a different automatic choice as a finding.

`npm run test:song-import` sends the full local *Romance* example through the studio twice in isolated guest profiles. The timed file supplies strings, frets, written timing and the acoustic instrument. The player chooses the picking technique and fingers in both imports. The second import uses six-line TAB alone. The test checks saved input, actual Web Audio start calls against every expected attack, playback to the end and reload. After playback it seeks to each onset to verify the written fret, contact state, simulated pitch and nonzero string displacement. These are model checks. Review the visible contact and actual audio separately. Set `RENDERER=webgl` for 3D. This is a regression fixture. It supplies no evidence for any of the four takes.

## Measure an entire performance

Run two independent checks for each take. First use the normal studio file input in a clean guest profile. Keep the original timing and let the player choose the fingers. Confirm the imported events and instrument, disable looping and play once at 100% until the final sound decays. Record the cold start separately. Compare the score cursor, audio clock and elapsed wall time from the first attack through the last release. Count each audible attack only once. An offline mix counts when the exact buffer reaches a live output. Check for missed, late and repeated notes and for a previous instrument still visible when playback starts.

Fill in `liveTiming` for that Studio run. Measure from score zero through the score end, including the last release. Set `rate` to the observed speed multiplier. Sample the score, audio and monotonic wall clocks together, subtract their individual starting values and report all three elapsed times in milliseconds. Record the largest separation between any two clocks over the entire run as `maxDriftMs`, including the endpoints. The review rejects drift over 100 ms, the maximum constrained-device stall. Report missed, repeated and late attacks separately even if the total count matches. Leave unmeasured fields blank.

Also measure `maxPictureErrorMs` across the whole take. Save the score timestamp assigned to the picture when the player updates the TAB. On completion of each stage canvas copy, compare that timestamp with the audio position in the score. For a buffered take from zero at 1×, use the elapsed audio context time since the scheduled start, allowing for buffer duration rounding. For streaming, use the scheduled onset of a known attack and its written time. Include any initial rest. Count the largest absolute difference in milliseconds. Reject more than 100 ms or missing evidence. Reading the current playhead after drawing can hide the age of the picture.

Then use the recording as the clock for the visual comparison. Evaluate every frame, including holds, changes in hand position and the ending. An offline render can reveal geometry and motion errors even when a slow browser skips frames. Always report real-time frame intervals and audio interruptions separately. A high-confidence hand track still has perspective and occlusion errors. Check apparent differences in finger curl against an additional view before changing the model.

If a baseline rejects the TAB, record that failure. Replaying the same resolved cues on an earlier solver can isolate motion changes. Label this a controlled replay, exclude it from import and fingering comparisons and keep the release gate open. Keep source recordings and derived scores outside publicly served folders and release archives.

## Compare the builds locally

Preserve built folders for the original 3.15.5 at `e7563a6`, current main, best accepted iteration and candidate. Check each download against that revision's SHA256SUMS. The first best defaults to current. Pin a different BEST as soon as a better iteration is accepted. The original and current defaults are `test-results/realism/{original,current}/dist` and candidate defaults to `dist`. For separate checkouts, set the corresponding environment variables to absolute paths.

```sh
export ORIGINAL=/path/to/original/dist CURRENT=/path/to/current/dist
export BEST=/path/to/best/dist CANDIDATE=/path/to/candidate/dist
npm run review:realism
```

Use the loopback URL printed by the command. Load a local video and a Fretroom MusicInput JSON file, a JSON object containing music, or plain text TAB. A calibration scale is available with no file. Choose the baseline and load the comparison. The page checks that both builds resolve the same musical events, positions and timing. It flags differences in actions or finger choices. Step between attacks to inspect the two automatic solutions against the guitarist. A different technique needs explicit review. It never uploads the files. It cannot establish that the video and TAB match. Confirm both panes report a 3D backend before judging animation.

After watching the full take, filter the attack buttons by **Different finger choices**, **Same fret on multiple strings** or **Silent index support**. The last two include decisions both builds agree on. Compare the approach and release as well as the instant of contact. Check whether a moving voice actually needs the finger that a barre frees. Look for an index that unnecessarily curls and flattens between attacks, or a held finger that would mute an open string. Changing the filter leaves the playhead in place and playback still covers the whole piece.

1. Match the instrument, camera, aspect, framing and zoom. Drag either generated view to orbit both. Set the source frame rate and the video time in milliseconds that corresponds to score zero. For variable-rate footage use authoritative presentation timestamps in the original player. The step buttons use the entered nominal rate.
2. Check the first, middle and last attacks and each tempo change with the waveform. A single offset cannot correct tempo drift. Use only verified timing in the input. Keep score alignment edits separate from the engine.
3. Watch the whole take in sync. Listen separately to the real audio, baseline and candidate. Check at full speed, half speed and frame by frame. Repeat against original, current and best. Record offsets, timestamps, camera parameters, artifacts and any disagreements. Simultaneous comparison of two SDKs is for inspection only.
4. Independently collect blinded guitarist and animator scores for each hand moving and still. Use randomized, unlabeled captures outside the named inspection viewer. Require at least 9/10 in every cell, confirmed physical correctness and no loss against either baseline. Record the reason for accepting each take. Averages cannot rescue a failed hand.
5. Every hour of extended iteration reassess the whole experience. Keep the best passing build, rank the most distracting discrepancy and change one underlying cause. Rotate unfamiliar exercises, tempo, viewpoint and guitar. Never branch on a work, cue ID or time in the engine. Keep failing fixtures and reproducers. Store private failed takes in the evaluator's authorized archive.

## Checks and device budgets

```sh
bash google/check.sh
npm run test:sound
npm run test:pluck
npm run test:pick-motion
npm run test:fingerstyle
npm run test:contact
FULL=1 npm run test:skin-parity
npm run test:viewer
npm run test:wood
node tools/render-windows.mjs
node tools/shadow-transition.mjs
ORBIT=1 node tools/shadow-transition.mjs
BASELINE=/path/to/prior/source npm run benchmark:waves
HOSTED=1 SWEEP=1 CHECK=1 npm run benchmark:lesson
SWEEP=1 CHECK=1 SECONDS_TO_PLAY=7200 npm run benchmark:lesson
```

The audio window check compares both instruments against a continuous offline graph, including a seek, reduced speed and a stroke at a scheduling boundary. The shadow transition check holds pose and resolution fixed and compares every 8 × 8 region during a change in shadow quality and back. It also prepares one mesh in the background during a hold and partway through a fade. For each guitar, the next visible frame must match the corresponding undisturbed frame exactly.

Run the second shadow check with `ORBIT=1` after building. It repeats a strum with a moving camera under each stable lighting mode and during the transition. At matching poses, flag any 8 × 8 region that falls more than 12 luminance levels outside both stable results. Also check that the acoustic back seam appears from behind and stays hidden through the soundboard and picking hand from the front.

Run the same benchmark code against all four archives. The frame times record completed copies to the stage. Use `contextSeconds` for the browser audio clock over the interval measured by `elapsed` in milliseconds. Check `peakDriftMs` for the largest observed difference. The meter runs asynchronously. Its `audioSeconds` counts samples during the worklet's own interval, `meterSpanSeconds`. These can include time spent waiting for replies at either end. A stalled browser can therefore report a healthy sample count while the player is running slow.

The loop benchmark records `maxPictureErrorMs` against the audio buffer's actual loop period. It identifies the lap when the TAB updates, so a copy that takes an entire loop still registers. Apply the foreground stall budget of 50 ms or 100 ms to this difference too. This measures the score time sent to the renderer at canvas completion. A high-speed camera and a physical audio capture are needed to measure what reaches the screen and speakers.

The clock check requires the context to advance within 2% of elapsed time and the sample count to agree within 2% of the worklet span. The existing minimum sample count of 98% of elapsed time still applies. Repeat older measurements that lack the clock readings or picture timing. The full-song timing check separately limits the maximum spread across score, audio and elapsed time to 100 ms. Listen on the device as well. A browser graph cannot verify the physical output.

The viewer test requires FFmpeg and Chromium. The wood test uses packaged WebGL 2. It checks reverse seeks and isolated brightness jumps over selected 8 × 8 surface patches in a fixed shot. The 12-level luma threshold is a diagnostic. Review the entire arm shadow, body edge, binding, glossy top, pickguard and neck in motion on WebGL and WebGPU. Vary the camera, sustained holds, display scale and adaptive quality transitions. A passing patch test does not rule out depth fighting or flashes elsewhere.

Run each device alone. Repeat on the hosted and extracted player, both models, WebGL and WebGPU where available. Alternate the order of builds in at least three 60-second runs on the same device. Log cold start, seek response and changes after heating. Test actual phones. PHONE=1 changes benchmark viewport and target only. Software rendering and flat mode cannot certify hardware. Exercise continuous camera movement, edits from a second window during playback and at least two hours of foreground playback. Include a real output capture or listener log. Verify continuity, attacks, missing samples, transport and audible interruptions, including across loop joins.

| Hardware | Target | p95 frame interval | Longest foreground or transport stall | Audible interruptions |
| --- | ---: | ---: | ---: | ---: |
| Capable | 60 fps | ≤17.5 ms | ≤50 ms | 0 |
| Constrained | 30 fps | ≤35 ms | ≤100 ms | 0 |

Allow 1% clock tolerance on measured average frame rate. Reject repeatable median or p95 frame-interval regressions above 5% against any comparison build. The test counts completed canvas copies, including the initial and final gaps. It also detects digital silence of 20 ms or more on the continuously ringing fixture and checks audio-clock progress. This cannot detect every audible interruption. Do not use the silence rule on written rests. RENDERER=audio is an isolated flat-mode diagnostic and cannot pass a rendering gate.

## Private decision record

```sh
node tools/realism-release.mjs --template > /path/to/private/new-review.json
npm run review:evidence -- /path/to/private/completed-review.json
```

The template records the four local lesson ZIP hashes. Use unique reviewer and performance identifiers. Fill report fields with references to the private evidence. Include the benchmark JSON rows in each device's runs arrays and the uninterrupted two-hour row in endurance. Use separate records for different model, backend and delivery combinations. The evaluator completes the holdout section. Store the approved record with the frozen build. The checker rejects missing records, reused holdouts, weak hand scores, mismatched archives, excessive stalls and regressions. It cannot authenticate a human judgement. Verify the source reports and run normal release checks before any publication.

### Independent import acceptance

Use a separate, private collection of unfamiliar TABs. The independent evaluator freezes the reference notes, positions, timing, techniques, expected warnings and acceptable interpretations before exposing a candidate to the set. Record the collection digest and the frozen candidate archive digest. Keep details inaccessible to developers until that collection is retired. When a failure becomes a regression test, use an authorized minimal reproduction and replace the exposed holdout.

On the evaluator's machine, run `node tools/import-audit.mjs /path/to/private/collection.json` against the frozen build. Supply a JSON array. Each case has `text` (one raw TAB), `estimated` (expected warning names) and `interpretations` (one or more acceptable lists of events). Each event has `at` and `duration` in milliseconds and a list of `notes` with `midi`, `string`, `fret` and any independent duration, technique, slide destination, bend or vibrato. Include explicitly timed cases. Only aggregate counts and digests belong in the evaluation record. A complete match must satisfy a single interpretation across all dimensions. Independently review actual playback, hand movements and warnings in the studio.

Run a separate collection for each supported score format. Replace `text` with `format` (`Guitar Pro`, `MusicXML` or `MIDI`) and `sourceBase64` (the original bytes in standard base64). For multipart cases include the zero-based `choice` ID from the part selector. The expected notes may also specify `finger` and `player`. The evaluator runs the packaged worker with a ten-second limit per file. Keep unsupported inputs in rejection tests and require all cases in the supported score collections to match. Report the messy TAB gate separately.

Record the total case count, successful parses and five separate case counts for pitch and position, rhythm, technique, physical performance and warnings. For each dimension, count a case only when the evaluator finds no error on that dimension. Include failures and unknowns in the report. Record whether explicit positions and instructions survived without unapproved changes, the largest absolute error against supplied timestamps, actual missed and duplicate attacks, and any prior supported fixture that regressed. Check independent voices and release times during and after each measure. A visual defect in a moving or resting hand blocks acceptance.

At least 95% of the messy TAB collection must parse. All opened cases must meet the independent evaluator's predeclared acceptable interpretations on each dimension. An estimated rhythm can pass when the input is genuinely ambiguous, the timing is among those interpretations, and the uncertainty is disclosed.

Run `npm run test:sync` separately and attach the ten-minute output to the record. Check the real device matrix on desktop, iPhone and Android. Select 60 or 30 fps per measured hardware class and cover both classes. Test at least two continuous hours on each physical device. The reviewer must verify timing, visual quality, the original source, score, variations, undo and saved interpretation after reopening. Record the complete reports privately.
