# __NAME__

An [apack](https://github.com/spankyed/apack) pack.

## Commands

| | |
|---|---|
| `npm run build` | Compile the pack to `dist/` |
| `npm test` | Unit tests, against the pack's own runtime in memory |
| `npm run test:app -- --host <path>` | The Playwright suite in `tests/e2e/`, in an apack checkout or `.app` with this pack installed |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run validate` | Check the manifest and what the pack's code may say, without building |
| `npm run dev` | Build, install into the development app, and reload it on a change |

`apack pack add feature <name>` scaffolds a feature (pass `--system-only` for a headless backend system with no
surface); `apack pack add --help` lists the rest (steps, artifacts, blocks, actions, prompts, flows, services,
migrations).

## Releasing

`apack pack build --release` and `apack pack export --out release` write `<id>-<version>.tgz` and its `.sha256`. Attach
both to a GitHub release tagged with the version in `apack.json` (`v1.2.3`): `apack pack install <owner>/<repo>` installs
from there.
