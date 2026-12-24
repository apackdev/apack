# @app/server

The backend process: it serves windows over Electron `MessagePort`s, and local tools over an optional user-private socket, on one `@apackdev/link` link each; and it holds the root events, the process boot, and the composition that opens the app's elmdb databases (`@elmdb/ears/database`) for the EARS engines and binds the app. It holds nothing else: behaviour (systems, repositories, flows) lives in packs (`packages/default-setup`), and app runtime in `@apackdev/host`, including the pack runtime (`@apackdev/host/packs/runtime`: loading, lifecycle, reload, applying), the app bus (`createAppBus(registry)`, `@apackdev/host/bus`), the migrations runners (`@apackdev/host/migrations`) and the host services (`createHostRuntime()`, `@apackdev/host/services`); this package wires them together and serves them. `tests/source-layout.spec.ts` lists the files `src/` may hold. Environment variables and the manual boot command are in the root `CLAUDE.md` (App environment).

## Layout

`src/` is one folder per job this package does, and `packages/renderer/src` is the same four plus `views/`, so a
concept found in one is looked for in the same place in the other (`tests/source-layout.spec.ts` says so on
both sides):

| Folder | What belongs there | The renderer's counterpart |
|---|---|---|
| `boot/` | what runs before the app exists: env loading, fatal-error handling, process lifecycle bridge | `boot/` |
| `runtime/` | starting the app and stopping it: this process's resources (the databases, the engine, the registry, the bus) and binding them | `runtime/` |
| `transport/` | the connections of windows and local tools: who may connect, what each is served, and the root events between them and the app | `transport/` (the client) |
| `adapters/` | this process's implementations of what host code is given — today the console | `adapters/` |

`server.ts` and `types.ts` sit at the root. There is no `core/`, `shared/`, `lib/` or `utils/`: a folder
named for a layer rather than a job takes whatever nobody placed, and the guard rejects one. Anything that isn't
transport, boot or composition belongs in `@apackdev/host`, which the same guard is there to keep true.

## Source map (`src/`)

| Path | Purpose |
|------|---------|
| `server.ts` | Entry. Installs the fatal error handling (`boot/errors.ts`) and the shutdown bridge (`boot/lifecycle.ts`, so a quit or a dev reload that arrives while the app starts ends it before anything is served), loads `.env` (`loadEnvFile()`, `boot/env.ts`), starts the app (`startApp()`) and serves it (`startHostTransport()`). A failure is written to stderr as a `{"__fatal": true, message, stack, source}` JSON line and the process exits 1 |
| `types.ts` | The `types` entry (`dist/types.d.ts`): `EARS`, `BaseEntity`, pack content preview types |
| `adapters/logging.ts` | Log output (below) |
| `runtime/index.ts` | The composition: `startApp()`, which starts the app and returns it as one object (below) |
| `transport/tool-server.ts` | `startHostTransport()`: who can connect. It gives each window's port and each tool's socket to the link bus under a connection id of its own, and writes `<appDir>/api-runtime.json` (`0600`) |
| `transport/link-bus.ts` | `createLinkBus()`: what each connection is served: what it tells, asks and follows, and what the backend tells it (below) |
| `transport/encoder.ts` | `safeJsonCodec`, the link's codec, and `encodeJsonSafely`, the event log's |
| `transport/emitter.ts` | `rootEvents`, the app's `RootEvents` (`@apackdev/sdk/runtime`), whose log events it also writes to `app-events.log` |
| `boot/lifecycle.ts` | Structural `process.parentPort` bridge (zero `electron` dependency): early-boot shutdown listener (`SIGTERM`, `{ type: 'shutdown' }` on `parentPort`, Node IPC `disconnect`), `registerGracefulShutdown`, `registerPowerState`, `registerWindowPortHandler`, `registerWindowGoneHandler`, and `notifyServerReady(socket?)` (`{ type: 'ready', socket? }`) |

## What a connection is served (`src/transport/`)

How the parts of the app talk, end to end, is the comment at the top of `packages/apack-sdk/src/events/index.ts`. This is the server's part of it.

- **A connection is one link and nothing beside it.** `startHostTransport()` mints an id for each (`window:<windowId>:<generation>:<uuid>`, `tool:<uuid>`), and that id is the `client` the backend knows it by. It is passed beside what the connection says and never read from it, so no window can speak as another. A window that loads again is a new connection, and the one it had ends.
- **`link-bus.ts` serves a window and a tool alike**, a tool once it has said the token of `api-runtime.json` (`@apackdev/host/transport/sign-in`):
  - *a tell* goes to `receiveClientEvent` (`@apackdev/host/bus`), which holds the event against what the system declares, logs its type, target and sender and never its payload, and puts it on the root events. Nothing answers a tell, so a refused one is reported to that connection alone (`SYSTEM_ERROR`), and the window shows it;
  - *an ask* goes to the running app's bus, which answers it on the ask's own channel, what it says before the answer included. It is logged by its name alone. A window that leaves an ask, or closes, stops what answers it;
  - *a follow* goes to the app's views (`createViewHost`, `@apackdev/host/views`), whose `caughtUp` is what lets the link hold a tell or an answer until the window has been shown what came before it;
  - *what the backend tells surfaces* (`rootEvents.onOutgoing`) goes to every connection, or to the one it names.
