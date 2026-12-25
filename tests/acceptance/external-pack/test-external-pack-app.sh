#!/usr/bin/env bash
# Each fixture pack's Playwright suite, run from the pack's directory against this checkout's built app. Arguments go
# to Playwright. The packs are built by test-external-pack-contract.sh, which runs first: --prebuilt refuses a build
# older than its sources.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
APACK="$ROOT/node_modules/.bin/apack"
export APACK_HOST="$ROOT"
source "$ROOT/tests/acceptance/external-pack/support.sh"

for PACK in "${FIXTURE_PACKS[@]}"; do
  if [ ! -d "$PACK/dist" ]; then
    echo "$PACK is not built. Run npm run test:external-pack:contract first." >&2
    exit 1
  fi
done

for PACK in "${FIXTURE_PACKS[@]}"; do
  cd "$PACK"
  "$APACK" pack test --host "$ROOT" --prebuilt "$@"
done
