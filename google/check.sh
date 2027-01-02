#!/usr/bin/env bash
# Run the release checks from a clean checkout without any Google credentials.
set -euo pipefail
cd "$(dirname "$0")/.."
if (( $# > 1 )) || [[ ${1:-} != "" && ${1:-} != --local ]]; then
  echo 'Usage: bash google/check.sh [--local]' >&2
  exit 2
fi
if [[ -z ${CHROME:-} ]]; then
  CHROME=$(command -v google-chrome || command -v chromium || command -v chromium-browser || true)
fi
if [[ ! -x $CHROME ]]; then
  echo 'Set CHROME to a recent Chrome or Chromium executable with WebMCP support.' >&2
  exit 1
fi
export CHROME FLAT=1 STARTER_MODE=flat STARTER_TIMEOUT_MS=60000
"$CHROME" --version
if [[ ${1:-} != --local ]]; then
  java -version
fi
if [[ ${1:-} != --local || ! -x node_modules/.bin/vite || ! -x google/node_modules/.bin/firebase ]]; then
  npm ci --ignore-scripts --no-fund --no-audit
  npm --prefix google ci --ignore-scripts --no-fund --no-audit
fi
python3 -B google/test/releases.py
npm run build
npm test
npm --prefix google test
npm run test:guide-browser
npm run test:studio
node tools/timeline-test.mjs
npm run test:imports
npm run test:song-import
npm run test:catalog
npm run test:control
npm run test:starter
if [[ ${1:-} == --local ]]; then
  echo 'Local run uses the Auth emulator with simulated storage. Firestore rules run in the full check.'
  TEST_WEBMCP=native npm --prefix google run test:auth
else
  npm --prefix google run test:auth
  TEST_WEBMCP=native npm --prefix google run test:emulators
fi
