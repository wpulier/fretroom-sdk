// What is in the picture. Everything the Playground shows can be taken apart down to bare
// strings, and put together again up to somebody who plays it.
export const layers = {
  strings: 'Strings',
  frets: 'Frets',
  labels: 'Labels',
  guitar: 'Guitar',
  hands: 'Hands',
  player: 'Player',
}
const parts = ['strings', 'frets', 'guitar'],
  marks = ['markers', 'guides', 'callouts']

/** Which layers are on in a pose that is written out in full. */
export function shown(pose) {
  const on = (name) => !pose.hiddenLayers.includes(name)
  const hands = pose.hands !== 'off'
  return {
    strings: on('strings'),
    frets: on('frets'),
    labels:
      (pose.labels !== 'none' && on('notes')) ||
      marks.some((name) => pose[name].length && on(name)),
    guitar: on('guitar'),
    hands,
    player: hands && !!pose.rig.body?.visible,
  }
}
/** Nobody plays without hands, and hands come off with whoever they belong to. */
export function toggled(on, name) {
  const next = { ...on, [name]: !on[name] }
  if (name === 'player' && next.player) next.hands = true
  if (name === 'hands' && !next.hands) next.player = false
  return next
}

/**
 * Switches layers on or off all through a list of cues, whose first one is written out in
 * full. `switched` holds the ones that somebody has touched. `words` is what stands on
 * the notes, and `map` has markers for all of a scale, which come and go with the labels.
 */
export function wear(cues, { switched = {}, words, map }) {
  const [{ set: first }] = cues,
    on = { ...shown(first), ...switched },
    plain = map ? 'interval' : 'note'
  const text = (labels) =>
    !on.labels
      ? 'none'
      : (words ??
        (labels === 'none' && !marks.some((name) => first[name].length)
          ? plain
          : labels))
  const hidden = (names) => [
    ...names.filter(
      (name) =>
        !(name in switched) &&
        !('labels' in switched && [...marks, 'notes'].includes(name)),
    ),
    ...parts.filter((name) => switched[name] === false),
    ...(switched.labels === false ? marks : []),
  ]
  // A cue about the hands says nothing about the player they belong to.
  const body = {
    ...first.rig.body,
    ...('player' in switched && { visible: on.player }),
    ...(on.player && { follow: 1 }),
  }
  return cues.map(({ set, ...cue }) => {
    if (!set) return cue
    const next = { ...set }
    if (set.labels && ('labels' in switched || words))
      next.labels = text(set.labels)
    if (set.hiddenLayers) next.hiddenLayers = hidden(set.hiddenLayers)
    if (set.hands && 'hands' in switched)
      next.hands = !on.hands ? 'off' : set.hands === 'off' ? 'both' : set.hands
    if (set.rig && (first.rig.body || body.visible))
      next.rig = {
        ...set.rig,
        body: {
          ...body,
          ...set.rig.body,
          ...('player' in switched && { visible: on.player }),
        },
      }
    if (set === first && map && on.labels) next.markers = map
    return { ...cue, set: next }
  })
}
