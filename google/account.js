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
import { storage } from './library.js'
import { browserControl } from './assistant.js'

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
const open = (lesson, item) =>
  location.replace(
    studio +
      (lesson && item ? '?' + new URLSearchParams({ lesson, item }) : ''),
  )

function copySettings(prefs, local, target, item) {
  for (const prefix of ['practice.', 'guitar.', 'played.']) {
    const old = localStorage.getItem(
      'fretroom.studio.' + prefix + local + '/' + item,
    )
    if (old) prefs.set(prefix + target + '/' + item, JSON.parse(old))
  }
}

function login(auth, panel) {
  issue('Sign in to sync music and practice settings across devices.')
  add(panel, 'button', 'Continue with Google', async () => {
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
      open()
    } catch (error) {
      history.replaceState(null, '', here.href)
      if (auth.currentUser) return open()
      issue(
        error.code === 'auth/popup-blocked'
          ? 'Allow pop-ups for Fretroom and try again. You can keep playing locally.'
          : 'Google sign-in didn’t finish. Your music is still on this device.',
      )
    }
  }).className = 'accent'
  add(
    panel,
    'p',
    'Music on this device stays here unless you choose to copy it.',
  )
}

function offerCopy(storage, panel, uid) {
  let requested
  try {
    requested = JSON.parse(sessionStorage.getItem(pending))
    sessionStorage.removeItem(pending)
  } catch {}
  if (requested?.uid !== uid || Date.now() - requested.at > 900000) return
  const { lesson, item } = requested
  const piece = localMusic()
    .find((s) => s.id === lesson)
    ?.items.find((p) => p.id === item)
  if (!piece) return
  const box = document.createElement('div')
  panel.prepend(box)
  add(
    box,
    'p',
    'Copy “' +
      (piece.title || 'this piece') +
      '” and your practice settings to your account? The original stays on this device.',
  )
  const id = crypto.randomUUID()
  let saved = false
  add(box, 'button', 'Copy and continue', async () => {
    if (!saved) {
      const result = await storage.put({
        id,
        name: piece.title || 'My Music',
        created: Date.now(),
        items: [piece],
      })
      if (result.conflict)
        throw Error('Check My Music for this piece before trying again.')
      saved = true
    }
    copySettings(storage.prefs, lesson, id, item)
    await storage.settle()
    open(id, item)
  }).className = 'accent'
  add(box, 'button', 'Keep local', () => {
    box.remove()
    $('connection').close()
  })
  if (!$('connection').open) $('connection').showModal()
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
  await auth.authStateReady()
  const user = auth.currentUser
  if (!user) return login(auth, panel)
  const logout = async () => {
    await signOut(auth)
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
  const store = storage(db, user.uid, (text) => {
    $('savedWhere').textContent = text
  })
  let timeout
  try {
    await Promise.race([
      store.start(),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(Error('Account unavailable')), 8000)
      }),
    ])
  } catch (error) {
    store.close()
    add(panel, 'button', 'Sign out', logout)
    throw error
  } finally {
    clearTimeout(timeout)
  }
  const cloud = browserControl(
    panel,
    add,
    issue,
    () => auth.currentUser?.uid === user.uid,
  )
  onAuthStateChanged(auth, (current) => {
    if (current?.uid !== user.uid) {
      cloud.disconnect()
      store.close()
      open()
    }
  })
  add(panel, 'p', user.email)
  add(panel, 'button', 'Import local music', async () => {
    const sets = localMusic()
    if (!sets.length)
      return issue(
        'No music in this browser. Use Open music to import a backup.',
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
    if (imported) open()
    else
      issue(
        'These sets were already imported. Your account copies are unchanged.',
      )
  })
  add(panel, 'button', 'Sign out', async () => {
    await store.settle()
    await logout()
  })
  offerCopy(store, panel, user.uid)
  addEventListener('pagehide', () => {
    void store.flush()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void store.flush()
  })
  addEventListener('beforeunload', (event) => {
    if (store.pending()) {
      void store.flush()
      event.preventDefault()
      event.returnValue = true
    }
  })
  return { ...store, place, files: false, cloud }
}
