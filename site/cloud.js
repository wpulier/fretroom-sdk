// No account client, cookies or backend traffic on the public site or in the ZIP.
const $ = (id) => document.getElementById(id)
const issue = (message) => {
  $('connectionInfo').textContent = message
}
const checked = async (query) => {
  const { data, error } = await query
  if (error) throw error
  return data
}
function add(root, tag, text, action) {
  const el = document.createElement(tag)
  el.textContent = text
  if (action)
    el.onclick = async () => {
      el.disabled = true
      try {
        await action()
      } catch (e) {
        issue(e.message)
      } finally {
        el.disabled = false
      }
    }
  root.append(el)
  return el
}

export async function cloudKeep(place) {
  const { origin, url, key } = place.cloud
  if (origin !== location.origin || location.protocol !== 'https:') return
  const { createClient } = await import(
    new URL('account.js', location.href).href
  )
  const db = createClient(url, key, {
    auth: { detectSessionInUrl: false, flowType: 'pkce' },
  })
  const panel = $('account')
  const query = new URL(location.href).searchParams
  let pending = query.get('authorization_id')
  const studio = origin + '/playground.html'
  const loginKey = 'fretroom.signIn'
  const remember = () => {
    const here = new URL(location.href).searchParams
    // Keep the location in this tab. Never send the score to the provider.
    sessionStorage.setItem(
      loginKey,
      JSON.stringify({
        pending,
        set: here.get('lesson'),
        item: here.get('item'),
        at: Date.now(),
      }),
    )
  }
  let returning
  try {
    returning = JSON.parse(sessionStorage.getItem(loginKey))
    sessionStorage.removeItem(loginKey)
    if (Date.now() - returning?.at > 15 * 60000) returning = null
  } catch {}
  if (
    place.cloud.google &&
    (query.has('code') || query.has('error') || /^#error=/.test(location.hash))
  ) {
    history.replaceState(null, '', studio)
    pending = returning?.pending
    try {
      if (!returning || !query.get('code')) throw Error()
      await checked(db.auth.exchangeCodeForSession(query.get('code')))
    } catch {
      if (returning?.set && returning.item && !pending)
        place.resumeLocal = { lesson: returning.set, item: returning.item }
      issue('Google sign-in didn’t finish. Try again or use an email code.')
      if (!$('connection').open) $('connection').showModal()
    }
  }
  const back = () =>
    location.replace(
      studio +
        (pending ? '?authorization_id=' + encodeURIComponent(pending) : ''),
    )
  const session = (await checked(db.auth.getSession())).session
  if (pending && !$('connection').open) $('connection').showModal()
  if (!session || session.user.is_anonymous) {
    add(panel, 'h3', 'Sync across devices')
    add(
      panel,
      'p',
      'Files in this browser stay here unless you choose to copy them.',
    )
    if (place.cloud.google) {
      const google = add(panel, 'button', 'Continue with Google', async () => {
        remember()
        await checked(
          db.auth.signInWithOAuth({
            provider: 'google',
            options: { redirectTo: studio },
          }),
        )
      })
      google.className = 'accent'
      add(panel, 'p', 'Or use an email code')
    }
    const email = add(panel, 'input', '')
    email.type = 'email'
    email.placeholder = 'Email address'
    email.autocomplete = 'email'
    email.setAttribute('aria-label', 'Email address')
    add(panel, 'button', 'Send code', async () => {
      if (!email.value || !email.reportValidity()) return
      await checked(db.auth.signInWithOtp({ email: email.value }))
      code.hidden = verify.hidden = false
      code.focus()
      issue('Check your email for the sign-in code.')
    })
    const code = add(panel, 'input', '')
    code.setAttribute('aria-label', 'Email code')
    code.autocomplete = 'one-time-code'
    code.inputMode = 'numeric'
    const verify = add(panel, 'button', 'Sign in', async () => {
      remember()
      await checked(
        db.auth.verifyOtp({
          email: email.value,
          token: code.value.trim(),
          type: 'email',
        }),
      )
      back()
    })
    verify.hidden = code.hidden = true
    return
  }
  const owner = session.user.id
  let closed = false
  const docs = () => db.from('fr_documents')
  const commands = () => db.from('fr_commands')
  const preferences = () => db.from('fr_preferences')
  const link = origin + '/mcp'
  add(panel, 'h3', 'Your cloud library')
  add(panel, 'p', session.user.email)
  add(
    panel,
    'p',
    'Add this connector to your assistant and authorize it. Keep this studio open for live edits.',
  )
  add(panel, 'code', link)
  add(panel, 'button', 'Copy address', () =>
    navigator.clipboard.writeText(link),
  )
  const memory = new Map()
  const dirty = new Map()
  let flushTimer,
    writing = false
  const flush = async () => {
    if (closed || writing || !dirty.size) return
    writing = true
    try {
      const rows = [...dirty].map(([key, value]) => ({ owner, key, value }))
      await checked(preferences().upsert(rows))
      for (const row of rows)
        if (dirty.get(row.key) === row.value) dirty.delete(row.key)
      if (!dirty.size) $('savedWhere').textContent = 'Synced'
    } catch {
      $('savedWhere').textContent = 'Sync pending · Reconnecting'
    } finally {
      writing = false
      if (dirty.size) flushTimer = setTimeout(flush, 3000)
    }
  }
  const prefs = {
    get: (key, fallback) => structuredClone(memory.get(key) ?? fallback),
    set(key, value) {
      if (closed) return false
      const copy = structuredClone(value)
      memory.set(key, copy)
      dirty.set(key, copy)
      clearTimeout(flushTimer)
      flushTimer = setTimeout(flush, 300)
      return true
    },
  }
  const end = () => {
    closed = true
    clearTimeout(flushTimer)
    memory.clear()
    dirty.clear()
    db.removeAllChannels()
    location.replace(studio)
  }
  db.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' || (session && session.user.id !== owner)) end()
  })
  add(panel, 'button', 'Sign out', async () => {
    await flush()
    if (dirty.size) throw Error('Wait for sync to finish before signing out.')
    await checked(db.auth.signOut({ scope: 'local' }))
    end()
  })
  const check = await checked(db.auth.getUser())
  if (check.user.id !== owner) throw Error('Sign in again.')
  for (const row of await checked(preferences().select('key,value')))
    memory.set(row.key, row.value)
  addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush()
  })
  const clients = () => db.from('fr_clients')
  const oauth = db.auth.oauth
  for (const { client_id } of await checked(clients().select('client_id'))) {
    add(panel, 'button', 'Disconnect ' + client_id.slice(0, 8), async () => {
      await checked(clients().delete().eq('client_id', client_id))
      await checked(oauth.revokeGrant({ clientId: client_id }))
      back()
    })
  }
  if (pending) {
    const request = await checked(oauth.getAuthorizationDetails(pending))
    if (request.redirect_url) location.assign(request.redirect_url)
    else {
      const block = document.createElement('div')
      panel.prepend(block)
      add(block, 'h3', 'Connect ' + request.client.name + '?')
      add(
        block,
        'p',
        'Allow this assistant to read and edit your music, save revisions and control this player. Redirect to ' +
          request.redirect_uri,
      )
      add(block, 'button', 'Allow access', async () => {
        if (request.user.id !== owner) throw Error('Account changed.')
        const { redirect_url } = await checked(
          oauth.approveAuthorization(pending, { skipBrowserRedirect: true }),
        )
        await checked(clients().upsert({ owner, client_id: request.client.id }))
        location.assign(redirect_url)
      })
      add(block, 'button', 'Deny', () =>
        checked(oauth.denyAuthorization(pending)),
      )
    }
  }
  const unpack = ({ id, rev, document }) => ({ ...document, id, rev })
  const list = async () =>
    (await checked(docs().select('*').order('id'))).map(unpack)
  const put = async ({ id, rev, name, items, created }) => {
    const document = { name, items, created }
    const q = rev
      ? docs()
          .update({ document, rev: crypto.randomUUID() })
          .eq('id', id)
          .eq('rev', rev)
      : docs().insert({ owner, id, document })
    const { data, error } = await q.select('rev').maybeSingle()
    if (error && error.code !== '23505') throw error
    return data || { conflict: true }
  }
  // Offer the exact piece from before sign-in. Only a deliberate click copies it.
  if (!pending && !place.resumeLocal && returning?.set && returning.item) {
    const local = JSON.parse(localStorage.getItem('fretroom.lessons') || '[]')
    const piece = local
      .find((set) => set.id === returning.set)
      ?.items?.find((item) => item.id === returning.item)
    if (piece) {
      const { displayName } = await import('./lesson-file.js')
      const offer = document.createElement('div')
      panel.prepend(offer)
      add(
        offer,
        'p',
        'Copy “' +
          displayName(piece.title) +
          '” to your account and keep practicing? The original stays here.',
      )
      add(offer, 'button', 'Copy and continue', async () => {
        const set = crypto.randomUUID()
        const result = await put({
          id: set,
          name: piece.title,
          created: Date.now(),
          items: [piece],
        })
        if (result.conflict)
          throw Error('Couldn’t copy this piece. Please try again.')
        for (const key of ['practice.', 'guitar.']) {
          const slot = returning.set + '/' + piece.id
          const saved = localStorage.getItem('fretroom.studio.' + key + slot)
          if (saved) prefs.set(key + set + '/' + piece.id, JSON.parse(saved))
        }
        await flush()
        location.replace(
          studio + '?' + new URLSearchParams({ lesson: set, item: piece.id }),
        )
      }).className = 'accent'
      add(offer, 'button', 'Keep in browser', () => {
        offer.remove()
        $('connection').close()
      })
      $('connection').showModal()
    }
  }
  add(panel, 'button', 'Save files from this browser…', async () => {
    const all = JSON.parse(localStorage.getItem('fretroom.lessons') || '[]')
    if (!all.length)
      return issue(
        'No music in this browser. You can open a downloaded backup.',
      )
    if (
      !confirm(
        'Copy ' +
          all.length +
          ' folders to this account? Original music stays in this browser.',
      )
    )
      return
    for (const { items, name, created } of all)
      await put({ id: crypto.randomUUID(), name, created, items })
    back()
  })
  let change,
    execute,
    busy = false
  // Compare-and-set the claim so only one connected studio executes a command.
  async function drain() {
    if (!execute || busy || closed) return
    busy = true
    try {
      const rows = await checked(
        commands()
          .select('id,command,created')
          .eq('claimed', false)
          .gt('created', new Date(Date.now() - 30000).toISOString())
          .order('created')
          .limit(16),
      )
      for (const { id, command, created } of rows) {
        if (closed || Date.parse(created) < Date.now() - 30000) continue
        const claimed = await checked(
          commands()
            .update({ claimed: true })
            .eq('id', id)
            .eq('claimed', false)
            .select('id')
            .maybeSingle(),
        )
        if (!claimed) continue
        let result
        try {
          result = { ok: true, ...(await execute(command)) }
        } catch (e) {
          result = { ok: false, error: e.message }
        }
        await checked(commands().update({ result }).eq('id', id))
      }
    } catch {
      issue('Connection interrupted. Reconnecting…')
    } finally {
      busy = false
    }
  }
  const channel = db.channel('studio-' + crypto.randomUUID())
  const watch = (table, event, fn) =>
    channel.on(
      'postgres_changes',
      { event, schema: 'public', table, filter: 'owner=eq.' + owner },
      fn,
    )
  watch('fr_commands', 'INSERT', drain)
  watch('fr_documents', '*', () => change?.())
  watch('fr_preferences', '*', ({ new: row }) => {
    if (row.key && !dirty.has(row.key)) memory.set(row.key, row.value)
  })
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      change?.()
      drain()
    }
  })
  const poll = setInterval(() => {
    change?.()
    drain()
  }, 10000)
  const clean = setInterval(() => {
    void checked(
      commands()
        .delete()
        .lt('created', new Date(Date.now() - 120000).toISOString()),
    ).catch(() => {})
  }, 60000)
  addEventListener('pagehide', (e) => {
    if (!e.persisted) {
      clearInterval(poll)
      clearInterval(clean)
      db.removeAllChannels()
    }
  })
  return {
    place,
    files: false,
    prefs,
    list,
    put,
    cloud: {
      listen(fn) {
        execute = fn
        drain()
      },
    },
    subscribe(fn) {
      change = fn
    },
    async remove(id) {
      await checked(docs().delete().eq('id', id))
    },
    async earlier(id) {
      return (
        await checked(
          db
            .from('fr_versions')
            .select('id,rev,document')
            .eq('id', id)
            .order('sequence'),
        )
      ).map((row) => ({ ...unpack(row), by: 'page' }))
    },
  }
}
