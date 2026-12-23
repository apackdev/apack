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
suite holds what nothing else does, and the IPC table below is deliberately not part of it: a case
per channel would restate this file rather than test it.

- **A window reaches the API through `backendPort` and is handed no address and no credential.** The case
  offers a port and a token on the command line and expects neither on the bridge: `process.argv` is readable
  by any process on the machine.
- **The backend port is asked for only when the renderer connects, and has one subscriber**
  (`tests/backend-port.spec.ts`): what arrives before the first listener is held for it, a port is closed when the
  page goes, when main says the API has gone or when a newer one arrives, and an unsubscribe leaves the bridge ready
  for the next.
- **Every `on*` unsubscribe leaves no listener behind**, counted across all of them, which is where a partial
  unsubscribe would hide: `apiStatus.onEvent` registers a listener per channel for one subscription.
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
- `src/backend-port.ts` — `createBackendPortBridge`: the window's end of the `MessagePort` main brokers to the API, wrapped as the `Transport` `@apackdev/link` takes.
- `src/terminal-views.ts` — `createTerminalViewStream`: the window's end of its connection to the terminal broker, as the `TerminalViewStream` a page is handed.
- `src/port-bytes.ts` — `createPortBytes`: bytes both ways over a port, no faster than the other end takes them in. Main's end of the terminal connection is this module too (`@app/preload/port-bytes`).
- `vite.config.js` — library build of `src/index.ts` to one CommonJS file, `dist/index.cjs`, which is how a sandboxed window loads its preload, targeting the Chrome version from `@app/internal-electron-versions`. Inline sourcemaps in development. In `npm run dev` it builds in watch mode and sends the renderer dev server a `full-reload` after each rebuild.
- `package.json` exports the built `./index.cjs`, whose path `packages/entry-point.mjs` hands to `initApp`, and the source of what main shares.

## Values read at load

- `startupId` — from `--startup-id=<id>`: the id main generates per launch and also passes to the API as `APACK_STARTUP_ID`.

## IPC surface

`invoke` calls a main `ipcMain.handle`; `send` is fire-and-forget to `ipcMain.on`; `on` listens for main's `webContents.send`. Handlers live in `packages/main/src/modules/`.

| `electronAPI.` | Channel(s) | Kind | Main handler |
|---|---|---|---|
| `windowControls.minimize/maximize/close` | `window:minimize` / `window:maximize` / `window:close` | send | `window-manager` (acts on the focused window) |
| `surfaces.popout(surfaceId, title?)` | `surface:popout` | invoke | `window-manager` |
| `fileUtils.selectDirectory()` / `selectPath(opts)` | `dialog:select-directory` / `dialog:select-path` | invoke | `window-manager` |
| `fileUtils.readFile` / `readFileBase64` | `file:read` / `file:read-base64` | invoke | `window-manager` (reads any path) |
| `fileUtils.getPathForFile(file)` | — | local | `webUtils.getPathForFile` |
| `shell.openExternal` / `showItemInFolder` / `openPath` | `shell:*` | invoke | `window-manager`, under the rules of `shell-access.ts` |
| `shell.openTerminalLink(url)` | `shell:openTerminalLink` | invoke | `terminal-link-access`: a terminal's own policy, which asks the user about an unusual scheme |
| `clipboard.writeText(text)` | `clipboard:write-text` | invoke | `clipboard-access`: written by main, so the window needs no focus |
| `notify.show(title, body, tag?)` | `notify:show` | invoke | `notify-access`: shown by main, since a window that isn't focused can't |
| `media.upload` / `delete` / `deleteAll` | `media:upload` / `media:delete` / `media:delete-all` | invoke | `window-manager`; `upload` returns `media://<entityId>/<file>` |
| `speechRecognition.start` / `stop` / `isAvailable` | `speech:start` / `speech:stop` / `speech:isAvailable` | invoke | `speech-recognition` |
| `speechRecognition.onEvent(cb)` | `speech:event` | on | `speech-recognition` (to the window that started) |
| `zoom.getZoomFactor()` | — | local | `webFrame.getZoomFactor` |
| `zoom.notifyZoomChanged(f)` | `zoom:changed` | send | `window-manager` (moves the macOS traffic lights) |
| `apiStatus.getStatus()` | `api:get-status` | invoke | `api-server` |
| `apiStatus.relaunch` / `reload` / `openLogFile` | `app:relaunch` / `app:reload` / `api:open-log-file` | invoke | `api-server` |
| `apiStatus.onEvent(cb)` | `api:stopped`, `api:error`, `api:restarting`, `api:started`, `api:fatal` | on | `api-server` `broadcastEvent`; `cb` gets the `_ApiStatusEvent` main sent, whose `type` is its channel |
| `rendererLog.write(entry)` | `renderer-log:write` | invoke | `window-manager` → `renderer.log` |
| `browser.createTab` / `loadTab` / `duplicateTab` / `setTabMuted` / `clearCache` / `getTabs` / `getActiveTab` | `browser:*` | invoke | `browser` |
| `browser.closeTab` / `selectTab` / `navigate` / `goBack` / `goForward` / `reload` / `stop` / `setBounds` / `show` / `hide` / `toggleDevTools` | `browser:*` | send | `browser` |
| `browser.onTabCreated` / `onTabRemoved` / `onTabUpdated` / `onActiveTabChanged` / `onFocusAddressBar` | `browser:tab-created` / `-removed` / `-updated` / `active-tab-changed` / `focus-address-bar` | on | `BrowserTabManager` |
| `protocolAction.onAction(cb)` | `protocol-action` | on | `ProtocolHandler` (`apack://<action>?…` deep links) |
| `backendPort.connect(onPort)` (host-only) | `api:request-port` out, `api:port` and `api:port-closed` in | send, then on | `api-server`'s `PortBroker`: a `MessagePort` straight to the API process, and a fresh one each time the API is replaced |
| `terminal.views(target?)` | `terminal:views` | a message with a port | `terminal-views`: joins the port to the broker's socket, once the broker has answered its greeting |
| `performance.start` / `stop` (host-only) | `performance:renderer:start` / `performance:renderer:stop` | invoke | `performance` (dev/test, calling window and lease only) |
| `rendererReady()` | `renderer:ready` | send | `window-manager`: shows the main window and closes the splash (15 s fallback) |

