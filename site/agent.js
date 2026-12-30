import { invitation, instructions, studio } from './handoff.js'

const $ = (id) => document.getElementById(id)
const modal = $('agentDialog')
const prompt = $('prompt')
const tip = $('copyTip').textContent
const label = $('copyLabel')
const original = label.textContent
let demo, timer
function preview(full = false) {
  prompt.classList.toggle('full', full)
  prompt.value = full ? instructions({ demo }) : invitation({ demo })
  $('copyTip').textContent = tip
  $('copyInside').textContent = full ? 'Copy full instructions' : 'Copy guitar guide'
  $('copyFullInside').hidden = full
}
function ready() {
  preview()
  const save = $('savePrompt')
  if (save.href) URL.revokeObjectURL(save.href)
  save.href = URL.createObjectURL(
    new Blob([instructions({ demo })], { type: 'text/markdown' }),
  )
}
ready()
document.addEventListener('click', (event) => {
  if (event.target.closest('[data-clip], [data-kind], [data-style]')) {
    const example = new URL($('openDemo').href)
    demo = studio + example.search + example.hash
    ready()
  }
})
function show(full = false) {
  preview(full)
  if (!modal.open) modal.showModal()
}
$('showPrompt').onclick = () => show()
function reset() {
  clearTimeout(timer)
  label.textContent = original
  label.style.removeProperty('inline-size')
}
async function copy(full = false) {
  try {
    await navigator.clipboard.writeText(
      full ? instructions({ demo }) : invitation({ demo }),
    )
    if (modal.open) modal.close()
    $('copyResult').hidden = false
    $('linkHelp').hidden = full
    $('copied').textContent = full
      ? 'Full instructions copied. Paste them into your chat.'
      : 'Paste into ChatGPT, Claude or Codex. Ask for a lesson, then open the Fretroom link.'
    label.style.inlineSize = label.getBoundingClientRect().width + 'px'
    label.textContent = 'Copied ✓'
    clearTimeout(timer)
    timer = setTimeout(reset, 2200)
  } catch {
    reset()
    $('copyResult').hidden = true
    show(full)
    $('copyTip').textContent =
      'Clipboard unavailable. Copy the selected text or download the full instructions.'
    prompt.focus()
    prompt.select()
  }
}
window.addEventListener('pagehide', reset)
$('copyAgent').onclick = () => copy()
$('copyInside').onclick = () => copy(prompt.classList.contains('full'))
$('copyFull').onclick = $('copyFullInside').onclick = () => copy(true)
if (location.hash === '#agent') show()
