import { strictMusic, checkBudget } from './import-music.js'
// The local bridge and authorized account clients share one set of controls.
import { emptyLesson, emptyTab, placeholderTitle, variation } from './lesson-file.js'
import {
  createMusicPiece,
  editPerformance,
  performanceCapabilities,
} from './sdk/guitar.js'

function wave(buffer) {
  const n = buffer.length
  const view = new DataView(new ArrayBuffer(44 + n * 4))
  const put = (at, s) =>
    [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  put(0, 'RIFF')
  put(8, 'WAVEfmt ')
  put(36, 'data')
  for (const [at, x] of [
    [4, 36 + n * 4],
    [16, 16],
    [24, buffer.sampleRate],
    [28, buffer.sampleRate * 4],
    [40, n * 4],
  ])
    view.setUint32(at, x, true)
  for (const [at, x] of [
    [20, 1],
    [22, 2],
    [32, 4],
    [34, 16],
  ])
    view.setUint16(at, x, true)
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c)
    for (let i = 0; i < n; i++)
      view.setInt16(
        44 + i * 4 + 2 * c,
        32767 * Math.max(-1, Math.min(1, data[i])),
        true,
      )
  }
  const bytes = new Uint8Array(view.buffer)
  let raw = ''
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return { type: 'audio', mimeType: 'audio/wav', data: btoa(raw) }
}