Every `on*` subscription returns an unsubscribe function. Main also broadcasts `api:starting` and `api:log` (dev stdout/stderr), which nothing here subscribes to.

## The type contract lives in the SDK

The renderer and packs don't import this package's types. `Window.electronAPI` is declared in `packages/apack-sdk/src/fe/electron-api.ts`, a published contract re-exported by `@apackdev/sdk/fe`, so pack authors see it too (`packages/renderer/src/electron.d.ts` only points there). `SpeechEvent`, the event type that global's `speech.onEvent` hands back, is published from `@apackdev/sdk/fe` beside it, which is what this package and `@app/main` both import. When you change the surface here:

1. Add the main handler (`ipcMain.handle` for `invoke`, `ipcMain.on` for `send`).
2. Declare it on `_HostBridge` in `electron-api.ts`, and leave it out of `PackFacingBridge`'s `Omit`s unless pack authors should not be pointed at it.
3. Expose it in `src/index.ts`. The typecheck fails until steps 2 and 3 agree, in either direction.
4. Run `npm run api:update` in `packages/apack-sdk` (see the root `CLAUDE.md`, "SDK packages").

The declaration marks `electronAPI` optional, because it is missing outside Electron (vitest/jsdom). Callers use `window.electronAPI?.…`.

**The surface and the declaration are one thing, and the compiler holds them to each other.** `_HostBridge` (`apack-sdk/src/fe/electron-api.ts`) is the whole bridge; `src/index.ts` asserts its exposed object `satisfies` it, so a member exposed and not declared is an excess property and one declared and not exposed is missing. **Each group asserts its own slice too** (`satisfies _HostBridge['shell']`, and so on), because the groups are consts: assigning one into the final literal is an ordinary assignment, so an excess property *inside* a group passes the outer check alone.

`window.electronAPI` is declared as `PackFacingBridge`, which is `_HostBridge` minus the host-only members selected by its `Omit`s: the backend port, recording control and `apiStatus.openLogFile`. The `Omit`s are the only place that list is written; a parallel array of member names beside them would be the same declaration twice.

**Which side of the `Omit`s a member goes on is who calls it.** One a pack needs is pack-facing, as `fileUtils.getPathForFile` is for a pack's drop targets; one only the app calls is host-only, as `apiStatus.openLogFile` is for the error page; one nothing calls is removed with its handler in main.

**Why the whole-bridge type is `_`-prefixed and `@internal`.** Publishing it under a pack-facing name would point pack authors at the host-only members through a different door than the one the pack-facing view closes. `check:specifiers` refuses pack code importing an `_`-prefixed export — *"an export named `_x` is @internal, the app's alone"* — so this is a boundary something enforces. Host code that needs those members names the type: the renderer's transport casts to `_HostBridge` for `backendPort`.

**Leaving a member out of the type only stops advertising it.** A pack's frontend runs in the app's own window (loaded with `import()` from `pack://`), so it can still reach all of `electronAPI` at runtime. Closing that means isolating pack frontends from the app window, for example in a sandboxed iframe or a `WebContentsView` per pack with only an SDK message bridge and no preload. That isn't built; the plan is [`docs/goals/goal-pack-security-isolation.md`](../../docs/goals/goal-pack-security-isolation.md).
