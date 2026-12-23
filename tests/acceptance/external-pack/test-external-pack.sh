#!/usr/bin/env bash
# Both halves of the external-pack check, in order, for running by hand. The chain runs them as two steps:
# the contract half needs no app, and the app half reads its output after `build:runtime`. Extra args are
# forwarded to Playwright.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
bash "$HERE/test-external-pack-contract.sh"
bash "$HERE/test-external-pack-app.sh" "$@"
