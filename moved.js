// Songs, the old Playground, the examples and the motion preview are one page now. Links
// to them open the same piece there. The home page passes on the links it once took.
{
  const url = new URL(location.href)
  const asks = url.searchParams
  const inside = /\/playing\/[^/]*$/.test(url.pathname)
  const motion = inside || /\/motion(\.html)?$/.test(url.pathname)
  if (motion && !asks.has('program')) asks.set('program', 'motion')
  if (inside && !asks.has('clip')) asks.set('clip', 'Pattern')
  const moved = /\/(songs|editor|examples)(\.html)?$/.test(url.pathname)
  if (moved && !asks.has("program") && !asks.has("play") && !asks.has("lesson") && !/editor/.test(url.pathname)) asks.set("play","moonrise")
  // The old editor opened on a chord, and on the acoustic.
  if (/\/editor(\.html)?$/.test(url.pathname)) {
    if (!asks.has('program')) asks.set('program', 'chord')
    if (!asks.has('instrument') && asks.get('program') !== 'motion')
      asks.set('instrument', 'acoustic')
  }
  if (motion || moved || asks.has('program'))
    location.replace(
      (inside ? '../' : '') + 'playground.html' + url.search + url.hash,
    )
}
