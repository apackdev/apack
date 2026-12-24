# __NAME__

An [apack](https://github.com/spankyed/apack) pack.

## Where things are

| | |
|---|---|
| `pack.ts` | What the pack is made of: its features, what they ship for the user, its settings |
| `src/features/<name>/feature.ts` | One feature: what it stores, what its page shows, what it can be asked |
| `src/features/<name>/page.vue` | That feature's page |
| `src/content/` | What the user gets with the pack as data of their own: rows of its features, pages, slash commands |
| `src/scripts/`, `src/flows/` | The actions, prompts and flows it brings, which the user can change |
| `src/__generated__/` | Written by the build from the files above, so that every name is checked where it is used. Not committed |

`apack pack add feature <name>` adds a feature (with `--system-only`, one that is a machine in the backend and has no
page). `apack pack add --help` lists what else there is: steps, artifacts, blocks, actions, prompts, flows, pages, slash
commands, services, migrations.

## Commands

| | |
|---|---|
| `npm run build` | Compile the pack to `dist/` |
| `npm test` | Unit tests, against the pack's own runtime in memory |
| `npm run test:app -- --host <path>` | The Playwright suite in `tests/e2e/`, in an apack checkout or `.app` with this pack installed |
| `npm run typecheck` | The types, the pages' as well |
| `npm run validate` | Check what the pack defines and what its code may say, without building |
| `npm run dev` | Build, install into the development app, and reload it on a change |

## Releasing

`apack pack build --release` and `apack pack export --out release` write `<id>-<version>.tgz`, with its `.sha256` and its
`.integrity.json` beside it. Attach all three to a GitHub release tagged with the version in `package.json` (`v1.2.3`):
`apack pack install <owner>/<repo>` installs from there, and the app finds the next one there.