- **The order is checked in every order that things can arrive in** (`tests/transport/order.spec.ts`, over `@apackdev/orderings`): what one window asks and tells is handled as it was sent, and a window that follows a view is shown a write before it hears its answer or anything told because of it.
- `encoder.ts` is JSON that carries `BigInt`s and circular structures. `safeJsonCodec` throws on a value it cannot encode, which refuses that one frame; `encodeJsonSafely` never throws ([value serialisation](../../docs/references/value-serialisation.md)).

Packs reach these modules only through the bound `HostRuntime` (`@apackdev/sdk/events` and `@apackdev/sdk/logger` send, log and report errors over `transport.rootEvents`), not by import.

## The app (`runtime/index.ts`)

`startApp()` starts the app in the data directory the process was given and returns it as one `App`:

| Member | |
|---|---|
| `database`, `runHistory` | what it opened: the app's elmdb database (`openDatabaseStore`, `@apackdev/host/database`, which `apack db` opens a data dir with too) and the run history's |
| `engine` | the engine over the database, with its `admin`, which packs are given it without |
| `packs` | the app's registered packs (`createPackRegistry()`, `@apackdev/host/packs`), the host's own among them |
| `services` | the host's services over all of it (`createHostRuntime()`, `@apackdev/host/services`): the settings, the user's keys, backups and the reset, and the rest |
| `views`, `bus` | what windows follow, and what the packs' systems and commands run on |
| `stop()`, `stopNow()` | stop it: once its packs have ended, and at once, which is all that the end of a process has time for |

