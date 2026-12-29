# Guitar hand motion and reference study

**First fix the grip as a unit.** A blade can reach the right string on time with its broad face turned the wrong way. Judge the palm, index, thumb, exposed tip and free fingers together from several views before refining skin.

## What failed in the first review

I sampled the rejected local 3.4.2 build on both models using the [C → Am → C score](../examples/hand-review/study.js), the [contact fixture](../tools/contact-check.mjs) and [runtime pose solver](../src/hands.ts). These are measurements of that earlier build. To repeat, sample `Hands.update` at 1044, 1150, 1510 and 1690 ms. Transform the blade's local +Z normal and −Y pointing direction with its quaternion. Measure joint bends as angles between consecutive directed bone segments.

| Observation | Consequence |
| --- | --- |
| The face normal was (−0.309, −0.066, +0.949) at all four times. At 1044 ms the tip pointed (0, −0.998, −0.070). | The tip reached inward, but its broad face pointed almost along the strings. The hand pinched along the wrong axis. A 180° flip leaves this problem intact. |
| At the G attack the distal index axis was 47° from the tip direction and the distal thumb axis was 62° from it. | The index and thumb gave little sense of the thumb resting across the blade. |
| The right middle, ring and little finger bends at their middle and distal joints were 79°/80°, 16°/108° and 20°/31°. The distance between the ring and little finger endpoints stayed 19.105 mm across all four samples. | The ring curled mostly at its last joint while the little finger looked detached. Each finger needs its own relaxed curl and a shared response to wrist motion. |

## Pose and motion decisions

