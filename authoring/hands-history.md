# The hands: what went wrong, what worked, and the way from 7.5 to 9

Read this before you change how the hands look or move. It covers the rebuild for 3.7.0, December 22 to 24, 2026. [HANDS.md](HANDS.md) explains how to edit a hand and the [runtime map](../src/hands/README.md) shows where the code is.

**Where it stands:** 3.7.0 shipped with hands accepted at about 7.5 out of 10. 3.7.1 repairs the [bare picking thumb](#done-in-371). 3.7.2 works on the [thumb, the forearm, the skin and the chord changes](#done-in-372). The goal is still 9.

The reviewers in this document were AI agents who saw only pictures. No guitarist or animator has scored the hands yet. The helpers were AI agents too.

## What went wrong

Release 3.6.0 passed its contact tests, and its hands still looked wrong. We then repeated the same mistake in new forms for more than a day.

1. **The tests measured contact, not hands.** They asked whether a fingertip touched its string. They never asked whether a person could hold that pose. In 3.6.0 the base of the picking thumb floated 22 to 37 mm outside its socket during Travis picking, and every contact test was green.
2. **We tuned joints on a hand with the wrong shape.** The index was 23.6 mm wide at the middle joint, against 20.3 mm for the middle finger, and the finger bones were about 10% too short for the palm. No joint angle can fix that. The project owner saw it in a render. We had not, because we were looking at test results.
3. **We relaxed limits to get a pass.** High barres "worked" because the solver allowed a wrist bent 88° and knuckles bent 47° backwards.
4. **We judged our own pictures.** A render we called good showed the hand passing through the guitar body. The new check for that then failed 304 grips of our own, and 649 of 1,881 in 3.6.0.
5. **We looked at still poses and left playing for later.** A review of moving hands then gave hybrid picking 3 out of 10. The picking hand moved as one rigid block and no free finger visibly plucked. The project owner saw that the thumb did not even touch the low E string.

On the morning of December 23, seven rounds of review in a row ended between 5 and 6.3 overall.

## What got it moving

No single fix did it. These are in the order we made them.

1. **We replaced the hand.** We started again from the CC0 male hand in Blender's Human Base Meshes 1.4.1, with joints placed from its skeleton. The way its flesh bends comes from simulated poses. One hand now serves both sides.
2. **We wrote rules, not fixes.** When one grip looked wrong, we measured the same thing on every grip, found the missing rule about real hands and put it in both the solver and a test. `test:posture` tries more than 1,700 grips. Some rules repaired hundreds of them at once.
3. **We gave the pictures to fresh eyes.** Each reviewer saw images only, without code, test results or explanations.
4. **We took the motion from film of real players.** Pick strokes come from the wrist. Free fingers hang half open. A plucking finger goes behind the string, pulls it aside and lets go. `test:playing` follows both hands through whole pieces.
5. **We made each round short.** Helpers worked at the same time, each on one area in its own checkout: fretting, picking, looks, and docs with tests. The full set of 408 checks adds up to 637 minutes. On GitHub's machines it took under 14.

The scores moved after step 4, with the first helpers at work and before we used GitHub's machines. Both reviews are from December 23:

| Picking hand | Midday | Evening |
| --- | --- | --- |
| Pick, moving | 5 | 7.5 |
| Hybrid, moving | 3 | 7 |
| Bare fingers, moving | 6.5 | 8 |
| Still pictures | 5 | 6.5 |

## What 7.5 means

7.5 is a decision, not a measured average. By the afternoon of December 24, still pictures had gained at most half a point in about 20 hours. The project owner chose to finish a version that people can use for songs, lessons and demos, and to keep 9 as the next target.

These are the last reviews with photos of real hands to compare against:

| December 24 | Score | Strongest | Weakest |
| --- | --- | --- | --- |
| Picking hand, moving | 7.5 to 8 | contact 8 | hybrid and bare fingers 7.5 |
| Fretting hand, moving | 7.5 | | held chords look frozen, long shifts look stiff |
| Fretting hand, still | 7 | finger placement 8.5 | skin, nails and light 5.5 |
| Picking hand, still | 6.5 | pick grip 7.5 | hybrid and bare fingers 6 |

The strongest and weakest parts of the fretting stills come from a review earlier that day.

One more look at the final build scored lower, between 6 and 7. Its reviewers had no photos to compare with, because the computer had cleared them from a temporary folder. Don't compare those numbers with the table. Do take their faults seriously.

So the real distance to 9 starts at the lowest row, 6.5. Close up, the hands still look like a rendered model.

## What 9 means

The next version is done when all of this is true:

- Fresh reviewers, with images only and real photos to compare with, give **each** of the four rows above at least 9. Never average a weak row away.
- A guitarist and an animator, separately, also give at least 9.
- No limit on contact, posture or motion has been loosened to get there.
- It plays at least as fast as 3.7.0. [PERFORMANCE.md](../PERFORMANCE.md) has the numbers.

## What stands between 7.5 and 9

Finger placement and string contact already score 8 or more. The two things holding the hands back are how the skin looks and how alive a waiting hand feels. We suggest this order.

| Work | What reviewers see | Where to look |
| --- | --- | --- |
| 1. Skin, nails and light | Waxy skin, stuck-on nails, fingertips that barely flatten, weak shadow under a pressed tip, creases like a folded tube | [skin.ts](../src/hands/skin.ts), [skin-light.ts](../src/hands/skin-light.ts), [shade.ts](../src/hands/shade.ts) and the Blender master |
| 2. Bare-finger picking stills | Index reads as a short stub from the front, thumb as a bulb from above | [free-hand.ts](../src/hands/free-hand.ts) |
| 3. Chord changes | The hand covers most of a 10 to 20 mm move in about 115 ms. In film it takes about 375 ms. Long shifts stop dead | [palm-plan.ts](../src/palm-plan.ts) |
| 4. Held chords | The hand looks frozen while notes ring | [fretting-hand.ts](../src/hands/fretting-hand.ts) |
| 5. Thumb in wide bends | It hooks over the edge of the neck and leans toward the bridge | [fretting-hand.ts](../src/hands/fretting-hand.ts) |
| 6. Index crossing the edge of the neck | One arpeggio brings it 3.9 mm from the wood for 45 ms. The limit is 5 mm | [the failing check](../PERFORMANCE.md#checks-that-fail-in-370) |
| 7. Index and middle alternating on string 6 | The index jumps 7 to 8 mm as the middle plucks. The limit is 3 mm | [fingerstyle.ts](../src/hands/fingerstyle.ts) |

Items 3 and 5 have unfinished attempts on the local branches `hands-arm2` and `hands-fret`. A third branch, `fret-ends`, bends pressed fingertips more. None of them is finished, and the last two still fail checks. The branches, the measuring tools, the scripts for GitHub's machines and the full decision log are not in the public repository. Ask the project owner for them.

### Done in 3.7.1

**The bare picking thumb swings from its big joint instead of folding.** In 3.7.0 it met every string on one line, straight across. String 6 passes 6 mm nearer to the root of the thumb than the others, so the thumb folded there and its root rose out of the hand. The checks didn't see it. The project owner did.

Teachers and film agree on the real movement: the thumb swings almost straight from its big joint, and the back of the hand keeps still, down to the flesh by the wrist. [Frary](https://www.youtube.com/watch?v=-2fx3BvgGDs&t=182s) and [Vardanyan](https://www.youtube.com/watch?v=1xZ2dsNiPgA&t=305s) show it from the side.

It took two rules:

1. **Across the strings,** how far the thumb has swung decides the bend of the big joint, and the contact slides along the string until the reach fits.
2. **Up and down,** the big joint gives a few degrees sideways. The first repair missed this. It still lifted the thumb from the root for every stroke, and looked right from the front only.

| | 3.7.0 | Now | Film |
| --- | --- | --- | --- |
| Largest angle between the two bones at the big joint | 42 degrees | 19 degrees | |
| Travel of the big joint in one stroke, as a share of the tip's | 0.64 to 0.90 | 0.15 to 0.17 | |
| The same, seen from the side | 0.43 to 0.61 | 0.16 to 0.18 | 0.13 to 0.24 |
| The same, seen from the front | 0.87 to 1.23 | 0.13 to 0.25 | 0.15 |

The film numbers come from two strokes of one player from the side and one stroke of another from the front, partly read by eye. From the front, string 6 is still busier than film. Compare film and model in the same view: we once held a flat picture against distances in space and chased a fault that wasn't there.

Three more things changed with it:

- **The end joint gives.** It hangs 3 degrees bent and the string pushes it 3 degrees back past straight. The pad stays on the string, so whatever gives there also turns the big joint. At 11 degrees instead of 6, the big joint goes a third further.
- **The back of the thumb is calmer.** Stretched out to string 6 it had a dip and a knob at the big joint. A second patch in [web.ts](../src/hands/web.ts) takes away 60% of that while the joint is nearly straight. At 100% three reviewers in a row missed the knuckle. A fourth compared 0, 60 and 100% without knowing which was which, and chose 60.
- **The thumb stops at the index.** After a stroke on string 3 it used to sink up to 0.6 mm into the fingertip.

With a pick every joint moves exactly as it did in 3.7.0. Only the edge of the skin between thumb and index shifted by a hair.

A reviewer with images only and unmarked versions scored the final motion against 3.7.0, and would send nothing back:

| Bare picking thumb | 3.7.0 | Now |
| --- | --- | --- |
| Moving | 3.5 | 7.5 |
| Still | 4.5 | 7 |

That is a clear step, and not the 9 we want. What is left is small: the end joint yields little under the string, the thumb waits very still between notes, and the tip looks cut square where the nail turns away. No guitarist has looked yet.

**Look with the wrist in the picture, and from above.** Close views cut off the root of the thumb, and the first repair looked finished in them. It wasn't.

### Done in 3.7.2

**The bare thumb lies flatter.** It waits 27 to 44 degrees off the strings, where it was 29 to 46, and the knuckle at its root is 2.5 to 3.3 mm nearer to the strings and stands out less. We searched for a flatter thumb that keeps every limit, and there is none: next the wrist hangs too far, or thumb and index touch. Two faults came up on the way, and each now has a check:

- A stiffer big joint moved the root more on string 6. [thumb-motion.mjs](../tools/thumb-motion.mjs) now plays one string again and again.
- Thumb and index overlapped by 0.5 mm in one song. The same check now watches the gap in all fingerstyle songs.

**The forearm comes in straighter.** Behind a bare hand it lay 28 to 30 degrees out of line with the hand, toward the little finger. With a pick that is 12 to 15. The flatter thumb had already taken it to 24. Then the elbow went about 3 cm further up and toward the neck, at the same height, and the wrist now bends 17 to 19 degrees. The arm is fitted after the hand, so that last step moved no joint of the hand. [thumb-motion.mjs](../tools/thumb-motion.mjs) stops at 21.

**Skin and light.** On photos, shaded skin is about 1.3 times as red as lit skin. The picking hand had 1.47 and the fretting hand 1.42, with an orange cast in the light. Now they have 1.44 and 1.37, and the lit skin is pinker. The grain is finer, and the net of small cells is strong only at the joints, because over the whole back of the hand it looked like leather. The big knuckles stand in one broad row.

It took four blind comparisons with 3.7.1. The first two lost, with grey shade, waxy skin and nails too pink. The third found the cause: the share of blue that skin sends back was set to 0.22, and its own colour gives 0.3. That turned hollows olive. The last one, by a reviewer with pictures only:

| Still, close up | 3.7.1 | 3.7.2 |
| --- | --- | --- |
| Picking hand | 4.5 | 5 |
| Fretting hand | 5.5 | 6 |

That is a small step. What still gives the hands away: bent finger joints are smooth domes with no bone under stretched skin, nails have no side fold or thickness, and the web of the thumb is a little grey.

**Between two chords** a few frets apart at most, the palm sets off while the last chord still rings, and comes to rest after the new one is down. To or from a barre the hand turns as well. There the early start lifted the index off its string and the trail broke the speed limit in one fast song, so both are off. Longer shifts were already led by the hand. In a shift the wrist goes under a millimetre past its place. The middle eight tenths of a move take 100 to 140 ms, where they took 90 to 120. Half of a real player's take 171 to 392, so it is still too quick. A longer one lifts the index off its string on the way out of an F, and that has to be solved first.

A last reviewer compared film frames of both versions. The picking hand got 7 out of 10 and that of 3.7.1 got 6.5, because of the straighter arm. The fretting hands got 6.5 each.

**Slim fingers fit where nobody puts them.** The bent joints are now wider than the bone behind them, so fingers pass each other more easily. One chord, x33121, was suddenly held with crossed fingers. In 3.7.1 the hand had tried 1249 crossed chord grips and none had fitted, so nobody had written the rule down. Now [fingering.ts](../src/fingering.ts) refuses them. After a change to the skin of the fingers run `npm run grips` and read what changed.

## How to work on it

- **Look first, then test.** Compare large pictures from the front, the player's view and close to each hand with real players. Green tests don't mean it looks right.
- **Measure one fault on every grip before you fix it.** If only one grip has it, suspect the grip. If many do, a rule is missing.
- **Never loosen a human limit.** If a hand can't hold a grip, refuse the grip.
- **Write the failing check first.** Each repair needs a test that fails on the old hand.
- **Check film before you believe a reviewer.** One called the index in an open C chord wrong, and real players do bend it that way. The actual fault was next to it.
- **Watch whole songs, and several random patterns.** One fixed pattern hides faults.
- **Give every reviewer the same reference photos.** Keep them in a folder that git ignores, never in a temporary one and never in this repository.
- **Give each helper one area and its own checkout.** Merge often, and run all checks after each merge.
