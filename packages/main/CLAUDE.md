# @app/main

Electron's main process: it decides which app a run is, starts the backend, opens the windows and answers what their
pages ask. It holds no app logic: features run in the backend (`packages/server`) and in a window (`packages/renderer`).

`packages/entry-point.mjs` calls `initApp` with where the window's page and the preload are.

## Starting (`src/index.ts`)

`initApp` is one function. It calls each part of this process in the order it has to come, with the reason for a place
beside it. A part is a function that takes what it needs, or a class where there is state to hold. There is no interface
for a part and no list of them: add one by calling it there.

- Before `await app.whenReady()` stands what Electron takes only until then (the sandbox, a Chromium switch, the
  privileges of schemes), and what has to hold the first page, link or second launch.
- After it, whatever answers a page is there before the backend starts and the first window opens.

**Which app this is and where its data lies is decided once, in `src/app-environment.ts`.** A run under Playwright is
the test app, an installed app is the channel its `build-manifest.json` names, and a run from source is what `APACK_ENV`
says or else the development app. The answer goes into the environment the backend inherits, and everything here asks
`getAppEnvironment()` for it. One app runs over one data folder (`single-instance.ts`), so several run side by side when
their folders differ.

The app quits with its last window, except on macOS, where its dock icon opens one again.

## Ending

A quit waits at `before-quit` for what runs beside this process: the backend, a tour, a download of a newer version. Then the
windows close and `will-quit` comes, whose listeners do what is left to do here by the time they return. Chromium writes the
rest of its profile after `quit`.

- What starts the app again waits for its process to be gone. On a Mac that would stay for as long as other programs keep
  every core busy, so `src/modules/app-end.ts` ends it and its helpers once none of them does anything any more.
- **Never end the process at `quit` to have it gone sooner**: what sites cached is lost, and the last zoom. Only an app whose
  profile is deleted next may go like that.

## What a page asks (`src/ipc.ts`)

Every message between a window and this process goes through that module, by the tables of `@app/preload/ipc`: `onAsk`
answers, `onTell` hears, `onPort` takes a port, `tellWindow` and `tellWindows` speak. No other file imports `ipcMain`.
The port broker alone sends to a page itself, by the same tables.

- **Act on the window a handler is given.** It sent the message. The window with the focus may be another one.
- Only the page of an app window is heard. A frame in it, a page of the in-app browser and a page that has gone are
  refused there, so no handler looks who it was.
- What a page sends can't end this process: a handler that throws fails the ask, or is logged where nobody asked. The
  types are the compiler's and check nothing: look at what you hand to the system or make part of a path.

## What a page may do (`page-guards.ts`, `shell-access.ts`)

These hold for every page but those of the in-app browser, whose rules are in `src/modules/browser/site-permissions.ts`.

- It goes nowhere: it may load itself again and, from source, go on at the dev server it came from. It opens no window:
  a link that asks for one opens in the user's browser.
- It has the permissions listed there, each beside what uses it. **A feature that needs another adds it to that list.**
- A page shows what models, repositories and packs wrote, so what it hands to the system is judged whoever asked. An
  address is `http:` or `https:` and carries no credentials. A file is one the system opens, never one it would run.
  What goes to the trash is nothing of the app's own, and no folder that has the home folder in it. A refusal is logged,
  without the query of the address.
- There is no list of approved sites. The app opens links that people wrote, so a list would block what they open, or
  grow until it approves everything.
- A terminal's link has a door of its own (`terminal-link-access.ts`): `mailto:` opens there as well, and nothing else
  does that the rule above refuses.

## The in-app browser (`src/modules/browser/`)

A tab is a row of the feature `browser`, and its page is a view here. The window says which tabs it has, which one is up
and where that is drawn, and hears what each page says of itself. Nothing here outlives a page.

- Pages belong to the window that asked for them, and go with it. Downloads belong to all windows.
- A page lies over the window's own, so the window takes its place away (`null`) while a menu, a dialog or another
  surface is drawn there.
- A page has the keyboard to itself. What the window needs is taken from it and handed over (`window-pages.ts`): the
  shortcuts, which the window says and says again when the person changes one, and the keys that size a page (`KEYS`).

## The backend (`src/modules/api-server/`)

- For each window that asks, main makes a pair of ports, hands one end to the backend and one to the window, and reads
  no message (`port-broker.ts`). Every window is told when the backend ends, and gets a new port when the next one is
  ready.
- A backend that crashes is started again after two seconds, three times in a row at most, and one that ran for five
  seconds begins that count anew. After the last, the windows show what the backend said as it ended.
- **`reloadApiServer()` is the one way to replace it.** It waits until the old process is gone, because that one holds
  the database the next one opens, and it never counts as a crash. In development it is called when the backend was
  built anew (`dev-reloader.ts`), and only in a development app that `npm run dev` started: one of the two is not
  enough.
- A stop is asked for, forced after five seconds, and then waited for without a limit. The app's quit waits for it.
- What the backend is told in its environment is typed by `APP_PROCESS_ENV_VARS` (`@apackdev/sdk/utils`). A terminal and
  an agent inherit none of it, so a new variable is named there.

## Terminals (`terminal-sessions.ts`, `terminal-views.ts`)

- This process holds every terminal session open. So a shell outlives a restart of the backend, and ends with the app,
  however that ends.
- A window reaches the broker over a port that main joins to the broker's socket. What it may say there is the host's to
  decide (`connectTerminalView`): it looks at a session and types at it. It never learns the broker's key, and any other
  message ends its connection.
- Neither side is sent more than it takes. A port keeps in memory what its other end has not read, without a limit, so
  each end says how much it took (`packages/preload/src/port-bytes.ts`).
