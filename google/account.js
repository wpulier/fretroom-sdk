import { initializeApp } from 'firebase/app'
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  connectAuthEmulator,
  GoogleAuthProvider,
  initializeAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'
import { welcome } from './home.js'
import { storage } from './library.js'
import { browserControl, offerConnection, supported } from './assistant.js'

const $ = (id) => document.getElementById(id)
const issue = (message) => {
  $('connectionInfo').textContent = message
}
const add = (root, tag, text, action) => {
  const el = document.createElement(tag)
  el.textContent = text
  if (action)
    el.onclick = async () => {
      el.disabled = true
      try {
        await action()
      } catch (error) {
        issue(error.message)
      } finally {
        el.disabled = false
      }
    }
  root.append(el)
  return el
}
const localMusic = () =>
  JSON.parse(localStorage.getItem('fretroom.lessons') || '[]')
const studio = '/playground.html'
const pending = 'fretroom.google.copy'
const guest = 'fretroom.guest'
// Switching libraries must rebuild the player even when only the hash changes.
const open = (hash = '') => {
  document.body.dataset.switching = ''
  document.body.dataset.starting = ''
  try { sessionStorage.removeItem(guest) } catch {}
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close()
  $('startupStatus').textContent = 'Opening studio…'
  $('startupActions').hidden = true
  $('startup').hidden = false
  history.replaceState(null, '', studio + hash)
  location.reload()
}
const intent = (hash) => ['#connect', '#reconnect'].includes(hash)
const consume = () =>
  history.replaceState(null, '', location.pathname + location.search)

function unsupported(showLibrary) {
  const dialog = add(document.body, 'dialog', '')
  dialog.className = 'studioDialog'
  dialog.setAttribute('aria-label', 'Live editing unavailable')
  add(dialog, 'h2', 'Live editing unavailable')
  add(
    dialog,
    'p',
    'This browser can’t connect your assistant directly. Ask for an Open in Fretroom link in chat to play or update music.',
  )
  add(dialog, 'button', showLibrary ? 'My Pieces' : 'Return to studio', () => {
    dialog.close()
    showLibrary?.()
  }).className = 'accent'
  dialog.addEventListener('close', () => dialog.remove(), { once: true })
  dialog.showModal()
}

function copySettings(prefs, local, target, item, targetItem = item) {
  for (const prefix of ['practice.', 'guitar.', 'played.']) {
    const old = localStorage.getItem(
      'fretroom.studio.' + prefix + local + '/' + item,
    )
    if (old) prefs.set(prefix + target + '/' + targetItem, JSON.parse(old))
  }
}

