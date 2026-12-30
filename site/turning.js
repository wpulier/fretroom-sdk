// Turning the guitar by hand, on every page that shows one. It follows the pointer, runs
// on a little when it is let go and slows down before it reaches the end of what can be
// seen. Two fingers bring it closer.

/**
 * `state` holds `turn`, how far up and to the right the lens has moved, and `zoom`.
 * `limit` cuts a wanted turn to what can be seen, `changed` draws the new picture.
 * `wheel` is what a mouse wheel does over the guitar: 'zoom', or 'scroll' the page.
 */
export function turning(
  stage,
  state,
  { limit, changed, wheel = 'scroll', closest = 4, farthest = 0.6 },
) {
  let goal = state.turn,
    rolling,
    before
  function roll(now) {
    const step = 1 - Math.exp(-Math.min(50, now - before) / 55)
    before = now
    const left = goal.map((to, i) => to - state.turn[i])
    const there = Math.hypot(...left) < 0.002
    state.turn = there ? goal : state.turn.map((t, i) => t + left[i] * step)
    rolling = there ? undefined : requestAnimationFrame(roll)
    changed()
  }
  function turnTo(next) {
    goal = limit(next)
    if (rolling) return
    before = performance.now()
    rolling = requestAnimationFrame(roll)
  }
  function zoomTo(zoom) {
    state.zoom = Math.min(closest, Math.max(farthest, zoom))
    changed()
  }
  /** Back to where the view stands by itself, at once. */
  function straighten() {
    cancelAnimationFrame(rolling)
    rolling = undefined
    goal = [0, 0]
    Object.assign(state, { turn: goal, zoom: 1 })
  }

  const fingers = new Map()
  let hold
  const apart = ([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1])
  function grasp() {
    const places = [...fingers.values()]
    hold = {
      from: places[0],
      apart: places[1] && apart(places),
      turn: goal,
      zoom: state.zoom,
      trail: [],
    }
  }
  stage.onpointerdown = (e) => {
    if (e.button) return
    fingers.set(e.pointerId, [e.clientX, e.clientY])
    grasp()
  }
  stage.onpointermove = (e) => {
    if (e.defaultPrevented) return
    if (!fingers.has(e.pointerId)) return
    // The button was let go outside of the window.
    if (!e.buttons) return letGo(e)
    fingers.set(e.pointerId, [e.clientX, e.clientY])
    const places = [...fingers.values()],
      [[x, y]] = places
    if (hold.apart) return zoomTo((hold.zoom * apart(places)) / hold.apart)
    if (!hold.moved && Math.hypot(x - hold.from[0], y - hold.from[1]) < 4)
      return
    // Until it moves this may still be a tap on a string.
    if (!hold.moved) stage.setPointerCapture(e.pointerId)
    hold.moved = true
    hold.trail = [...hold.trail.slice(-4), [e.timeStamp, x, y]]
    turnTo([
      hold.turn[0] + (y - hold.from[1]) * 0.006,
      hold.turn[1] - (x - hold.from[0]) * 0.006,
    ])
  }
  // The finger turned out to scroll the page. Nobody meant to turn the guitar.
  stage.onpointercancel = (e) => {
    if (!hold) return
    hold.trail = []
    if (hold.moved) turnTo(hold.turn)
    letGo(e)
  }
  function letGo(e) {
    if (!fingers.delete(e.pointerId)) return
    const [first] = hold.trail,
      last = hold.trail.at(-1)
    if (!fingers.size && last && last[0] > first[0]) {
      const speed = e.timeStamp - last[0] < 60 ? 110 / (last[0] - first[0]) : 0
      turnTo([
        goal[0] + (last[2] - first[2]) * 0.006 * speed,
        goal[1] - (last[1] - first[1]) * 0.006 * speed,
      ])
    }
    grasp()
  }
  stage.onpointerup = letGo
  // A canvas on the stage loses a finger as well, when the stage takes it over.
  stage.onlostpointercapture = (e) => {
    if (e.target === stage) letGo(e)
  }
  // A pinch on a trackpad arrives as a wheel with the control key.
  stage.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && wheel !== 'zoom') return
      e.preventDefault()
      zoomTo(state.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0015)))
    },
    { passive: false },
  )
  stage.onkeydown = (e) => {
    const closer = { '+': 1.25, '=': 1.25, '-': 0.8 }[e.key]
    if (closer && e.target === stage && !(e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      return zoomTo(state.zoom * closer)
    }
    const step = {
      ArrowLeft: [0, -0.2],
      ArrowRight: [0, 0.2],
      ArrowUp: [0.2, 0],
      ArrowDown: [-0.2, 0],
    }[e.key]
    if (!step || e.target !== stage) return
    e.preventDefault()
    turnTo(goal.map((t, i) => t + step[i]))
  }
  return {
    straighten,
    /** Back to where the view stands by itself, as if turned by hand. */
    reset() {
      state.zoom = 1
      turnTo([0, 0])
    },
    get turned() {
      return Math.hypot(...state.turn) > 0.01 || Math.abs(state.zoom - 1) > 0.01
    },
  }
}

