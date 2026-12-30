import { invitation, instructions } from '../site/handoff.js'
import { copyMessage, setup } from '../site/ask.js'

// Only the signed-out landing page gets these actions. Shared scores, consent
// requests and an open studio keep their own destination and sign-in flow.
export function welcome(dialog, place) {
  const find = (selector) => dialog.querySelector(selector)
  const title = find('#connectionTitle')
  const info = find('#connectionInfo')
  const account = find('#account')
  const nav = find('.welcomeNav')
  const home = document.createElement('div')
  home.className = 'homeActions'
  home.innerHTML = `
    <div id="learn">
      <button class="accent" id="startChat">Copy for agent</button>
      <button id="openGuest">Continue as guest</button>
      <p id="guestInfo">Saved in this browser. <button id="sync">Sign in to sync</button></p>
      <div id="chatHelp" hidden>
        <a href="./playground.html#paste">Paste a reply</a>
        <button id="fullGuide">Copy full instructions</button>
      </div>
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
  const full = find('#fullGuide')
  const help = find('#chatHelp')
  const nextStep = 'Paste into ChatGPT, Claude or Codex. Try “Help me switch chords.” Open the link to play.'
  let state, copied = false, timer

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
      title.textContent = 'Learn guitar with your AI.'
      info.textContent = copied
        ? nextStep
        : 'Copy a message for ChatGPT, Claude or Codex. Ask for a lesson and play along with a 3D guitar.'
    } else if (login) {
      title.textContent = 'Sign in or sign up'
      info.textContent = 'Save your music and practice settings across devices. You choose which guest files to bring over.'
    } else {
      title.textContent = 'Practice offline'
      info.textContent = 'Play and save files on this computer without signing in. You’ll need Python 3.9 or newer.'
    }
    if (dialog.open) title.focus()
  }
  async function copyGuide(long) {
    const ok = await copyMessage(long ? instructions({ url, google: true }) : invitation({ url }))
    if (state !== 'learn') return
    copied = true
    find('#guestInfo').hidden = true
    help.hidden = false
    info.textContent = nextStep
    if (!ok) return
    clearTimeout(timer)
    copy.textContent = long ? 'Copy for agent' : 'Message copied'
    full.textContent = long ? 'Instructions copied' : 'Copy full instructions'
    timer = setTimeout(() => {
      copy.textContent = 'Copy for agent'
      full.textContent = 'Copy full instructions'
    }, 2600)
  }
  copy.onclick = () => copyGuide(false)
  full.onclick = () => copyGuide(true)
  find('#setupPlayer').onclick = async () => {
    const ok = await copyMessage(setup({ ...place, zip: download.href, connect: false }))
    if (state !== 'offline') return
    find('#setupStatus').textContent = ok
      ? 'Copied. Paste into an agent on your computer to start the player.'
      : 'Copy the selected text into an agent on your computer.'
  }
  // This may already be /playground.html. Let studio startup consume the
  // paste intent even when clicking the link would only change the hash.
  find('#chatHelp a').onclick = (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    history.replaceState(null, '', event.currentTarget.href)
    dialog.close()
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
    clearTimeout(timer)
    dialog.oncancel = null
    account.hidden = false
    for (const node of [home, footer, back, signIn]) node.remove()
  }, { once: true })
  view('learn')
}
