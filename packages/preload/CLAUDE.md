# @app/preload

The preload script every apack window loads (`packages/main`'s `WindowManager` passes it as `webPreferences.preload`). It is the only bridge between the renderer and the main process. Through `contextBridge` it exposes one object, `window.electronAPI`, to the renderer and to pack frontend code. Windows run with `contextIsolation: true`, `nodeIntegration: false` and `sandbox: true`, so **this script can load `electron` and nothing else**: no Node builtin, no second file. The build fails on any other import (`needsOnlyElectron`, `vite.config.js`), since in a window it throws as the preload starts and leaves no bridge at all.

## Never run bare `tsc` here

`tsconfig.json` has no `outDir`. It sets `noEmit: true`, so `tsc` and `tsc -p .` only type-check. But `tsc src/index.ts`, or any call that passes files or overrides `noEmit`, ignores or bypasses that and writes `.js` next to the sources in `src/`. The root `.gitignore` ignores `packages/preload/src/**/*.js` as a safety net, so nothing flags such a file.

- Build: `npm run build -w @app/preload` (`vite build`), or `npm run build:runtime` / `npm run dev` at the root.
- Type-check: `npm run typecheck -w @app/preload` (`tsc --noEmit`). Root `npm run typecheck` runs it as `typecheck:preload`.
- Test: `npm test -w @app/preload` (vitest, `tests/**/*.spec.ts`), in the root `test:unit` pool.

## What the suite holds, and what it deliberately doesn't

**This is the narrowest layer in the repo and the only one a renderer can reach directly** — every pack's
frontend runs in the same window, so what is exposed here is reachable by code the app did not write. The
suite holds what nothing else does, and the channels are deliberately not part of it: a case per channel would
restate `src/ipc.ts`, which the compiler holds on both sides.

- **A window reaches the API through `backendPort` and is handed no address and no credential.** The case
  offers a port and a token on the command line and expects neither on the bridge: `process.argv` is readable
  by any process on the machine.
- **The backend port is asked for only when the renderer connects, and has one subscriber**
  (`tests/backend-port.spec.ts`): what arrives before the first listener is held for it, a port is closed when the
  page goes, when main says the API has gone or when a newer one arrives, and an unsubscribe leaves the bridge ready
  for the next.
- **Every `on*` unsubscribe leaves no listener behind, and answers the page nothing**, counted across all of them.
  `ipcRenderer.removeListener` answers `ipcRenderer`, which is the window's whole reach into the main process.
- **One global and no second one**, since a second name is a second surface every pack frontend can reach.
- **A window's connection to the terminal broker is a port, and the page is told once that it is over**, whoever
  ended it. The socket behind it is main's, and so are its cases (`packages/main/tests/terminal-views.spec.ts`).
- **No more than a megabyte is ever on its way through that port**, either way (`tests/port-bytes.spec.ts`): what is
  over that waits with whoever sent it, and a message carries its own bytes and none of the buffer around them.

`tests/electron-stub.ts` stands in for `contextBridge` and `ipcRenderer` and records what the bridge asked
for, as `@app/main`'s does for `app`. **A case must take the stub from the same fresh registry as the module
under test** (`load()` in `tests/bridge.spec.ts`): the bridge runs on import, so each case re-imports it
after `vi.resetModules()`, and a stub imported at the top of the file is then a different object from the one
the bridge just called — every assertion reads an empty map.

## Files

- `src/index.ts` — the whole surface: builds the API objects and calls `contextBridge.exposeInMainWorld('electronAPI', …)`.
- `src/ipc.ts` — every channel between a window and main, typed (`@app/preload/ipc` for main; see IPC).
- `src/backend-port.ts` — `createBackendPortBridge`: the window's end of the `MessagePort` main brokers to the API, wrapped as the `Transport` `@apackdev/link` takes.
- `src/terminal-views.ts` — `createTerminalViewStream`: the window's end of its connection to the terminal broker, as the `TerminalViewStream` a page is handed.
- `src/port-bytes.ts` — `createPortBytes`: bytes both ways over a port, no faster than the other end takes them in. Main's end of the terminal connection is this module too (`@app/preload/port-bytes`).
- `vite.config.js` — library build of `src/index.ts` to one CommonJS file, `dist/index.cjs`, which is how a sandboxed window loads its preload, targeting the Chrome version from `@app/internal-electron-versions`. Inline sourcemaps in development. In `npm run dev` it builds in watch mode and sends the renderer dev server a `full-reload` after each rebuild.
- `package.json` exports the built `./index.cjs`, whose path `packages/entry-point.mjs` hands to `initApp`, and the source of what main shares.

## Values read at load

- `startupId` — from `--startup-id=<id>`: the id main generates per launch and also passes to the API as `APACK_STARTUP_ID`.

## IPC (`src/ipc.ts`)

One module holds every channel: `WindowAsks` (a window asks, main answers), `WindowTells`, `WindowPorts` (a message with
a port beside it), and `MainTells` and `MainPorts` the other way. Each is typed by the member of the bridge it serves, the
preload speaks through `asks`, `tells` and `hears` over them, and main through `onAsk`, `onTell`, `onPort`, `tellWindow`
and `tellWindows` (`packages/main/src/ipc.ts`). A channel that isn't there compiles on neither side.

- **Main acts on the window that asked.** Its handlers are given that window, and only the page of an app window is heard.
- **The types end at the process boundary.** A page can send main anything, so main checks what it hands to the system or
  makes part of a path (`packages/main/CLAUDE.md`).
- `backendPort` and `terminal.views` are the two that carry a port: main hands a window its end of the first, and the
  window hands main an end of the second.
- `fileUtils.getPathForFile` and `zoom.getZoomFactor` are answered here (`webUtils`, `webFrame`), without a channel.

## The type contract lives in the SDK

The renderer and packs don't import this package's types. `Window.electronAPI` is declared in `packages/apack-sdk/src/fe/electron-api.ts`, a published contract re-exported by `@apackdev/sdk/fe`, so pack authors see it too (`packages/renderer/src/electron.d.ts` only points there). `SpeechEvent`, the event type that global's `speech.onEvent` hands back, is published from `@apackdev/sdk/fe` beside it, which is what this package and `@app/main` both import. When you change the surface here:

1. Declare it on `_HostBridge` in `electron-api.ts`, and leave it out of `PackFacingBridge`'s `Omit`s unless pack authors should not be pointed at it.
2. Give it a channel in `src/ipc.ts`, and expose it in `src/index.ts`. The typecheck fails until these agree.
3. Answer it in main (`onAsk`, `onTell` or `onPort`), in the module whose work it is.

The declaration marks `electronAPI` optional, because it is missing outside Electron (vitest/jsdom). Callers use `window.electronAPI?.…`.

**The surface and the declaration are one thing, and the compiler holds them to each other.** `_HostBridge` (`apack-sdk/src/fe/electron-api.ts`) is the whole bridge; `src/index.ts` writes it as one literal that `satisfies` it, so a member exposed and not declared is an excess property and one declared and not exposed is missing. It has to stay one literal: a group taken out into a const of its own is assigned rather than written there, and an excess property inside it would pass.

`window.electronAPI` is declared as `PackFacingBridge`, which is `_HostBridge` minus the host-only members selected by its `Omit`s: the backend port, `pageKeys`, `attention` and `apiStatus.openLogFile`. The `Omit`s are the only place that list is written; a parallel array of member names beside them would be the same declaration twice.

**Which side of the `Omit`s a member goes on is who calls it.** One a pack needs is pack-facing, as `fileUtils.getPathForFile` is for a pack's drop targets; one only the app calls is host-only, as `apiStatus.openLogFile` is for the error page; one nothing calls is removed with its handler in main.

**Why the whole-bridge type is `_`-prefixed and `@internal`.** Publishing it under a pack-facing name would point pack authors at the host-only members through a different door than the one the pack-facing view closes. The pack rule `internal-package-imports` refuses pack code importing an `_`-prefixed export — *"an export named `_x` is @internal, the app's alone"* — so this is a boundary something enforces. Host code that needs those members names the type: the renderer's transport casts to `_HostBridge` for `backendPort`.

**Leaving a member out of the type only stops advertising it.** A pack's frontend runs in the app's own window (loaded with `import()` from `pack://`), so it can still reach all of `electronAPI` at runtime. Closing that means isolating pack frontends from the app window, for example in a sandboxed iframe or a `WebContentsView` per pack with only an SDK message bridge and no preload. That isn't built; the plan is [`docs/goals/goal-pack-security-isolation.md`](../../docs/goals/goal-pack-security-isolation.md).