// Every part of a TAB row is a playable target. Strike on contact and play
// any rows skipped between pointer events. Keep keyboard activation native.
export function playTab(surface, rows, pluck) {
  rows.forEach((button, index) => {
    button.onclick = (e) => {
      if (e.detail === 0) pluck(index + 1)
    }
  })
  let drag
  surface.onpointerdown = (e) => {
    if (e.button || !e.isPrimary) return
    const top = rows[0].getBoundingClientRect().top
    const height = (rows.at(-1).getBoundingClientRect().bottom - top) / rows.length
    if (!height) return
    const at = (y) => Math.max(1, Math.min(rows.length, 1 + Math.floor((y - top) / height)))
    const string = at(e.clientY)
    drag = { id: e.pointerId, at, string, time: e.timeStamp }
    surface.setPointerCapture(e.pointerId)
    pluck(string, { brush: true })
  }
  function move(e) {
    if (e.pointerId !== drag?.id) return
    const end = drag.at(e.clientY)
    if (end === drag.string) return
    const step = Math.sign(end - drag.string)
    const speed = Math.abs(end - drag.string) / Math.max(1, e.timeStamp - drag.time)
    const velocity = Math.min(1, 0.52 + speed * 5)
    drag.time = e.timeStamp
    while (drag.string !== end) {
      drag.string += step
      pluck(drag.string, { brush: true, direction: step > 0 ? 'up' : 'down', velocity })
    }
  }
  surface.onpointermove = move
  surface.onpointerup = move
  surface.onlostpointercapture = surface.onpointercancel = (e) => {
    if (e.pointerId === drag?.id && e.target === surface) drag = undefined
  }
}

// Work in screen coordinates so a diagonal guitar or a reversed camera
// still sounds in the order the pick actually crosses the strings.
export function strumming(surface, lines, pluck) {
  let stroke
  surface.addEventListener('pointerdown', (e) => {
    stroke = undefined
    if (e.button || !e.isPrimary) return
    const box = surface.getBoundingClientRect()
    const strings = lines().map(({ string, nut, saddle }) => {
      const x = nut[0] + box.left, y = nut[1] + box.top
      const dx = saddle[0] - nut[0], dy = saddle[1] - nut[1]
      const length = Math.hypot(dx, dy)
      const across = (p) => ((p.clientY - y) * dx - (p.clientX - x) * dy) / length
      const along = (p) => ((p.clientX - x) * dx + (p.clientY - y) * dy) / length
      return { string, across, along, length, start: { clientX: x, clientY: y } }
    })
    // Start near the strings. Drags elsewhere and pinches belong to the camera.
    const near = strings.find((s) => s.length && Math.abs(s.across(e)) <= 64 &&
      s.along(e) >= 0 && s.along(e) <= s.length)
    if (!near) return
    // A downstroke always travels from low E to high E. In TAB and in
    // the player's view that can mean moving up the screen.
    const other = strings.find((s) => s !== near)
    const down = other && Math.sign(near.across(other.start) * (near.string - other.string))
    stroke = { id: e.pointerId, last: e, strings, near, down: down || 1 }
  })
  const snap = (distance) => Math.abs(distance) < 1 ? 0 : distance
  function move(e) {
    if (stroke?.id !== e.pointerId) return
    const { last, near, strings } = stroke
    if (!stroke.active) {
      if (Math.hypot(e.clientX - last.clientX, e.clientY - last.clientY) < 4) return
      if (Math.abs(near.across(e) - near.across(last)) < Math.abs(near.along(e) - near.along(last))) {
        stroke = undefined
        return
      }
      stroke.active = true
      surface.setPointerCapture(e.pointerId)
    }
    e.preventDefault()
    // A fast swipe can cross all six between pointer events. Include the
    // starting string on the first segment, then count each crossing once.
    const hits = []
    for (const s of strings) {
      const a = snap(s.across(last)), b = snap(s.across(e))
      const t = a / (a - b)
      if (!(t >= 0 && t <= 1) || (t === 0 && stroke.moved)) continue
      const at = s.along(last) * (1 - t) + s.along(e) * t
      if (at >= 0 && at <= s.length) hits.push({ t, string: s.string, speed: b - a })
    }
    const elapsed = Math.max(1, e.timeStamp - last.timeStamp)
    for (const hit of hits.sort((a, b) => a.t - b.t)) {
      const velocity = Math.min(1, 0.48 + Math.abs(hit.speed) / elapsed * 0.25)
      pluck(hit.string, { direction: hit.speed * stroke.down > 0 ? 'down' : 'up', velocity, brush: true })
    }
    stroke.moved = true
    stroke.last = e
  }
  surface.addEventListener('pointermove', (e) => {
    if (e.buttons) move(e)
  }, true)
  const end = (e) => {
    if (e.pointerId === stroke?.id) stroke = undefined
  }
  surface.addEventListener('pointerup', (e) => {
    if (stroke?.active) move(e)
    end(e)
  })
  surface.addEventListener('pointercancel', end)
  surface.addEventListener('lostpointercapture', (e) => {
    if (e.target === surface) end(e)
  })
}

