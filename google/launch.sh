#!/usr/bin/env bash
# Run in a signed-in Google Cloud Shell checkout of the public SDK.
set -eu
if [ "$#" -gt 1 ] || { [ "$#" -eq 1 ] && [ "$1" != "--hosting-only" ]; }; then
  echo 'Usage: bash google/launch.sh [--hosting-only]' >&2
  exit 1
fi
cd "$(dirname "$0")/.."
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' 2>/dev/null; then
  if [ -f "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
    . "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
    nvm install 24
    nvm use 24
  else
    echo 'Install Node 24 or newer, then run this launcher again.' >&2
    exit 1
  fi
fi
npm ci --ignore-scripts --no-fund --no-audit
npm --prefix google ci --ignore-scripts --no-fund --no-audit
npm run build
npm --prefix google test
# Credentials stay in Google's session. Cloud Shell normally supplies them
# automatically. Fall back to Google's interactive sign-in within this terminal.
if ! google/node_modules/.bin/firebase projects:list --json --non-interactive >/dev/null; then
  google/node_modules/.bin/firebase login --no-localhost
fi
npm --prefix google run deploy -- "$@"
