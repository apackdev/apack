# Testing a pack, and driving the app

What a pack author tests with, and what this repository tests itself with: the shipped pack's suites and the end-to-end
suite use these helpers from their built bundle, as any pack does. A change here reaches both.

| Import | For |
|---|---|
| `@apackdev/tools/testing/vitest` | A pack's vitest configuration |
| `@apackdev/tools/testing/harness` | A pack's code without the app: its data, commands, views, systems and surfaces |
| `@apackdev/tools/testing/playwright` | A pack's Playwright configuration |
| `@apackdev/tools/testing` | The running app: `test`, `expect` and the `app` fixture, or `launchApp` for a spec that needs an app of its own |

The bundle leaves `@apackdev/sdk` outside, so that a test and the pack's code share one copy, and holds
`@apackdev/host`, which its types never name: every pack's type check would have to compile the host.

## The configurations

A runner's configuration is a call to a helper, never a copy of one: what is set in the helper reaches every pack.

| Helper | What it sets |
|---|---|
| `definePackTestConfig({ dataDirPrefix?, exclude?, plugins?, setupFiles?, vue? })` | `tests/**/*.spec.ts` without `tests/e2e/`, the setup file `tests/setup.ts`, and what is below. A `.vue` file is a stand-in that throws when rendered; `vue: true` compiles it |
| `definePackE2EConfig(options?)` | `tests/e2e/`: 60 seconds a test, 30 an assertion, one worker per three cores. The caller's own word is last |
| `defineDriveConfig(options?)` | The scripts beside it, one at a time and without a time limit |

What every vitest suite gets from them, and from `isolatedDataDir(prefix)`, which they use:

- **No clock.** A test or hook fails when its process tree has done nothing for two minutes, or has spent five minutes
  of processor time. A test that needs more says so: `{ meta: cpuBudget(ms) }`. `vi.waitFor` and `expect.poll` wait as
  long.
- A data dir of the run's own, with a folder per worker. It is deleted afterwards.
- Git reads none of this machine's configuration, nor who commits from the environment: a spec that needs a name gives
  it to its own repository.
- **What a spec starts is gone when its file ends.** A file that leaves a process running fails, by name. Windows isn't
  judged.
- A pack's configuration sets no `resolve.conditions`: a pack is tested against the packages' `dist`, as its author has
  them.

A spec starts a process asynchronously, by `execFileWhileWorking` or `runProcess` of `@apackdev/sdk/progress`: a
synchronous one stops the worker, and with it the guard that would notice.

## A pack without the app

`tests/setup.ts` is `await setupPackTests({ pack })`, with the pack its `pack.ts` exports: nothing has to be built. A
pack that a build would refuse is refused here, with all that is wrong with it.

- The pack is registered with the app's own registry, bus and view host, over a database in a temporary folder. The
  host's features are there too, so settings, packs and secrets are asked as in the app.
- The registry, the database, the mocks and the running apps belong to the file. Each test starts with empty data, and
  its apps, shells and mocks end with it, so two tests of one file never run at once.
- A system error that nobody took fails the test. A test that expects one takes it with `takeSystemErrors()`.
- Give it real machines and components. A cast that hides an incomplete surface hides what the app would refuse.

| Call | What it is for |
|---|---|
| `startApp({ systems?, clock?, onStep? })` | Runs the systems, all of them or those named. It is stopped after the test |
| `app.ask(feature, name, args?, { client?, signal?, heard? })` | A command, or a system's ask, answered with its `Outcome`. A command needs no system |
| `app.send(system, event, { client? })` | An event, told to a system |
| `app.connect()`, `app.endConnection(client)` | A window that comes and goes. Nothing reaches a surface before the first `connect` |
| `app.emitted(surface)`, `app.nextEmit(surface, type)` | What a surface was sent so far; the next one, waited for |
| `app.watchView(feature, view, args?)` | A view as a window follows it: `updates`, `next()`, `stop()` |
| `app.system(id)` | A running system: `read()` and `send(event)` |
| `app.runFlow(flow, { trigger?, payload? })` | Runs one trigger of a flow, by the flow's id or the flow itself, and answers the whole run once it ended, a failed one too. It needs the system `default-setup/flows` |
| `app.settle()` | Until nothing is queued any more |
| `startShell({ surfaces, isMain?, prompts?, catalog?, … })` | The window's shell with this pack's surface machines, over the same bus. Without `isMain` it is a window that a surface was popped out into. `fakePrompts` answers what they ask a person. In jsdom a surface's commands, which the pack's definition has, run by their keys, and its page is drawn with `mount` of `@apackdev/sdk/testing/fe` |
| `mockService(name, members)`, `mockInference(reply)` | Stands in for what code reaches through `services`, or for the models, for one test and only inside it. A module that another imports isn't reached |
| `registerPack(pack, { packDir? })`, `unregisterPack(id)` | Another pack beside this one, as `definePack({ … })` answers it |
| `getTestSettings()`, `addTestSecret(provider, label)`, `testMediaPath(id?)`, `manualClock()` | What a person has set, a key, where media lands, time that a test moves |

