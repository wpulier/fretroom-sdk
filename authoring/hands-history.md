# The hands: what went wrong, what worked, and the way from 7.5 to 9

Read this before you change how the hands look or move. It covers the rebuild for 3.7.0, December 22 to 24, 2026. [HANDS.md](HANDS.md) explains how to edit a hand and the [runtime map](../src/hands/README.md) shows where the code is.

**Where it stands:** 3.7.0 shipped with hands accepted at about 7.5 out of 10. The goal for the next version is 9.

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

## How to work on it

- **Look first, then test.** Compare large pictures from the front, the player's view and close to each hand with real players. Green tests don't mean it looks right.
- **Measure one fault on every grip before you fix it.** If only one grip has it, suspect the grip. If many do, a rule is missing.
- **Never loosen a human limit.** If a hand can't hold a grip, refuse the grip.
- **Write the failing check first.** Each repair needs a test that fails on the old hand.
- **Check film before you believe a reviewer.** One called the index in an open C chord wrong, and real players do bend it that way. The actual fault was next to it.
- **Watch whole songs, and several random patterns.** One fixed pattern hides faults.
- **Give every reviewer the same reference photos.** Keep them in a folder that git ignores, never in a temporary one and never in this repository.
- **Give each helper one area and its own checkout.** Merge often, and run all checks after each merge.
