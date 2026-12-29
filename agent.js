// The text for somebody's agent, and the button that copies it. It reads nothing from the
// page and nothing from the clipboard.
import { invitation } from './ask.js?v=20d24730701d'

const $ = (id) => document.getElementById(id)
const modal = $('agentDialog')
// The folder that this very website has, with its digest.
const ready = fetch('space.json', { cache: 'no-cache' })
  .then((answer) => answer.json())
  .then(({ version, zip, sha256 }) => {
    const text = invitation({
      ...{ version, sha256 },
      zip: new URL(zip, location.href).href,
    })
    $('prompt').value = text
    $('savePrompt').href = URL.createObjectURL(
      new Blob([text], { type: 'text/markdown' }),
    )
    return text
  })
// Whoever presses the button hears about it when that did not work.
ready.catch(() => {})
function show() {
  if (!modal.open) modal.showModal()
}
$('showPrompt').onclick = show
const label = $('copyLabel')
const originalLabel = label.textContent
let timeout
function resetCopy() {
  clearTimeout(timeout)
  label.textContent = originalLabel
  label.style.removeProperty('inline-size')
  $('copied').textContent = ''
}
async function copy() {
  try {
    await navigator.clipboard.writeText(await ready)
    if (modal.open) modal.close()
    $('copied').textContent =
      'Copied. Paste it into your agent and say what you want to learn.'
    // Reserve exactly the measured label width while showing the shorter confirmation.
    label.style.inlineSize = label.getBoundingClientRect().width + 'px'
    label.textContent = 'Copied ✓'
    clearTimeout(timeout)
    timeout = setTimeout(resetCopy, 2200)
  } catch {
    resetCopy()
    show()
    $('copyTip').textContent = $('prompt').value
      ? 'Clipboard unavailable. Copy the selected text or save the Markdown file.'
      : 'This text could not be loaded. Load the page again.'
    $('prompt').focus()
    $('prompt').select()
  }
}
window.addEventListener('pagehide', resetCopy)
$('copyAgent').onclick = $('copyInside').onclick = copy
if (new URL(location.href).hash === '#agent') show()
