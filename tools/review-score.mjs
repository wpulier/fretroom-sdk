// A viewer can compare releases on either side of a schema addition. Keep
// written instructions (including explicit fingers in input) exact. Ignore
// rounding noise only on derived beat and millisecond coordinates.
const timing = (n) => (Number.isFinite(n) ? Math.round(n * 1e7) / 1e7 : n)
function written(event, other) {
  const { style, notes, ...row } = event
  for (const key of ['sectionId', 'occurrence', 'declaredRoot', 'generated']) {
    if (!(key in other)) delete row[key]
  }
  for (const key of ['at', 'duration', 'beatMs', 'beat'])
    row[key] = timing(row[key])
  row.notes = notes.map(({ player, finger, ...note }) => ({
    ...note,
    duration: timing(note.duration),
  }))
  return JSON.stringify(row)
}
export function sameWrittenMusic(a, b) {
  return (
    timing(a.duration) === timing(b.duration) &&
    a.events.length === b.events.length &&
    a.events.every(
      (e, i) => written(e, b.events[i]) === written(b.events[i], e),
    )
  )
}
