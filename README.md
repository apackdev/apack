<p align="center">
  <img src="resources/readme-banner.png" alt="apack" width="100%" />
</p>

<h1 align="center">apack</h1>

<p align="center">
  <strong>A programmable desktop workspace.</strong><br />
  <strong>Build tools around your work, then share them as packs.</strong>
</p>

---

**apack is a programmable desktop workspace for working with and building shared tools.** A pack can contain
reusable actions, prompts, and flows or add an entire feature with its own interface, services and data.
Most of apack's features ship in the [default-setup](packages/default-setup) pack, using the same APIs available to pack authors.

Conversations, pages and automation work with a shared data layer. Write actions and prompts as scripts,
and put them together in flows: steps that run when something happens, on a schedule, or when you say so.
A flow can run code, ask a model, read and change your data, and run another flow. Conversations can present
interactive controls and results as plans, diffs, pages and other artifacts.

The included tools cover coding, pages of your own (notes, documents and task lists) and web browsing.
In a code project, you can edit and review code, use the terminal, and manage Git changes and pull requests.
Everything is found and done from one search (⌘K, or Ctrl+K), and what waits for you is in one list. You can extend
these tools or add your own through packs.

Workspace data is stored locally, with backup and restore support.

## Project status

apack is under active development. The instructions below run the project from source; packaged
downloads are listed in [GitHub Releases](https://github.com/apackdev/apack/releases) when available.

## Develop apack

Run these commands from the root of the **apack source monorepo**. They develop the desktop app
itself; a pack of your own has a separate workflow, described below.

Requirements:

- **Node.js 24 LTS, 24.12.0 or newer**, and **npm 11 or newer**: the root `package.json` declares both (`engines`).
- Git.

`npm ci` installs everything else. [CLAUDE.md](CLAUDE.md) has the repository's setup and validation
guidance, and the [Windows VM guide](docs/references/guides/windows-development-vm.md) describes the
shared Windows development environment.

```sh
git clone https://github.com/apackdev/apack.git
cd apack
npm ci
npm run dev
```

`npm run dev` prepares the shipped pack and backend, starts the renderer development server and
pack watcher, and launches Electron. Frontend edits use hot reload; backend and pack changes rebuild
through the development workflow.

| Command | Purpose |
|---|---|
| `npm run dev` | Develop the app with builds and watchers |
| `npm run dev:inspect` | Start development with Electron's Node debugger |
| `npm run spec` | While working: the specs your uncommitted changes affect |
| `npm run check` | Before a commit: those specs, and the types, lint and format of what changed |
| `npm run chain` | When done: every build and check in dependency order, each only when something it reads has changed |
| `npm run build:app` | Build what the app is made of, as far as it has changed |

[What to run after a change](CLAUDE.md#what-to-run-after-a-change) says more, and `npm run chain -- --help` lists its
options.

### Where its data is

The app that `npm run dev` starts keeps its data apart from an installed one's:

| | Data | Logs |
|---|---|---|
| macOS | `~/Library/Application Support/apack-dev` | `~/Library/Logs/apack-dev` |
| Windows | `%APPDATA%\apack-dev` | `logs` in that folder |
| Linux | `~/.local/share/apack-dev`, or in `$XDG_DATA_HOME` | `logs` in that folder |

`npm run db:reset -- --force` deletes that data, and the API keys stored there too unless you add `--keep-keys`. It
needs nothing of what is there to be readable, so it is also the way on from data an older version left.

Started with `APACK_USER_DATA_DIR` naming a folder, the app keeps its data in there and its logs in `apack/logs` below
it, so a new folder is a start with nothing. In a linked worktree `npm run dev` takes a folder of its own by itself, and
prints it.

### Build a local preview

```sh
npm run build:preview -- --version 0.4.0
```

This builds unsigned **apack Preview** in `dist/preview`, with a separate app identity and data
location. The version is a local build input; the command does not change release metadata or publish
anything. See [preview builds](docs/references/preview-builds.md) for details.

For automation against existing source builds, use `npm run dev:open` and `npm run dev:drive`.
They do not start the development build/watch workflow. See [drive](drive/README.md) for preparation
and usage. Production packaging and signing are separate from local preview builds.

## Build a pack

A pack is a project of its own, in TypeScript and Vue. Its `pack.ts` says what it is made of, and each of its features
is a folder with a `feature.ts`: what it stores, what can be asked of it, the page a person uses it on, and its
settings. Its commands live under **`apack pack`**, which `npx apack pack --help` lists; the root monorepo's
`npm run dev` is for developing apack itself. The packages a pack builds on are not published, so for now a pack is
written in a checkout of this repository, in a folder `packs/` that git ignores:

```sh
npm run build:app                        # once: an app to run the pack in
mkdir packs && cd packs
npx apack pack init my-pack
cd my-pack && npm run dev
```

[How packs are written](docs/authoring-packs.md) goes on from there: what a feature stores, its commands and its page,
scripts, flows and tests. Three packs here show what one holds:

- [bundled-ui-pack](tests/packs/bundled-ui-pack), the smallest: one feature with its page and its settings, and a flow
  with the script that it runs.
- [external-pack](tests/packs/external-pack), one with a part of nearly every kind. The tests of both run them in the
  real app (`npm run test:external-pack`).
- [default-setup](packages/default-setup), the pack the app ships.

## Architecture

apack separates the desktop host from the features it runs:

- **Features that are reached by name.** A feature has commands, which do a thing and answer, and views, which a window
  follows live. What goes on over time, as a terminal does, is a state machine (`@apackdev/state`). A window and the
  backend talk over one typed link (`@apackdev/link`) through an Electron `MessagePort`: no TCP port is opened.
- **Packs declared in code.** A build reads a pack's `pack.ts`, checks what it declares, and writes the typed
  functions by which its features ask and tell each other (`#generated/…`). The built pack says what it holds, so the
  app can list it without running it.
- **Shared data and services.** EARS provides the entity-attribute-relation graph, persisted by
  [elmdb](https://github.com/apackdev/elmdb), a database written in Rust. What needs the app itself is a service of the host:
  calling models, the user's API keys, terminals, the history of runs.
- **Extensible presentation.** Vue powers the shell and pack views, over one UI kit and one theme. Packs contribute
  frontend surfaces, editors, message blocks and artifact viewers. Settings are declared, with their words and what
  they start as, and the app draws their pages.

| Area | Responsibility |
|---|---|
| `packages/main`, `packages/preload` | Desktop lifecycle, windows, protocols and IPC |
| `packages/server`, `packages/renderer` | Backend process/transport and frontend shell |
| `packages/pack-format` | What a built pack is, and how one is read |
| `packages/host` | Pack discovery, installation and runtime; host services and settings |
| `packages/default-setup` | Shipped features, extensions and content |
| `packages/sdk`, `packages/ui` | Pack-facing APIs, types, components and editors |
| `packages/tools` | The `apack` command; the code generation, content compilers and bundlers of a pack, and what it is tested with |
| `packages/internal-*` | Checks of the repository's own tooling, and the Node and Chrome versions Electron bundles, which the builds target |

[The host's guide](packages/host/CLAUDE.md#packs) says how a pack is installed and loaded.
For the documentation map, start at [docs/README.md](docs/README.md). Contributors should also read
[CLAUDE.md](CLAUDE.md) before changing code or running validation.

## License

[MIT](LICENSE).
