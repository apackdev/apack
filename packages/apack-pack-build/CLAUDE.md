# `@apackdev/pack-build`

Reads the source of a pack and compiles what no bundler does. It runs in Node, in the CLI and in the test harness, which
both carry it in their bundles; the app never loads it.

- `src/pack/` is the pack itself. `describePackSource` takes what the pack's `pack.ts` exports, once that has run, and
  answers all that a build needs: the manifest, the help, the content to compile, the machines, the modules to generate.
  It throws everything that keeps the pack from being built, in one error. `describeImportedPack` is the same for a test
  that imported the `pack.ts` itself.
- `src/pack/doors.ts` and `frontend.ts` write `src/__generated__/`. A door is a binding over the types of the pack's own
  modules and repeats none of its facts, so the listing of the folders is all it takes to write the backend's.
- `src/content-compiler.ts` turns the content of a pack into data: `content/format.ts` for a format of the pack's own,
  `compilers/` for the SDK's kinds.
- `src/validate-graphs.ts` reads the pack's machines with the compiler and holds them to each other.

## Rules

- It depends on `@apackdev/sdk` and `@apackdev/pack-format`, never on `@apackdev/host`. What only the app can say of a pack
  (whether its settings hold against their schema) is said where both are at hand, in the CLI.
- The compilers stay here: `esbuild`, `typescript`, `yaml` and `mdast` are no dependency of the SDK or of the pack format.
- It knows no pack's own content by name (`packages/internal-repo-checks/tests/no-pack-content-specifics.tree.spec.ts`).