export function connectControl({
  space,
  session,
  app,
  guitar,
  getProgram,
  resume,
  cancelCount,
  rehearsal,
}) {
  if (!space.local && !space.cloud) return
  const $ = (id) => document.getElementById(id)
  let undo,
    stream,
    chain = Promise.resolve()
  const directed = () => app.current?.directed
  const status = () => {
    const {
      camera,
      labels,
      labelStyle,
      octaves,
      markers,
      hiddenLayers,
      guides,
      callouts,
    } = guitar.snapshot()
    return {
      ...space.address(),
      set: space.lesson?.id,
      folderName: space.lesson && !space.isStandalone(space.lesson.id) ? space.lesson.name : undefined,
      pieceId: space.item?.id,
      title: space.item && $('title').textContent,
      rev: space.lesson?.rev,
      clock: getProgram().snapshot(),
      practice: app.current.duration ? rehearsal.selection() : undefined,
      duration: app.current.duration,
      audio: guitar.audioState(),
      backend: guitar.backend,
      camera,
      labels,
      labelStyle,
      octaves,
      markers,
      hiddenLayers,
      guides,
      callouts,
      ...(directed() && {
        controls: session.controls,
        sections: session.track.phrases,
        phrases: session.track.phrases,
        mode:
          app.current.transportMode ??
          (getProgram().snapshot().loop ? 'practice' : 'perform'),
      }),
    }
  }
  const checkedName = (value) => {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 60)
      throw Error('Choose a name between 1 and 60 characters.')
    return value.trim()
  }
  async function run({ tool, args = {} }) {
    if (tool === 'open_studio')
      return {
        url: new URL(location.pathname, location.origin).href,
        ...status(),
      }
    if (tool === 'collections') return space.collections(args)
    if (tool === 'rename') {
      const { set, pieceId, rev } = args
      const name = checkedName(args.name)
      if (typeof set !== 'string' || !set || !rev ||
          Object.keys(args).some((k) => !['name', 'set', 'rev', 'pieceId'].includes(k)))
        throw Error('Use name, set and latest rev from list. Include pieceId to rename a lesson.')
      const before = space.read(set)
      if (!before) {
        const folder = space.folders().find((f) => f.id === set && set !== 'favorites')
        if (!folder || pieceId !== undefined || rev !== 'links:' + folder.name)
          throw Error('Folder changed. Use list to check the target.')
        space.renameGroup(set, name)
        undo = { group: set, previous: folder.name, name }
        return { ok: true, set, name, rev: 'links:' + name }
      }
      if (rev !== before.rev) throw Error('Music changed. Inspect the latest revision before renaming.')
      const doc = { ...before }
      if (pieceId === undefined) {
        if (space.isStandalone(set)) throw Error('Choose a lesson to rename with pieceId.')
        doc.name = name
      } else {
        if (!before.items.some((x) => x.id === pieceId)) throw Error('Choose a lesson from list.')
        doc.items = before.items.map((x) => x.id === pieceId ? { ...x, title: name } : x)
      }
      const saved = await space.publish(doc, pieceId, false)
      undo = { before, rev: saved, rename: true }
      $('undoTake').hidden = false
      return { ok: true, set, pieceId, name, rev: saved }
    }
    if (tool === 'save_music') {
      const { music, title, variationOf, requestId, folderName } = args
      let { set, pieceId, rev } = args
      let signature
      if (requestId !== undefined) {
        if (
          typeof requestId !== 'string' ||
          !/^[a-zA-Z0-9_-]{1,96}$/.test(requestId)
        )
          throw Error('Invalid request ID')
        const input = new TextEncoder().encode(
          JSON.stringify({ music, title, set, pieceId, variationOf, rev, folderName }),
        )
        signature = [
          ...new Uint8Array(await crypto.subtle.digest('SHA-256', input)),
        ].join('.')
        const prior = space.prefs
          .get('receipts', [])
          .find((x) => x.requestId === requestId)
        if (prior) {
          if (prior.signature !== signature)
            throw Error('Request ID already used. Inspect before retrying.')
          return prior.result
        }
      }
      if (!music || typeof music.kind !== 'string')
        throw Error('Supply a MusicInput in music.')
      if (
        Object.keys(args).some(
          (k) =>
            ![
              'music',
              'title',
              'folderName',
              'set',
              'pieceId',
              'variationOf',
              'rev',
              'requestId',
            ].includes(k),
        )
      )
        throw Error(
          'Use music with an optional title and set. Use direct for live controls.',
        )
      if (
        set !== undefined &&
        (typeof set !== 'string' || !/^[a-z0-9][a-z0-9-]{0,60}$/.test(set))
      )
        throw Error('Invalid set ID')
      if (folderName !== undefined) {
        const name = checkedName(folderName)
        if (set !== undefined || pieceId !== undefined || variationOf !== undefined || rev !== undefined)
          throw Error('Use folderName only for a new folder. For an existing folder supply set.')
        if (space.folders().some((f) => f.name === name))
          throw Error('That folder exists. Use list to choose its set ID.')
        set = 'lesson-' + crypto.randomUUID()
      }
      // A new score may fill the selected blank lesson, never an existing score.
      if (set === undefined && pieceId === undefined && rev === undefined &&
          variationOf === undefined && space.item) {
        const address = space.address()
        await space.finishSave(address.lesson)
        if (space.lesson?.id !== address.lesson || space.item?.id !== address.item)
          throw Error('Selection changed. Inspect the current lesson before saving.')
        const active = space.read()
        const selected = active?.items.find((p) => p.id === space.item.id)
        if (emptyLesson(selected)) {
          set = active.id
          pieceId = selected.id
          rev = active.rev
        }
      }
      const id = set ?? 'music'
      const doc = space.read(id)
      const linked = !doc && space.folders().find((f) => f.id === id && id !== 'favorites')
      if (linked && rev === 'links:' + linked.name) rev = undefined
      const parent = doc?.items.find((p) => p.id === variationOf)
      if (
        variationOf !== undefined &&
        (!set || !rev || !parent || pieceId !== undefined)
      )
        throw Error(
          'For a variation, supply set, variationOf and latest rev, without pieceId.',
        )
      const old =
        pieceId === undefined
          ? undefined
          : doc?.items.find((p) => p.id === pieceId)
      const draft = emptyTab(old)
      if (pieceId !== undefined && (!set || !rev || (!draft && old?.play !== 'music')))
        throw Error(
          'To replace music, supply the saved set, pieceId and latest rev.',
        )
      let item = {
        ...(!draft && old),
        ...(draft && old.variationOf && { variationOf: old.variationOf }),
        ...createMusicPiece(music, {
          id: pieceId,
          title: title ?? (placeholderTitle(old) ? undefined : old?.title),
        }),
      }
      if (parent) item = variation(doc.items, parent, item, title)
      if (item.music.kind === 'sheet') delete item.sheet
      if (!pieceId && doc?.items.some((p) => p.id === item.id))
        throw Error('Piece ID already in use. Try saving again.')
      if (!pieceId && title === undefined) {
        const names = new Set(doc?.items.map((p) => p.title))
        const base = item.title
        for (let n = 2; names.has(item.title); n++) item.title = base + ' ' + n
      }
      // New scores only append against the observed revision. The same
      // checked publish path guards both this write and explicit edits.
      const saved = await run({
        tool: 'apply',
        args: {
          set: id,
          name: folderName?.trim() ?? linked?.name ?? (id === 'music' ? 'My Pieces' : id.replaceAll('-', ' ')),
          rev: rev === undefined ? doc?.rev : rev,
          piece: item,
        },
      })
      if (!saved.ok) return saved
      const url = new URL(location.pathname, location.origin)
      url.search = new URLSearchParams({ lesson: id, item: item.id })
      const result = {
        ok: true,
        set: id,
        setName: space.lesson.name,
        pieceId: item.id,
        title: item.title,
        file: space.lesson.file,
        rev: saved.rev,
        url: url.href,
        duration: saved.duration,
        sections: saved.sections,
        issues: saved.issues,
      }
      if (requestId) {
        const prior = space.prefs.get('receipts', [])
        space.prefs.set(
          'receipts',
          [...prior, { requestId, signature, result }].slice(-100),
        )
      }
      return result
    }
    if (
      args.set !== undefined ||
      args.piece !== undefined ||
      args.pieceId !== undefined
    ) {
      if (
        (args.set !== undefined && args.lesson !== undefined) ||
        (args.piece !== undefined && args.item !== undefined) ||
        (args.pieceId !== undefined && args.itemId !== undefined)
      )
        throw Error('Supply one set and one piece')
      args = {
        ...args,
        lesson: args.set ?? args.lesson,
        item: args.piece ?? args.item,
        itemId: args.pieceId ?? args.itemId,
      }
    }
    if (tool === 'open') {
      await space.openPiece(args.lesson, args.itemId)
      return status()
    }
    if (tool === 'capabilities')
      return {
        ...status(),
        ...performanceCapabilities(),
        controls: [
          'save_music',
          'open_studio',
          'rename',
          'collections',
          ...performanceCapabilities().controls,
          'list',
          'open',
        ],
        save_music: { music: { kind: 'scale', root: 'C', family: 'major' } },
        liveControls: directed() ? session.controls : {},
      }
    if (tool === 'list') return space.directory()
    if (tool === 'inspect')
      return {
        ...status(),
        document: space.read(args.lesson),
        ...(args.events &&
          directed() && { events: session.player.arrangement.events }),
      }
    if (tool === 'undo') {
      if (!undo) return { ...status(), rev: await space.restorePrior() }
      if (undo.group) {
        const folder = space.folders().find((f) => f.id === undo.group)
        if (!folder || folder.l || folder.name !== undo.name) throw Error('Folder changed since rename.')
        space.renameGroup(undo.group, undo.previous)
        undo = undefined
        return status()
      }
      const { before, rev, selected, changed } = undo
      if (undo.rename) {
        const saved = await space.publish({ ...before, rev }, undefined, false)
        undo = undefined
        $('undoTake').hidden = true
        return { ...status(), rev: saved }
      }
      if (space.lesson?.id !== before.id || space.item?.id !== changed)
        throw Error(
          'Select the last edited piece to undo that change, or open History.',
        )
      const saved = await space.publish({ ...before, rev }, selected)
      undo = undefined
      $('undoTake').hidden = true
      return { ...status(), rev: saved }
    }
    if (tool === 'apply' || tool === 'validate') {
      const id = args.lesson ?? space.lesson?.id ?? 'music'
      if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(id)) throw Error('Invalid set ID')
      const before = space.read(id) ?? {
        id,
        name: args.name ?? 'My music',
        created: Date.now(),
        items: [],
      }
      if (tool === 'apply' && before.rev !== args.rev)
        throw Error('Inspect the latest set and include its rev')
      if (
        args.item &&
        args.itemId &&
        args.item.id &&
        args.item.id !== args.itemId
      )
        throw Error('Conflicting item IDs')
      const itemId =
        args.item?.id ??
        args.itemId ??
        (!args.item && id === space.lesson?.id ? space.item?.id : undefined)
      const old = before.items.find((x) => x.id === itemId)
      if (
        (args.item && args.edits) ||
        (tool === 'apply' && !args.item && !args.edits?.length && !args.saveAs)
      )
        throw Error('Supply an item with an ID or a list of edits')
      const piece = args.item ?? old
      if (!piece || piece.play !== 'music')
        throw Error('Supply a play="music" item')
      if (typeof itemId !== 'string' || !/^[\w-]{1,100}$/.test(itemId))
        throw Error('Invalid piece ID')
      if (piece.title !== undefined && typeof piece.title !== 'string')
        throw Error('Invalid piece title')
      const source = editPerformance(
        {
          music: piece.music,
          directions: piece.directions,
          phrases: piece.phrases,
        },
        args.edits,
      )
      source.music = strictMusic(source.music)
      checkBudget(source)
      const item = { ...piece, ...source, id: itemId }
      delete item.importInfo
      if (old?.importInfo) item.importInfo = old.importInfo
      if (args.saveAs !== undefined) {
        if (
          !old ||
          args.item ||
          typeof args.saveAs?.id !== 'string' ||
          !/^[\w-]{1,100}$/.test(args.saveAs.id) ||
          before.items.some((x) => x.id === args.saveAs.id) ||
          typeof args.saveAs.title !== 'string' ||
          !args.saveAs.title.trim()
        )
          throw Error(
            'To copy an existing item, supply an unused saveAs.id and a title',
          )
        item.id = args.saveAs.id
        item.title = args.saveAs.title
      }
      if (
        args.item &&
        (piece.cues !== undefined ||
          piece.fingers !== undefined ||
          piece.view !== undefined)
      )
        throw Error('Put fingering in music and camera shots in directions')
      if (
        args.item &&
        piece.notes !== undefined &&
        typeof piece.notes !== 'string' &&
        !(
          Array.isArray(piece.notes) &&
          piece.notes.every((line) => typeof line === 'string')
        )
      )
        throw Error('Lesson notes must be text')
      if (typeof before.name !== 'string' || !before.name.trim())
        throw Error('Invalid set name')
      const tested = await session.validate(source, {
        events: args.events,
        warmLoop:
          !args.saveAs && id === space.lesson?.id && item.id === space.item?.id,
      })
      if (!tested.ok || tool === 'validate') return tested
      const items =
        old && !args.saveAs
          ? before.items.map((x) => (x === old ? item : x))
          : [...before.items, item]
      const rev = await space.publish({ ...before, items }, item.id)
      undo = {
        before,
        rev,
        changed: item.id,
        selected:
          old?.id ??
          before.items.find((x) => x.id === item.variationOf)?.id ??
          before.items[0]?.id,
      }
      $('undoTake').hidden = false
      return { ...tested, ...status(), rev }
    }
    if (tool === 'transport') {
      if (args.section !== undefined) {
        if (args.phrase !== undefined) throw Error('Choose a single section')
        const { section, ...rest } = args
        args = { ...rest, phrase: section }
      }
      cancelCount()
      if (
        args.action === 'play' &&
        guitar.audioState() !== 'disabled' &&
        guitar.audioState() !== 'running' &&
        !navigator.userActivation?.hasBeenActive
      )
        throw Error('Press Play in the studio once to enable sound.')
      if (directed()) {
        if (args.mode) {
          if (!['practice', 'learn', 'perform'].includes(args.mode))
            throw Error('Unknown mode')
        }
        const snapshot = await session.transport({
          ...(args.mode && !args.phrase && { loop: args.mode === 'practice' }),
          ...args,
        })
        if (args.mode) {
          app.current.transportMode = args.mode
          if (!snapshot.playing) session.player.seek(snapshot.time)
        }
        if (args.phrase || args.mode || args.loop !== undefined)
          rehearsal.selectSection(args.phrase)
        $('loop').checked = !!snapshot.loop
        app.current.once = !snapshot.loop
        if (args.speed) {
          app.motionRate.value = '1'
          app.state.pace = 100 * snapshot.speed
          rehearsal.update(snapshot)
        }
      } else {
        const p = getProgram()
        if (args.phrase || args.mode) throw Error('Select a music piece first')
        if (args.speed !== undefined) p.speed(args.speed)
        if (args.loop !== undefined) p.loop(args.loop)
        if (args.action === 'play') await p.play(args.at)
        else if (args.action === 'stop') p.seek(0)
        else if (args.at !== undefined) p.seek(args.at)
        else if (args.action === 'pause') p.pause()
      }
      return status()
    }
    if (tool === 'preview' && args.type === 'frame' && args.at === undefined) {
      const data = (await guitar.capture()).split(',')[1]
      return {
        ...status(),
        media: { type: 'image', mimeType: 'image/jpeg', data },
      }
    }
    if (!directed()) throw Error('Select a music piece first')
    if (tool === 'direct') {
      session.direct(args.shot, args.replace === true)
      if (!args.shot || args.shot.view || args.shot.camera || args.replace)
        resume()
      $('resumeCamera').hidden = !(session.hasCamera || app.state.led)
      return status()
    }
    if (tool === 'preview') {
      const result = await session.preview(args.type, args.at, args.duration)
      return {
        ...status(),
        media:
          typeof result === 'string'
            ? {
                type: 'image',
                mimeType: 'image/jpeg',
                data: result.split(',')[1],
              }
            : wave(result),
      }
    }
    throw Error('Unknown tool')
  }
  $('undoTake').onclick = () =>
    run({ tool: 'undo' }).catch((e) => space.toast(e.message))
  if (space.cloud) {
    space.cloud.listen((command) => {
      $('connect').dataset.connected = 'true'
      $('connectionInfo').textContent = 'Assistant connected to this studio.'
      return run(command)
    })
    return
  }
  function listen() {
    stream?.close()
    stream = new EventSource('control/events')
    const channel = stream
    channel.onopen = () => {
      $('connectionInfo').textContent =
        'Local player ready. Your assistant can now connect using the installed player.'
    }
    channel.onerror = () => {
      $('connect').dataset.connected = 'false'
      $('connectionInfo').textContent = 'Reconnecting to the local player…'
    }
    channel.addEventListener('replaced', () => {
      channel.close()
      $('connect').dataset.connected = 'false'
      $('connectionInfo').textContent =
        'Another tab is receiving edits. Focus this tab to reconnect.'
    })
    stream.onmessage = ({ data }) => {
      $('connect').dataset.connected = 'true'
      $('connectionInfo').textContent =
        'Assistant connected. Changes arrive here while you practice.'
      const { tab, id, command, expires } = JSON.parse(data)
      chain = chain
        .then(async () => {
          if (Date.now() > expires * 1000) throw Error('Command expired')
          return { ok: true, ...(await run(command)) }
        })
        .catch((e) => ({ ok: false, error: e.message }))
        .then((result) =>
          fetch('control/reply', {
            method: 'POST',
            body: JSON.stringify({ tab, id, result }),
          }),
        )
        .catch(() =>
          space.toast(
            'Could not confirm the command. Inspect the set before retrying.',
          ),
        )
    }
  }
  addEventListener('pageshow', () => {
    if (stream?.readyState === EventSource.CLOSED) listen()
  })
  addEventListener('focus', () => {
    if (stream?.readyState === EventSource.CLOSED) listen()
  })
  addEventListener('pagehide', () => stream?.close())
  listen()
}
