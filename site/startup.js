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
    unavailable('Couldn’t reach your account. Retry or continue with files saved in this browser.')
    $('useLocal').hidden = false
    $('useLocal').onclick = () => {
      $('useLocal').hidden = true
      loading('Opening studio…')
      resolve()
    }
  })
}
// Nothing in the markup assumes a session. Only start.py sets files=true.
// On the hosted home screen the account is usable before 3D finishes loading.
async function account(keep) {
  const { place, cloud, files } = keep
  const button = $('connect')
  const dialog = $('connection')
  let mode, label, title, info
  if (cloud) {
    mode = 'account'
    label = 'Account'
    title = 'Your account'
  } else if (files) {
    mode = 'server'
    label = 'Local'
    title = 'Local player'
    info = 'Music is saved on this computer.'
  } else if (place.offline) {
    mode = 'offline'
    label = 'Reconnect'
    title = 'Account unavailable'
    info = 'Your changes stay in this browser. Reload to reconnect.'
    const retry = $('retryStudio').cloneNode(true)
    retry.removeAttribute('id')
    retry.onclick = () => location.reload()
    $('account').prepend(retry)
  } else if (place.cloud) {
    mode = 'signed-out'
    label = 'Sign in'
    title = 'Sign in or sign up'
  } else {
    mode = 'browser'
    label = 'Browser'
    title = 'This browser'
    info = place.temporary
      ? 'Storage is unavailable. Download your music before closing this tab.'
      : 'Music is saved in this browser. Download a backup before changing devices.'
  }
  button.dataset.session = dialog.dataset.session = mode
  button.textContent = label
  $('connectionTitle').textContent = title
  if (info) $('connectionInfo').textContent = info
  button.onclick = () => dialog.showModal()
  if (place.welcome) {
    clearTimeout(timer)
    $('startupActions').hidden = true
    await place.welcome(keep)
    if (document.body.hasAttribute('data-switching')) return new Promise(() => {})
    loading('Opening studio…')
  }
  if (place.cloud?.settings && !location.search && !location.hash)
    button.dataset.available = 'true'
  return keep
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
    openKeep({ onUnavailable: chooseLibrary }).then(account),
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
  if (document.body.hasAttribute('data-switching')) return
  screen.hidden = true
  delete document.body.dataset.starting
}, { once: true })
