# Listening and release protocol

The production question is whether an unfamiliar, ordinary tab sounds like a skilled guitarist on its first play. Keep the input and the recording separate. Authoring, fingering, touch, the mixer and the live scheduler never receive the reference. A cue file can diagnose tone, release and playback fidelity. It does not test automatic interpretation.

## Run the bench

Use Node 24, Chromium, FFmpeg, Python 3, NumPy and SciPy. Work outside the site, downloads, repository and synced folders. Do not put client recordings or derived performances in tests. Each run needs a fresh output directory with an existing private parent.

```sh
export CHROME=/usr/bin/chromium
npm run test:audio-quality
npm run test:sound
node tools/render-windows.mjs
npm run review:audio -- --out "$PRIVATE/drill" --live --stems
npm run review:audio -- --out "$PRIVATE/take" \
  --score "$PRIVATE/score.json" --reference "$PRIVATE/guitar.wav" \
  --original "$ORIGINAL_SOURCE" --current "$CURRENT_SOURCE" --best "$BEST_SOURCE" \
  --commercial "$PRIVATE/automatic.wav" --programmed "$PRIVATE/programmed.wav" \
  --windows "$PRIVATE/verified.json" --stems --live
node tools/listen-test.mjs "$PRIVATE/take"
node tools/audio-ballots.mjs "$PRIVATE/take" "$PRIVATE/ballots/"*.json > "$PRIVATE/scores.json"
```

Use trusted, independent source checkouts with dependencies for the three historical builds. The first cycle may declare current as best when there is no accepted challenger. Record the archive hashes as well. Subsequent cycles must keep the best accepted build. The lab builds an in-memory test entry for the same score, contact probe, transport and Web Audio modules. Keep the packaged player checks in [the realism review](realism-review.md) to catch integration differences.

Use a music JSON object, a lesson containing music or cues, or a six-line text tab. Without a score the runner supplies a finger independence drill. Use `--instrument electric` to change the drill. Omit unavailable comparators and leave their evidence empty. Always add `--mixed` for a backing track, band or otherwise contaminated source. Use `--offset-ms 160` only after independently inspecting the lag. A positive offset means the recording starts the music later. The detector searches within one second. It never retimes individual notes.

| Take | Instrument | Interpretation |
| --- | --- | --- |
| A | Previous bank | Previous |
| B | Hybrid | Previous |
| C | Previous bank | Phrase model |
| D | Hybrid | Phrase model |
| Samples | Three acoustic velocities or previous processed electric recordings | Phrase model |
| Physical | Damped string modes with body or shared amp | Phrase model |
| Live | D through the real-time scheduler | Phrase model |

A–D share the corrected section clock and written durations. The frozen current build uses its original clock. Compare B against A and D against C for instrument effects. Compare C against A and D against B for interpretation effects. Listen separately to the physical, sampled and hybrid takes. Model choice remains provisional until the panel hears them. The electric pickup bank has one recorded dynamic per fret. The physical variant approximates an isolated plucked string. Neither supplies recorded hammer, pull or slide transitions.

## Read the evidence

- Use `Listen.html` locally. One switchable audio clock keeps the playhead fixed. Gains are constant per take, with K-weighted gated loudness matching to −20 LUFS or a lower common target for 3 dB of estimated true-peak headroom. Listening copies use 192 kbps MP3. Measurements use 48 kHz stereo floating-point WAV. Files contain private audio. Never host or commit them.
- `manifest.json` identifies the score, engine, index, audio and input hashes, individual attacks, playing fingers, contact energy, pitch paths and actual releases. The shared timeline reports the event, sounding strings and explicit mutes separately. `String1.wav` through `String6.wav` are isolated rerenders. The shared amp is nonlinear so summing stems will change the sound.
- `analysis.json` records ungained levels, the global lag and correlation, per-event and two-second summaries, the most different half-second windows, and per-string levels in 100 ms bins. Inspect onsets, attacks, pitch motion, damping, phrase trajectories and reverb tails at those times. A short-time spectrum can follow an overtone or bass instrument. The dominant-partial statistic uses clear peaks within 250 cents of each other. Report its coverage. Low coverage, missing or wrong notes require manual review and cannot be exonerated by a small median. A band mix cannot establish isolated string accuracy.
- For isolated guitar, independently annotate clear 100 ms windows in score time **before** comparing candidates. Supply an array such as `[{"kind":"sustain","hz":82.407,"startMs":400,"endMs":650},{"kind":"bend","hz":440,"atMs":1500}]`. Sustain compares the change in narrow-band level against the reference. Bend targets compare the stable partial with the written destination. Review the whole trajectory separately. Reject silence, ambiguous partials, differing arrangements, missing targets and unconfirmed windows. Log uncertainty and all exclusions. Never use a hand-selected subset to certify all bends.
- Live capture records consecutive audio quanta on a single message port. Inspect scheduling, the frame counter, unexpected digital silence and the 10 ms energy comparison against D. Clock corrections remain in the report. A capture anomaly needs an independent repeat and inspection. This probe sees browser output before the physical device. Keep independent wall-time, rendered frame, speaker and two-hour checks.
- For these matched browser renders require no late starts, at most 0.1 ms of scheduling error and at least one active half-second block. Each active block must correlate at least 0.99 with the offline output at a lag of at most 48 samples (1 ms). These limits compare two executions of the same engine. They do not apply to human timing.
- Reject a sustain measurement if the target component falls below 4% of the strongest spectral amplitude in either window. A different note ringing can otherwise mask a dropout. Check the reference against the declared stable bend destination within 50 cents before scoring candidate intonation. A failed check requires manual review.
- Negative controls include bass cuts, copied attacks, flattened dynamics and vibrato, straight bends, lag, extra reverb, a missing block and loss of shared amplifier interaction. Known controls and unchanged inputs must separate. They validate measurement sensitivity. They cannot establish musical quality.

