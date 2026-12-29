// Start restoring the library while the much larger player module downloads.
// Keep the header and the actual stage dimensions stable throughout startup.
const $ = (id) => document.getElementById(id)
const screen = $('startup')
const flat = new URL(location.href).searchParams.has('flat')
let timer, preparing = false, failed = false

function loading(message) {
  if (failed) return
  clearTimeout(timer)
  delete screen.dataset.error
  $('startupStatus').textContent = message
  $('startupActions').hidden = true
  timer = setTimeout(() => {
    $('startupActions').hidden = false
    $('light').hidden = !preparing || flat
  }, 5000)
}
function unavailable(message) {
  clearTimeout(timer)
  screen.dataset.error = ''
  $('startupStatus').textContent = message
  $('light').hidden = !preparing || flat
  $('startupActions').hidden = false
}
function chooseLibrary() {
  // Never open a device library or consume a music link on a failed cloud read
  // until the person has chosen where to work.
  return new Promise((resolve) => {
    if (failed) return
    unavailable('Couldn’t open your account. Retry or use files on this device.')
    $('useLocal').hidden = false
    $('useLocal').onclick = () => {
      $('useLocal').hidden = true
      loading('Opening local files…')
      resolve()
    }
  })
}
$('retryStudio').onclick = () => location.reload()
$('light').onclick = () => {
  const url = new URL(location.href)
  url.searchParams.set('flat', '1')
  location.assign(url)
}
export function preparingGuitar() {
  preparing = true
  loading('Preparing guitar…')
}
loading('Opening studio…')
export const library =
  import('./keep.js').then(({ openKeep }) =>
    openKeep({ onUnavailable: chooseLibrary }),
  )
const player =
  import('./playground.js')
Promise.all([library, player]).catch(() => {
  failed = true
  $('useLocal').hidden = true
  unavailable(preparing ? 'Couldn’t start the guitar.' : 'Couldn’t open the studio. Check your connection and retry.')
})
addEventListener('studio-ready', () => {
  clearTimeout(timer)
  screen.hidden = true
  delete document.body.dataset.starting
}, { once: true })
