# @apackdev/sdk

What a pack is written against, and what the app, the tools and the tests share with it. It imports no other package of
this repository, so what it needs of the app reaches it through a port (below). Paths start at `packages/sdk`.

## What is here

Outside this package its code is imported by one of these entries. Each is the `index.ts` of the folder it is named for,
and gives what the other folders in its row have as well.

| `@apackdev/sdk` and | For | In `src/` |
|---|---|---|
| `/define` | The words a pack is written in: fields, entities and relations, features, scripts and flows, the pack, and what names one. They only describe, so any module of a pack may use them | `define/`, `ids/` |
| `/generated` | What the modules of `#generated` are written with, and for those alone. Every name in them comes out of the pack's own modules, so an editor has it as it is written, before anything is built | `generated/` |
| `/framework` | What a definition comes to: the manifest (`describe.ts`), what the app registers (`registration.ts`), and what a command, a view, a projection and a system are | `framework/` |
| `/events` | What one part of the app tells another: messages, asks, log lines, errors. **The top of `src/events/index.ts` is the page that explains it**: read it before you change anything here, in the bus or in a transport | `events/`, `logger/` |
| `/ears` | The data: how it is read and written, over the database that this process has bound. elmdb is underneath, and whatever a pack needs of it has a name here (`create-ears.ts`, `query.ts`), so that no pack depends on it. The SDK stores nothing: every entity and relation is a pack's or the host's. [TYPED-EARS.md](TYPED-EARS.md) says what the types promise | `ears/` |
| `/fe` | What a component has: its feature's views, commands and settings, its place, drafts, the shell, notices and questions, references | `fe/` |
| `/services` | What the app does for a pack: models, secrets, run history, terminals, settings. What a script is given is put together here, since a script imports nothing. Beside them the code a person types into the data console or gives `apack db query`, which means the same in both | `services/`, `repositories/`, `database-console/` |
| no name | The types of the settings and of the data, and what the packs registered: who plays a role, artifacts, the blocks of an answer | `types/`, `designations/`, `artifacts/`, `blocks/` |
| `/content` | Rows of a pack's own kinds that it ships as files: what they are written as and compiled to, and writing them without losing what a person made of them | `content/`, `build/` |
| `/utils/pure`, `/utils` | Small functions that load anywhere, with models by their names. And those that need Node, with where the app keeps its data | `utils/`, `actions/`, `env/` |
| `/progress` | Waiting for a process by the work it does, not by the clock | `progress.ts` |
| `/runtime` | The ports to the app, for the app alone | `runtime/` |
| `/testing`, `/testing/fe` | An app and a window in memory, for specs | `testing/` |

## The ports to the app

**Bind resources, derive behavior.** What a running app has one of belongs to the program that runs it: the bus, the
data, the registered packs, whatever reads the person's files or keys. That program makes them and binds them, once:
`bindHost` in the backend, `bindFeHost` in a window. What is done with them is code of this package (a send, a log line,
an error report, `query`), written once for the app, the tests and the tools. Used before the binding, it throws and
names it.

- **What packs registered is the app's as well.** Modules here look it up (`HostRuntime.packs`) and keep none of it, and
  no function adds to it: a pack's definition is the one way in. `packages/host/tests/packs/registry-state.spec.ts`
  holds them to that.
- **What a pack says of itself is there while the pack is, on or off. Its code is there only while it runs.** So a list,
  a label or a menu is made of the manifests, and only what does something looks for the code.
- **What the app does for a pack is promised here and done in the host** (`packages/host/src/services`), so a pack sees
  the same in the app and in a test, whoever does it.
- **What counts as a secret in a log is the host's to say**, and this package only asks, so that no pack can put a test
  of its own there (`tests/utils/secret-matcher-reach.spec.ts`).
- `APACK_ENV`, `APACK_USER_DATA_DIR` and `APACK_TOUR` are how a process tells the ones it starts which app this is, where
  its data is, and whether it is the copy that shows a person around. `--host` and `APACK_HOST` are what a person types.
  They are other names on purpose: that is a choice, and this its answer.

## Adding to it

- **`exports` in `package.json` is written by hand, and is the list of what is public.** A module nobody listed can't be
  imported from outside. Each entry names its source under `@apackdev/source` and its output for everyone else; one
  whose output isn't built fails the package's build.
- **A mistake of a pack's author must not compile.** `tests/define/types.spec.ts` has a case for each. A change to what
  `define…` takes, or to a door, reaches every pack.
- **A pack's machines have two `state`s, by where they run.** That of `#generated/fe.ts` names commands and views too,
  which cross to the backend. That of `#generated/state.ts` names the other machines there alone (`BackendNetOf`), since
  nobody there would answer the rest.
- **What only the app may use is named `_x`.** A pack that imports one is refused by its build. When a pack needs it,
  make it public: drop the underscore, and keep it as a promise.
- `./runtime/internals`, `./testing/pack-fixture`, `./testing/serialisation-matrix` and `./testing/waiting` name their
  source and nothing else, so no pack can load them.
- **Mind where a module runs.** What a window loads takes no Node module and no `services` with it, so it imports
  `@apackdev/sdk/utils/pure` and never `@apackdev/sdk/utils`, which reads files. That goes for `src/events/`, and for
  all that `src/fe/` takes from the folders beside it.
- **No schema library, no parser, no compiler** among the dependencies
  (`tests/framework/no-format-or-compiler-deps.spec.ts`), since every pack installs this package. Checking a manifest
  that comes from outside is the host's, and compiling is the tools'.
- **Five passes turn a value into JSON, and they differ on purpose.** Read [what each
  decided](../../docs/references/value-serialisation.md) before making a sixth agree with any of them.

## Testing with it

A pack's own specs, and those of the shipped one, run on the whole app without its windows: `@apackdev/tools/testing`,
which is built on this.

| For | From `@apackdev/sdk/testing` |
|---|---|
| Data: a database in a temporary folder, bound | `startTestRuntime()`, and `resetTestData()` for a new one between tests. Give it the `rowRules` of what the test stores: a field that nobody declared can be neither queried nor sorted by |
| What packs registered, without a pack | `testPacks` |
| A model, a key | `fakeInference`, `addTestSecret` |
| A window, its settings, what a person is told and asked | `startFeTestRuntime(…)`, with `fakeSettings`, `fakePrompts` and `fakeDrafts`. What a test gives nothing for throws when it is used, and says what to pass |
| What was sent, and the errors that were reported | `testRootEvents`, `takeSystemErrors()`. No bus runs: hear a `broadcast` with `onSurfaceSend` |
| Something that happens a moment later | `settles(check)`, which has no clock |
| A component, used by role, name and key | `mount`, `byRole`, `press` … of `@apackdev/sdk/testing/fe`, in a spec that starts with `// @vitest-environment jsdom` |

`packFixture` (`@apackdev/sdk/testing/pack-fixture`) writes a pack's folder, for a spec whose subject is what checks,
builds or installs one. It writes source: a pack that is already built, or a folder that only has to be found, is not
its job, and neither is a pack's behavior. A spec moved onto it still has to fail when you break what it asserts.

`npm run typecheck:sdk` checks the types, and `npm run spec -- packages/sdk/src/<file>` runs the specs a file reaches.
