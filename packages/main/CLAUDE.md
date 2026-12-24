# @app/main

The Electron main process. It decides the app environment, spawns the API server as a child process, owns every window, registers the custom protocols and answers the renderer's IPC calls. It holds no app logic: pack systems run in the API process (`packages/server`), surfaces in the renderer. The root `CLAUDE.md` covers environment inference in brief, and `packages/apack-host/CLAUDE.md` what the data dir holds.

## Entry

`packages/entry-point.mjs` (the app's `main`) imports main's built `dist/index.js` and calls `initApp({ renderer, preload })` (`src/index.ts`, typed by `src/AppInitConfig.ts`). The entry point passes where the renderer and the preload are; what main imports of `@app/preload` is only what the two share (`ipc`, `port-bytes`):

- `renderer`: `new URL(VITE_DEV_SERVER_URL)` when `MODE=development` and that variable is set (`npm run dev`), else `{ directory: renderer/dist/ }`. `loadAppPage` (`src/app-page.ts`) loads the page from it: `index.html`, or `index.development.html` in the development environment, whose policy lets a pack's dev server in (`packages/renderer/CLAUDE.md`, Vite).
- `preload`: `preload/dist/index.cjs`.

The entry point also installs crash handling: `showAndExit` on uncaught errors in development, Playwright and CI, and `electron-log`'s `errorHandler` otherwise (EPIPE ignored). It still starts after the app context exists: `entry-point.mjs` imports `initApp` statically, and evaluating that bundle runs `logger.ts`, which asks for the context.

## Startup (`src/index.ts`)

`initApp` is the whole of it: one function that calls each part of this process in the order it has to come, with the reason for a place written beside it. A part is a function that takes what it needs (`installMedia()`, `openAppLinks(app, …)`), or a class where there is state to hold (`ApiServer`, `WindowManager`, `SplashScreen`). There is no interface for a part and no list of them: add one by calling it there.

- **Above `await app.whenReady()`** is what Electron takes only before it is ready (the sandbox, a Chromium switch, the schemes' privileges), and what has to be there for the first page, link or second launch: the guards, the renderer's log, the links, and the hold on the terminal sessions.
- **Below it**, whatever answers a page is registered before the API is started and the first window opened.

In `src/modules/`:

| File | Does |
|---|---|
| `single-instance.ts` | `requestSingleInstanceLock()`, **scoped by the data dir**, so dev, beta, test and production run side by side — they have different ones — and two apps on one dir cannot; exits if the lock is taken |
| `privileged-schemes.ts` | The one list of custom schemes' privileges; Electron keeps only the last registration, so nothing else registers |
| `page-guards.ts` | What a page may do (see below) |
| `renderer-log.ts` | The renderer's log: what a page writes there itself (`renderer-log:write`), prints, or ends in (a crash, a hang, a load or preload that failed), and the app's other processes that died (the GPU's, the network service's), which Electron reports on `app` and never on a window |
| `splash-screen/` | Frameless 400×400 splash, shown once it is drawn, with the version; fades out on `close()` |
| `app-links.ts` | Registers the app as handler for `urlScheme` (`apack`, or `apack-beta`); `open-url`, `second-instance` and the app's own launch arguments go to the main window as `protocol-action` `{ action: hostname, params }`, once its page is listening |
| `terminal-sessions.ts` | Holds every terminal session open for as long as the app runs, so a shell outlives an API restart and dies with the app. Before the API server, so the hold exists before anything can ask for a session |
| `terminal-views.ts` | Joins a window that asks to the broker (see The terminal broker) |
| `app-menu.ts` | The application menu, per platform (`appMenuTemplate`, a function of the platform so it is testable from any of them). macOS: the whole menu bar — Cmd+Q hides, Cmd+Shift+Q quits; packaged builds add "Install 'apack' command in PATH" (`cli-command.ts`, symlinks `Resources/cli/apack` into `/usr/local/bin`, `apack-beta` for beta, via `osascript` on EACCES). Everywhere else no menu bar is drawn (every window is `frame: false`), so the menu is only its global accelerators and it carries the ones that are not a shell's keys — devtools, fullscreen and page zoom. Installing *something* is the point: nothing installed means Electron's default, whose Ctrl+R, Ctrl+W and Ctrl+C fire wherever focus is, including a terminal |
| `media.ts`, `pack-protocol.ts` | `media://` and `local-file://`, with the pictures pages add; `pack://` (see Protocols) |
| `window-requests.ts` | What a page asks for the person using it (see below) |
| `attention.ts` | What needs the person, told outside the windows (`attention:set`): a notification for each while no window has the focus, and how many wait on the app's icon. Every window lists the same, so they are taken together. A click opens the main window and goes there in it (`attention:open`) |
| `speech-recognition/` | `speech:*`: a native helper (`native/speech/…`) for each window that dictates, from its first `speech:start` until its page goes. One window records at a time |
| `browser/` | The pages of the in-app browser: `WebContentsView`s in one session (`browserSession()`), each window with its own (`window-pages.ts`), driven by `browser:*` (see The in-app browser) |
| `api-server/` | Spawns and supervises the API, and under `npm run dev` replaces it when its bundle is rebuilt (see API server) |
| `WindowManager.ts` | The main window and the popouts (see Windows) |

The app doesn't update itself. It quits when its last window closes, except on macOS, where its dock icon opens one again.

## What a window asks (`src/ipc.ts`)

Every message between a window and this process goes through one module, by the tables of `@app/preload/ipc`, which type
the channel, what is said on it and what is answered. No other file imports `ipcMain`, and the one that sends to a page
itself is the port broker, by the same tables.

- `onAsk` answers, `onTell` hears, `onPort` takes a port; `tellWindow` and `tellWindows` speak.
- **A handler is given the window that sent the message, and acts on that one.** The window that has the focus is not
  necessarily the one that asked, so no handler looks for it.
- **Only the page of an app window is heard** (`appWindowOf`): a frame in the page, a tab of the in-app browser and a page
  that has gone are refused, so no handler checks who it was.
- **What a page sends can't end this process.** A handler that throws fails the ask, or is logged where nobody asked, and
  a port it could not take is closed. The types are the compiler's, not a check: a handler checks what it hands to the
  system or makes part of a path.
- `window-requests.ts` answers what a page asks for the person using it: its window's buttons, dialogs, file reads, and
  the `shell:*`, `clipboard:*` and `notify:*` doors whose rules are in modules of their own.

## What a page may do (`src/modules/page-guards.ts`)

`guardAppPages(app, origin)` runs before anything makes a window, and holds every page made after it, popouts and the splash screen included, except the in-app browser's pages (`browserSession()`, whose own rules are `browser/site-permissions.ts`):

- It goes nowhere else: `will-navigate` is refused, unless it is to the very address the page has, which is it loading itself again, or to the dev server it came from.
- It opens no window: what asks for one is a link, so `setWindowOpenHandler` denies it and sends the URL to the user's browser through `shell-access.ts` (see Shell access).
- It has the permissions listed there, each beside what uses it, and is refused the rest. **A feature that needs another, a camera say, adds it to that list.**

## The in-app browser (`src/modules/browser/`)

A tab is a row of the pack that has the browser, and its page is a view here. The window says which tabs it has, which
is up and where that one is drawn (`browser:set-tabs`, `browser:set-place`), and is told what each page says of itself:
address, title, icon, whether it loads, can be heard or can't be shown (`browser:page`). So this side keeps nothing that
outlives a page.

- **Pages belong to the window that asked for them** (`createWindowPages`, by the window `onTell` gives). A window that
  closes takes its pages along, and one that loads anew is told of those it still has (`browser:get-state`).
- **A page lies over the window's own**, so the window takes its place away (`null`) while a menu, a dialog or another
  surface is drawn there. A page that can't be shown is hidden, and the window says why in its stead.
- **A page has the keyboard to itself.** The keys that zoom it (`KEYS`) are taken from it and handed to the window
  (`browser:key`), and so are the shortcuts that work in the window then, which it tells as they change
  (`browser:set-shortcuts`, `browser:shortcut`). The window gets the focus only when it asks for it (`browser:focus`). After what one of them opened
  over the page, the window has the keyboard given back (`browser:give-back-keys`), which waits until the page is drawn.
- What a site may do unasked is `site-permissions.ts`; reading the clipboard isn't in it. A window a page asks for becomes
  a tab, for the addresses a link may have.
- Downloads (`downloads.ts`) belong to the session and not to a window, so every window lists them all. Electron asks the
  person where each goes.

## Shell access (`src/modules/shell-access.ts`)

What this process hands to the OS on a window's word: a URL for the user's browser, a file for its default app or for
the trash. A window renders what the user wrote, what a model answered and what a pack's frontend built, so a request
arriving here is untrusted whoever asked, and the rules live in one module rather than at each call
([Electron security #14](https://www.electronjs.org/docs/latest/tutorial/security#14-do-not-use-openexternal-with-untrusted-content)).

- `externalUrlProblem(url)` / `openExternalUrl(url)`: the URL must parse, its scheme must be `http:` or `https:`
  (`http:` stays, because the terminal links what a dev server prints), and it may carry no credentials —
  `https://apple.com@evil.example` is a link to evil.example that reads as one to apple.com. Both doors go through it:
  the `shell:open-external` channel and `setWindowOpenHandler` (`page-guards.ts`), which still opens no window.
- `openablePathProblem(path)` / `openFilePath(path)`: the file must exist, and neither its extension nor that of the file
  a link leads to may be one a system runs rather than opens (`RUNS_ON_OPEN`, for every system at once); a file with no
  extension must not be executable, since macOS runs that in Terminal. Behind the `shell:open-path` channel.
- A refusal is logged with the URL's origin and path (never its query, which may carry a token) or the file's path,
  in every environment, and nothing is opened. `shell:show-item-in-folder` reveals rather than opens, so it takes the
  path as given.
- A terminal's links take their own door, `shell:open-terminal-link` (`src/modules/terminal-link-access.ts`), because a program's output is less trusted than what the user typed: `http:`, `https:` and `mailto:` open directly; `file:` is refused; `javascript:`, `data:` and `vbscript:` are refused outright; any other scheme is asked about first, in a dialog from this process with Cancel as the default. The shared `externalUrlProblem` above is unchanged, so no other door gains `mailto:`.
- `trashablePathProblem(path)` / `trashFile(path)`: the path must be absolute, and what is there may neither hold the
  home folder nor hold or be in the app's own (`appDir`). A link is judged by where it stands, since the trash takes the
  link and not what it leads to. Behind the `shell:trash-item` channel, which answers whether the file is in the trash; it
  stays where it is on a disk that has none, so a window can have nothing deleted for good.
- There is no list of approved sites: the app opens links the user wrote, in notes, chats, terminals and packs' UIs,
  so a list would either block what people open or grow until it approves everything. `tests/shell-access.spec.ts`
  covers the rules, with the app's own links among the accepted ones.

## App context (`src/app-environment.ts`)

`initAppEnvironment()` runs first and is the only place the environment is decided:

- `_inferElectronAppEnv` (`@apackdev/sdk/env`) gets `PLAYWRIGHT_TEST === 'true'`, `app.isPackaged`, the channel read from packaged `build-manifest.json`, and `process.env.APACK_ENV`. `build/build-metadata.ts` creates a fresh staging build and one manifest; main and API read that manifest at runtime. Packaging checks file hashes before signing, so no baked-version comparison is needed. See `docs/references/preview-builds.md`.
- `resolveAppEnvironment({ env })` gives the app name, data dir, `packsDir`, `urlScheme`, …. It then calls `app.setName` and `app.setPath('userData')` (so Electron's own storage and the single-instance lock follow the **data dir**), and writes `APACK_ENV` / `APACK_USER_DATA_DIR` to `process.env`, which the API child inherits.
- Everything else reads it with `getAppEnvironment()`, which decides it on the first call if nothing has. Don't read `app.getPath('userData')`, `NODE_ENV` or `PLAYWRIGHT_TEST` to choose paths.

## API server (`src/modules/api-server/`)

- **Windows reach the API over `MessagePort`s this process brokers, and no port is opened** (`port-broker.ts`, `PortBroker`). A window's preload asks with `api:request-port`; main mints a `MessageChannelMain`, sends one end to the API and the other to the window (`api:port`), and never forwards a frame itself. Every window that asked is told when the API goes (`api:port-closed`) and is handed a fresh channel, with the next `generation`, once its successor is ready; the API is told when a window goes (`window-gone`).
- `ApiServer.start(app)` registers IPC (`api:request-port`, `api:get-status`, `api:open-log-file`, `app:reload`, `app:relaunch`), forwards the machine's suspend and resume to the API, has the app's quit wait for it, and starts it.
- `startApiServer` forks it via Electron's `utilityProcess.fork`, whose process ends itself once the app that started it is gone, so a launch never finds an earlier one left running:
  - `getApiPaths()`: `<appPath>/packages/server` from source, `<resources>/app/packages/server` packaged (no ASAR), and `dist/server.js` in it.
  - `getUtilityExecArgv()`: passes `['--inspect=127.0.0.1:0']` when `!app.isPackaged && ELECTRON_INSPECT === 'true'`; otherwise `[]`.
  - `getEnvironment()`: the variables the app sets on the process it starts, as one record typed by `AppProcessEnv` — `APP_PROCESS_ENV_VARS` (`@apackdev/sdk/env`) is the declaration, so one set here and not named there, or named there and not set here, fails the typecheck. `NODE_ENV`, `SHIPPED_PACKS_DIR` (`packages/`), `APACK_STARTUP_ID`, `APACK_LOG_DIR`, `APACK_ENV`, `APACK_APP_MANIFEST`, `APACK_USER_DATA_DIR`, and `ELECTRON_RUN_AS_NODE` unset (not needed by `utilityProcess.fork`); from source it appends `--conditions=@apackdev/source --enable-source-maps` to `NODE_OPTIONS` (Electron's `utilityProcess.fork` ignores `--conditions` in `execArgv`); packaged builds append Homebrew, `/usr/local/bin` and nvm dirs to `PATH`. `withoutAppProcessEnv` strips both `APP_PROCESS_ENV_VARS` and `NODE_OPTIONS` from user shells and agent children.
- `ProcessManager` (`process-manager.ts`) pipes stdout/stderr to the log. The API says it is ready with `{ type: 'ready', socket? }` over `utilityProcess`'s `parentPort`, `socket` being the local tool socket's path when it opened one. Stderr is line-buffered so `{"__fatal":` JSON lines split across pipe chunks are reassembled (and flushed on `end`/`exit`) before being collected and told to every window as `api:fatal`.
- On exit it tells every window `api:stopped` (`{ error, restarting }`) and restarts after 2 s, up to 3 attempts (`API_CONFIG` in `config.ts`); the count resets once a launch has run for 5 s. After the last attempt it tells them `api:error` and rejects `waitForReady()`.
- These, `api:started` (`{ startupId }`) and `api:restarting` are the `_ApiStatusEvent`s (`@apackdev/sdk/fe`), which every window hears on `api:status`. They are what a window tells the user; what reconnects it is the fresh port (see `packages/renderer/CLAUDE.md`).
- **`reloadApiServer()` is the one public way to replace the API, and it is deliberately not the path above.** It tells the windows their port is gone, awaits `ProcessManager.stop()`, then calls `startApiServer()`. Two properties it has to keep: it **waits for the exit**, because the departing process holds the database the next one is about to open; and it **never reaches `handleProcessExit`**, because `stop()` removes the handlers before signalling. That second one is not tidiness — every exit there costs one of three restart attempts, forgiven only 5 s after a launch, so a handful of quick edits would land on `api:stopped { restarting: false }`, the shell's terminal `error` state, and main refusing to start the API again. Calls coalesce, and the `api:started` that follows carries `reloaded: true`.
- **`dev-reloader.ts` is what calls it**: `reloadApiOnRebuild` watches `dist/server.js` and reloads when it moves, armed only when the build is `development` **and** the launcher said so (`APACK_DEV_RELOAD`, set by `npm run dev`). Both halves are deliberate — `development` alone is true of `apack pack dev` and of a bare `electron .`, and the variable alone must not arm a packaged or `test` app. It is the only file watcher in main. `packages/server/CLAUDE.md` has the loop and its measured cost.
- Shutdown: `before-quit` cancels termination while awaiting `ProcessManager.stop()`; repeated quit requests join that wait. On actual API exit it resumes `app.quit()`. `stop()` posts `{ type: 'shutdown' }` over `utilityProcess`'s parent port (graceful shutdown across macOS, Linux, and Windows) and escalates to an unignorable kill (`SIGKILL` by PID on POSIX, `child.kill()` on Windows or before spawn) after 5 s; the wait after the force-kill is never timed out, and a slow kill is logged a second on and waited for. A stop that fails anyway is logged and the quit finishes regardless, since nothing asks for it again. Relaunch and startup-error quit use this same boundary.
- `logger.ts` mirrors `console.*` into electron-log and writes `main.jsonl`, `renderer.jsonl`, `renderer.log` and `app-events.log` beside the main log. Those four go through `appendCappedLine` (`@apackdev/host/logs`), which rotates each at 10 MB: electron-log's own `maxSize` covers only `main.log`, and without a cap of their own they grew for as long as the app was ever run. All of them, electron-log included, are configured from `getAppEnvironment().logsDir` — importing this module is what decides the context, so the module graph puts that before any log write.

## The terminal broker (`src/modules/terminal-views.ts`)

A window draws and types at a terminal over a connection of its own to the broker (`electronAPI.terminal.views()`). The socket is this process's, since a sandboxed window can open none: the window makes a `MessageChannel` and sends one end with `terminal:views`, and main joins that port to the broker's socket for as long as both are there.

- **Main greets the broker and reads its answer, and nothing after it.** `terminalViewEndpoint` (`@apackdev/host/services`) gives the socket, the line to send, and the proof the answer has to carry, since on Windows another account can hold the address. What the window sent before the answer is held. A refusal, a wrong proof or an answer that is not one ends the connection, with nothing passed either way.
- **Neither side is sent more than it takes in.** A port keeps what its other end has not read, in memory and without limit, so each end says how much it has taken in (`packages/preload/src/port-bytes.ts`, which both ends are): main stops reading the socket while a window is a megabyte behind, and a window holds its own bytes while the broker is.
- **It ends with either side.** The port closes when its page goes, whether it was closed, left, reloaded or crashed.
- Electron moves no `ArrayBuffer` through a port that ends in this process: a buffer listed for transfer arrives as null, and `MessagePortMain` takes only ports. So bytes are copied, once each way.

## Windows (`src/modules/WindowManager.ts`)

- `start(app)` waits for `apiServer.waitForReady()`, for as long as the API process is working: it fails when the restarts run out, or when a launch that is alive does nothing (`answerWhileWorking`). An app whose API doesn't start, or whose first window can't be opened, says why in a Relaunch/Quit dialog and quits.
- **There is one main window, held from when it is opened until it closes** (`#main`, a promise; a page can rename its window, so no lookup finds it). Everyone who asks for it meanwhile, or while it is open, gets that one: a link, and from when the app has started a second launch (`second-instance`) and macOS's `activate`. Asked for before the API is up, it waits for that first. A popout is held the same way, by the ref of its surface.
- **A window is shown once its own page says `renderer:ready`**, which the renderer does when it has mounted, or its error page when it has failed, and 15 s on at the latest. Showing the main window closes the splash.
- A page that can't be loaded takes its window with it, so the next time it is asked for is a fresh try. Once the app has started that ends nothing, since popouts may be open: a person who comes back to the app is told why in a dialog, a link is logged, and a popout's failure is the answer to the page that asked.
- Every window's page runs in Chromium's sandbox with `contextIsolation` and without Node, and reaches the app only through the preload (`#create`); `app.enableSandbox()` holds the first of those for any page this process will ever show. The additional argument `--startup-id=<id>` is the preload's to read.
- `surface:popout` opens one popout per surface (`apack-Popout-<ref>`), loading the renderer with `?popout=surface&surfaceId=…&title=…`; Cmd/Ctrl+W closes it, which is left to its page (`closeOnItsKey`, `packages/renderer/src/boot/close-key.ts`): a surface with something of its own to close has the key first.
- Size: 1400×900 in a dev build, 1920×1200 otherwise (`import.meta.env.DEV`). From source its icon is `build/resources/icon-dev.png`.
- **Under Playwright no window is shown or focused unless `PLAYWRIGHT_VISIBLE=1`** (`windowsAppear`, `src/app-window.ts`), the splash screen and the system's menu of a right click included, and no notification is shown (`canNotify`, `src/modules/notify-access.ts`): the first one has macOS ask the person whether the app may. At any other value the variable does the same for an app that a test starts as a person would, without `PLAYWRIGHT_TEST`. Bring a window to the front with `showWindow` from there, which holds to that; nothing else calls a window's `show`.

## Protocols

- **`pack://<packId>/builds/<revision>/<path>`** (`pack-protocol.ts`), privileged `standard`, `secure`, `supportFetchAPI` and `corsEnabled`:
  - The owner is a pack ID and the revision is the accepted receipt identity. Relative module imports, styles and fonts retain that revision in their URL base.
  - Serves only the installed copy. The receipt must still match the requested revision, and the exact returned bytes must match its listed checksum. Missing/changed files and symlinks fail; there is no shipped or development fallback.
  - Development is separate: the API advertises a live local Vite base URL only in the development environment. The renderer imports that source graph directly; monorepo source frontends use the renderer's Vite graph. Neither is an installed asset request.
- **`media://<entityId>/<file>`** (`media.ts`) serves `<data dir>/apack/media/<entityId>/<file>`, which `media:upload` writes to (`addPicture`: PNG/JPEG/GIF/WebP, 10 MB max). That is the folder the SDK's `_getMediaPath()` gives the API. Privileged `supportFetchAPI` and `corsEnabled`, for copying an image.
- **`local-file://?path=<abs>`** (`media.ts`) serves any existing local file for video playback. It uses the deprecated `registerFileProtocol`, and has no privileges: a video element needs none, and seeks.

## Build and dev

- `vite build` (`vite.config.js`) produces a single SSR ES bundle `dist/index.js`. `@apackdev/sdk`, `@apackdev/host` and what it shares with `@app/preload` are bundled in (`ssr.noExternal`), because packaged builds strip `.ts`. They resolve under `@apackdev/source`. Splash assets and `resources/logo.svg` are copied to `dist/assets`.
- `npm run dev` (`packages/dev-mode.js`) starts the shipped pack's build watcher and the API build, starts the renderer's dev server once the pack's first build is there, and once the API's is too builds preload and main in watch mode, handing both the dev server through a Vite plugin (`rendererWatchServerProvider`). Main's `handleHotReload` restarts Electron after each rebuild (`ELECTRON_INSPECT=true`, via `npm run dev:inspect`, adds `--inspect`).
- `npm run typecheck -w @app/main` runs `tsc --noEmit`. Root `npm run typecheck` runs it as `typecheck:main`.

## Tests

`npm test -w @app/main` (vitest, `tests/**/*.spec.ts`), in the root `test:unit` chain. `tests/electron-stub.ts` stands in for Electron's `app` and records what a module asked it to do; `vitest.config.ts` aliases `electron` to it. `tests/app-window.ts` opens a window of the app under that stub, whose page asks, tells and hears by the channels. A test must take the stub from the same fresh registry as the module under test (`load()` in `tests/app-environment.spec.ts`), because `vi.resetModules()` gives the module a new one.
