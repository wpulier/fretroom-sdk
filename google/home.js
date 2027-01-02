import { invitation } from '../site/handoff.js'
import { copyMessage, setup } from '../site/ask.js'

// Only the signed-out landing page gets these actions. Shared scores, consent
// requests and an open studio keep their own destination and sign-in flow.
export function welcome(dialog, keep) {
  const { place } = keep
  const find = (selector) => dialog.querySelector(selector)
  const title = find('#connectionTitle')
  const info = find('#connectionInfo')
  const account = find('#account')
  const nav = find('.welcomeNav')
  const home = document.createElement('div')
  home.className = 'homeActions'
  home.innerHTML = `
    <div id="learn">
      <button class="accent" id="startUpload">Upload song</button>
      <button id="startChat">Copy for agent</button>
      <p id="guestInfo"><button id="openGuest">Continue as guest</button> · <button id="sync">Sign in to sync</button></p>
    </div>
    <div id="offline" hidden>
      <a class="button accent" id="downloadPlayer" download>Download player (.zip)</a>
      <p>Unzip the file. In the Fretroom-lessons folder, run <code>python3 start.py</code> or <code>py start.py</code> on Windows. Open the address it prints.</p>
      <button id="setupPlayer">Copy setup for agent</button>
      <p id="setupStatus" role="status">For an agent running on your computer.</p>
    </div>`
  account.after(home)
  const signIn = document.createElement('button')
  signIn.textContent = 'Sign in'
  nav.append(signIn)
  const footer = document.createElement('div')
  footer.className = 'welcomeFoot'
  footer.innerHTML = '<button>Practice offline</button>'
  dialog.append(footer)
  const back = document.createElement('button')
  back.className = 'homeBack'
  back.textContent = 'Back to home'
  nav.append(back)

  const download = find('#downloadPlayer')
  download.href = new URL(place.zip, location.href)
  const url = new URL('playground.html', location.href).href
  const copy = find('#startChat')
  let state

  function view(next) {
    state = next
    const login = next === 'login'
    const learn = next === 'learn'
    account.hidden = !login
    home.hidden = login
    find('#learn').hidden = !learn
    find('#offline').hidden = next !== 'offline'
    signIn.hidden = !learn
    footer.hidden = !learn
    back.hidden = learn
    if (learn) {
      title.textContent = 'What do you want to play?'
      info.textContent = 'Open Fretroom JSON or six-line TAB, or copy a prompt to ask your agent for a song.'
    } else if (login) {
      title.textContent = 'Sign in or sign up'
      info.textContent = 'Save your music and practice settings across devices. You choose which guest files to bring over.'
    } else {
      title.textContent = 'Practice offline'
      info.textContent = 'Play and save files on this computer without signing in. You’ll need Python 3.9 or newer.'
    }
    if (dialog.open) title.focus()
  }
  find('#startUpload').onclick = () => {
    place.openUpload = true
    dialog.close()
  }
  // A repeat copy can target the same unchanged, blank guest file. Always
  // construct an empty payload here. Never copy a prior project from storage.
  copy.onclick = async () => {
    copy.disabled = true
    try {
      const files = await keep.list()
      const saved = keep.prefs.get('agentDraft')
      const previous = saved && files.find((file) =>
        file.id === saved.set && file.rev === saved.rev && file.items?.length === 1 &&
        file.items[0].id === saved.id && file.items[0].draft === true)
      const names = new Set(files.map((file) => file.name))
      let title = 'Untitled'
      for (let n = 2; names.has(title); n++) title = 'Untitled ' + n
      if (previous) title = previous.name
      const set = previous?.id ?? 'file-' + crypto.randomUUID()
      const piece = {
        id: previous?.items[0].id ?? 'item-' + crypto.randomUUID(), title, draft: true, play: 'notes',
        frets: Array(6).fill(null),
      }
      const { rev } = previous ?? await keep.put({ id: set, name: title, created: Date.now(), items: [piece] }, true)
      keep.prefs.set('agentDraft', { set, id: piece.id, rev })
      const ok = await copyMessage(invitation({
        url, piece, target: { set, fileName: title, pieceId: piece.id, rev },
      }))
      if (!ok) await new Promise((resolve) =>
        document.getElementById('manual').addEventListener('close', resolve, { once: true }))
      place.resumeLocal = new URLSearchParams({ lesson: set, item: piece.id }).toString()
      place.copiedVersion = ok
      dialog.close()
    } catch (error) {
      info.textContent = error.message
      copy.disabled = false
    }
  }
  find('#setupPlayer').onclick = async () => {
    const ok = await copyMessage(setup({ ...place, zip: download.href, connect: false }))
    if (state !== 'offline') return
    find('#setupStatus').textContent = ok
      ? 'Copied. Paste into an agent on your computer to start the player.'
      : 'Copy the selected text into an agent on your computer.'
  }
  find('#openGuest').onclick = () => dialog.close()
  signIn.onclick = find('#sync').onclick = () => view('login')
  footer.querySelector('button').onclick = () => view('offline')
  back.onclick = () => view('learn')
  dialog.oncancel = (event) => {
    if (state !== 'learn') {
      event.preventDefault()
      if (!back.disabled) view('learn')
    }
  }
  dialog.addEventListener('close', () => {
    state = undefined
    dialog.oncancel = null
    account.hidden = false
    for (const node of [home, footer, back, signIn]) node.remove()
  }, { once: true })
  view('learn')
}