## Freeze the evaluation before revealing a take

The evaluator hashes this protocol, the candidate, score and reference. Register the primary defect, units, baseline window list, tolerances and listening order before playing candidates. Use at least ten independent experienced guitarists or recording professionals per work. Record their experience, listening environment and pseudonymous IDs. Keep one exact arrangement and reference unseen until the candidate is frozen. Use four distinct performers and works covering acoustic fingerstyle, acoustic rhythm, electric lead and electric rhythm or hybrid. Retire every revealed holdout. Add fresh unfamiliar material after a failed iteration.

The comparator musician must have an authorized, verified expert performance of the same arrangement. Obtain legitimate renders of a high-end commercial instrument for both automatic import and expert programming. Record the product, preset, effects, programming time and operator. Match tuning, tempo, pickup, genre, room and mix conditions. A commercial render with a manually improved arrangement belongs in a separate comparison.

Open the private page with `#blind` before a listener sees any labels. Each session randomizes the order and includes a hidden D repeat. Listen to one exposed attack, a chord, a phrase and the complete performance. Collect the six audio scores and a paired preference against current. Ties count toward the denominator. Save each ballot before watching hands. Keep listeners separate. The evaluator verifies all ballots, including inconsistent repeats, and documents any invalid session. Do not silently discard negative votes. A repeat more than one point apart on any criterion blocks the record until independently investigated.

| Criterion | What to judge |
| --- | --- |
| Tone | Attack body, sustain, resonance, interaction, absence of harsh or synthetic artifacts |
| Touch | Contrast of pick, pad, thumb, muting, pressure and reattack |
| Phrasing | Pulse, intentional space, direction and resolution across measures |
| Technical fluency | Speed, evenness, clarity, legato, secure intonation and releases |
| Expression | Dynamic range, vibrato development, bend shape and articulation |
| Judgment | Balance of melody, bass and accompaniment, restraint and style |
| Audiovisual | After audio scores are locked, verify that each attack, change of pitch and silence has a plausible visible cause |

Use 1 for unusable, 3 for conspicuously mechanical, 5 for competent, 7 for convincing, 9 for professional work and 10 for exceptional playing. Allow half-points. Compare pictures only after the audio pass. For audio-only commercial sources, review the visual explanation against the matched arrangement and explicitly document any limitations. Leave incomparable ratings blank. Keep signed review reports and source ballots separate from code.

Use the generated audio fields in each cover of the private `review:evidence` template. Complete identity, listening setup, human verification, confidence, audiovisual ratings and device logs independently. Check archival hashes and exact sources against the reports. The validator checks completeness and consistency. It cannot authenticate listeners or decide whether a performance is beautiful.

Release requires every category to pass. Require zero missed, wrong or extra attacks, clipping and dropouts. Require median absolute sustain error at most 3 dB, median stable bend error at most 15 cents and at least 50% reduction in the preregistered discrepancy. Require at least 80% preference over current and a median of 9 or higher on each criterion. The lower endpoint of a paired two-sided 95% t interval for candidate minus each comparator must be at least −0.5 points per criterion. The validator conservatively uses 2.263 for at least ten pairs. Also require nonnegative median paired differences against best and no unresolved material regression. Keep the existing visual, full-playback, physical phone and endurance requirements. Unavailable or inconclusive evidence keeps the release on hold.
