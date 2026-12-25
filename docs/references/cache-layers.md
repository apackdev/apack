# Cache layers

What is not done again because it was done before. Every record goes by the content of what was read, not by a file's
time, and those of ours are written only once the work has succeeded.

| Record | Where | Spares | Goes by |
|---|---|---|---|
| A check that passed | `apack-chain/passes/` in the git directory all worktrees share | the check, in every worktree | what [`steps.ts`](../../scripts/lib/steps.ts) says it reads, its command, Node, and the variables that say which app is built |
| A build of the chain, each published package's included | `node_modules/.cache/apack-chain/last/` | the build, in this checkout, while its output is there unchanged | the same |
| A pack's `dist` | `dist/build-receipt.json` | `apack pack build` | the pack's files, the packages it is built with, and the options ([`pack-receipt.ts`](../../packages/host/src/build/pack-receipt.ts)) |
| A pack's generated modules | `<pack>/.apack/codegen.json` | generating them | the pack's code and JSON, those packages, and the bytes it wrote |
| A pack's definitions for the script editors | `<pack>/.apack/definitions.json` | making them, in a development build | the files TypeScript read for them, the names of all the pack's files, its configuration, and what is installed ([`kept-definitions.ts`](../../packages/tools/src/build/kept-definitions.ts)) |
| Types and lint | `node_modules/.cache/tsbuildinfo/`, `eslint/` | files that didn't change | what `tsc` and eslint keep themselves |

- **A pass says that nothing the table names has changed since.** What a check reads and the table does not name, nobody
  compared. `npm run chain -- --sealed` refuses a step every file it doesn't declare, on a Mac.
- With an override that is a `file:` path (`npm run deps:local`), or a broker of your own in `APACK_TERMINAL_BINARY`, a pass
  counts until one of those files is written again: they are the only ones that go by their time.
- `npm run chain -- --all` runs what it is asked for whether it has passed or not. A pass that no run has used for 30
  days is removed.
- Any of these can be deleted. It costs the work it spared.
