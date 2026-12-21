const url = new URL(location.href)
if (url.pathname.endsWith('/motion.html'))
  url.searchParams.set('program', 'motion')
// Preserve shared preview URLs after moving performances into the SDK.
if (/\/playing\/(?:index\.html|editor\.html)?$/.test(url.pathname)) {
  if (!url.searchParams.has('program'))
    url.searchParams.set('program', 'motion')
  if (!url.searchParams.has('clip')) url.searchParams.set('clip', 'Pattern')
  location.replace('../editor.html' + url.search + url.hash)
} else if (url.searchParams.has('program')) {
  location.replace('editor.html' + url.search + url.hash)
}
const copy = document.getElementById('copyCode')
if (copy)
  copy.onclick = async () => {
    const snippet = document.getElementById('snippet')
    try {
      await navigator.clipboard.writeText(snippet.textContent)
      copy.textContent = 'Copied'
      setTimeout(() => {
        copy.textContent = 'Copy'
      }, 1800)
    } catch {
      const range = document.createRange()
      range.selectNodeContents(snippet)
      window.getSelection().removeAllRanges()
      window.getSelection().addRange(range)
    }
  }
