# `@apackdev/tools/pack-build`

Reads the source of a pack and compiles what no bundler does. It runs in Node, in the CLI and in the test harness, which
both carry it in their bundles; the app never loads it.

- `pack/` is the pack itself. `describePackSource` takes what the pack's `pack.ts` exports, once that has run, and
  answers all that a build needs: the manifest, the help, the content to compile, the machines, the modules to generate.
  It throws everything that keeps the pack from being built, in one error.
- `pack/describe.ts` is what a unit test needs of the pack whose `pack.ts` it imported (`describeImportedPack`): the
  manifest, the content to compile and the folder of the pages. It takes the definition at its word where only a build looks
  further, such as at the help and at what a script names, and loads neither TypeScript nor a parser of Markdown. Every file
  of a pack's unit tests begins with it.
- `pack/doors.ts` and `frontend.ts` write `src/__generated__/`. A door is a binding over the types of the pack's own
  modules and repeats none of its facts, so the listing of the folders is all it takes to write the backend's.
- `content-compiler.ts` turns the content of a pack into data, each part by the format it is given (`content/format.ts`).
- `validate-graphs.ts` reads the pack's machines with the compiler and holds them to each other.

## Rules

- It depends on `@apackdev/sdk` and `@apackdev/host/pack-format`, and on nothing else of the host or of the command (`APART`,
  `scripts/lint/imports.ts`). Its entry, `@apackdev/tools/pack-build`, is for this repository's own specs and scripts.
  What only the app can say of a pack
  (whether its settings hold against their schema) is said where both are at hand, in the CLI.
- The compilers stay in the tools: `typescript`, `yaml` and `mdast` are no dependency of the SDK or of the pack format.
- It knows no pack's own content by name (`packages/internal-repo-checks/tests/no-pack-content-specifics.tree.spec.ts`).