What waits here waits for as long as the test's processes work. Give a `timeoutMs` only to say that something does
**not** come; for the rest there is `settles(check)` of `@apackdev/sdk/testing`.

## The running app

`test` launches the app once per worker, in a data dir of its own that is never a person's (`$TMPDIR/apack-e2e-*`, kept
with `E2E_KEEP_DATA=1`). With `PACK_DIR`, the pack is built and installed into it as a person's would be, and its
surfaces are waited for; `apack pack test --prebuilt` takes the build that is there and refuses one that isn't of these
sources.

| Of `app` | |
|---|---|
| `navigate(surface)`, `openSettings(page)` | Opens it, once the window has it, and waits until it is drawn. A surface that never comes is reported with those there are. The page of a feature's settings is `{ kind: 'feature', featureRef: '<packId>/<featureId>' }` |
| `ask(feature, name, args?)` | Asks as a window does. Answers with the `Outcome` |
| `send(system, event)` | Tells a system something, and resolves once it was handled |
| `sendEvent(event)`, `getState()`, `getContext()` | The shell itself |
| `waitForState(path)`, `waitForSurface(surface)` | Hears the shell change, so no state is passed over, and gives up after 30 seconds |
| `screenshot(name)`, `report(name, value)` | A picture, and a value as JSON |
| `reloadPack(packId)` | Loads a pack again from its folder |

A surface or a system is named as the pack's own code names it: its own by id, any other as `<packId>/<featureId>`.
`appPage` is Playwright's page and `electronApp` the app.

- A spec that needs an app of its own calls `launchApp({ userDataDir, … })`, with `isTour` for the copy that shows a person
  around and `env` for what else is in its environment, and deletes that folder with `removeDataDir` once it has closed the
  app: a process of Electron's may write in it a moment longer. Playwright's `_electron` is refused elsewhere, since what
  it launches isn't closed and watched as this is.
- An app that has to find something as it first starts, such as a record of installed packs, comes from
  `createTest({ prepareDataDir(dir) { … } })`. The data dir is still the fixture's own.
- An app under test keeps to itself: it opens no speaker, and has a clipboard of its own, for text. Copying in a field with
  ⌘C is Chromium's own and still reaches the clipboard of whoever is at the machine, so no spec presses that.
- Closing waits while the app works on it. When it stops working, the failure says where in the quit it stood.
- The app's output is in `app-<worker>.log` beside the test's results; a failed launch quotes the lines that matter.
- `APACK_HOST_ROOT` and `APACK_HOST_EXECUTABLE` say which app is tested, else the checkout this comes from.
  `E2E_DATA_DIR` takes a data dir the caller keeps (one worker then), `E2E_SCREENSHOT_DIR` and `E2E_REPORT_DIR` where
  those go, and `DEBUG_E2E=1` prints the app's output as it comes. `apack pack test` takes no such folder from
  outside: a pack's pictures are in its `.apack/tests/screenshots`.

## A session on an app that is open

`src/testing/engine/` is behind `npm run dev:eval` and its neighbours and `apack pack drive --eval`: the same verbs,
over an app that somebody runs. It is one more client beside the windows.

- There is no window to size, and nothing from before it came is known.
- A surface that follows a view shows a row the session wrote at once. One that keeps what its system sent it shows the
  row after `reload`.
- What was dropped or went wrong is read once and is then gone (`drainDrops`, `drainErrors`, `drainEvents`).

## A checkout's packages are current before a pack loads them

A pack compiles, runs and is tested against `dist`. In a checkout that is built when it is needed, and one that is
behind tests yesterday's code without a word. So whatever loads one asks first, by one rule
(`@apackdev/host/build/packages-built`):

- **Before a process starts, they are built**: by a run of the chain, by a root script that needs them
  (`npm run packages:ensure`), by the `pretest` of a workspace whose specs read them, and by `apack pack build`, `test`,
  `dev` and `drive` (`ensureCheckoutPackages`).
- **Once it has started, older ones are refused** (`packagesBuiltOrRefuse`): it has loaded some of them, and a build
  underneath it would leave it with halves of two. A bare `npx vitest` or `npx playwright test` asks, and so does a spec
  that reads what is built. A vitest that watches goes on, and fails its files until they are built.

A new way in has them built before it starts. One that finds them behind afterwards never repairs that.

While `npm run dev` runs, the window and the backend follow the packages' source at once. The pack is built and checked
against `dist`, which its watcher brings up to date, so an editor sees a changed type of the SDK after that build.