- A port that ends here takes no `ArrayBuffer` for transfer: it arrives as null. Bytes are copied.

## Windows (`src/modules/WindowManager.ts`)

- There is one main window, held from when it is opened until it closes, and whoever asks for it meanwhile gets that
  one. A popout is held the same way, by its surface. Never look a window up by its title: a page can change it.
- A window is shown when its page says `renderer:ready`, and after 15 seconds at the latest.
- The first window waits for the backend for as long as that works. When the app can't start, a dialog says why and
  offers Restart and Quit. A window that can't be opened later is said to the person who came back for it, and tried
  again the next time.
- What needs the person is told outside the windows too (`attention.ts`): a notification while no window has the focus,
  and how many wait on the app's icon. Every window lists the same things, so what they list is taken together.
- **Under Playwright no window is shown or focused unless `PLAYWRIGHT_VISIBLE=1`**, the splash screen included, and no
  notification is shown: the first has macOS ask the person whether the app may. Any other value hides the windows of an
  app that a test starts as a person would. Bring a window to the front with `showWindow` (`src/app-window.ts`), and
  show a notification only where `canNotify()` (`notify-access.ts`) says so.

## What was typed and isn't saved (`src/modules/drafts.ts`)

**Nothing asks before the app quits, and nothing waits for a window then.** A window hands over what is typed within a
second, and what is left as it closes (`runtime/drafts.ts` in the renderer). It is in a file before anything else is
heard, so a crash loses that second at most, and the next window reads it before it draws anything.

- Each window has its own, since two may hold different texts of the same thing. No popout opens with the app, so what is
  left of theirs is the main window's as that starts. Until then it waits for the popout, and the main window says so.
- The files are readable by this user alone and not encrypted, as the data is. **What a person typed goes into no log**,
  also when a file of it can't be read.
- When nothing can be written, the window tells the person while they can still save.
- When everything is erased they go too, and none is kept until the app has started again, whatever a window still holds.

## The tour (`src/modules/tour.ts`)

Whoever wants to be shown around gets a copy of the app: this app once more, started with `APACK_TOUR=1` over a folder
that is made for it. It drives itself over made-up work, which is the pack's part (`src/extensions/tour/` in
`packages/default-setup`).

- The two speak by the channel of a child process. The copy ends when that closes, however this app ended, and an app
  that quits waits for its copy first. The folder is deleted once the copy has gone.
- **A copy uses nothing of the person's, and tells them nothing outside its own window.** Its data lies in its folder.
  What would go past that folder asks `getAppEnvironment().isTour`: the key to its secrets is in a file, since the
  system's credential store has one entry for the two, and no notification is shown.

## Newer versions (`src/modules/app-updates.ts`)

An installed app looks for a newer release of its channel once as it starts, and on a Mac also when the person chooses
“Check for updates…” in the app's menu. Nothing looks again by itself. An app from source, a preview and a tour never do.

- The windows are told what was found and how far it is, and the main one draws it (`views/updates/` in the renderer).
  **Nothing is downloaded or installed until the person says so there.** They see first what a restart ends: what each
  feature's `underWay` lists, and the downloads of the in-app browser.
- On a Mac the new version is downloaded, held to its checksum and to the signature of the app that runs, and put beside
  it. How that is done is the command line's as well (`@apackdev/host/app-releases`). On Windows and Linux the notice
  leads to the release's page.
- **It takes the app's place at the end of this process** (`will-quit`), when the windows and the backend have gone, and
  at whichever quit comes first. Until then nothing of the app is changed, so whatever comes in the way leaves it as it
  was, and `whatCameInTheWay` says what the person can do.
- What starts the new version runs from the old bundle, so it is started before the swap and waits for this process. The
  terminals that are kept running stay with their [broker](../../docs/references/broker.md#the-protocol), which goes on
  from the files it was started from.
- A test names the app it plays in `APACK_TEST_INSTALLED_APP`, as the JSON of an `InstalledApp`. Without it a test looks
  for nothing. `tests/e2e/app-integration/app-update.spec.ts` goes from the notice to the start of the new version.

## What a page loads by an address of the app's

| Address | Serves |
|---|---|
| `pack://<pack>/builds/<revision>/<file>` | a file of the installed pack, and exactly the one its build recorded: another revision, a changed file and a link are refused, and nothing is served in their place |
| `media://<entity>/<file>` | a picture somebody added (`addPicture`: 10 MB at most), from `media/` in the app's data |
| `local-file://?path=<file>` | a file of the disk, for a video. It uses an outdated call of Electron's, which is what lets the video seek |

`privileged-schemes.ts` has the privileges of all schemes in one list, because Electron keeps only the last
registration.

## Logs, build and specs

- `src/modules/api-server/logger.ts` writes `main.log`, `main.jsonl`, `renderer.log` and `renderer.jsonl`, each held to
  10 MB. The backend writes `app-events.log` beside them. They lie where the platform keeps logs, or in the data of a
  run that was given a data folder of its own.
- Vite makes one bundle with the code of our packages in it, since an installed app has no `.ts` files. Any other
  package is loaded from where it is installed. Under `npm run dev` an edit here starts Electron again.
- **What `dependencies` names here goes into the installed app, with all that it depends on in turn.** The server and
  the `apack` command stand there, since they load their packages as they run. What the app has in its builds already,
  the window's page and our own packages among it, is one of the `devDependencies`.
- The specs run on Node over a stand-in for Electron (`tests/electron-stub.ts`), and `tests/app-window.ts` opens a
  window whose page asks and tells. After `vi.resetModules()` take the stub from the same load as the module under test.
