const copy = document.getElementById('copyCode')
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
