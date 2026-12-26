import { labPrograms, motionPrograms, playgroundURL } from './workspace.js?v=28d77e62b936'
for (const [group, entries] of [
  ['guitar', labPrograms],
  ['motion', motionPrograms],
]) {
  const section = document.getElementById(group)
  for (const [key, name, description] of entries) {
    const row = document.createElement('a')
    row.href = playgroundURL(key, group === 'motion')
    const label = document.createElement('strong')
    label.textContent = name
    const detail = document.createElement('span')
    detail.textContent = description
    row.append(label, detail)
    section.append(row)
  }
}