async function withTimeout(request) {
  let timer
  try {
    return await Promise.race([
      request,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Account unavailable')), 10000)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

function login(auth, panel, place) {
  const dialog = $('connection')
  const normal = 'Save your pieces and pick up where you left off on any device.'
  const heading = 'Sign in or sign up'
  dialog.classList.add('welcomeScreen')
  const title = $('connectionTitle')
  title.tabIndex = -1
  title.autofocus = true
  const nav = add(dialog, 'nav', '')
  nav.className = 'welcomeNav'
  nav.setAttribute('aria-label', 'Fretroom')
  const content = add(dialog, 'div', '')
  content.className = 'welcomeContent'
  content.append(dialog.querySelector('form'), $('connectionInfo'), panel)
  const brand = add(nav, 'div', 'Fretroom')
  brand.className = 'welcomeBrand'
  const docs = add(nav, 'a', 'Docs')
  docs.href = './guide.html'
  docs.className = 'welcomeDocs'
  let next = '#my-music',
    dismissed = false,
    signingIn = false
  // A sign-in from another tab opens the account without creating a copy
  // request. Only our own popup can request consent for this local file.
  onAuthStateChanged(auth, (user) => {
    if (user && !signingIn) open('#my-music')
  })
  issue(normal)
  const actions = add(panel, 'div', '')
  actions.className = 'actions accountActions'
  const skip = add(actions, 'button', 'Continue as guest', () => dialog.close())
  const submit = add(actions, 'button', 'Continue with Google', async () => {
    signingIn = skip.disabled = true
    const back = nav.querySelector('.homeBack')
    if (back) back.disabled = true
    actions.setAttribute('aria-busy', 'true')
    submit.lastElementChild.textContent = 'Waiting for Google…'
    issue('Finish signing in with Google, then return here.')
    // Firebase includes the current URL in the sign-in request. Strip the music,
    // query and fragment before opening the popup, even when a link is mid-import.
    const here = new URL(location.href)
    const lesson = here.searchParams.get('lesson'),
      item = here.searchParams.get('item')
    history.replaceState(null, '', studio)
    try {
      const provider = new GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      const { user } = await signInWithPopup(
        auth,
        provider,
        browserPopupRedirectResolver,
      )
      if (lesson && item)
        sessionStorage.setItem(
          pending,
          JSON.stringify({ lesson, item, uid: user.uid, at: Date.now() }),
        )
      open(next)
    } catch (error) {
      history.replaceState(null, '', here.href)
      if (auth.currentUser) return open(next)
      signingIn = skip.disabled = false
      if (back) back.disabled = false
      actions.removeAttribute('aria-busy')
      submit.lastElementChild.textContent = 'Continue with Google'
      issue(
        error.code === 'auth/popup-blocked'
          ? 'Allow pop-ups for Fretroom, then try again.'
          : 'Google sign-in didn’t finish. Your music is still on this device.',
      )
    }
  })
  submit.className = 'googleButton'
  submit.innerHTML = `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 18 18">
    <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.91c1.71-1.58 2.69-3.9 2.69-6.62Z"/>
    <path fill="#34A853" d="M9 18c2.43 0 4.47-.81 5.96-2.18l-2.91-2.26c-.81.54-1.84.86-3.05.86-2.34 0-4.33-1.58-5.04-3.71H.95v2.33A9 9 0 0 0 9 18Z"/>
    <path fill="#FBBC05" d="M3.96 10.71A5.4 5.4 0 0 1 3.68 9c0-.59.1-1.17.28-1.71V4.96H.95a9 9 0 0 0 0 8.08l3.01-2.33Z"/>
    <path fill="#EA4335" d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.58A8.65 8.65 0 0 0 9 0 9 9 0 0 0 .95 4.96l3.01 2.33C4.67 5.16 6.66 3.58 9 3.58Z"/>
  </svg><span>Continue with Google</span>`
  actions.prepend(submit)
  dialog.addEventListener('close', () => {
    if (signingIn || dialog.open) return
    dismissed = intent(next)
    next = '#my-music'
    $('connectionTitle').textContent = heading
    skip.textContent = 'Continue as guest'
    try { sessionStorage.setItem(guest, '1') } catch {}
    issue(normal)
  })
  // A direct music link always wins. A guest can reload and keep practicing
  // in this tab without seeing the welcome screen again.
  let returning = false
  try { returning = !!sessionStorage.getItem(guest) } catch {}
  const wantsLibrary = ['#my-music', '#my-pieces'].includes(location.hash)
  if (!location.search && (wantsLibrary || (!returning && !location.hash))) {
    if (wantsLibrary) consume()
    place.welcome = (keep) => new Promise((enter) => {
      if (wantsLibrary) title.textContent = 'Open My Pieces'
      else welcome(dialog, keep)
      dialog.addEventListener('close', enter, { once: true })
      dialog.showModal()
      title.focus()
    })
  }
  place.onStudio = () => {
    const prompt = (hash) => {
      if (intent(hash) && !supported()) return unsupported()
      next = hash === '#session-ended' ? '#my-music' : hash
      $('connectionTitle').textContent = intent(hash)
        ? 'Sign in to connect your assistant'
        : hash === '#session-ended'
          ? 'Sign in again'
          : 'Open My Pieces'
      issue(
        intent(hash)
          ? 'Continue with Google, then choose whether to let your assistant edit music in this tab.'
          : hash === '#session-ended'
            ? 'Your session ended. Sign in to return to your music.'
            : normal,
      )
      skip.textContent = intent(hash) ? 'Not now' : 'Continue as guest'
      dialog.showModal()
      title.focus()
    }
    offerConnection(() => {
      if (dismissed) return 'declined'
      if (document.querySelector('dialog[open]')) return 'busy'
      prompt('#connect')
      return 'approval_required'
    })
    return (hash) => {
      if (
        !intent(hash) &&
        !['#my-music', '#my-pieces'].includes(hash) &&
        hash !== '#session-ended'
      )
        return false
      consume()
      prompt(hash)
      return true
    }
  }
}

// Keep the choice inside the account library. A single local piece belongs in
// My Pieces, and never needs a new named set or a redirect to a score.
function offerCopy(storage, space, uid) {
  let requested
  try {
    requested = JSON.parse(sessionStorage.getItem(pending))
    sessionStorage.removeItem(pending)
  } catch {}
  if (requested?.uid !== uid || Date.now() - requested.at > 900000) return
  const { lesson, item } = requested
  let piece
  try {
    piece = localMusic()
      .find((s) => s.id === lesson)
      ?.items.find((p) => p.id === item)
  } catch {}
  if (!piece) return
  if (space.hasCopy(piece)) return
  $('shelfPlace').textContent =
    'Signed in · This piece is still on this device.'
  const box = add($('libraryPrompts'), 'section', '')
  box.className = 'accountCard'
  add(box, 'h3', 'Save “' + space.displayName(piece.title || 'this piece') + '” to My Pieces?')
  const message = add(
    box,
    'p',
    'Include your practice settings and keep the original on this device.',
  )
  message.setAttribute('role', 'status')
  const actions = add(box, 'div', '')
  actions.className = 'actions'
  const dismiss = () => {
    if (!box.isConnected) return
    box.remove()
    if (!$('libraryPrompts').childElementCount) $('access').close()
    if (!savedId)
      $('shelfPlace').textContent = 'This piece is saved in this browser.'
    space.refreshLibrary()
  }
  $('access').addEventListener('close', dismiss, { once: true })
  $('access').showModal()
  const skip = add(actions, 'button', 'Keep in browser', dismiss)
  let savedId
  add(actions, 'button', 'Save to My Pieces', async () => {
    skip.disabled = true
    try {
      if (!savedId) {
        const doc = space.read('music') ?? {
          id: 'music',
          name: 'My Pieces',
          created: Date.now(),
          items: [],
        }
        const id = doc.items.some((p) => p.id === item)
          ? crypto.randomUUID()
          : item
        doc.items.push({ ...piece, id })
        await space.publish(doc, id, false)
        savedId = id
      }
      copySettings(storage.prefs, lesson, 'music', item, savedId)
      // Resume the version the person just chose to bring into their account.
      await space.openPiece('music', savedId)
      await storage.settle()
      dismiss()
    } catch (error) {
      message.textContent = error.message
    } finally {
      skip.disabled = false
    }
  }).className = 'accent'
}

export async function connect(place) {
  const panel = $('account')
  const app = initializeApp(place.cloud.settings)
  // No popup resolver, Firestore listener or analytics on the signed-out path.
  const auth = initializeAuth(app, { persistence: browserLocalPersistence })
  if (__EMULATOR__)
    connectAuthEmulator(auth, 'http://127.0.0.1:9191', {
      disableWarnings: true,
    })
  await withTimeout(auth.authStateReady())
  const user = auth.currentUser
  if (!user) return login(auth, panel, place)
  let signingOut = false
  const logout = async () => {
    signingOut = true
    try {
      await signOut(auth)
    } catch (error) {
      signingOut = false
      throw error
    }
    open()
  }
  if (
    !user.emailVerified ||
    !user.providerData.some((p) => p.providerId === 'google.com')
  ) {
    await logout()
    return
  }

  const db = getFirestore(app)
  if (__EMULATOR__) connectFirestoreEmulator(db, '127.0.0.1', 8189)
  let waitingToSignOut = false, sync
  const store = storage(db, user.uid, (text) => {
    $('savedWhere').textContent = text === 'Synced' ? '' : text
    $('shelfPlace').textContent = text
    if (sync) sync.textContent = text
    if (waitingToSignOut && !store.pending()) {
      waitingToSignOut = false
      issue('Changes saved. You can sign out now.')
    }
  })
  // Observe the account before reading data. A different tab can end this
  // session even while the first snapshots are in flight.
  const ownsSession = () => auth.currentUser?.uid === user.uid
  let initial, cloud
  const stop = onAuthStateChanged(auth, (current) => {
    if (current?.uid === user.uid) return
    cloud?.disconnect()
    store.close()
    if (!signingOut) open(current ? '#my-music' : '#session-ended')
  })
  try {
    initial = await withTimeout(store.start())
    if (!ownsSession()) throw Error('Account changed.')
  } catch (error) {
    stop()
    store.close()
    if (ownsSession()) add(panel, 'button', 'Sign out', logout)
    throw error
  }
  try {
    const request = JSON.parse(sessionStorage.getItem(pending))
    place.importing = request?.uid === user.uid && Date.now() - request.at <= 900000
  } catch {}
  cloud = browserControl(panel, add, issue, ownsSession)
  $('connection').classList.add('profileScreen')
  const identity = add(panel, 'section', '')
  identity.className = 'identity'
  if (user.displayName) add(identity, 'strong', user.displayName)
  add(identity, 'span', user.email)
  sync = add(identity, 'small', store.syncState())
  sync.setAttribute('role', 'status')
  const offline = add(panel, 'a', 'Practice offline')
  offline.href = './guide.html#space'
  offline.target = '_blank'
  offline.rel = 'noopener'
  const copy = add(panel, 'button', 'Save files from this browser…', async () => {
    const sets = localMusic()
    if (!sets.length)
      return issue(
        'No music in this browser. Drop a backup file onto the studio to open it.',
      )
    if (
      !confirm(
        'Copy your music and practice settings to ' +
          user.email +
          '? Originals stay on this device.',
      )
    )
      return
    let imported = 0
    const deviceKey = 'fretroom.import.device'
    const device =
      localStorage.getItem(deviceKey) || crypto.randomUUID().slice(0, 8)
    localStorage.setItem(deviceKey, device)
    for (const { id, name, items, created } of sets) {
      // On retry, never replace a piece already changed on another device.
      const target = 'local-' + device + '-' + id
      const result = await store.put({ id: target, name, items, created })
      if (result.conflict) continue
      imported++
      for (const item of items) copySettings(store.prefs, id, target, item.id)
    }
    await store.settle()
    if (imported) open('#my-music')
    else
      issue(
        'These files are already in your account.',
      )
  })
  try { copy.hidden = !localStorage.getItem('fretroom.lessons') } catch { copy.hidden = true }
  let flushEdits
  add(panel, 'button', 'Sign out', async () => {
    try {
      await store.settle(flushEdits)
    } catch (error) {
      waitingToSignOut = store.pending()
      throw error
    }
    await logout()
  }).className = 'signOut'
  place.onStudio = (space) => {
    flushEdits = space.leave
    cloud.ready(space)
    offerCopy(store, space, user.uid)
    const home = !location.search && !location.hash
    if (home) space.showLibrary()
    return (hash) => {
      if (!intent(hash) && !['#my-music', '#my-pieces'].includes(hash))
        return false
      consume()
      if (!intent(hash)) space.showLibrary()
      else if (!supported()) unsupported(space.showLibrary)
      else cloud.request(hash === '#reconnect')
      return true
    }
  }
  addEventListener('pagehide', () => {
    void store.flush()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void store.flush()
  })
  addEventListener('beforeunload', (event) => {
    if (signingOut || !ownsSession()) return
    flushEdits?.()
    if (store.pending()) {
      void store.flush()
      event.preventDefault()
      event.returnValue = true
    }
  })
  return { ...store, initial, place, files: false, cloud }
}
