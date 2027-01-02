// Whether to fetch ahead what nobody may ask for. Only on a computer, and over a
// fast link that is not paid for by the megabyte. How fast it is, the models that
// are already here can tell.
export function roomToSpare() {
  const { saveData, type, effectiveType = '4g' } = navigator.connection ?? {}
  const computer =
    matchMedia('(any-pointer: fine)').matches &&
    Math.min(screen.width, screen.height) >= 600
  const models = performance
    .getEntriesByType('resource')
    .filter((e) => e.name.endsWith('.glb'))
  const bits = models.reduce((sum, e) => sum + 8 * e.encodedBodySize, 0)
  const time =
    Math.max(...models.map((e) => e.responseEnd)) -
    Math.min(...models.map((e) => e.startTime))
  const fast = effectiveType === '4g' && bits / time > 20e3
  return computer && fast && !saveData && type !== 'cellular'
}
export const playgroundURL = (key, motion = false) => {
  const url = new URL('playground.html', location.href)
  url.searchParams.set('program', motion ? 'motion' : key)
  if (motion) url.searchParams.set('clip', key)
  return url
}
const nav = document.querySelector('fretroom-nav')
if (nav) {
  const links = [
    ['playground', 'Playground', 'playground.html'],
    ['guide', 'Docs', 'guide.html'],
    ['offline', 'Practice offline', 'guide.html#space'],
  ]
  nav.innerHTML = `<header class="wrap">
    <a class="home" href="./">Fretroom</a>
    <nav aria-label="SDK">${links.map(([id, title, url]) => `<a href="${url}" ${id === nav.getAttribute('page') ? 'aria-current="page"' : ''}>${title}</a>`).join('')}</nav>
    <a class="version" href="guide.html#changelog" aria-label="Changelog for v3.16.37">v3.16.37</a>
    <a class="github" href="https://github.com/wpulier/fretroom-sdk">GitHub <span aria-hidden="true">↗</span></a>
    <a class="signIn" href="https://fretroom-b4428cdf.firebaseapp.com/playground.html#my-music">Sign in</a>
  </header>`
}
