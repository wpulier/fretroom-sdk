if (new URLSearchParams(location.search).has('program'))
  location.replace('editor.html' + location.search + location.hash)
