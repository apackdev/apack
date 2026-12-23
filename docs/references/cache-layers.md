# Cache layers

What is not done again because it was done before. Every record goes by the content of what was read, never by a file's
time, and those of ours are written only once the work has succeeded.

| Record | Where | Spares | Goes by |
|---|---|---|---|
| A check that passed | `apack-chain/passes/` in the git directory all worktrees share | the check, in every worktree | what [`steps.ts`](../../scripts/lib/steps.ts) says it reads, its command, Node, and the variables that say which app is built |
| A build of the chain | `node_modules/.cache/apack-chain/last/` | the build, in this checkout, while its output is there unchanged | the same |
| A published package's `dist` | `node_modules/.cache/apack-packages-build/` | building it in `packages:ensure` | its sources and what builds it (`BUILD_UNITS`, [`packages-built.ts`](../../packages/apack-host/src/build/packages-built.ts)), and the bytes it wrote |
| A pack's `dist` | `dist/build-receipt.json` | `apack pack build` | the pack's files, the packages it is built with, and the options ([`pack-receipt.ts`](../../packages/apack-host/src/build/pack-receipt.ts)) |
| A pack's generated modules | `<pack>/.apack/codegen.json` | generating them | the pack's code and JSON, those packages, and the bytes it wrote |
| Types and lint | `node_modules/.cache/tsbuildinfo/`, `eslint/` | files that didn't change | what `tsc` and eslint keep themselves |

- **A pass says that nothing the table names has changed since.** What a check reads and the table does not name, nobody
  compared. `npm run chain -- --sealed` refuses a step every file it doesn't declare, on a Mac.
- **No pass counts** while an override is a `file:` path (`npm run deps:local`) or `APACK_TERMINAL_BINARY` names a broker of
  your own: either can be built again without a file here changing.
- `npm run chain -- --all` runs what it is asked for whether it has passed or not. A pass that no run has used for 30
  days is removed.
- Any of these can be deleted. It costs the work it spared.