- Whoever needs a part is given it: `server.ts` hands the transport the packs, the bus and the views, and a spec reads them off the `App`. No module of this package opens, binds or starts anything when it is imported, and none exports a variable that a start fills in.
- The order of the start, and why each step is where it is, is [the pack runtime's Boot sequence](../apack-host/src/packs/runtime/CLAUDE.md#boot-sequence-in-the-apis-runtimeindexts). It refuses while a tool holds the data dir's database write lock (`assertNoDatabaseWriter`): `apack db` holds it while it changes the database (`tests/runtime/db-write-lock.spec.ts`). Outside Electron's runtime it refuses a checkout that would resolve workspace `@apackdev/*` packages to `dist` rather than source (`assertSourceResolution`). Stored settings the packs' declarations refuse start the host's own features alone, and no pack (`tests/runtime/settings-recovery.spec.ts`). A pack whose `onInit` throws or whose own migration fails is left out, the one the app ships too, and the rest start (`tests/runtime/stopped-pack.spec.ts`).
- **Each part says how it stops where it starts** (`onStop`), so stopping goes through them in the reverse order, once each, and a start that fails half-way stops exactly what it had started and throws why. A part that fails to stop is logged and doesn't keep the others from stopping (`tests/runtime/app.spec.ts`).
- **`stop()` waits for the packs before it closes what they run on**: for a system whose cleanup returned a promise and for an `onShutdown` that did ([what may be waited for](../apack-host/src/packs/runtime/CLAUDE.md#boot-sequence-in-the-apis-runtimeindexts)), and then for the terminal brokers it leaves. Each wait lasts while the process does any work, and ends after three seconds of none (`untilEnded`, `@apackdev/host/packs/runtime`): Electron main ends the process itself after five (`SHUTDOWN_TIMEOUT`).
- `bindHost` takes one running app per process, so a spec starts the app again by stopping it first. A stopped one stays bound until then: what still runs of it can report an error, which nobody hears, and finds the databases closed.
- The app's version is the root `package.json`'s, and a packaged app's is in the `build-manifest.json` that main names in `APACK_APP_MANIFEST`.

This package keeps `elmdb` and `@elmdb/ears` as dependencies so the packaged app ships them (tsup leaves both external, so the host and the SDK it inlines share the one EARS installed beside the binding), but no code here imports `elmdb` (the lint rule `apack/reserved`). It declares `msgpackr-extract`, EARS' `msgpackr`'s optional native codec, as an optional dependency of its own: electron-builder's collector leaves a linked package's dependencies' optional dependencies out, which `build/prod/verify-node-modules.mjs` refuses, and a direct declaration is what puts it in the packaged app.

## Host transport (`transport/tool-server.ts`)

- **No TCP port is opened.** Electron windows connect over direct `MessagePort` channels brokered by Electron main (`registerWindowPortHandler` / `registerWindowGoneHandler`).
- Every run writes `<userDataDir>/api-runtime.json` (`0600`) with `{ pid }` (and, when the local tool socket is enabled, `{ pid, socket, token }`) via `writeApiRuntimeFile` (`@apackdev/host/transport/tool-socket`) so local tools can tell an app is running on the data dir and connect cleanly. The file and socket are removed on exit.
- In `development`, `test`, or when `APACK_TOOL_SOCKET=1`, `startToolSocketServer` binds a user-private Unix domain socket (or Windows named pipe) authenticated with a per-run random token (`tests/transport/tool-server.spec.ts`). In production, no tool socket is opened unless `APACK_TOOL_SOCKET=1` is set.
- Once ready, `server.ts` logs `✅ API Server ready` (plus the tool socket path when enabled) and calls `notifyServerReady(transport.socket)` (`{ type: 'ready', socket? }` over Electron's `process.parentPort`).
- A graceful shutdown (`boot/lifecycle.ts`: `SIGTERM`, `{ type: 'shutdown' }` on Electron's `process.parentPort`, `process.on('disconnect')` on plain Node IPC) closes the transport (the connections, `api-runtime.json`, the tool socket), stops the app and exits with 0; one asked for while the app starts does so before anything is served. A process that ends in any other way, by an error nobody caught, does the same on `process.on('exit')` without waiting for anything (`stopNow()`, `tests/server.spec.ts`). If the Electron main browser process dies unexpectedly, Chromium tears down the utility process automatically.

## How Electron starts it

`packages/main/src/modules/api-server/` (`ApiServer.ts`, `config.ts`) forks `dist/server.js` via Electron `utilityProcess.fork` with `cwd` = `packages/server`:

- Runs on Electron's built-in Node 24 in both source and packaged runs (`ELECTRON_RUN_AS_NODE` is not set). From source, `getEnvironment()` appends `--conditions=@apackdev/source --enable-source-maps` to `NODE_OPTIONS` (Electron's `utilityProcess.fork` ignores `--conditions` in `execArgv`), and `ELECTRON_INSPECT=true` adds `--inspect=127.0.0.1:0` to `execArgv`.
- Env (`getEnvironment`): `NODE_ENV` (`development` / `production`), `APACK_STARTUP_ID`, `APACK_LOG_DIR` (main's log dir), `SHIPPED_PACKS_DIR` (`packages/`, or `<resources>/app/packages` packaged: the packs the app installs at first boot), `APACK_ENV`, `APACK_USER_DATA_DIR`.
- `process-manager.ts` line-buffers stderr so `{"__fatal":` JSON lines split across chunks are reassembled before reporting the crash.

Builds: `npm run dev` (root) runs `build:server:dev` → this package's `build:dev` (tsup, ESM `server.js` only, no tsc/dts/minify), beside the shipped pack's own first build; the app starts once both are there. `npm run build` runs `tsc --noEmit`, then tsup with ESM + CJS, `types.ts` declarations and minification. tsup bundles workspace packages from source (`@apackdev/source` + `module` conditions), stubs `.vue` imports. **It carries no pack's backend**: every pack's runtime is loaded from its own `dist/runtime/index.cjs` at boot.

## Logging and redaction (`src/adapters/logging.ts`)

Loggers and error reports are SDK code (`@apackdev/sdk/logger`): a bound `createLogger` redacts its entry and emits it as a log event on `rootEvents` (meta through a circular-safe copy, an `error` entry with a stack from `meta.error` or the call site); `reportError` without `step` emits a log event and a `SYSTEM_ERROR` to the `application` surface (redacted, with a user-safe message for `RepositoryError` NOT_FOUND). This file is the server's output of them:

- `captureConsole()`, the first thing a start does and the last a stop undoes, turns `console.log/debug/info/warn/error` into log events (`log` maps to `info`): args are formatted with `util.formatWithOptions` (no colors) and redacted. It prints every log event on `rootEvents` once, with the console's own methods (`[source] message meta`; `info` through `console.log`), so nothing is printed twice (`log-capture.spec.ts`). It returns what undoes it.
- The Developer page doesn't listen: it reads `app-events.log`, which `emitLog` writes, so it has the lines of the boot and of earlier runs too (`packages/apack-host/src/features/developer/be/log-files.ts`).

## Type contract

`@app/server` exposes `src/types.ts` to TypeScript under the workspace `@apackdev/source` condition.
Other consumers use compiled `dist/types.d.ts`. Runtime resolution uses the compiled server entry.
Server code, tests and scripts use file-relative imports, so source contracts need no consumer-specific
alias mapping or server build before other workspaces can typecheck them.

## Tests

- `vitest.config.ts` `include` is `tests/**/*.spec.ts`, and a spec's path under `tests/` mirrors the source it
  covers: `boot/`, `transport/`, `adapters/`, `runtime/`, and at the root `server.spec.ts`, which runs the whole process,
  and `source-layout.spec.ts`, whose subject is `src/` itself. `_support/` holds what several use.
- Run: `npm test -w @app/server` (`vitest run`), `npm run test:watch -w @app/server`, a single file with `npm test -w @app/server -- secrets`. Root `npm run test:unit` runs it in the host pool.
- Config: `hostSuite` (`scripts/lib/host-suite.ts`), as every host package's, with `globals: true`. There's no global env or data dir setup: a spec that needs the app calls `useDataDir(name)` (`tests/_support/data-dir.ts`), starts it with `startApp()`, asks it, and stops it. With `{ shipping: true }` the app has the shipped pack too, in its built runtime, so run `npm run build:default-setup` first (`app-reset`, `packaged-boot` and `app-database-parity` do).
- Coverage by file: the files `src/` may hold (`source-layout`), transport (`link-bus`, `order`, `tool-server`, `emitter`, `encoder`), process lifecycle (`boot/lifecycle`), the app bus's `CLIENT_CONNECTED` handling and `broadcast` dropped until a client connects (`bus-client-connected`), the bound app's members (`bound-runtime`), what a failed start leaves behind and what stopping does (`app`), the process saying why it didn't start, and stopping the app however it ends (`server`), each log event printed once (`log-capture`), data committed by one run read by the next (`restart-persistence`), host data services, an app reset on the built-in packs leaving default settings, written flows and the app version (`app-reset`), current-format backup restore preserving preferences and onboarding completion (`host-data-services`), the user's keys and their redaction (`secrets`), settings recovery (`settings-recovery`), a pack whose `onInit` throws or whose migration fails, at a start and after a reset, and turning it off (`stopped-pack`), a boot on what a killed process left behind (`boot-recovery`), a boot refused while a tool holds the write lock (`db-write-lock`), the watch script naming every source the bundle inlines (`dev-watch`), the boot and `openAppDatabase` reading a data dir as the same entities, relations and roles (`app-database-parity`), and the boot over the real shipped packs (`packaged-boot`).
- Typecheck: root `npm run typecheck:server` runs two projects here — `tsc -p .` (`src`) and `tsc -p tsconfig.test.json`
  (`src` and `tests`, with `vitest/globals` so `describe`/`it`/`expect` are ambient in specs and nowhere else).

## Scripts (`package.json`)

- `build`, `build:dev`, `start` (`with-source.mjs node dist/server.js`; needs the env vars from the root `CLAUDE.md`), `dev:serve` (`tsx --watch src/server.ts`), `dev:types` (`tsc --noEmit --watch`), `test`, `test:watch`.
- No database scripts: `apack db` (`packages/apack-cli/src/commands/db`) reads and changes a data dir's database, and the root `db:*` scripts run it on the development data.

## Gotchas

- Set the env before `startApp()`, and close the app before pointing anything that writes at its data dir; `apack db`'s reads open it read-only beside a running app.
- The engine's specs, and the database's own, are elmdb's, in its repository.
- Every run — the tsup bundle, `dev:serve`, the specs — loads each pack from its built `dist/runtime/index.cjs`, so `npm run build:default-setup` is a prerequisite for all of them alike.
- Pack runtime specs (loading, lifecycle, reload, the bridge), the migrations runners' and `receiveClientEvent`'s live in `@apackdev/host` (`tests/packs/runtime/`, `tests/migrations/`, `tests/bus/`), not here.
- New code that isn't transport, boot or composition goes in `@apackdev/host`; `source-layout.spec.ts` fails on any other file under `src/`.
- Don't change the `✅ API Server ready` log line or the `__fatal` stderr format without updating `packages/main/src/modules/api-server/process-manager.ts`.
- A key's value enters only in an ask of `host/secrets`, which the window marks private (`changeSecrets`, `packages/renderer/src/transport/secrets.ts`). No event, log line or answer holds one.
- Build before `start`: Electron runs `dist/server.js`, not source. `npm run dev` builds it once to get Electron off the ground and then **watches** (`build:dev:watch`), so an edit to `src/`, `@apackdev/host/src` or `@apackdev/sdk/src` rebuilds the bundle in ~100ms and main restarts the API child alone — the window stays up and attaches to a fresh `MessagePort` generation. Measured 2026-10-10: ~95ms to rebuild, 545ms for the API to come back ready. **In-memory state does not survive it** (running flows, the brain's actors); this is a restart, not HMR. Pack code still reloads in place, when a tool asks `host/packs` for it (`devReload`) over the local tool socket. The watch paths live in that script and not in `tsup.config.ts`, for the reason the config records: tsup watches a directory rather than the module graph, and a `--watch` flag overrides a config `watch` instead of merging with it.
