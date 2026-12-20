const entries = [...document.querySelectorAll('aside a[href^="#"]')]
function locate() {
  const active =
    entries.findLast(
      (a) => document.querySelector(a.hash).getBoundingClientRect().top < 95,
    ) ?? entries[0]
  for (const a of entries)
    if (a === active) a.setAttribute('aria-current', 'location')
    else a.removeAttribute('aria-current')
}
addEventListener('scroll', locate, { passive: true })
locate()
