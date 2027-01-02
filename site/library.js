import { looksMusical, strictMusic, suggestPosition, tuningOf, sheetTiming } from './import-music.js'
import { chordsIn } from './harmony.js'
import { parseUpload, sourceFile } from './import-source.js'
import { createMusicPiece } from './sdk/guitar.js'
import { copyMessage, invitation, setup } from './ask.js'
import { isInstructions, startsTab } from './handoff.js'
import { content, displayName, fromFile, placeholderTitle, toFile, variation } from './lesson-file.js'

const $ = (id) => document.getElementById(id)
const uid = () => 'p-' + crypto.getRandomValues(new Uint32Array(3)).join('-')
const ref = (set, id) => set + '/' + id
function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}
function download(doc, name) {
  const a = element('a')
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }),
  )
  a.download = String(name || 'Music').replace(/[^\w-]+/g, '-') + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
export async function copyText(text, toast, message = 'Copied! Paste into ChatGPT, Claude or Codex.') {
  if (await copyMessage(text)) toast(message)
}

// Pieces keep their original storage coordinates through renames and moves.
// Linking an existing lesson to a folder keeps its original score and history.
export async function installLibrary(space, app, keep) {
  const { toast, prefs } = space
  const dialog = $('musicDialog'),
    shelf = $('shelf')
  const place = keep.place.temporary
    ? 'Temporary session'
    : keep.cloud
      ? 'Synced'
      : keep.files
        ? 'Saved on this computer'
        : 'Saved in this browser'
  $('shelfPlace').textContent =
    place + (keep.cloud ? '' : ' · Download a backup before changing devices.')
  if (keep.place.temporary) {
    $('shelfPlace').textContent =
      'Storage blocked. Download any music you want to keep before closing this tab.'
    toast(
      'Storage blocked. You can still play and download your music.',
      undefined,
      undefined,
      true,
    )
  }
  const get = () =>
    prefs.get('library', { favorites: [], archived: [], groups: [] })
  const store = (data) => {
    if (!prefs.set('library', data))
      throw Error('Storage unavailable. Download a backup.')
    space.draw()
  }
  const entries = () =>
    space.library().flatMap((set) =>
      set.pieces.map((p) => ({
        ...p,
        set: set.id,
        name: set.name,
        key: ref(set.id, p.id),
      })),
    )
  const documentFor = (p) => space.read(p.set)
  const pieceFor = (p) => documentFor(p).items.find((x) => x.id === p.id)
  const current = () =>
    entries().find((p) => p.key === ref(space.lesson?.id, space.item?.id))
  const guarded =
    (fn) =>
    async (...args) => {
      try {
        await fn(...args)
      } catch (error) {
        if (shelf.open) $('shelfPlace').textContent = error.message
        else toast(error.message, undefined, undefined, true)
      }
    }
  const button = (title, fn, name) => {
    const b = element('button', title, name)
    b.onclick = guarded(fn)
    return b
  }
  const select = async (p) => {
    shelf.close()
    await space.openPiece(p.set, p.id)
  }
  const recent = (list) =>
    list
      .filter((p) => prefs.get('played.' + p.key, 0))
      .sort(
        (a, b) =>
          prefs.get('played.' + b.key, 0) - prefs.get('played.' + a.key, 0),
      )
  function resume() {
    const p = recent(
      entries().filter((x) => !get().archived.includes(x.key)),
    )[0]
    $('continue').hidden = !p
    if (p) {
      $('continue').textContent = 'Continue practicing · ' + p.title + ' →'
      $('continue').onclick = guarded(() => select(p))
    }
  }
  const createGroup = (name, pieces = []) => {
    if (!name?.trim()) return
    const data = get()
    const id = uid()
    data.groups.push({ id, name: name.trim(), pieces })
    store(data)
    return id
  }
  space.renameGroup = (id, name) => {
    const data = get()
    const group = data.groups.find((g) => g.id === id)
    if (!group) throw Error('Folder no longer exists.')
    group.name = name
    store(data)
  }
  space.removeGroup = (id) => {
    const data = get()
    const at = data.groups.findIndex((g) => g.id === id)
    if (at < 0) return
    const [group] = data.groups.splice(at, 1)
    store(data)
    return () => {
      const latest = get()
      if (latest.groups.some((g) => g.id === id)) return
      latest.groups.splice(at, 0, group)
      store(latest)
    }
  }
  const membership = (groupId, key, action) => {
    const data = get()
    let group = data.groups.find((g) => g.id === groupId)
    if (!group && action === 'add') {
      const folder = space.folderNames().find((f) => f.id === groupId)
      if (folder) {
        group = { ...folder, pieces: [] }
        data.groups.push(group)
      }
    }
    if (!group) throw Error('Choose a folder.')
    const index = group.pieces.indexOf(key)
    if (action === 'add' && index < 0) group.pieces.push(key)
    if (action === 'remove' && index >= 0) group.pieces.splice(index, 1)
    if (action === 'up' && index > 0)
      group.pieces.splice(index - 1, 0, ...group.pieces.splice(index, 1))
    store(data)
  }
  space.collections = (args = {}) => {
    if (args.action === 'create') return { id: createGroup(args.name) }
    if (['add', 'remove', 'up'].includes(args.action)) {
      const key = ref(args.set, args.pieceId)
      if (!entries().some((p) => p.key === key)) throw Error('Unknown piece')
      membership(args.collection, key, args.action)
    }
    return { collections: get().groups }
  }
  function toggleFavorite(key) {
    const data = get()
    data.favorites = data.favorites.includes(key)
      ? data.favorites.filter((x) => x !== key)
      : [...data.favorites, key]
    store(data)
  }
  // File management stays in the library dialog, away from the player.
  function pieceActions(p, { group, archived }, data) {
    const menu = element('select')
    menu.setAttribute('aria-label', 'Manage ' + p.title)
    menu.add(new Option('Edit', ''))
    menu.add(new Option('Rename', 'rename'))
    menu.add(new Option('Duplicate', 'duplicate'))
    menu.add(new Option('New folder…', 'create'))
    const destinations = new Map(data.groups.map((g) => [g.id, displayName(g.name)]))
    for (const f of space.folderNames()) destinations.set(f.id, f.name)
    for (const [id, name] of destinations)
      if (id !== p.set && !data.groups.find((g) => g.id === id)?.pieces.includes(p.key))
        menu.add(new Option('Add to ' + name, 'folder:' + id))
    if (group)
      menu.append(
        new Option('Move up', 'up'),
        new Option('Remove from folder', 'remove'),
      )
    menu.append(
      new Option('Download', 'download'),
      new Option('Version history', 'history'),
      new Option(archived ? 'Restore' : 'Archive', 'archive'),
    )
    menu.onchange = guarded(async () => {
      const action = menu.value
      menu.value = ''
      if (!action) return
      if (action === 'history') return versions(p)
      if (action === 'create') {
        createGroup(prompt('Folder name'), [p.key])
      } else if (action === 'archive') {
        const latest = get()
        latest.archived = archived
          ? latest.archived.filter((key) => key !== p.key)
          : [...latest.archived, p.key]
        store(latest)
        resume()
      } else if (action === 'up' || action === 'remove') {
        membership(group.id, p.key, action)
      } else if (action.startsWith('folder:')) {
        membership(action.slice(7), p.key, 'add')
      } else {
        const doc = documentFor(p)
        const item = doc.items.find((x) => x.id === p.id)
        if (action === 'download') return download(item, p.title)
        if (action === 'rename') {
          const title = prompt('Piece name', p.title)?.trim()
          if (!title) return
          if (title === p.title) return
          item.title = title
          await space.publish(doc, p.id, current()?.key === p.key)
        } else if (action === 'duplicate') {
          const copy = { ...item, id: uid(), title: p.title + ' (copy)' }
          if (space.isStandalone(p.set)) {
            delete copy.variationOf
            await space.publish({ ...newDoc('file-' + crypto.randomUUID(), copy.title), items: [copy] }, copy.id, false)
          } else {
            doc.items.push(copy)
            await space.publish(doc, p.id, false)
          }
        }
      }
      if (shelf.open) show()
    })
    return menu
  }
  const show = (filter = $('filterMusic').value || 'all') => {
    const data = get()
    const selectFilter = $('filterMusic')
    const folders = space.folders().filter((f) => f.id !== 'favorites')
    selectFilter.replaceChildren(
      new Option('All music', 'all'),
      new Option('Recently played', 'recent'),
      new Option('Favorites', 'favorites'),
      ...folders.map((f) => new Option(f.name, 'folder:' + f.id)),
      new Option('Archived', 'archived'),
    )
    selectFilter.value = filter
    const folder = folders.find((f) => filter === 'folder:' + f.id)
    const list = $('contents')
    list.replaceChildren()
    let pieces = entries().filter(
      (p) => data.archived.includes(p.key) === (filter === 'archived'),
    )
    if (filter === 'recent') pieces = recent(pieces)
    if (filter === 'favorites')
      pieces = pieces.filter((p) => data.favorites.includes(p.key))
    if (folder) {
      const keys = folder.links.map(({ l, x }) => ref(l.id, x.id))
      pieces = pieces.filter((p) => p.set === folder.id || keys.includes(p.key))
    }
    pieces = pieces.filter((p) =>
      p.title.toLowerCase().includes($('findMusic').value.toLowerCase()),
    )
    if (!pieces.length) list.append(element('p', 'No pieces here yet.'))
    for (const p of pieces) {
      const row = element('div', null, 'studioRow')
      const fav = data.favorites.includes(p.key)
      const star = button(fav ? '★' : '☆', () => {
        toggleFavorite(p.key)
        show()
      })
      star.setAttribute(
        'aria-label',
        (fav ? 'Unfavorite ' : 'Favorite ') + p.title,
      )
      row.append(
        button(p.title, () => select(p), 'musicName'),
        star,
        pieceActions(p, { group: folder && p.set !== folder.id ? folder : undefined, archived: filter === 'archived' }, data),
      )
      list.append(row)
    }
    if (!shelf.open) shelf.showModal()
  }
  space.openShelf = (filter) => {
    $('findMusic').value = ''
    show(filter)
  }
  space.refreshLibrary = () => {
    if (shelf.open) show()
    space.draw()
    resume()
  }
  space.hasCopy = (piece) =>
    entries().some(
      (p) => p.id === piece.id && content(pieceFor(p)) === content(piece),
    )
  $('filterMusic').onchange = $('findMusic').oninput = () => show()
  $('addCollection').onclick = guarded(() => {
    const id = createGroup(prompt('Folder name'))
    if (id) show('folder:' + id)
  })
  const parts = music => music.kind === 'song' ? music.sections : [{ music }]
  space.showInterpretation = active => {
    const info = active && space.item?.importInfo
    const message = $('interpretation')
    message.hidden = !info?.estimated?.length
    if (message.hidden) return
    const music = space.item.fields.music
    const index = Math.max(0, parts(music).findIndex((_, i) => info.bySection?.[i]?.length))
    const bpm = parts(music)[index].music.bpm ?? music.bpm ?? 100
    const fields = info.bySection?.[index] ?? info.estimated
    $('estimate').textContent = (fields.includes('rhythm') ? 'Rhythm estimated' :
      fields.includes('tempo') ? 'Tempo estimated' :
      fields.includes('positions') ? 'Fret positions inferred' : 'Tuning estimated') + ' · ' + Math.round(bpm*100)/100 + ' BPM'
  }
  $('adjustMusic').onclick = guarded(adjust)
  function adjust() {
    const selected = current()
    if (!selected) return
    const doc = documentFor(selected)
    const piece = doc.items.find(x => x.id === selected.id)
    const { music, importInfo: info } = piece
    const modal = $('musicAdjust'), issue = $('adjustIssue'), section = $('adjustSection')
    const fields = parts(music)
    const describe = input => input.map(n => 'C C# D D# E F F# G G# A A# B'.split(' ')[n%12]).join(' ')
    const open = [40,45,50,55,59,64]
    section.replaceChildren(...fields.map((part, i) => new Option(
      (fields.length > 1 ? (i+1) + '. ' : '') + (part.name || 'Piece'), i)))
    section.selectedIndex = Math.max(0, fields.findIndex((_, i) => info.bySection?.[i]?.length))
    section.parentElement.hidden = fields.length === 1
    const tempo = $('adjustBpm'), capo = $('adjustCapo'), style = $('adjustStyle')
    const tuning = $('adjustTuning'), rhythm = $('adjustRhythm')
    const lengths = $('adjustLengths')
    let prev, part, taps, initialLengths, estimated
    function load() {
      issue.textContent = ''
      taps = []
      part = fields[+section.value].music
      prev = { ...music, ...part }
      estimated = info.bySection?.[section.value] ?? info.estimated
      $('interpretDetails').textContent = [
        piece.title, info.artist, info.part, estimated.length && 'Estimated ' + estimated.join(', '),
        info.decisions?.length && info.decisions.length + ' position changes approved',
      ].filter(Boolean).join(' · ')
      tempo.value = prev.bpm ?? 100
      tempo.disabled = prev.timebase === 'ms'
      $('tapTempo').hidden = tempo.disabled
      capo.value = prev.capo ?? 0
      $('adjustPosition').parentElement.hidden = !estimated.includes('positions')
      $('adjustPosition').value = prev.position ?? ''
      tuning.value = describe(prev.tuning ?? open)
      style.value = prev.style ?? ''
      rhythm.value = ''
      rhythm.disabled = !estimated.includes('rhythm') ||
        !['textTab', 'events'].includes(part.kind) || !!prev.onsets || !!part.lengthBeats
      rhythm.parentElement.hidden = rhythm.disabled
      lengths.parentElement.hidden = part.kind !== 'sheet'
      if (part.kind === 'sheet') {
        const chords = chordsIn(part.text)
        const [count, unit] = prev.meter ?? [4,4]
        $('chordOrder').textContent = chords.map(c => c.split(':')[0]).join(' ')
        lengths.value = initialLengths = chords.map(c => c.split(':')[1] ?? count*4/unit).join(' ')
      }
    }
    section.onchange = load
    load()
    $('tapTempo').onclick = () => {
      const now = performance.now()
      if (now - taps.at(-1) > 3000) taps = []
      taps.push(now)
      if (taps.length > 6) taps.shift()
      if (taps.length > 1) tempo.value = Math.round((taps.length-1) * 60000 / (now - taps[0]))
    }
    $('originalFile').onclick = async () => {
      const source = await sourceFile(info.sourceKey)
      if (!source) { issue.textContent = 'The original is available in the browser used to import it.'; return }
      const link = element('a')
      link.href = URL.createObjectURL(source)
      link.download = source.name || 'original.txt'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10000)
    }
    $('saveInterpretation').onclick = async () => {
      const apply = $('saveInterpretation')
      apply.disabled = true
      try {
        const next = strictMusic(music)
        const p = parts(next)[+section.value].music
        const changed = []
        if (tempo.valueAsNumber !== (prev.bpm ?? 100)) {
          p.bpm = tempo.valueAsNumber
          changed.push('tempo')
        }
        if (capo.valueAsNumber !== (prev.capo ?? 0)) p.capo = capo.valueAsNumber
        const position = $('adjustPosition')
        if (estimated.includes('positions') && position.value !== String(prev.position ?? '')) {
          if (position.value) p.position = position.valueAsNumber
          else delete p.position
        }
        if (style.value !== (prev.style ?? '')) {
          if (style.value) p.style = style.value
          else delete p.style
        }
        if (tuning.value !== describe(prev.tuning ?? open)) {
          p.tuning = tuningOf(tuning.value)
          if (p.kind === 'textTab') p.text = p.text.replace(/^\s*[a-g][#b♯♭]?\s*\|/gim,'|')
          changed.push('tuning')
        }
        if (!rhythm.disabled && rhythm.value) {
          p.subdivision = rhythm.value === 'triplet' ? 1/3 : rhythm.value
          if (p.events) for (const event of p.events) {
            delete event.at
            delete event.duration
          }
          changed.push('rhythm')
        }
        if (p.kind === 'sheet' && lengths.value !== initialLengths) {
          p.text = sheetTiming(p.text, lengths.value)
          changed.push('rhythm')
        }
        if (JSON.stringify(next) === JSON.stringify(music)) return modal.close()
        const remaining = estimated.filter(k => !changed.includes(k))
        const bySection = info.bySection && { ...info.bySection, [section.value]: remaining }
        const revised = { ...piece, music: next, importInfo: {
          ...info, ...(bySection && { bySection }),
          estimated: bySection ? [...new Set(Object.values(bySection).flat())] : remaining,
          editedAt: Date.now(),
        } }
        await app.validatePiece(revised)
        if (!modal.open || current()?.key !== selected.key) return
        await space.publish({ ...doc, items: doc.items.map(x => x.id === piece.id ? revised : x) }, piece.id)
        modal.close()
      } catch (e) { issue.textContent = e.message }
      finally { apply.disabled = false }
    }
    modal.showModal()
  }
  async function versions(p) {
    const doc = documentFor(p)
    const current = pieceFor(p)
    const earlier = await space.earlier(p.set)
    const list = $('versionsList')
    list.replaceChildren(element('p', p.title + ' · Current version'))
    if (current.importInfo?.sourceKey && current.music)
      list.append(button('Original and interpretation', () => { $('versions').close(); adjust() }))
    const seen = new Set([content(current)])
    for (const v of earlier.toReversed()) {
      const item = v.items?.find((x) => x.id === p.id)
      if (!item || seen.has(content(item))) continue
      seen.add(content(item))
      const row = element('div', null, 'studioRow')
      row.append(
        element(
          'span',
          'Revision −' + (seen.size - 1) + ' · ' + displayName(item.title || p.title),
        ),
        button('Download', () => download(item, p.title)),
        button('Restore', async () => {
          $('versions').close()
          shelf.close()
          await app.validatePiece(item)
          await space.publish(
            { ...doc, items: doc.items.map((x) => (x.id === p.id ? item : x)) },
            p.id,
          )
          toast('Restored. Your other versions are in History.')
        }),
      )
      list.append(row)
    }
    if (seen.size === 1)
      list.append(
        element(
          'p',
          'Earlier versions will appear here after your first change.',
        ),
      )
    $('versions').showModal()
  }
  space.showHistory = guarded(() => versions(current()))
  space.restorePrior = async () => {
    const p = current()
    if (!p) throw Error('Select music first.')
    const doc = documentFor(p)
    const now = pieceFor(p)
    const previous = (await space.earlier(p.set))
      .toReversed()
      .map((v) => v.items?.find((x) => x.id === p.id))
      .find((x) => x && content(x) !== content(now))
    if (!previous) throw Error('No earlier version.')
    await app.validatePiece(previous)
    return space.publish(
      { ...doc, items: doc.items.map((x) => (x.id === p.id ? previous : x)) },
      p.id,
    )
  }
  async function copySelection() {
    app.keep()
    const p = current()
    // Finish the inline rename or draft creation before reading its revision.
    if (p) await space.finishSave(p.set)
    if (current()?.key !== p?.key) throw Error('Selection changed. Copy again from the file you want.')
    const doc = p && documentFor(p)
    const piece = p ? doc.items.find((x) => x.id === p.id) : toFile(app.toLesson())
    const parent = piece.variationOf && doc?.items.find((x) => x.id === piece.variationOf)
    const fileName = p && displayName(parent?.title ?? piece.title ?? p.title)
    const selected = parent ? fileName + ' / ' + p.title : fileName
    const copied = await copyMessage(
      invitation({
        piece,
        target: {
          set: p?.set,
          folderName: p && !space.isStandalone(p.set) ? p.name : undefined,
          fileName,
          versionName: parent ? p.title : undefined,
          pieceId: p?.id,
          ...(p?.empty && { empty: true }),
          rev: doc?.rev,
          practice: app.selection(),
        },
      }),
    )
    if (!copied) return
    showCopied(p, selected)
    return true
  }
  function showCopied(p, selected) {
    const message = selected ? 'Copied “' + selected + '”.' : 'Copied.'
    toast(message + ' Paste into your agent and tell it which song to add.', 'Paste reply', () => {
      if (current()?.key !== p?.key) {
        toast('Reopen the copied version before pasting this reply.')
        return
      }
      open()
      if (p && target) {
        target.explicit = true
        destination.value = 'replace'
      }
      reply.focus()
    })
  }
  const copy = $('copyForAgent')
  const idle = copy.textContent
  let resetCopy
  space.askAboutPiece = guarded(async () => {
    if (copy.hasAttribute('aria-busy')) return
    clearTimeout(resetCopy)
    copy.setAttribute('aria-busy', 'true')
    copy.textContent = 'Copying…'
    let copied
    try {
      copied = await copySelection()
    } finally {
      copy.removeAttribute('aria-busy')
      copy.textContent = copied ? 'Copied' : idle
      if (copied) resetCopy = setTimeout(() => { copy.textContent = idle }, 2200)
    }
  })
  copy.onclick = space.askAboutPiece
  if (keep.place.offline) {
    toast(
      'Account unavailable. Changes stay in this browser.',
      'Retry',
      () => location.reload(),
      true,
    )
  }
  if (keep.place.cloud) {
    // The wordmark returns to the library without restarting the guitar or
    // losing a bookmark, playback position, or an assistant grant.
    const home = document.querySelector('.space .home')
    home.title = 'Show my music'
    home.onclick = (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      space.showLibrary()
      window.scrollTo(0, 0)
    }
  } else if (!keep.files && keep.place.zip) {
    const zip = new URL(keep.place.zip, location.href).href
    $('localSetup').hidden = false
    $('getLocal').href = zip
    $('copySetup').onclick = () => {
      $('connection').close()
      return copyText(setup({ ...keep.place, zip }), toast)
    }
    $('integrity').textContent =
      'v' + keep.place.version + ' · SHA-256 ' + keep.place.sha256
  }
  const newDoc = (id = 'music', name = 'My Pieces') =>
    space.read(id) ?? { id, name, created: Date.now(), items: [] }
  space.saveExample = guarded(async (prepared) => {
    const piece = prepared ?? app.toLesson()
    if (!piece) return
    const doc = newDoc()
    const id = uid()
    doc.items.push({
      ...toFile(piece),
      id,
      ...(!prepared && { title: $('title').textContent }),
    })
    await space.publish(doc, id)
  })
  let target, destinationId, fileName, valid, repair, original, pending, proposed
  const reply = $('reply')
  const destination = $('destination')
  function reset() {
    $('importError').textContent = ''
    $('conversionStatus').textContent = ''
    $('readMusic').hidden = !reply.value.trim()
    $('repairMusic').hidden =
      $('validMusic').hidden =
      $('exportMusic').hidden =
        true
    valid = repair = original = proposed = undefined
    $('approvePosition').hidden = true
    $('choosePart').hidden = true
    $('openPart').onclick = null
  }
  function open(folderId) {
    if (pending && !pending.direct) return
    destinationId = folderId ?? space.lesson?.id
    const p = current()
    if (!pending && (p?.key !== target?.key || folderId || !dialog.open)) {
      reply.value = ''
      fileName = ''
      reset()
    }
    target = p && { ...p, rev: documentFor(p).rev, snapshot: content(pieceFor(p)) }
    destination.querySelector('[value=replace]').disabled = !target
    destination.querySelector('[value=variation]').disabled = !target
    const add = destination.querySelector('[value=add]')
    add.disabled = !destinationId || space.isStandalone(destinationId)
    add.textContent = add.disabled ? 'Add to folder' : 'Add to ' + displayName(space.read(destinationId).name)
    destination.value = folderId ? 'add' : target?.empty ? 'replace' : 'new'
    destination.hidden = !folderId && (target?.empty || (!target && add.disabled))
    if (!dialog.open) dialog.showModal()
    $('browseMusic').focus()
  }
  const error = (e) => {
    if (!dialog.open) open()
    $('importError').textContent = e.message
    dialog.scrollTop = 0
    $('repairMusic').hidden = !repair
    $('exportMusic').hidden = !original
  }
  space.importMusic = open
  $('browseMusic').onclick = () => $('setFile').click()
  $('copyConversion').onclick = guarded(async () => {
    const ok = await copyMessage([
      'Convert the guitar TAB or score I attach into Fretroom JSON. If no file is attached, ask for it first.',
      'Use only my attachment. Preserve the written strings, frets, rhythm and tempo. Ask me about unclear or missing details.',
      'Return a single .json file or fenced JSON block in this format, replacing the example with my music.',
      '{"title":"Song title","music":{"kind":"events","bpm":80,"events":[{"notes":[{"string":1,"fret":2}],"duration":1}]}}',
      'String 1 is high E, string 6 is low E. Durations are in beats. Use {"rest":true,"duration":1} for a one-beat rest.',
    ].join('\n'))
    $('conversionStatus').textContent = ok
      ? 'Copied. Paste into your agent chat with your file, then open the JSON here.'
      : 'Paste the instructions into your agent chat with your file.'
  })
  function clipboardMusic(data) {
    const plain = data.getData('text/plain')
    if (/#v\d+=|\{/.test(plain)) return plain
    // Selecting a rendered chat reply often copies only the link's visible
    // label as plain text. Read the href in an inert template. Never mount it.
    const html = data.getData('text/html')
    if (!html || html.length > 1000000) return plain
    const template = document.createElement('template')
    template.innerHTML = html
    const links = Array.from(template.content.querySelectorAll('a[href]'))
      .map((a) => a.getAttribute('href'))
      .filter((url) => /^https?:\/\/[^\s#]+#v\d+=/i.test(url))
    return links.length ? links.join('\n') : plain
  }
  document.addEventListener('paste', (event) => {
    if (pending || event.defaultPrevented || !event.clipboardData) return
    const box = $('reply')
    const inBox = event.target === box
    if (
      !inBox &&
      (document.querySelector('dialog[open]:not(#musicDialog)') ||
        event.target.isContentEditable ||
        event.target.closest('textarea, input, select, [role=textbox]'))
    )
      return
    const text = clipboardMusic(event.clipboardData)
    if (inBox && text === event.clipboardData.getData('text/plain')) return
    if (
      !inBox &&
      !dialog.open &&
      !isInstructions(text) &&
      !startsTab(text) && !looksMusical(text) &&
      !/#v\d+=|open in fretroom|"(?:kind|music|items|play|cues)"\s*:/i.test(
        text,
      )
    )
      return
    event.preventDefault()
    // A paste anywhere in the upload dialog is reviewed before saving.
    if (!dialog.open) open()
    if (inBox) box.setRangeText(text, box.selectionStart, box.selectionEnd, 'end')
    else box.value = text
    box.focus()
    box.dispatchEvent(new Event('input'))
  })
  reply.oninput = () => {
    fileName = ''
    reset()
  }
  $('repairMusic').onclick = () =>
    copyText(
      invitation({
        words: 'Please repair this music.',
        trouble: [{ message: $('importError').textContent }],
        piece: repair,
      }),
      toast,
    )
  $('exportMusic').onclick = () => download(original, fileName)
  function finishImport() {
    dialog.close()
    $('reply').value = ''
    fileName = ''
    reset()
  }
  async function save(result, direct) {
    const { items, name, source, sourceKey } = result
    // A collection needs its own folder. Never replace a single draft with it.
    const collection = items.length > 1 && target?.empty && destination.hidden && !target.explicit
    const mode = direct || collection ? 'new' : destination.value
    let updating = mode === 'replace'
    const targeted = updating || mode === 'variation'
    // The user can paste immediately after naming a new lesson. Its first
    // save may finish while the dialog is open. Only accept the same draft.
    if (targeted && target?.empty) await space.finishSave(target.set)
    if (
      targeted &&
      (!target ||
        items.length !== 1 ||
        current()?.key !== target?.key ||
        (documentFor(target).rev !== target.rev &&
          !(target.empty && target.snapshot === content(pieceFor(target)))))
    )
      throw Error(
        'Choose one piece and reopen the dialog to update the current version.',
      )
    let doc = targeted
      ? documentFor(target)
      : mode === 'add'
        ? space.read(destinationId)
        : items.length > 1
          ? newDoc(uid(), name)
          : newDoc()
    if (!doc) throw Error('Select a folder first.')
    const incoming = items.map((x) =>
      doc.items.some((old) => old.id === x.id) ? { ...x, id: uid() } : x,
    )
    let chosen = incoming[0]
    function saveVariation(source) {
      chosen = variation(
        doc.items,
        pieceFor(source),
        { ...chosen, id: uid() },
        chosen.title,
      )
      doc.items.push(chosen)
    }
    if (mode === 'variation') saveVariation(target)
    else if (mode === 'replace') {
      if (target.empty && !placeholderTitle(pieceFor(target)))
        chosen.title = target.title
      if (target.variationOf) chosen.variationOf = target.variationOf
      chosen.id = target.id
      doc.items = doc.items.map((x) => (x.id === target.id ? chosen : x))
    } else {
      // The next reply may be a single exercise from a lesson. Match across
      // the library, and never infer an edit target from an ambiguous title.
      const archived = get().archived
      const matching =
        mode === 'new' &&
        items.length === 1 &&
        chosen.play === 'music' &&
        chosen.title
          ? entries().filter(
              (x) =>
                x.play === 'music' &&
                (x.title === chosen.title || pieceFor(x).title === chosen.title) &&
                !archived.includes(x.key),
            )
          : []
      const existing = matching.filter((p) => {
        const saved = pieceFor(p)
        return content(saved) === content({ ...saved, ...chosen })
      })
      // Two different files may resolve to the same notes. Retain both
      // originals, while an exact re-upload still opens its saved bookmark.
      let bytes
      for (const piece of existing) {
        // A Fretroom link and the same link wrapped in a chat reply are
        // the same bookmark. Their surrounding text can differ.
        if (chosen.importInfo && (!result.link || chosen.importInfo.decisions)) {
          const prior = pieceFor(piece).importInfo
          if (prior?.format !== chosen.importInfo.format || chosen.importInfo.decisions) continue
          const saved = await sourceFile(prior.sourceKey)
          if (!saved || saved.size !== source.size) continue
          bytes ??= new Uint8Array(await source.arrayBuffer())
          const previous = new Uint8Array(await saved.arrayBuffer())
          if (!previous.every((v, i) => v === bytes[i])) continue
        }
        await space.openPiece(piece.set, piece.id)
        finishImport()
        return
      }
      if (!existing.length && matching.length === 1) {
        const previous = documentFor(matching[0])
        const choice = $('editChoice')
        $('changeName').textContent =
          '“' +
          displayName(chosen.title) +
          '”' +
          (space.isStandalone(previous.id) ? '' : ' in ' + displayName(previous.name)) +
          ' has changed. Update it to keep your practice settings, save a new version alongside it, or keep both as separate pieces.'
        choice.returnValue = ''
        $('replaceMusic').onclick = () => choice.close('replace')
        $('variationMusic').onclick = () => choice.close('variation')
        $('separateMusic').onclick = () => choice.close('new')
        await new Promise((done) => {
          choice.onclose = done
          choice.showModal()
        })
        if (!choice.returnValue) return
        if (choice.returnValue === 'replace') {
          updating = true
          doc = previous
          chosen.id = matching[0].id
          doc.items = doc.items.map((x) =>
            x.id === chosen.id ? { ...x, ...chosen } : x,
          )
        } else if (choice.returnValue === 'variation') {
          doc = previous
          saveVariation(matching[0])
        } else doc.items.push(...incoming)
      } else doc.items.push(...incoming)
    }
    if (keep.cloud && new TextEncoder().encode(JSON.stringify({ name: doc.name, created: doc.created, items: doc.items })).length > 960000)
      throw Error('Too large to sync. Download a backup or split this collection into smaller pieces.')
    // Wait until the save target is confirmed. Canceling a revision or
    // re-opening an identical file must not leave another raw copy behind.
    if (!result.archived && items.some(x => x.importInfo)) {
      const saved = await sourceFile(sourceKey, source)
      result.archived = true
      if (!saved) toast('Storage unavailable. Download the original from History before closing this tab.')
    }
    const rev = await space.publish(doc, chosen.id)
    if (updating) {
      // A slow loop can easily last longer than the toast. Keep Undo beside
      // History until the player loads another piece or revision.
      $('undoTake').hidden = true
      $('undoMusic').hidden = false
      $('undoMusic').onclick = guarded(async () => {
        if (
          current()?.key !== ref(doc.id, chosen.id) ||
          space.read(doc.id)?.rev !== rev
        )
          throw Error('Music changed again. Open History to restore.')
        await space.restorePrior()
        toast('Previous version restored.')
      })
      toast(target?.empty ? 'Song opened.' : 'Music updated.')
    }
    finishImport()
  }
  // Keep files out of the text editor. A closed dialog invalidates its
  // validation, even if the user immediately opens another file.
  function end(job) {
    if (pending !== job) return
    job.controller.abort()
    pending = undefined
    $('uploadOptions').hidden = false
    $('uploadProgress').hidden = true
    $('closeUpload').disabled = false
    $('readMusic').disabled = false
    $('readMusic').hidden = !reply.value.trim()
  }
  dialog.addEventListener('cancel', (event) => {
    if (pending?.saving) event.preventDefault()
  })
  dialog.addEventListener('close', () => {
    if (pending && !dialog.open && !pending.saving && !pending.direct) end(pending)
  })
  async function commit(job, result) {
    job.saving = true
    $('closeUpload').disabled = true
    $('uploadStep').textContent = 'Opening your music…'
    await save(result, job.direct)
  }
  async function read({ direct = false, file, subset, choice } = {}) {
    if (pending) return
    const job = pending = { direct, controller: new AbortController() }
    const canceled = () => job !== pending || (!direct && !dialog.open)
    let text = file ? '' : reply.value
    if (!subset) reset()
    else $('importError').textContent = ''
    $('readMusic').disabled = true
    try {
      if (!direct) {
        $('uploadName').textContent = file?.name || fileName || 'Preparing your music'
        $('uploadStep').textContent = 'Checking notes, timing and fingerings…'
        $('uploadOptions').hidden = true
        $('uploadProgress').hidden = false
        dialog.scrollTop = 0
        // Paint before the synchronous score parser and fingering planner run.
        await new Promise((done) => requestAnimationFrame(() => setTimeout(done)))
        if (canceled()) return
      }
      if (subset) return await commit(job, subset)
      let scoreFile
      if (file) {
        fileName = file.name.replace(/\.[^.]+$/, '')
        const attachment = 'For a PDF or photo, copy the instructions below and attach the file in your agent chat.'
        if (/\.(pdf|png|jpe?g|webp|heic|gif)$/i.test(file.name) || /^(application\/pdf|image\/)/.test(file.type))
          throw Error(attachment)
        if (/\.zip$/i.test(file.name)) throw Error('Unzip the folder first, then choose a .json or TAB text file.')
        if (!file.size) throw Error('This file is empty. Choose a score, JSON or TAB file.')
        const head = await file.slice(0, 256).text()
        if (canceled()) return
        if (/\.(gp[345x]?|musicxml|mxl|xml|mid|midi)$/i.test(file.name) ||
            /^(?:MThd|PK\x03\x04|BCF[ZS]|.FICHIER GUITAR PRO |\s*<(?:\?xml|score-partwise))/.test(head)) {
          if (file.size > 8000000) throw Error('Choose a score up to 8 MB.')
          scoreFile = file
        } else {
          if (file.size > 1000000) throw Error('Choose a file up to 1 MB.')
          text = await file.text()
        }
        if (canceled()) return
        if (text.trimStart().startsWith('%PDF-')) throw Error(attachment)
        if (/^PK\x03\x04|\0|\ufffd/.test(text))
          throw Error('Choose a Fretroom JSON or plain text TAB file.')
      }
      $('uploadStep').textContent = 'Reading your music…'
      if (!file && /^\s*<(?:\?xml|score-partwise)/.test(text)) {
        scoreFile = new Blob([text], { type: 'application/xml' })
        if (scoreFile.size > 8000000) throw Error('Choose a score up to 8 MB.')
      }
      const { data, info, choices } = await parseUpload(scoreFile ?? text, job.controller.signal, choice)
      if (canceled()) return
      if (choices) {
        const field = $('scorePart')
        field.replaceChildren(...choices.map(p => new Option(p.name, p.id)))
        $('choosePart').hidden = false
        $('openPart').onclick = () => read({ file, choice: Number(field.value) })
        return
      }
      $('uploadStep').textContent = 'Checking timing and fingerings…'
      const sourceKey = crypto.randomUUID()
      const source = file || new Blob([text], { type: 'text/plain' })
      original = data
      const name = String(data.name || data.title || fileName || 'My music')
      const sectionTitle =
        data.kind === 'song' && Array.isArray(data.sections)
          ? data.sections
              .slice(0, 3)
              .map((s) => s?.name)
              .filter((s) => typeof s === 'string')
              .join(' · ')
          : ''
      const raw = data.items ?? [
        data.version === 2
          ? { play: 'cues', title: name, cues: data }
          : data.kind
            ? {
                play: 'music',
                music: data,
                title: data.title || fileName || sectionTitle || undefined,
              }
            : data.music
              ? { play: 'music', ...(fileName && { title: fileName }), ...data }
              : data,
      ]
      if (!Array.isArray(raw) || !raw.length || raw.length > 200)
        throw Error('Open between 1 and 200 pieces at once.')
      const items = [], changes = [],
        errors = []
      for (const [i, piece] of raw.entries()) {
        try {
          if (
            !piece ||
            typeof piece.play !== 'string' ||
            (piece.title !== undefined && typeof piece.title !== 'string')
          )
            throw Error('Expected a piece of music.')
          let item = {
            ...piece,
            id:
              typeof piece.id === 'string' &&
              /^[a-zA-Z0-9_-]{1,100}$/.test(piece.id) &&
              !items.some((x) => x.id === piece.id)
                ? piece.id
                : uid(),
          }
          delete item.importInfo
          if (item.play === 'music') {
            item.music = strictMusic(item.music)
            if (item.cues !== undefined)
              throw Error('Choose music or cues, not both.')
            item = { ...item, ...createMusicPiece(item.music, item) }
          }
          if (fromFile(item).key === 'unknown') throw Error('Unsupported piece.')
          const decisions = []
          while (true) {
            try {
              await app.validatePiece(item)
              break
            } catch (e) {
              if (canceled()) return
              const next = item.music && suggestPosition(item.music, e.issue)
              if (!next || decisions.length >= 24) throw e
              decisions.push(next.decision)
              item.music = next.music
            }
          }
          if (canceled()) return
          if (item.play === 'music') {
            item.importInfo = { ...info, sourceKey, ...(decisions.length && { decisions }) }
            for (const d of decisions) {
              const position = n => 'string ' + (n.string ?? 'auto') + ', fret ' + (n.fret ?? 'auto')
              changes.push('Piece ' + (i+1) + ' · ' + d.event + ' · note ' + (d.note+1) +
                ' · ' + position(d.from) + ' → ' + position(d.to))
            }
          }
          const pieceInPlayer = fromFile(item)
          // Save the player's defaults on import, so a later edit to one
          // exercise doesn't rewrite every other exercise in its set.
          items.push(item.play === 'music' ? toFile(pieceInPlayer) : item)
        } catch (e) {
          if (canceled()) return
          repair ??= piece
          errors.push('Piece ' + (i + 1) + ' · ' + e.message)
        }
      }
      const result = { items, name, sourceKey, source, link: !file && !scoreFile && /#v\d+=/.test(text) }
      if (changes.length) {
        proposed = result
        $('approvePosition').hidden = false
        const notice = errors.length ? 'Only the ' + items.length + ' valid pieces will open.\n' : ''
        throw Error([...errors, notice + 'These positions conflict. Keep the pitches and change the following positions?', ...changes].join('\n'))
      }
      if (errors.length) {
        valid = result
        $('validMusic').hidden = !items.length
        $('validMusic').textContent = 'Open ' + items.length + ' valid pieces'
        throw Error(errors.join('\n'))
      }
      await commit(job, result)
    } catch (e) {
      if (canceled()) return
      if (!repair && /#v\d+=|\{/.test(text) && !isInstructions(text))
        repair = text.slice(0, 16000)
      error(e)
      if (!file && !subset) reply.select()
    } finally {
      end(job)
    }
  }
  $('approvePosition').onclick = () => {
    if (!proposed || pending) return
    const subset = proposed
    for (const piece of subset.items)
      if (piece.importInfo?.decisions) piece.importInfo.acceptedAt = Date.now()
    read({ subset })
  }
  $('readMusic').onclick = () => read()
  $('validMusic').onclick = () => read({ subset: valid })
  function upload(files) {
    if (pending || !files.length) return
    if (!dialog.open) open()
    if (files.length !== 1) {
      reset()
      return error(Error('Choose one file at a time.'))
    }
    read({ file: files[0] })
  }
  $('setFile').onchange = () => {
    upload($('setFile').files)
    $('setFile').value = ''
  }
  for (const name of ['dragover', 'drop'])
    document.addEventListener(name, (e) => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      if (document.querySelector('dialog[open]:not(#musicDialog)')) return
      dialog.toggleAttribute('data-drag', name === 'dragover' && dialog.open)
      if (name === 'drop') upload(e.dataTransfer.files)
    })
  dialog.addEventListener('dragleave', (e) => {
    if (!dialog.contains(e.relatedTarget)) dialog.removeAttribute('data-drag')
  })
  resume()
  const accountRoute = keep.place.onStudio?.(space)
  const receive = async () => {
    const hash = location.hash
    if (accountRoute?.(hash)) return
    if (!hash.startsWith('#v') && hash !== '#paste' && hash !== '#paste-version') return
    shelf.close()
    $('connection').close()
    history.replaceState(null, '', location.pathname + location.search)
    if (hash === '#paste') return open()
    if (hash === '#paste-version') {
      const query = new URLSearchParams(location.search)
      const p = current()
      if (!p || p.set !== query.get('lesson') || p.id !== query.get('item'))
        return toast('Open the copied version in its original browser to paste this song.')
      open()
      target.explicit = true
      destination.value = 'replace'
      reply.focus()
      return
    }
    fileName = ''
    reply.value = hash
    await read({ direct: true })
  }
  addEventListener('hashchange', receive)
  await receive()
  if (keep.place.openUpload) open()
  if (keep.place.copiedVersion && current()) showCopied(current(), current().title)
}
