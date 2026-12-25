# End-to-end specs

They run the built app: its real processes, a window, data of its own. A spec belongs here when it asserts something a
later change could break **and** needs the real processes for it; [where a spec goes](../README.md) has the three
folders and what is cheaper. To look at the app, write a script in [`drive/`](../../drive/README.md): nothing gates on
it.

| | |
|---|---|
| `npm run test:e2e` | All of them, over a build of what changed. `npx playwright test` builds nothing and tests what it finds |
| `npm run test:e2e -- ui/chat --grep "<part of a title>"` | One file, or one test of it |
| `npm run test:smoke` | `smoke/`, which has to pass before anything else is worth asking |
| `npm run test:headed`, `npm run test:explorer` | With the app's windows shown; in Playwright's own explorer |
| `PACK_DIR=<pack> npm run test:e2e -- smoke` | The app with another pack in it. A pack's own specs run with `apack pack test` |

Otherwise no run shows a window or takes the focus from whoever is at the machine.

## Writing one

- `import { test, expect } from '@apackdev/tools/testing'`, directly. What `app` can do, and the variables a run takes,
  are in [the testing guide](../../packages/tools/src/testing/CLAUDE.md#the-running-app).
- Name each surface and system whole: `default-setup/threads`, `host/settings`. A spec here belongs to no pack.
- Reach the backend with `app.ask` and `app.send` alone: no spec uses the door they go through, and none writes a client
  of the link. Ask when you need the answer, rather than watch a surface for a side effect of it.
- Wait for what has to be there (`expect(locator)`, `app.waitForSurface`), never for a time.
- The tests of a worker share one app and its data. Use values of your own, and delete what you create. A spec whose app
  has to find something in its data as it first starts puts it there (`createTest({ prepareDataDir })`), and one that
  needs the app started in another way, or twice, has one of its own (`launchApp`).
- The agents are stand-ins (`packages/default-setup/tests/_support/fake-agents`): a message is the script its agent acts
  out. The real programs are never started.

## When one fails

- Read `.apack/tests/results/app-<worker>.log` first: all the app said in that run, until the next one. The backend's
  part has `[API Server]` in front. `DEBUG_E2E=1` prints it as it comes.
- Investigate a failed assertion before you change it, and keep the log.
- A hang or a lost message is settled by one run that prints, not by reading the code again. Print the state something
  was decided on, with a time and a tag of your own, on both sides: what the map held, not that the event "was dropped".
- **Take prints out by copying back the file as you saved it before.** Never the tree: `git checkout -- .` has wiped a
  session's uncommitted work here.
- **Never kill processes by broad pattern; stop only a process owned by the current run.** Tests run beside developers'
  apps: do not close those.
