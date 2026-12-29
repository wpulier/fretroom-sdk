import { invitation } from './ask.js?v=1cc7877777a8'

const $ = (id) => document.getElementById(id)
const modal = $('agentDialog')
let demo, timer, previous
function ready() {
  const text = invitation({ demo })
  if (previous !== text) {
    previous = $('prompt').value = text
    if ($('savePrompt').href) URL.revokeObjectURL($('savePrompt').href)
    $('savePrompt').href = URL.createObjectURL(
      new Blob([text], { type: 'text/markdown' }),
    )
  }
  return text
}
ready()
document.addEventListener('click', (event) => {
  if (event.target.closest('[data-clip], [data-kind], [data-style]')) {
    demo = $('openDemo').href
    ready()
  }
})
function show() {
  if (!modal.open) modal.showModal()
}
$('showPrompt').onclick = show
const label = $('copyLabel')
const original = label.textContent
function reset() {
  clearTimeout(timer)
  label.textContent = original
  label.style.removeProperty('inline-size')
}
async function copy() {
  try {
    await navigator.clipboard.writeText(ready())
    if (modal.open) modal.close()
    $('copied').textContent =
      'Copied! Paste into ChatGPT, Claude or Codex and ask for anything you’d like to play.'
    label.style.inlineSize = label.getBoundingClientRect().width + 'px'
    label.textContent = 'Copied ✓'
    clearTimeout(timer)
    timer = setTimeout(reset, 2200)
  } catch {
    reset()
    $('copied').textContent = ''
    show()
    $('copyTip').textContent =
      'Clipboard unavailable. Copy the selected text or save the Markdown file.'
    $('prompt').focus()
    $('prompt').select()
  }
}
window.addEventListener('pagehide', reset)
$('copyAgent').onclick = $('copyInside').onclick = copy
if (location.hash === '#agent') show()
