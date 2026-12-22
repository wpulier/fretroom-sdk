# Fretroom Guitar 3.6.0 performance report

Fretroom 3.6.0 starts the homepage with the acoustic Study model, both hands and Bend selected. Sound is enabled and waits for Play. Slide, Fingerstyle, instrument switching, orbit and zoom remain available. Existing SDK callers keep eager loading unless they opt in with `loading: 'auto'`.

## Hand and contact revision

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
npm run test:live
npm run test:starter
node tools/benchmark-contacts.mjs
AUTO=1 STUDIO=1 node tools/benchmark.mjs dist
AUTO=1 TEST=moving node tools/benchmark.mjs dist
GL=1 TEST=moving node tools/benchmark.mjs dist
TEST=network node tools/benchmark.mjs dist
```

The contact benchmark defaults to a public triad exercise. It asserts that the first, repeated, uncached and full-mesh paths return the same decisions and voice schedules. Supply a JSON array of cues to measure another passage. Time the first run in a new process. For the homepage tests serve `dist` on the preview port with `npm run preview`, then run `npm run test:browser`. For the studies, run `tools/performance-lab.sh test-results/performance` and serve that directory on port 52746. Run `npm run test:practice`, `npm run test:touch` and `npm run test:gpu` against that server using `LAB_URL`. GPU comparison needs WebGPU.

## Integration and rollback

Load the [SDK guide](SDK.md) for the authoring and playback contract. Use `gpuHands: false` for CPU hand rendering, `adaptive: false` for fixed resolution or `reusePose: false` for forced updates. Use `loading: 'eager'` if old synchronous code expects both guitars on first mount. Three.js hosts own the renderer and call `instrument.afterRender(renderer)` after drawing when they opt into GPU hands.

For a release rollback restore the old package and matching static asset directory together, including the old homepage and lesson calls. Avoid mixing versions of the player, generated declarations or assets. Retain the old lesson source and version 2 lesson progress separately from a new arrangement.
