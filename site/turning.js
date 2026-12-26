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
