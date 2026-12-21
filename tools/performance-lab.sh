#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
out="${1:-test-results/performance}"
tools/review-app.sh "$out"
cp examples/performance-lab/* "$out/"
