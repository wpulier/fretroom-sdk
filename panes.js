// The two edges that can be dragged: the one beside the list, and the one over the sheet.
// What somebody makes of them is still there on their next visit.
const root = document.documentElement,
  store = 'fretroom.panes'
let kept = {}
try {
  kept = JSON.parse(localStorage.getItem(store)) ?? {}
} catch {}

/**
 * Lets `edge` make the pane `name` larger or smaller. `size` measures the pane, `way` is
 * the direction in which it grows, and between `least` and `most` it stays. Pushed well
 * under `least` it folds away, and a click on what is left brings it back. The style sheet
 * reads the size from `--name` and finds `data-no-name` while the pane is folded.
 */
export function pane(name, edge, { size, way, least, most, changed }) {
  const mine = (kept[name] ??= {}),
    axis = name === 'list' ? 'clientX' : 'clientY'
  let from,
    moved,
    // More than somebody has asked for, while something needs it.
    lift = 0
  function show() {
    const px = lift || mine.size
    if (px) root.style.setProperty('--' + name, px + 'px')
    else root.style.removeProperty('--' + name)
    root.toggleAttribute('data-no-' + name, !!mine.folded)
    changed?.(!mine.folded)
    try {
      localStorage.setItem(store, JSON.stringify(kept))
    } catch {}
  }
  function to(px) {
    lift = 0
    mine.folded = px < least * 0.6
    if (!mine.folded)
      mine.size = Math.round(Math.max(least, Math.min(most(), px)))
    show()
  }
  function fold(folded = !mine.folded) {
    mine.folded = folded
    show()
  }
  const measured = () => (mine.folded ? 0 : size())
  edge.onpointerdown = (e) => {
    if (e.button) return
    edge.setPointerCapture(e.pointerId)
    from = { at: e[axis], size: measured() }
    moved = false
  }
  edge.onpointermove = (e) => {
    if (!from) return
    const by = way * (e[axis] - from.at)
    moved ||= Math.abs(by) > 3
    if (moved) to(from.size + by)
  }
  edge.onpointerup = edge.onpointercancel = () => {
    if (from && !moved && mine.folded) fold(false)
    from = undefined
  }
  // Back to how it came.
  edge.ondblclick = () => {
    lift = 0
    delete mine.size
    fold(false)
  }
  edge.onkeydown = (e) => {
    const by = {
      ArrowUp: axis === 'clientY' && 24,
      ArrowDown: axis === 'clientY' && -24,
      ArrowRight: axis === 'clientX' && 24,
      ArrowLeft: axis === 'clientX' && -24,
    }[e.key]
    if (!by && e.key !== 'Enter') return
    e.preventDefault()
    // The arrows would step through the song as well.
    e.stopPropagation()
    if (!by) return fold()
    to(mine.folded ? (by > 0 ? least : 0) : size() + by)
  }
  show()
  return {
    fold,
    get folded() {
      return !!mine.folded
    },
    /**
     * Makes room for something, for as long as that needs it. The next call with less gives
     * it back, down to the size that somebody has chosen.
     */
    atLeast(px) {
      lift = 0
      show()
      if (px <= size()) return
      lift = Math.round(Math.min(most(), px))
      show()
    },
  }
}
