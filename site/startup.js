// Offer a way out even if the GPU never finishes its first frame.
const banner = document.getElementById('startup')
const timer = setTimeout(() => {
  banner.hidden =
    new URL(location.href).searchParams.has('flat') ||
    !!globalThis.player ||
    document.getElementById('editChoice').open
}, 4500)
document.getElementById('light').onclick = () => {
  const url = new URL(location.href)
  url.searchParams.set('flat', '1')
  location.assign(url)
}
addEventListener('studio-ready', () => {
  clearTimeout(timer)
  banner.hidden = true
})
