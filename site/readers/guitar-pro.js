import { requireScore as check, select, measures } from './score.js'

// alphaTab uses a low-to-high string index and 960 ticks per quarter.
// Keep only the written guitar part. No synth, MIDI export, rendering or assets.
export function guitarPro(bytes, choice, alpha) {
  const settings = new alpha.Settings()
  settings.importer.maxDecodingBufferSize = 8 * 1024 * 1024
  let source
  try {
    source = alpha.importer.ScoreLoader.loadScoreFromBytes(bytes, settings)
  } catch {
    throw Error(
      'Could not read this Guitar Pro score. Export it as .gp or MusicXML.',
    )
  }
  const parts = source.tracks.flatMap((track) =>
    track.staves.flatMap((staff, i) =>
      staff.isPercussion || staff.tuning.length !== 6
        ? []
        : [
            {
              name:
                track.name +
                (track.staves.length > 1 ? ' · Staff ' + (i + 1) : ''),
              staff,
              program: track.playbackInfo.program,
            },
          ],
    ),
  )
  const selected = select(parts, choice)
  if (selected.choices) return selected
  const { name, program, staff } = selected
  const tuning = [...staff.tuning].reverse(),
    capo = staff.capo
  const feel = source.masterBars[0]?.tripletFeel
  check(
    [0, 2, 4, 6].includes(feel),
    'This swing subdivision needs manual entry.',
  )
  const swing = { 2: 2 / 3, 4: 0.75 }[feel]
  check(feel !== 6, 'Reverse swing needs manual entry.')
  let noteCount = 0
  const bars = source.masterBars.map((m, i) => {
    check(
      !m.isFreeTime && !m.directions?.size && m.tripletFeel === feel,
      'Unfold jumps and changing swing before import.',
    )
    const meter = [m.timeSignatureNumerator, m.timeSignatureDenominator]
    const length = m.calculateDuration() / 960
    const tempo = m.tempoAutomations.map((t) => ({
      at: t.ratioPosition * length,
      bpm: t.value,
    }))
    if (!i && !tempo.some((t) => t.at === 0))
      tempo.unshift({ at: 0, bpm: source.tempo })
    const endings = []
    for (let j = 0; j < 8; j++)
      if (m.alternateEndings & (1 << j)) endings.push(j + 1)
    const notes = []
    for (const voice of staff.bars[i].voices) {
      for (const beat of voice.beats) {
        if (beat.isRest || beat.isEmpty) continue
        check(
          !beat.graceType && !beat.isTremolo && !beat.hasWhammyBar,
          'This grace note, tremolo or whammy bar needs manual entry.',
        )
        check(
          beat.brushType <= 2,
          'Arpeggiated brush timing needs manual entry.',
        )
        check(
          !beat.pickStroke ||
            !beat.brushType ||
            beat.pickStroke === beat.brushType,
          'Conflicting pick and brush directions.',
        )
        const stroke = beat.pickStroke || beat.brushType
        for (const n of beat.notes) {
          check(
            ++noteCount <= 20000,
            'Choose a part with at most 20,000 notes.',
          )
          const note = {
            at: beat.playbackStart / 960,
            duration: beat.playbackDuration / 960,
          }
          if (n.isStringed) {
            note.string = 7 - n.string
            note.fret = n.fret
            check(
              note.string >= 1 && note.string <= 6,
              'Invalid guitar string.',
            )
          }
          note.pitch = n.realValueWithoutHarmonic
          note.tieKey = note.string ?? note.pitch
          note.tieIn = n.isTieDestination
          note.tieOut = n.isTieOrigin
          if (n.leftHandFinger >= 0) note.finger = n.leftHandFinger || 'T'
          if (n.rightHandFinger >= 0)
            note.player = ['thumb', 'index', 'middle', 'ring', 'pinky'][
              n.rightHandFinger
            ]
          if (stroke) note.stroke = stroke === 1 ? 'up' : 'down'
          if (n.isLetRing && !note.tieOut) {
            // Follow this voice through adjacent sounding beats until the
            // string is reused, a rest, or a full bar of sustain.
            let next = beat.nextBeat
            while (
              next &&
              !next.isRest &&
              !next.isEmpty &&
              note.duration < length
            ) {
              if (next.getNoteOnString(n.string)) break
              const held =
                (next.absolutePlaybackStart +
                  next.playbackDuration -
                  beat.absolutePlaybackStart) /
                960
              check(held > note.duration, 'Ambiguous let-ring timing.')
              note.duration = Math.min(length, held)
              next = next.nextBeat
            }
          }
          if (n.staccato) note.duration /= n.staccato === 1 ? 2 : 4
          const techniques = []
          if (n.isDead) techniques.push('dead')
          if (n.isPalmMute) techniques.push('palmMute')
          if (n.harmonicType) {
            check(
              n.harmonicType === 1,
              'Artificial harmonics need manual entry.',
            )
            techniques.push('harmonic')
          }
          if (n.isHammerPullDestination) {
            check(
              n.hammerPullOrigin?.string === n.string,
              'Cross-string legato needs manual entry.',
            )
            techniques.push(
              n.hammerPullOrigin.fret < n.fret ? 'hammer' : 'pull',
            )
          }
          check(
            techniques.length <= 1,
            'Overlapping guitar techniques need manual entry.',
          )
          if (techniques.length) note.technique = techniques[0]
          if (n.vibrato || beat.vibrato) note.vibrato = true
          if (n.hasBend) {
            const points = n.bendPoints
            check(
              points?.[0]?.value === 0 &&
                points.every((p, i) => !i || p.value >= points[i - 1].value),
              'Pre-bends and bend releases need manual entry.',
            )
            note.bend = points.at(-1).value / 2
          }
          check(
            !n.slideInType && !n.slideOutType,
            'Slides between two written notes need manual entry.',
          )
          notes.push(note)
        }
      }
    }
    return {
      meter,
      length,
      tempo,
      notes,
      forward: m.isRepeatStart,
      times: m.repeatCount,
      endings,
    }
  })
  return measures(
    {
      format: 'Guitar Pro',
      name,
      title: source.title,
      program,
      capo,
      tuning,
      swing,
    },
    bars,
  )
}