// A held note owns a one-finger drag, even across strings. From an empty
// fret, slide along the neck to place a note or across it to strum. Keep
// the camera's pointer bookkeeping intact so a second touch can pinch.
export function fretting(surface, guitar, { editable, place, commit, target }) {
  let press, blockClick, frame
  function clear() {
    if (press?.previewing && press.piece === editable()) guitar.set(press.before)
    cancelAnimationFrame(frame)
    target.hidden = true
    press = undefined
  }
  function locate(e) {
    const { left, top } = surface.getBoundingClientRect()
    return guitar.locate(e.clientX - left, e.clientY - top)
  }
  function preview(cell) {
    if (press.piece !== editable()) return clear()
    const label = target.firstElementChild
    const [x, y] = cell ? guitar.project(cell.string, cell.fret) : [press.x, press.y]
    target.style.left = x + 'px'
    target.style.top = y + 'px'
    target.toggleAttribute('data-cancel', !cell)
    label.textContent = cell
      ? 'String ' + cell.string + (cell.fret ? ' · Fret ' + cell.fret : ' · Open')
      : 'Release to cancel'
    if (press.dragging) {
      if (cell) {
        const key = cell.string + '/' + cell.fret
        if (key !== press.last) {
          press.last = key
          press.grip = place(press.before, cell, press.held && press.cell, true)
          if (press.grip) guitar.set(press.grip)
          else if (press.previewing) guitar.set(press.before)
          press.previewing = !!press.grip
        }
        if (!press.grip) label.textContent = 'Out of reach'
      } else if (press.previewing) {
        guitar.set(press.before)
        press.previewing = false
        press.last = undefined
      }
    }
    const center = Math.min(surface.clientWidth - 70, Math.max(70, x))
    label.style.left = center - x + 'px'
    label.style.top = (y > 72 ? -52 : 52) + 'px'
    target.hidden = false
  }
  surface.addEventListener('pointerdown', (e) => {
    clear()
    blockClick = !e.isPrimary
    if (blockClick || e.button || !editable()) return
    const dot = e.target.closest('[data-string][data-fret]')
    if (dot?.hasAttribute('data-marker')) return
    const cell = dot ? { string: +dot.dataset.string, fret: +dot.dataset.fret } : locate(e)
    if (!cell) return
    const { frets, fingers, roles, slides, vibrato, bends, capo } = guitar.snapshot()
    const before = { frets, fingers, roles, slides, vibrato, bends, capo }
    const held = frets[6 - cell.string] === cell.fret
    const [x, y] = guitar.project(cell.string, cell.fret)
    press = { id: e.pointerId, start: e, before, cell, held, x, y, piece: editable() }
    preview(cell)
  }, true)
  surface.addEventListener('pointermove', (e) => {
    if (press?.id !== e.pointerId || !e.buttons) return
    if (press.cancelled) return e.stopImmediatePropagation()
    if (!press.dragging) {
      const dx = e.clientX - press.start.clientX, dy = e.clientY - press.start.clientY
      if (Math.hypot(dx, dy) < 4) return
      blockClick = true
      if (!press.held) {
        const [x, y] = guitar.project(press.cell.string, press.cell.fret ? 0 : 1)
        const u = press.x - x, v = press.y - y
        if (Math.abs(dy * u - dx * v) >= Math.abs(dx * u + dy * v)) return clear()
      }
      press.dragging = true
      surface.setPointerCapture(e.pointerId)
    }
    e.preventDefault()
    e.stopImmediatePropagation()
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => preview(locate(e)))
  }, true)
  surface.addEventListener('pointerup', (e) => {
    if (press?.id !== e.pointerId) return
    const { cell, held, dragging, piece, before } = press
    const to = press.cancelled ? null : dragging ? locate(e) : cell
    blockClick = true
    if (!to || editable() !== piece ||
        (dragging && held && to.string === cell.string && to.fret === cell.fret)) return clear()
    const grip = press.last === to.string + '/' + to.fret
      ? press.grip : place(before, to, held && cell, !!dragging)
    if (grip) press.previewing = false
    clear()
    commit(grip, to)
  }, true)
  function cancel(e) {
    if (press && (!e.pointerId || press.id === e.pointerId)) {
      blockClick = true
      clear()
    }
  }
  surface.addEventListener('pointercancel', cancel)
  surface.addEventListener('lostpointercapture', (e) => {
    if (e.target === surface) cancel(e)
  })
  window.addEventListener('blur', cancel)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && press) {
      // Ignore further motion until this pointer lifts.
      if (press.previewing && press.piece === editable()) guitar.set(press.before)
      press.previewing = false
      press.cancelled = true
      cancelAnimationFrame(frame)
      target.hidden = true
    }
  })
  surface.addEventListener('click', (e) => {
    if (blockClick && e.detail) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  }, true)
}
