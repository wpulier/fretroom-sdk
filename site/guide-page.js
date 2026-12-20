const entries = [...document.querySelectorAll('aside a[href^="#"]')]
function locate() {
  const active =
    (window.innerHeight + window.scrollY >=
    document.documentElement.scrollHeight - 2
      ? entries.at(-1)
      : entries.findLast(
          (a) =>
            document.querySelector(a.hash).getBoundingClientRect().top < 95,
        )) ?? entries[0]
  for (const a of entries)
    if (a === active) a.setAttribute('aria-current', 'location')
    else a.removeAttribute('aria-current')
}
addEventListener('scroll', locate, { passive: true })
locate()

const menu = document.getElementById('section-menu')
const links = [...document.querySelectorAll('aside a')]
for (const link of links) menu.add(new Option(link.textContent, link.href))
menu.onchange = () => {
  if (menu.value) location.href = menu.value
  menu.selectedIndex = 0
}
