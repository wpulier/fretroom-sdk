# The hands: what went wrong, what worked, and the way from 7.5 to 9

Read this before you change how the hands look or move. It covers the rebuild for 3.7.0, December 22 to 24, 2026. [HANDS.md](HANDS.md) explains how to edit a hand and the [runtime map](../src/hands/README.md) shows where the code is.

**Where it stands:** 3.7.0 shipped with hands accepted at about 7.5 out of 10. 3.7.1 repairs the [bare picking thumb](#done-in-371). 3.7.2 works on the [thumb, the forearm, the skin and the chord changes](#done-in-372). 3.8.0 repairs [scales](#done-in-380-scales). 3.9.0 quiets [the body behind the hands](#done-in-390-the-body). 3.10.0 leaves the hands as they are and lets a page take the picture apart, from the player down to bare strings. 3.11.0 leaves them too, and lays the labels on the neck under them. 3.12.0 does not touch them. 3.13.0 works on [the fretting arm](#done-in-3130-the-fretting-arm), [the waiting fingers](#done-in-3130-the-waiting-fingers-of-the-pick-hand) and [the strumming arm](#done-in-3130-the-strumming-arm). The goal is still 9.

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
| 4. Held chords | The hand looks frozen while notes ring. [Scales](#done-in-380-scales) show a way | [palm-plan.ts](../src/palm-plan.ts) |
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

### Done in 3.8.0: scales

In 3.7.0 all four fingers moved when one played. The project owner saw it at once, and no check measured it. We compared the hand with motion capture of one professional playing three major scales, 773 notes, from the [collection by Xu and Wang](https://github.com/xupei0610/guitar/tree/main/dataset). We only measured it. The recordings are under CC BY-NC-ND 4.0, so neither they nor changed copies of them belong in this repository. The rows from the player's own notes use the same notes and fingers for all three hands.

| | Player | 3.7.0 | Now |
| --- | --- | --- | --- |
| A finger that plays neither note, along the neck, our major scales | 3.4 to 3.8 mm | 14 to 17 mm | 1.5 to 1.7 mm |
| While any finger moves, how often all four do, our major scales | 3 to 5% | 50 to 55% | 2 to 4% |
| The same on the player's own notes | 4% | 66% | 11% |
| How often only one moves, on the player's own notes | 49% | 12% | 47% |
| How much of the time nobody moves, on the player's own notes | 17% | 31% | 24% |
| How far waiting fingers go up and down a note, same string | 4.3 mm | 1.3 mm | 3.4 mm |
| When the last finger leaves, next note higher on the same string | 350 ms after it starts | 150 ms before | 267 ms after |
| The same, next note on a thinner string | 75 ms after | 142 ms before | 8 ms after |

There were three faults. The limits that keep neighbours together sideways pulled the whole row along. The palm went to a note that a player reaches with a finger. And each finger let go of its note before the next one was down.

- **The hand settles for a line, not for a note.** [palm-plan.ts](../src/palm-plan.ts) finds lines of single notes and the quietest place for the hand in each. A line has one hand for each string, which holds the notes it has there within 800 ms. A line never shares its hand with a chord beside it. When it did, a chord in Romance pulled the hand 22 mm away from the melody and laid the index flat. All checks were green, and a reviewer saw it.
- **A leap ends the line.** Where one fretted note goes straight to another more than one string or one position away within 450 ms, the whole hand moves as in 3.7.0. A slow leap is no leap: with the rule for all of them the wrist in Whiskey went back and forth by 24 mm. Two notes between leaps are no line either. After an open string there is time to get there, and the line goes on. Without this rule the last finger held string 1 while the next one went to string 6. A knuckle bent back 44 degrees, fingers jumped up to 19 mm and the index went into the neck. Only the exercises with random single notes in `test:playing` showed it, and a quicker scan of our own had left them out. Always run every clip.
- **After an open string the palm is there in time.** No finger holds it back then. Otherwise it was only a third of the way when the index came down on string 6, and the index brushed the edge of the neck.
- **A finger holds its note until the next one is down,** and stays there while higher fingers play the same string. It lets go early where the next note could not sound (a lower note, or the open string) and in a stretch. Where the next string rings right under the finger that still holds, it is on its way a moment before the note.
- **One finger that goes on to another fret takes the hand along.** That is a melody and not a position. The same goes for a note by itself after a long pause.
- **Waiting fingers fan out from the hand.** Before, they fanned out from the finger that played, so they followed it. They go over evenly from one note to the next, while the finger that plays hurries.
- **The palm still leans with a finger that lands far away.** A still hand asks more of the outer fingers. The first version rolled the little finger's knuckle by up to 14.6 degrees (limit 12) and let the index sink to 3 mm from the wood beside the thin strings (limit 5).
- **The index stops at the middle finger.** Leaning back, it first went into it. No check of the joints alone could see that, and only the skin test found it.
- **The thumb does not fold under the palm.** The hand is lower in a line, and the thumb's root went up to 12 mm into the palm behind the neck (`tucks` in [joints.ts](../src/hands/joints.ts)). Again only the skin test saw it.
- **Waiting fingers know the next position.** With three notes to a string they used to forget it as soon as the string changed, and all four went over late and together. Now they set out for the first notes of the next string early. The palm goes once and not a little with every note, and after a stretch it comes along with the finger that lands.
- **A finger that lets go travels with the hand.** It used to keep its old place while the palm was on its way, and then caught up in one jump.
- **The row of knuckles lies along the strings.** Before, it leaned toward the body, and with it all four fingers. On the thin strings a waiting finger lifts by opening its middle joint, so it stays over the board and does not hide behind its neighbour.
- **The hand opens and closes with the notes.** Which finger plays decides how high the others wait, and they rise a little as it lands (`waits` in [palm-plan.ts](../src/palm-plan.ts), `risesInLine` in [fretting-hand.ts](../src/hands/fretting-hand.ts)). The sizes are fitted to the captured player. A waiting finger uses all the room between the strings and the limit from film, and only slows down near the ends. Cutting the top off instead held it still and lifted the little finger to 27.5 mm (limit 24).
- **Open strings do not end a position.** The hand stays where it is for up to 1.6 seconds of them, and notes on one string share a hand for 800 ms. With 600 for both, the hand in Romance went back 17 mm and the thumb 30 for a note in the same position. `test:holding` saw the thumb.
- **A waiting finger opens its middle joint only while its last bone points down.** On the thin strings, opening it lifts the tip. Without that condition the index stood up past the edge of the board in the F sharp and G flat scales and in Romance. `test:holding` found it in Romance. A waiting index now points up by more than 5 degrees in 0.2 to 0.5% of moments, against 1.6 to 1.7% in 3.7.1.
- **What is kept for later needs everything it depends on in its name.** When a hand crosses over between two places was kept for the two hands only. In Romance the same two hands come back with other fingers, and the pose differed by up to 1.4 mm with the way you got there. No check saw it. `npm run test:order` now draws every piece from the front and from the back and allows no difference.
- **Rules fade in and out.** Nearly every jump of 3 to 19 mm on the way came from a rule that switched in one step: a finger that counts as held, a line that begins, one more pass over the palm. Those are weights now. When a new jump appears, look for a switch first.

This also changes arpeggios and melodies in songs, which are lines too. Every chord exercise keeps the 3.7.2 hand exactly. Around a single note or an empty hand the index no longer stays close to the middle finger. It waits over its own fret, which moves it by up to 5.8 mm in Motor, 3.4 in Blue Hour and 2.7 in "Grip changes".

`test:holding` allowed 32 mm between a waiting finger and the next one. That limit comes from photographs of chords. In 773 notes of scales the captured player has 43 to 59 mm between index and middle finger at frets 1 to 5 and 31 to 45 at frets 6 to 10. The limit is unchanged, but in a line of single notes the check now also counts a neighbour that is on its way up or down as the next finger. Without that change it reports Motor (32.8 mm) and Romance (36.6 mm). Romance is one moment, where the middle finger lets go of fret 3 and the hand sets off for fret 7. **The changed check is right about the index and hides something about the ring finger.** Middle joint to middle joint the player has 47 to 72 mm between index and middle finger, so 32 is no limit for them. Between middle and ring finger the player has 24, hardly ever over 33 and at most 35. There 32 fits, and ours has 28, in one of a hundred moments over 36, and at most 43.

`npm run test:scales` measures all of this and passes on both guitars, with three notes to a string too. It also fails a frozen hand: waiting fingers have to go up and down by at least 3 mm a note, and two of them must not go as a row. The share of time in which all four fingers move is judged for a whole kind of scale. Do not split a kind with `SHARD`, or a single scale is judged by a limit that is meant for five.

Four fresh reviewers compared 3.7.1 with the new hand and with photos of real players, before the last step below. They saw pictures only and were not told which was which. All four preferred the new hand in every pair. The first two saw it before the lower waiting height and the open strings in Romance, the third before the fix for the waiting index on the thin strings. The fourth saw the final version.

| | 3.7.1 | First two | Third | Fourth, final |
| --- | --- | --- | --- | --- |
| C major scale | 4, 4.5, 4 and 5 | 7 and 7.5 | 7.5 | 7.5 |
| A minor pentatonic scale | 4, 4.5, 4 and 4.5 | 7 and 8 | 7 | 7.5 |
| F 7 arpeggio | 5, 4, 5 and 5 | 6.5 and 7 | 7 | 7 |
| Twelve moments of a G major scale | 4, 3.5, 4 and 4.5 | 7 and 8 | 7.5 | 7.5 |
| G flat major pentatonic by the nut | 5 | | | 7.5 |
| A melody with chords, Romance | 5, 5.5, 5 and 6 | 6 and 6 | 7 | 6.5 |

All four would accept how it plays scales from a professional, the fourth with reservations. In Romance they name chords that are the same as in 3.7.1: middle and ring finger pressed together, and an index that lies straight across the board.

All four also named the middle joint of the middle finger: it stands above its neighbours and looks swollen. **Do not lower it.** In the captured player it stands 15.6 mm over its neighbours, in 3.7.0 5.4 and now 9.3. What is left is the skin: seen from the front, a joint that is bent toward the camera looks like a club. That belongs to the skin work below.

A smaller point from two of them: over the thin strings the waiting ring finger reaches one string further than the index that plays. The captured player does that too, by 4 mm on the two thin strings and by 11 to 12 on the others. Ours is at 9 on the thin ones, 5 too far, and at -3 to 0 on the others. So move it there if anything, and not back everywhere.

**A hand that only does what it has to looks dead.** With all of that in place the project owner called it a lot better, and still like a spider: whichever finger did not play stood completely still. No check saw it, because every limit was about moving too much. In the captured player the palm and the waiting fingers never stop. Every note moves them a little, and they are still on their way when the next one comes.

| On the player's own notes | Player | Without this step | Now |
| --- | --- | --- | --- |
| How much of the time the row of knuckles is slower than 5 mm a second | 4% | 53% | 26% |
| Its usual speed | 21 mm/s | 4 mm/s | 11 mm/s |
| How far the palm goes from one note to the next on the same string | 4.9 mm | 1.7 mm | 3.0 mm |

Now the palm has a slightly different place and angle for every note (`answers` in [palm-plan.ts](../src/palm-plan.ts)). It sets off a little before the note, goes past its place and settles, like a weight on a spring. Every direction has a pace of its own, so they never all stop together. The waiting fingers do the same up and down. What we learned:

- **It is worked out from the score and the time.** A simulation that goes on from the last picture would give another hand after a jump or a loop. This one adds up the last few notes, so `test:order` still allows no difference.
- **Too much of it brings the old fault back.** With the palm moving as far as the player's, all four fingers moved together more often with three notes to a string, 11% of the time where 10 is the limit. The sizes ended 15% below the ones that fit the player, and a palm that goes to another string changes its place only half as far.
- **The palm turns about the finger that plays,** so that finger stays on its string. The root of the index rests on the edge of the board and never sinks below its place. Where the neck sits deep in the hand there is no room, and the palm keeps still. Without these two the index went into the board and the thumb into the palm.
- **A stretched hand is taut and hardly gives.** Where one note goes to the next across more frets than an open hand has fingers for, the palm moves less than a third as far. Without this rule the little finger rolled past its limit by a tenth of a degree.
- **The palm makes for the place on the string, never for a finger in the air.** When one finger stepped to the next string at the same fret, the palm followed it up and down again, and the index beside it slid 9 mm in 40 ms. This was there before the step. The check looks every 5 ms and happened to look past it.
- **A hand does not start at full speed.** Out of a stretch it went from rest to 0.7 mm a millisecond within 11 ms, and a fingertip jerked by 3.8 mm in a G 7 arpeggio. The check looks every 5 ms and saw 2.8, where 3 is the limit. A gentler start inside the same time made the middle of the move faster, and the thumb brushed the palm in F minor for 9 to 17 ms, which a look every 15 ms can miss. Now the palm sets off up to 14 ms earlier and the rest of the move is as it was. Look at every millisecond before you trust a limit that is nearly reached.
- **What is left of a line ends on the way to the chord.** At first it died out while the chord was already held, and the wrist went on by 4 mm in Romance. `tools/quiet-hand.mjs` saw it, but it fails for older reasons too, so only its report gave it away. Compare the reports of a check that fails, not only that it fails.
- **A pause is where such a sum goes wrong.** The first version jumped by up to 96 mm at a first note after a pause, and by 3 to 8 after a long note in Romance and Whiskey. All scales were clean, because they begin at once and never wait. `test:scales` now also plays a line after a pause and one with a long note in it.

`test:scales` fails a palm that rests too much: slower than 5 mm a second for more than 20% of the time. The version without this step has 35 to 51%. A fresh reviewer saw unmarked curves of four passages, picked out the professional each time and put the hand with this step closer to them than the one without, four times out of four. Still pictures do not show it. Another compared four unmarked sets of twelve and found no clear difference: slightly better without it twice, with it once. Judge movement by curves or film, not by stills.

**A finger that holds must not hold the sound.** To keep its string down after the next note, a finger pinned the whole string to the line that it rests on, swing and all. The string could not go with the pick on the way up, the pick missed it, and the note was silent: 3,474 of 16,878 notes in the test pieces, nearly every upstroke of a scale. The hands looked right, and no check of the hands plays sound. `npm test` found it, which had not run until the release. Now a finger holds down only the line that the string swings about, and every hand that plucks aims at the string where it is (`stop` in [performance.ts](../src/performance.ts)). `test:heard` asks every note of every test piece whether it is heard.

**Still short of the player, measured on the player's own notes:**

- All four fingers move together 11% of the time, against 4. It happens where the hand changes string and position at once.
- The palm goes 9.1 mm where the string changes, against 5.4. This is the next thing to work on, since most of the 11% comes from there.
- The waiting fingers never go higher than about 17 mm over the board. The player's little finger goes up to 38.
- Middle and ring finger stand 4 mm further apart, and index and middle finger 24 mm closer.
- Where the hand changes string and position at once, the palm drops by 10 to 18 mm and comes back within 0.15 seconds, in straight lines with sharp corners. The player goes over later and more slowly, while the new note already sounds.
- The index makes nearly the same small hump before every change of string. The player's is smaller and differs each time.

**It is as fast as 3.7.1 or faster.** A finger that stays on its string used to shape all six strings again. Now it shapes the one. Milliseconds a picture to pose both hands, the second time through, two runs in turns: C major 0.82 and 0.81 before, 0.74 and 0.75 now. F 7 arpeggio 0.92, now 0.79 and 0.80. Chords 0.62, now 0.58. Whiskey 0.56, now 0.53. The longest wait the first time through C major is 99 ms, against 347 to 350.

### Done in 3.9.0: the body

The body shook while chords were strummed with a pick. The picking shoulder followed the wrist, which a strum swings by 25 mm, and the chest and the legs hung from the shoulders. In a held chord the chest went 13.6 mm at up to 184 mm a second. Now it goes 1.2 mm at 9, and the legs stay still.

- **The shoulder goes by where the player chose to play, never by the wrist.** `playedAt` in `src/posture.ts` says where that is.
- **A still shoulder bends the wrist more.** Every bone of palm and fingers was identical, and `test:pick-motion` still failed, because the forearm met the hand at another angle. Compare the forearms too, and run that check after any change to a shoulder.
- **Only the fretting shoulder goes after its hand.** When both did, the chest moved twice as far and the strumming wrist bent up to 10.6°, against 6.2° in 3.8.0. Now it is 8.4°.
- **The head is gone.** The rest of the player is a plain shape that fades out at the neck and the shins. A dark head looked like an empty face, a cut neck like a dummy, and a body that you could see through showed the elbow behind it.
- **The sweater is charcoal and the legs are nearly black.** The darker the body, the more the hands stand out. The neck has to be whole again 34 mm above the shoulders, or the top of the sleeve shows as a seam. Legs that fade from the knee look like glass from the side.

`test:body` guards how still the body is.

### Done in 3.13.0: the fretting arm

The arm looked stiff. In film of five players the elbow goes 0.63 to 1.12 times as far as the wrist from grip to grip, seen from the front. Ours went 0.48, always in step with the wrist, and each change of grip gave it a kick of two g from a standstill. Now it goes 0.70 to 0.74 times as far, takes 1.2 times as long and gets at most half a g. No bone of a palm or finger moved in any of the 470 test pieces.

- **The elbow goes by the hand, and not only by the place of the wrist.** Each settled hand has one place for its elbow (`elbowOf` in `src/hands/fretting-hand.ts`), where the forearm is in line with the hand. It gives that up where the forearm would turn too far or touch the guitar.
- **A straight wrist alone sends the elbow the wrong way.** Between two grips the hand turns too, and the elbow that spares the wrist best often went against the wrist's own way: in 11 % of the longer moves, and in film in 3 %. A viewer who saw only pictures found it. Now the elbow is also drawn along the neck with the hand, and does it in 4 %.
- **Every limit counts for the drawn arm too.** The first version only took the forearm into line with the hand. The wrists were straighter, and in one song the forearm stood 30 mm inside the guitar.
- **The arm has a plan of its own.** `plan` in `src/palm-plan.ts` gives it the grips with the weight they have on average from some 100 ms before until 100 ms after, so it swells and never depends on the picture before.
- **Heavy does not mean late.** The first version set off 160 ms early and landed after the fingers. Real elbows set off, pass half way and arrive within some 40 ms of the wrist. `quiet-hand` had it right with its 4 mm after landing, and film did not excuse us: a trace of one landing, millimetre by millimetre, showed the early start and the wander as the causes.
- **A real elbow is never still.** Without the body it goes 4 to 10 mm in half a second in which the wrist goes 5. Between two moves ours stood dead still, and no number showed it, only the curves beside a real player's. Now it rests when it lands and then begins to wander, some 6 mm in a second, and less where there is little room.
- **A grip that is tried out keeps the hanging elbow.** With the new arm 8 of 4,423 verdicts changed, two shapes could suddenly be held, and the open shapes that A5 and F7#9 have now were not even tried any more. How the arm is drawn must not change what the fingers play. `tryGrip` says so with an empty plan. A chord that is only shown, without a score, does get the new arm, or it would jump when the music starts.
- **Whatever starts over must have faded out.** At the last attack the hand settles for the next round. The wander started over there and the elbow jumped up to 4 mm. `barre-motion` saw it, in a check that fails anyway for another reason, so read the words of a failing check and not only its colour.
- **The live player picks what it passes on.** `src/guitar.ts` names each part of the plan. The new part was missing there at first: every check passed, and nothing would have changed on the page.

- **The strumming hand shook the other arm.** The project owner felt a jitter from the shoulder to the elbow in a song with strums. We first looked for it in the picking arm, which that view hardly shows. Both shoulders gave a millimetre with every stroke, and as the fretting hand holds still, its upper arm twitched twice a second. Now only the picking shoulder gives, and `test:body` allows the other one half a millimetre while a chord is held. Look first which part a view shows, and only then measure.

`test:arms` guards it.

### Done in 3.13.0: the waiting fingers of the pick hand

With a pick in the hand the middle, ring and little finger stood apart like the prongs of a fork, with 5 to 8 mm of light between them. In the hybrid grip the little finger hung out alone like a hook. In photos of players they lie against each other in a loose fist. Now they do, with 2 to 3.5 mm of light, each a step more open than the one before (`loose` in `src/hands/pick-arch.ts`). A fresh viewer who saw only pictures, mixed up, preferred the new hand in 8 of 8 pairs. The palm, the thumb, the index, the pick and every finger that plucks are where they were.

- **Close together is not enough.** The first version had the least light and scored worse than the released hand from the side of the player: the end of the ring finger stuck out behind the middle one like a loose lump. A hidden finger must hide its tip too. `test:pick-motion` now measures that as a camera sees it.
- **A finger that waits lets go of its string early, and one that plucks is left alone.** The little finger lies against the ring finger when it has no note near. That blend was 0 only at the note itself. While the finger took its string, almost 1 % of it was left, and that was enough to pull the finger off. `test:pluck` found it. A blend must have ended before the contact begins.
- **A finger with a bend of its own is not part of the fist.** One that a user sets keeps the spread it always had (`beside`), or the new lean lays it on its neighbour.
- **A folded finger gets to the switch of the electric with its last joint and not with its tip.** Both are lifted over it now.
- **The bare hand stays as it was.** A viewer finds its last joints too straight beside the photos. A little more bend there hooks the middle finger back by 21 degrees, and film says 20. What fits below that is not to be seen in a picture. Rounder fingers need a higher palm, and that moves the thumb.

`test:pick-motion` guards it.

### Done in 3.13.0: the strumming arm

The arm jerked in strums, and the faster the music, the more. While the pick went down through the strings, the wrist stood still or ran toward the neck, and then it darted 30 mm to catch up. A real forearm swings about its elbow and carries the hand toward the bridge on the way down. As ours went the other way, the elbow slid 22 to 27 mm along the body with every stroke, at 5 to 8 g. Now it slides 5 to 16 mm in even strums from 90 to 220 beats a minute, less the faster they are, and up to 24 mm at 60. It gets 1.2 g at most, and 2 g at one place in a song. The wrist is thrown at 4.3 g at most, where it was 6 to 9.

- **The elbow only goes where the wrist sends it.** We switched off the lag, the lift and the turn of the hand one by one, and none of them was the cause. When an elbow jerks, look at the path of the wrist.
- **A strum crosses the strings on a slant.** In film the hand comes down some 15 to 35 degrees off the straight way across, and ours 26 to 35. The film has two to three strokes a second. We have none of faster playing, so fast strums follow the same swing without a player to compare them with. Each string of a strum has its own place for that, nearer to the bridge the further down it is (`slant` and `inStrum` in `src/performance.ts`).
- **The string and the pick must read that place from the same function.** In the first version only the pick went along the slant. It passed up to 16 mm beside the bend of the string, so hybrid crossings missed and three notes were silent. The checks of the hand's path, its grip and its motion all passed. `test:heard` and `test:techniques` found it, and `test:strum` now looks at every string of a strum at the moment it is let go.
- **What goes by the strings must not go by those places.** They come and go with each stroke. The arm, the waiting fingers and the lift of a free hand use `single`, the place for a single note. Without that the loop of a pattern had a seam of 0.1 mm.
- **What waits near a string goes along with the hand.** The middle and ring finger of a hybrid hand wait over their strings. When only the hand went along the slant, the ring finger was left behind and ended up in the middle one. With just a pick nothing of it showed.
- **A new way through the air meets new things.** At the bottom of a fast strum the ring finger now came over the volume knob of the electric. Only the little finger knew about the knobs. We taught the ring finger, and then the middle one brushed the knob for a moment in one study. What one finger has to clear, its neighbours have to clear too. In a strum all three do now.
- **Calm is not the goal, a swing is.** In the first calm arm the wrist did so much that the forearm hardly turned. Reviewers of the pictures said so, and so did `test:contact`. We nearly missed that, as this check already failed before, at a later place. Read the words of a known failure every time. With less in the wrist, `test:pick-motion` said that the hand did not turn any more. Both limits come from film, and both are met only with a somewhat longer stroke and a slant that levels off later. In film the hand goes farther than ours in any case.
- **A flick is no way out.** A wrist that does all of its share in the middle met both limits too, and then it ran backward there. That was the old fault. `test:strum` now asks that the wrist goes the way of the hand all the time.
- **The hand goes evenly, and the pick makes up the rest.** The pick turns between the pads for it, 13 degrees at most.
- **Everything goes by how far the pick is from the middle of the strum** (`strummed`), and nothing has a clock of its own. The turn of the hand used to, and at speed it ran ahead of the pick.
- **Each string of a strum stands for the middle of it.** The arm goes by the average place of the notes near in time. When the first string of a strum left that average before the last one did, the arm lurched at 20 g in songs that mix strums and bass notes.
- **It rises quickly only where there is a string to pass.** A wide bow is easy on the arm, and the first one brushed ringing strings on the way back, 0.2 to 0.7 mm above them, in seven of eight patterns. A tight bow everywhere doubled the push on the wrist. Now it is tight only with a string further on or on the way back.
- **Try the end of a pattern, and long gaps.** The arm came to rest with 3 g after the last strum, because the slant ended at once. An even pattern at an even pace shows none of it.

`test:strum` guards it. Where no strum is within half a second, everything is the same as before, to the last bone of both arms and the last point of every string. After a strum the hand comes to rest up to 11 mm from where it used to.

The full round also found a fault in the waiting fingers, from the step before this one. When the ring finger plucked beside the pick, the rule that spreads the waiting fingers pushed the middle one inward, into the index. It may only push outward. Run every check before you call a step done.

## How to work on it

- **Look first, then test.** Compare large pictures from the front, the player's view and close to each hand with real players. Green tests don't mean it looks right.
- **Measure one fault on every grip before you fix it.** If only one grip has it, suspect the grip. If many do, a rule is missing.
- **Never loosen a human limit.** If a hand can't hold a grip, refuse the grip.
- **Write the failing check first.** Each repair needs a test that fails on the old hand.
- **Check film before you believe a reviewer.** One called the index in an open C chord wrong, and real players do bend it that way. The actual fault was next to it.
- **Watch whole songs, and several random patterns.** One fixed pattern hides faults.
- **Give every reviewer the same reference photos.** Keep them in a folder that git ignores, never in a temporary one and never in this repository.
- **Give each helper one area and its own checkout.** Merge often, and run all checks after each merge.
