import assert from 'node:assert/strict'
import { initializeApp, deleteApp } from 'firebase/app'
import {
  initializeAuth,
  connectAuthEmulator,
  signInWithCredential,
  GoogleAuthProvider,
  signInAnonymously,
} from 'firebase/auth'
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  getDoc,
  setDoc,
  getDocs,
  collection,
} from 'firebase/firestore'
import { storage } from '../library.js'
const apps = []
async function client(id) {
  const app = initializeApp(
    { projectId: 'demo-fretroom', apiKey: 'demo-only' },
    id,
  )
  apps.push(app)
  const auth = initializeAuth(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9191', { disableWarnings: true })
  const db = getFirestore(app)
  connectFirestoreEmulator(db, '127.0.0.1', 8189)
  if (id === 'anonymous') await signInAnonymously(auth)
  else if (id !== 'guest')
    await signInWithCredential(
      auth,
      GoogleAuthProvider.credential(
        JSON.stringify({
          sub: id,
          email: id + '@example.test',
          email_verified: true,
        }),
      ),
    )
  return { db, uid: auth.currentUser?.uid }
}

try {
  const { db, uid } = await client('owner')
  const keep = storage(db, uid, () => {})
  const piece = { id: 'music', created: Date.now(), name: 'Owner', items: [] }
  const { rev } = await keep.put(piece)
  await keep.put({ ...piece, rev, name: 'Updated' })
  assert.equal((await keep.earlier('music')).length, 2)
  keep.prefs.set('practice.music/p', { speed: 0.6 })
  await keep.settle()
  const denied = (task) =>
    assert.rejects(task, (e) => e.code === 'permission-denied')
  const path = ['users', uid, 'music', 'k-music']
  for (const id of ['guest', 'anonymous', 'second']) {
    const other = await client(id)
    await denied(getDoc(doc(other.db, ...path)))
    await denied(getDocs(collection(other.db, 'users', uid, 'preferences')))
    await denied(getDocs(collection(other.db, ...path, 'history')))
    await denied(
      setDoc(doc(other.db, 'users', uid, 'preferences', 'k-secret'), {
        value: 'bad',
      }),
    )
    if (id === 'anonymous')
      await denied(
        setDoc(doc(other.db, 'users', other.uid, 'preferences', 'k-test'), {
          value: 'no',
        }),
      )
  }
  await denied(
    setDoc(doc(db, ...path), {
      sequence: 99,
      rev: crypto.randomUUID(),
      body: '{}',
    }),
  )
  await keep.remove('music')
  assert.equal((await getDocs(collection(db, ...path, 'history'))).size, 0)
  keep.close()
  console.log('PASS Firestore ownership and revision rules')
} finally {
  await Promise.all(apps.map(deleteApp))
}
