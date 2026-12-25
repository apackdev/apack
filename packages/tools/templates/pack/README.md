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

What it begins with goes together: the entity of its first feature, the rows for it in `src/content/examples/`,
`content.examples` in `pack.ts`, and `tests/content.spec.ts`. Change or delete them as one.

`apack pack add feature <name>` adds a feature (with `--system-only`, one that is a machine in the backend and has no
page). `apack pack add --help` lists what else there is: steps, artifacts, blocks, actions, prompts, flows, pages, slash
commands, services, migrations.

## Commands

| | |
|---|---|
| `npm run build` | Compile the pack to `dist/` |
| `npm test` | Unit tests, against the pack's own runtime in memory |
| `npm run test:app` | The Playwright suite in `tests/e2e/`, in the app with this pack installed: that of the checkout the pack is in, or with `-- --host <path>` another checkout or an `.app` |
| `npm run typecheck` | The types, the pages' as well |
| `npm run validate` | Check what the pack defines and what its code may say, without building |
| `npm run dev` | Open the app with this pack in it, and follow each edit |

## Releasing

`apack pack build --release` and `apack pack export --out release` write `<id>-<version>.tgz`, with its `.sha256` and its
`.integrity.json` beside it. Attach all three to a GitHub release tagged with the version in `package.json` (`v1.2.3`):
`apack pack install <owner>/<repo>` installs from there, and the app finds the next one there.
