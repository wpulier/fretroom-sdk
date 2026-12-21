export function lessonFor(title, cues) {
  return {
    version: 2,
    id: 'demo',
    title,
    steps: [{ id: 'start', title, cues }],
  }
}
export function saveLesson(doc) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }),
  )
  link.download = 'guitar-lesson.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
