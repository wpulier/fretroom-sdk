export const guides = {
  placement: 'Finger placement',
  next: 'Next movement',
  picking: 'Picking',
  rhythm: 'Rhythm',
  phrase: 'Phrase',
  chord: 'Chord',
  scale: 'Scale',
  notes: 'Notes',
  intervals: 'Intervals',
}
export const modes = ['auto', 'pin', 'hide']
const automatic = Object.fromEntries(
  Object.keys(guides).map((k) => [k, 'auto']),
)

export function layout(value) {
  return Object.fromEntries(
    Object.keys(guides)
      .filter((k) => modes.includes(value?.[k]))
      .map((k) => [k, value[k]]),
  )
}

// Keep a private overlay, never a modified lesson. Resolve against defaults
// again on every open so a change on another piece can be inherited.
export function preferences(store) {
  const session = new Map()
  const read = (key) => {
    try {
      return store.get(key) ?? session.get(key)
    } catch {
      return session.get(key)
    }
  }
  const write = (key, value) => {
    session.set(key, value)
    try {
      store.set(key, value)
    } catch {}
  }
  let key, inherited, local
  const defaults = () => ({ ...automatic, ...layout(read('guides.default')) })
  const get = () => ({ ...defaults(), ...inherited, ...local })
  const save = () => write(key, local)
  return {
    open(id, included) {
      key = 'guides.piece.' + id
      inherited = layout(included)
      local = layout(read(key))
      return get()
    },
    get,
    change(name, mode) {
      if (!(name in guides)) return
      if (mode === undefined || mode === (inherited[name] ?? defaults()[name]))
        delete local[name]
      else if (modes.includes(mode)) local[name] = mode
      save()
    },
    saveDefault() {
      const current = get()
      write('guides.default', current)
      local = Object.fromEntries(
        Object.entries(current).filter(
          ([k, v]) => inherited[k] && inherited[k] !== v,
        ),
      )
      save()
    },
    reset() {
      local = Object.fromEntries(
        Object.entries(defaults()).filter(
          ([k, v]) => inherited[k] && inherited[k] !== v,
        ),
      )
      save()
    },
    display: () => ({ full: true, ...read(key + '.display') }),
    remember: (value) => write(key + '.display', value),
  }
}
