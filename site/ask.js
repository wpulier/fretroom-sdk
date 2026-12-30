export { invitation } from './handoff.js'

// Downloading the offline player is separate from granting assistant access.
export function setup({ zip, sha256, version, connect = true }) {
  return [
    (connect ? 'Connect my local Fretroom player to this assistant.' : 'Set up Fretroom for offline practice. Do not connect assistant tools.') +
      ' Only proceed if running on my computer with permission to install locally. Otherwise explain how to use the web player.',
    'Check for Fretroom-lessons and Python 3.9+ (python3 or py on Windows). Resolve a writable location once. Quote it throughout. Preserve music, backups and user files. Download the official ' +
      version +
      ' archive only if needed from ' +
      zip +
      ' and verify SHA-256 ' +
      sha256 +
      ' before extracting. Stop on mismatch. Stage updates separately, back up the existing installation and never replace my lessons.',
    'Run start.py there and open its actual loopback address.',
    connect && 'Register control.py mcp as a local stdio tool with my approval or use control.py directly. Check capabilities before claiming connection. Use save_music for music.',
    'Give me the verified local link.',
  ].filter(Boolean).join('\n')
}

// A blocked clipboard must still leave exactly the requested text ready to copy.
export async function copyMessage(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const manual = document.getElementById('manual')
    const field = manual.querySelector('textarea')
    field.value = text
    manual.showModal()
    field.focus()
    field.select()
    return false
  }
}
