# Platform and tools: what is still wanted

Status: **open**, and nobody is working on any of it. These are the rows of the
[platform roadmap](../archive/plans/platform-modernization-roadmap.md) that were left when it closed, with its numbers. How far each
is was read from the code on 2026-12-24. None waits for another.

## In this repository

| What | How far it is |
|---|---|
| A test app each test holds and lets go, so that suites can share their modules (11, 13) | [its own plan](singleton-free-test-harness.md) |
| The type-aware lint over the whole repository (14) | three rules run over the paths `lint:type-aware` names: a promise nobody awaits, one where none is expected, an `await` of what is no promise |
| No chance and no timers in a machine's handlers (14) | `apack pack validate` refuses the wall clock there. It says nothing of `performance.now()`, `setTimeout`, `setInterval`, `Math.random()` and `crypto.randomUUID()` |
| `errorMessage()` for the text of whatever was caught (14) | it reads what a `SuppressedError` holds, where `error instanceof Error ? error.message : …` gives V8's general sentence. About twenty places write the second, and no rule refuses it |
| One bundler for the server and the packages (15) | `tsup` bundles the server, `tsdown` the interface package, and esbuild itself the CLI, the test harness and what a pack runs in the backend. The packages ask for one esbuild, and `tsup`, `tsx` and Vite each bring a newer one; the interface package's build brings a second Vite |
| Packs whose types can be stripped (16) | what is generated for a `pack.ts` holds no namespace any more. Two classes of the shipped pack still declare a field in their constructor's parameters (`GitHubApiError`, `GitHubSignInError`) |
| `isolatedDeclarations` for the SDK and the host (17) | off |
| One tool for the types an editor in the app is given (18) | `rollup` and `rollup-plugin-dts` are here for that alone (`dsl-defs.ts`); `rolldown-plugin-dts` might do it |
| TypeScript 7 (19) | waits for `vue-tsc`, and for its programmatic API, by which a pack is built and held to its rules |
| Node 24's preset for the renderer's configuration (20) | `packages/renderer/tsconfig.node.json` extends `@tsconfig/node22` |

## In the other repositories (22)

apack-state, apack-link, apack-clock, apack-orderings and apack-git ask for Node 24.12, as this one does. elmdb asks for 22.17,
apack-community for 24.11, and apack-terminal's `node` package for none. `erasableSyntaxOnly` is on in apack-state, apack-clock and
apack-orderings alone.

## Repositories of their own, if they are wanted (23 to 26)

- **Secrets, in Rust:** the operating system's key stores, memory that is wiped after use, and the encrypted file.
- **Files that survive a crash:** the host's private file, folder swap, lock and liveness of a process, with a suite that injects
  faults and Windows' retries.
- **The programs of the coding agents:** what starts Claude Code and Codex and reads what they say, so that a change of their
  protocol ships without the app.
- **Asking the system, in Rust:** the tree of processes without `ps`, hashing a tree of files, watching files. Its other half was
  reading native binaries for the pack compiler, which reads none any more.
