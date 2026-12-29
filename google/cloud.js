// Only Firebase Hosting ships this module. Keep the public SDK and ZIP independent.
export async function cloudKeep(place) {
  if (place.cloud.origin !== location.origin) {
    // Firebase also serves a web.app alias. Use one origin for browser storage
    // and the sign-in popup, preserving the score fragment and the current piece.
    if (location.hostname === place.cloud.settings.projectId + '.web.app') {
      location.replace(
        place.cloud.origin +
          location.pathname +
          location.search +
          location.hash,
      )
      // Never consume a shared link in the alias's separate browser storage.
      return new Promise(() => {})
    }
    throw Error('Unexpected studio address.')
  }
  const { connect } = await import('./account.js')
  return connect(place)
}
