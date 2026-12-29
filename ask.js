export { invitation } from './handoff.js?v=80a300097a20'

// Offered only after an explicit Connect request to an assistant on this computer.
export function setup({ zip, sha256, version }) {
  return [
    'Connect my local Fretroom player to this assistant. Only proceed if running on my computer with permission to install locally. Otherwise explain how to use the web player.',
    'Check for Fretroom-lessons and Python 3.9+ (python3 or py on Windows). Resolve a writable location once. Quote it throughout. Preserve music, backups and user files. Download the official ' +
      version +
      ' archive only if needed from ' +
      zip +
      ' and verify SHA-256 ' +
      sha256 +
      ' before extracting. Stop on mismatch. Stage updates separately, back up the existing installation and never replace my lessons.',
    'Run start.py there and open its actual loopback address. Register control.py mcp as a local stdio tool with my approval or use control.py directly. Check capabilities before claiming connection. Use save_music for music. Give me the verified local link.',
  ].join('\n')
}
