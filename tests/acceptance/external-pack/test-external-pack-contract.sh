#!/usr/bin/env bash
# What a pack author does before starting the app, for each fixture pack: build it, validate it, type-check it against
# what the build generated, and run its specs. What this is given is for vitest.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
APACK="$ROOT/node_modules/.bin/apack"
source "$ROOT/tests/acceptance/external-pack/support.sh"

for PACK in "${FIXTURE_PACKS[@]}"; do
  cd "$PACK"
  "$APACK" pack build
  "$APACK" pack validate
  "$ROOT/node_modules/.bin/vue-tsc" --noEmit -p "$PACK"
  "$APACK" pack test --contract "$@"
done