1. **Build a neutral flatpick grip.** Place the broad face under the thumb pad, supported by the outer side of the curled index. Align the point approximately with the distal index, across the thumb, and leave only a short tip exposed. [Taylor’s baseline](https://blog.taylorguitars.com/how-to-hold-a-guitar-pick) suggests a little under half an inch beyond the index. [Fender’s guide](https://www.fender.com/articles/techniques/get-a-grip-how-to-hold-a-pick) varies exposure by task. In [SDK coordinates](README.md), start with the tip toward −Y, width near Z, thumb toward the neck and face normal near ±X. These axes are a proposed starting pose for the pictured grip. Preserve other playing styles.
2. **Attach the grip to the moving wrist.** Solve the two skin contacts against opposite finite faces of the pick, letting the thumb overlap the heel. Keep the grip stable through stroke reversal. Vary attack edge, blade tilt and path separately. [Grady’s pick attack analysis](https://troygrady.com/2023/03/14/four-steps-to-smooth-pick-attack/) shows how wrist form and edge choice affect string displacement. Compare attack from both directions.
3. **Pose idle fingers in joint space.** Start with a relaxed cascade. Constrain the bend plane of each digit, check the skin for collisions, and allow the little finger to follow larger ring movements softly. Reduce coupling near deliberate contacts and let explicit controls win. A [13-person movement study](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0168636) found both independent small movements and variable coupling between digits. [Handrix](https://www.dgp.toronto.edu/~gelkoura/noback/scapaper03.pdf) applies a captured hand-pose prior to guitar animation.
4. **Animate one sweep per strum.** Let a single wrist arc cross the scheduled strings. Fit the pick's edge to each contact, displace the wire, then slide off it and let it rebound. Use a different path for a single picked note. [Finger–string measurements](https://www.frontiersin.org/journals/computer-science/articles/10.3389/fcomp.2019.00008/full) distinguish contact, pressure and release. That study concerns finger plucks, so derive flatpick timing from flatpick recordings. [Xu and Wang](https://arxiv.org/html/2409.16629v1) score wrong-string hits, grip and motion stability separately, but their virtual string crossing test does not establish visible skin or edge contact.
5. **Keep pressure visible in the mesh.** Compare volume around each flexed joint, pad flattening, moving contact shadows and subtle local nail-bed changes. [Implicit Skinning](https://webhome.cs.uvic.ca/~blob/publications/implicit_skinning.pdf) addresses skin self-contact during bending. [Andrews, Jarvis and Kry](https://www.cs.mcgill.ca/~sandre17/fingertip/) model pressure-related changes around the nail. Calibrate this after the silhouette works in a neutral clay material.

## Visual references by shot

The links below are for study at the source. The first-party Fender and Jensenius articles were available through the search index, though direct browser access may vary. Frame rates are reported by the creators where available. Playback speed, camera speed and motion-capture sampling rate are separate quantities. The list distinguishes first-party demonstrations, filmed experiments and synthetic comparisons. It does not establish that the listed footage is licensed for inclusion in the SDK.

| Review question | Direct references |
| --- | --- |
| Can we see the thumb overlap and the wrist together? | [Audience view](https://troygrady.com/wp-content/uploads/2019/08/audience-perspective-angle-1024x576.jpg) and [view along strings](https://troygrady.com/wp-content/uploads/2020/07/down-the-strings-angle-tighter-1024x576.jpg) from [Grady’s filming guide](https://troygrady.com/help/technique-critique/filming-your-playing/). The guide recommends a bright, locked shot at 120 fps. |
| Does blade orientation agree with the wrist? | [Wrist view](https://troygrady.com/wp-content/uploads/2023/02/wrist-motion-reverse-dart-dsx-1024x576.jpeg), [inclined blade](https://troygrady.com/wp-content/uploads/2020/07/frank-gambale-uwps-overlays-1024x576.jpg) and [unbalanced string attack](https://troygrady.com/wp-content/uploads/2023/03/garage-spikes-480-12fps.gif). |
| How does a pick clear a neighboring string? | [Andy Wood](https://troygrady.com/wp-content/uploads/2020/07/andy-dsx-loop-sixes.gif) and [David Grier](https://troygrady.com/wp-content/uploads/2020/07/david-grier-dsx-20deg-loop.gif) illustrate [downstroke escape](https://troygrady.com/reference/escape-motion-reference/dsx-motion/). Compare [upstroke escape](https://troygrady.com/reference/escape-motion-reference/usx-motion/). Some longer videos on these pages require membership. |
| Is the entire hand bouncing between strings? | [Molly Tuttle](https://troygrady.com/wp-content/uploads/2020/08/molly-tuttle-dbx-pickstroke.gif) and [Steve Morse](https://troygrady.com/wp-content/uploads/2020/08/steve-morse-dbx-pickstroke-tumeni.gif) show [curved double-escape picking](https://troygrady.com/reference/escape-motion-reference/dbx-motion/). These are individual-note techniques. Keep broad chord strums separate. |
| How do speed and attack interact? | Grady’s chapter markers for [downstroke escape at 07:44](https://www.youtube.com/watch?v=craA3CLqvkM&t=464s), [double escape at 15:56](https://www.youtube.com/watch?v=craA3CLqvkM&t=956s) and [slowing fast motion at 20:41](https://www.youtube.com/watch?v=craA3CLqvkM&t=1241s). Additional creator-indexed leads include [Tony Martinez’s slow picking](https://www.youtube.com/watch?v=wk0FAjh2-Mk) and [240 fps tremolo](https://www.youtube.com/watch?v=VjHVsgpX2oc). YouTube rates and chapter labels come from the uploads, with no frame-by-frame verification here. |
| When does the wire separate and rebound? | [Jensenius’s open-string strum and motiongram](https://www.arj.no/2012/08/13/hi-speed-guitar-recording/) describes a Phantom setup capable of 7,500 fps at that resolution. In the [companion video](https://www.youtube.com/watch?v=vCm7o_r7hbY), the bass strings appear at the bottom. Compare [600 and 1,200 fps guitar footage](https://www.youtube.com/watch?v=6sgI7S_G-XI), [Dan Russell’s fixed string at 1,000 and 4,000 fps](https://www.youtube.com/watch?v=2QR-jA_rh-I) and [Jost Fischer’s 10,000 fps string study](https://www.youtube.com/watch?v=LNNQvG0jWtw). Use these clips to study wire motion. |
| Does a pose prior improve idle digits? | [Handrix animation gallery](https://www.dgp.toronto.edu/~gelkoura/handrix/videos.html), with paired legacy AVI examples of [ring IK](https://www.dgp.toronto.edu/~gelkoura/videos/ring-wiggle.avi) and [coupled ring](https://www.dgp.toronto.edu/~gelkoura/videos/ring-wiggle-hik.avi), [chord IK](https://www.dgp.toronto.edu/~gelkoura/videos/ct_real.avi) and [coupled chords](https://www.dgp.toronto.edu/~gelkoura/videos/ct-hik_real.avi), [scale IK](https://www.dgp.toronto.edu/~gelkoura/videos/cmaj_real.avi) and [coupled scale](https://www.dgp.toronto.edu/~gelkoura/videos/cmaj-hik_real.avi), plus [barres](https://www.dgp.toronto.edu/~gelkoura/videos/bc_real.avi). These are synthetic comparisons. |

## Strumming evidence for 3.14.0

The two checks below use measurements in the guitar's own frame and event intervals. The SDK contains no reference recordings, marker paths, sensor streams or fitted poses. Keep those files outside the checkout and respect each collection's terms. To reproduce the summaries with NumPy, point the script at a local marker file and the folder containing the ten sensor CSVs and matching label files.

```sh
python3 authoring/tools/strum_reference.py /path/to/Strum.csv /path/to/KLANGIO-GST-MM-T/dataset
```

| Reference | Measured | What it can test |
| --- | --- | --- |
| [Xu and Wang, Strum.csv](https://github.com/xupei0610/guitar/tree/e97867fcec0d4d12f1a44e845632f5dc89a96e38/dataset), 120 Hz, one electric player, CC BY-NC-ND 4.0 | Frames 720–1799 give a wrist to hand travel ratio of 0.413, a slant of 27.4° and 40 substantial reversals at a median interval of 217 ms. The earlier and later windows give 0.466 and 0.442, at 24.6° and 27.5°. | Check direction and relative motion. Skin markers approximate joints. A reversal need not be a played stroke. There are no shoulder or elbow tracks. Windows of the same take share a player. |
| [Klangio, acoustic](https://github.com/Klangio/KLANGIO-GST-MM-T/tree/b64b4c1ae136e6855c479a41a90d0a9e8459fd7b/dataset) | 590 annotated strokes. Within recordings, the 5th, 50th and 95th percentiles of the intervals are 247, 418 and 976 ms. No interval is shorter than 180 ms. Median sensor interval is 53.35 ms. | Check timing coverage. The sensor rate cannot resolve contact, 4 ms acceleration or the quickest lesson strokes. Ten files do not establish ten distinct guitarists. |
| Earlier front-view film in this project | Two to three strokes per second, 15–35° slant. The earlier report used 0.5–0.66 for wrist travel relative to knuckles. | Keep the slow checks. The ratios use a different projection from the marker calculation. The earlier elbow check divides by knuckle travel. It now reports elbow over wrist separately. At 60 BPM on electric, that ratio is 0.29, outside the 0.1–0.2 film estimate. |

For the marker check the vector from Marker3 to Marker1 gives the longitudinal axis. The orthogonal component toward Marker2 gives the transverse axis. Take the mean of the four right wrist markers and the midpoint of R-B3 and R-C3 for the hand. Compare their transverse standard deviations. Fit the hand's longitudinal position against its transverse position for the angle. Require at least 5 mm of travel on either side of a reversal within eight frames. No player-specific parameters enter the solver.

The Oslo pilot was unavailable for a fresh measurement. The other studies listed above provide context only. A player-independent validation still needs identified, permissioned takes with the picking shoulder, elbow, wrist, knuckles, guitar and chest visible together. Include both guitars, light and accented playing, repeated downstrokes, mixed strokes, stops and tempo changes. Keep players used to tune the motion out of the final comparison. Report coverage by player, instrument and speed before pooling. A threshold on the SDK's own acceleration is a regression limit. It cannot establish human realism at 220 BPM.

## Measurements and access limits

| Source | Useful evidence and limit |
| --- | --- |
| [Jensenius and Godøy, Oslo pilot](https://zenodo.org/records/21360544) | [25 fps video](https://zenodo.org/records/21360544/files/pilotsteinhelgesolstad0011_video3.avi.mp4?download=1), [setup photo](https://zenodo.org/records/21360544/files/jazzzgit.png?download=1) and [100 Hz marker export](https://zenodo.org/records/21360544/files/pilotsteinhelgesolstad0011.tsv?download=1). The nine optical cameras produce sparse marker data. One video is listed. The TSV begins at 3.89 s. [Record metadata](https://zenodo.org/api/records/21360544) says CC BY 4.0 while the [README](https://zenodo.org/records/21360544/files/README.md?download=1) still marks the license provisional. Keep this as research evidence. |
| [MMIP portal](https://mmip.cs.ucy.ac.cy/) and [paper §§5.1–5.3](https://www.theodoroskyriakou.com/projects/mmip/paper.pdf) | Multiple synchronized 4K views at 60 fps and 60 fps FBX, including guitar. The authors report CC BY-NC-SA 4.0 for repository contents. Use the [capture overview](https://www.theodoroskyriakou.com/projects/mmip/index.html) for camera planning. |
| [Xu and Wang, motion collection](https://github.com/xupei0610/guitar/tree/main/dataset) | [Dataset notes](https://raw.githubusercontent.com/xupei0610/guitar/main/dataset/README.md) describe roughly one hour of 120 fps 3D marker CSVs, including strumming and alternate techniques. Missing markers are flagged. Data use CC BY-NC-ND 4.0 separately from the repository's MIT code. |
| [Canales and Jörg, fretting synthesis](https://fis.uni-bamberg.de/server/api/core/bitstreams/3c16d751-4834-4437-9707-888cff552591/content#page=4) | Fifteen cameras at 120 fps and 19 markers per hand. Use guitar-relative wrist coordinates and constrained bend planes when retargeting. The study evaluates scales. Their [2026 two-hand preprint](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=6882001) is a follow-up lead. Only the preprint abstract was indexed here. A public raw capture release was not verified. |
| [Pérez-Carrillo, optical capture](https://www.frontiersin.org/journals/computer-science/articles/10.3389/fcomp.2019.00008/full) and [guitar strumming sensor study](https://pmc.ncbi.nlm.nih.gov/articles/PMC7583031/) | The former uses 12 cameras at 240 Hz for finger interactions. The latter tracks strumming at 100 Hz with 25 fps video. Both are useful measurement protocols. |
| [Klangio acoustic strums](https://github.com/Klangio/KLANGIO-GST-MM-T/tree/main/dataset) and [paper](https://archives.ismir.net/ismir2022/latebreaking/000032.pdf) | Ten examples include C and Am, labeled stroke directions and hand-back inertial signals at 20 Hz. Use only to study phrasing and reversals. The [repository](https://github.com/Klangio/KLANGIO-GST-MM-T) lists Apache-2.0. No per-finger contact tracks. |

**Observed hand variation.** Across all 1,199 rows of the [Oslo TSV](https://zenodo.org/records/21360544/files/pilotsteinhelgesolstad0011.tsv?download=1), the Euclidean distance between right pinky and ring markers (`Rpnk`, `Rrng`) had 5th, 50th and 95th percentiles of 30.345, 36.568 and 46.525 in source units. The upper-to-lower ratio is 1.53. This demonstrates variation in one jazz take. Marker locations differ from rig endpoints, so these numbers cannot set a universal spacing or validate a flatpick grip.

## Next review

Capture one consented C → Am → C take per guitar with a shared sync cue, an audience camera including the wrist, an along-string macro view, an opposing pick-edge view and a fretting-side view. Aim for native 120 fps or more on both contact views. At 120 fps, frames are 8.33 ms apart. Resolving a shorter contact needs a faster close-up or an explicit uncertainty interval.

Inspect the same frame from all views at first touch, maximum deflection, release, rebound and reversal. Mark hidden contacts as unknown. Test bilateral pick contact against its finite surface, interference from idle fingers, unintended string strikes and fretting pressure before attack. Replay at real time and ¼ speed. Use a second unseen phrase for review. Keep the geometry, independent guitarist feedback and character artist feedback as separate checks. None of the references above supplies that exact synchronized take.


## Second prototype

The prototype uses both hands as targets of the same player. In the default pose the shoulder spacing is 418 mm, the upper arm measures 308 mm and the forearm measures 254 mm. These are editable design defaults. A fixed shoulder and wrist constrain the elbow to a circle. Each arm chooses the point nearest its preferred direction. If contact requires more reach than the arm has, the hand retains its target and reports the discrepancy. The guide has a static torso and no lower body or clothing simulation.

The [pen tracking example](https://x.com/eryidebiji/status/2134221634269847689) suggests comparing projected landmarks with a constrained 3D reconstruction. During clear frames, track the silhouette of the tool and the finger pads. When an endpoint disappears, preserve tool dimensions and use the opposite-side contact and nearby frames to constrain plausible poses. Keep the inferred endpoint distinct from observed pixels. A single view can admit multiple depths. This prototype uses a rigid pick and checks its two faces directly. It does not reconstruct an individual performer or copy a captured motion onto the model.

At the 1.044 s electric G-string attack the updated face normal is approximately (+0.979, −0.082, +0.184). The ring finger on the picking side turns 97° then 55°, and the little finger turns 90° then 52°. The fretting little finger turns 68° then 66°. These are segment angles, computed on this chord only. The [contact test](../tools/contact-check.mjs) also checks finger pads, elbow continuity and repeatable seeking through the phrase. It does not independently validate skin anatomy, playing style or every collision.

[Open the study](../examples/hand-review/README.md) and compare the player, fret edge, pick edge and grip. The Blender studies in the [authoring guide](README.md) let an artist inspect the same hand and body geometry independently.

## Third prototype

### Which joints move

I compared the audience and string-level views of [Brendon Small’s arm](https://troygrady.com/wp-content/uploads/2020/07/brendon-small-elbow-loop.gif) and [his pick](https://troygrady.com/wp-content/uploads/2020/07/brendon-small-dsx-motion-loop.gif) with [Andy Wood’s wrist](https://troygrady.com/wp-content/uploads/2020/07/andy-wood-wrist-motion-loop.gif) and [his blade](https://troygrady.com/wp-content/uploads/2020/07/andy-dsx-loop-pick.gif). The wide views reveal whether the hand changes direction relative to the forearm. The low views show when the point clears the wire. Comparing [Molly Tuttle](https://troygrady.com/wp-content/uploads/2020/08/molly-tuttle-dbx-pickstroke.gif) with [Morse and Grier](https://troygrady.com/wp-content/uploads/2020/07/steve-morse-david-grier-dsx-loop.gif) shows how much the grip and escape path can differ. See also the guides to [wrist motion](https://troygrady.com/reference/motion-mechanics-reference/identifying-wrist-motion/), [elbow motion](https://troygrady.com/reference/motion-mechanics-reference/identifying-elbow-motion/) and [double escape](https://troygrady.com/reference/escape-motion-reference/dbx-motion/).

I used these studies to judge the division of motion between joints and clearance when reversing. The example plays a chord sweep. It does not copy any player's single-note technique. The virtual hand now follows the planned release points across the stroke. Previously the vibration of a struck string could shake the pick and the whole wrist. The example includes a lead-in to the downstroke at the repeat boundary. The picking elbow follows the sweep, and the two hands share the same moving shoulder line when the host enables `rig.body.follow`.

### Measurements from the Player camera

The [seated acoustic clip](https://www.pexels.com/video/a-man-playing-an-acoustic-guitar-4553934/) is a separate 29.97 fps source. I measured the elbow-to-wrist line from horizontal in the image, keeping frames with both landmarks above 0.7 visibility. That left 80 picking and 89 fretting observations. The virtual measurements use the same projected line over 180 frames at 60 fps in the 2∶1 Player view. The table gives the 10th, 50th and 90th percentiles in degrees. Negative angles rise toward the wrist.

| Forearm | Camera estimate | Previous acoustic | Revised acoustic | Revised electric |
| --- | --- | --- | --- | --- |
| Picking | 23 / 34 / 46 | 33.9 / 34.5 / 34.9 | 28.7 / 34.2 / 40.1 | 31.6 / 36.9 / 42.4 |
| Fretting | −29 / −23 / −19 | −15 / −15 / −14.1 | −24.6 / −24.2 / −23.3 | −24.5 / −24.2 / −23.3 |

The new medians are close to the seated example. Both virtual arms still cover a narrower range, especially the fretting arm. The player, camera, instrument and phrase differ. These values are a check on this example’s silhouette and cannot prescribe a universal posture.

At 1.044 s in the acoustic example the angle between elbow-to-wrist and wrist-to-palm vectors decreased from 59° to 28°. This is a 3D rig measurement. It uses the palm origin as a proxy for hand direction. The unused little finger now follows the ring finger through the change. The thumb pad meets the profiled back of the neck. The skin keeps more volume over a bent knuckle, and the wrist and extensor ridges use the same bind-space coordinates throughout the phrase.

### How to challenge the result

Run `npm run test:contact` on the [fixture](../tools/hand-fixture.mjs). The [test](../tools/contact-check.mjs) samples 484 deformed poses and 3,002 time positions across the two instruments. It also measures the nearest beveled pick triangle at each of 54 scheduled releases. The allowable overlap of 0–0.12 mm is a visual contact tolerance. The test samples the wire cross section at release, so it cannot rule out every incidental strike on the path. Inspect the denser grip from the other side and look for a gap or a sharp crease where the thumb meets the hand.

This is a visual review build. The exact phrase has no synchronized high-speed camera take. The wrist and knuckle comparisons are observational. Independent guitarist and character-artist reviews are still open. The Blender files contain editable poses and rigs. The time-dependent performance runs in the SDK.

## Fourth prototype

The [silent host](../examples/hand-review/README.md) now builds five different phrases through the same programmable instrument. The two Blender player files contain the inspection pose with the 41-bone armature. The browser solves the changing poses against the actual strings. The generated studies use a generic mannequin and the player's default proportions.

### Comparison footage

The five featured performances were provided locally. Keep the original footage, silent excerpts, landmark tracks and comparison videos outside the SDK. These are independent performances with different instruments, lighting, timing and framing. Camera placements approximate the shot categories. No skeleton is fitted to an individual performer.

| Camera reference | Generated exercise | What the comparison exposed |
| --- | --- | --- |
| [Claudio Pietronik](https://www.youtube.com/watch?v=aEiF3V47bXw) | Alternate-picked A minor pentatonic | A clenched set of last three fingers hid the knuckle spacing. A softer taper lets each fingertip trail the preceding one. |
| [Seiji Igusa](https://www.youtube.com/watch?v=Ciet-e4yvio) | Am arpeggio | The thumb needs space for the return to the bass strings. The right wrist now follows part of the change between strings 5 and 4. |
| [Ichika Nito](https://www.youtube.com/watch?v=5Yzl8rfnkDk) | Two-hand tapping | A tapping attack needs a held lower note, an independent right index and a lifted return path. |
| [Mateus Asato](https://www.youtube.com/watch?v=-E36zNu5DHA) | C → Am → C | The ring transition can pass a contact test while the resting digits still look rigid. Check the reverse change and the knuckle line from the front. |
| [Tim Henson](https://www.youtube.com/watch?v=DSBBEDAGOTc) | Fast E natural minor | A sudden shift of the fretting little finger was most apparent at speed. The single-note solver now blends the wrist and uses a consistent resting target through release. |

The additional close-ups from Mete Turan, Troy Grady and Martin Bickerton show the knuckles, the pick at string height, the thumb pad and the release in fingerstyle. The edge view exposed an overly high palm. More aggressive variations lowered the thumb too far or reduced the resting finger clearance. Tests reject those poses. The retained pose brings the thumb and index nearer the tip, rolls the pick, and sets different middle-joint flexion for the middle, ring and little fingers. Their nominal angles are 81°, 65° and 43° before the follower motion. Developers can still set a particular digit's pose.

The material uses noise sampled in the hand's undeformed coordinates, fine relief on the moving surface, a curved nail plate with a cuticle and free edge, and shading for pressure and the spaces between fingers. The web of the thumb and highly bent knuckles still show the limitations of the base mesh at extreme enlargement.

### Repeatable checks

Run the commands in the [host guide](../examples/hand-review/README.md). In addition to the original strum sweep, the contact test samples both hands every 5 ms for each of the five prompts on both instruments. That gives 6,010 pose samples including loop boundaries. It checks 112 plucked or tapped attacks against the deformed surface, including pick-face contact on picked runs. Pitch checks cover 48 root and scale combinations. The 390-pixel check uses desktop Chrome.

A second check projects the index and little-finger joints in the lead view. In the three seconds beginning near 15 s, the median distance between those fingers at the first interphalangeal joints, divided by their spacing at the knuckles, was 0.985 in a cropped reference estimate. The first candidate gave 0.886. The retained grip gave 0.940. This ratio depends on camera angle, occlusion and the tracker. The other takes have different grips and sometimes different techniques. The measurement helps locate a cramped pose and cannot certify realism.

The same-score comparison uses the previous SDK render, center-cropped to fit the new aspect ratio. The footage comparisons play different phrases. Neither is a synchronized high-speed capture of the generated score. Independent guitarist and character-artist review is still open.
