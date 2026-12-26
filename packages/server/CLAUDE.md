# @app/server

The backend's process, one for the whole app: it starts the app, serves its windows and local tools, and stops it. It
holds nothing else. What the app does is the host's (`packages/host`) or a pack's, and code that is none of the four
jobs below belongs there (`tests/source-layout.spec.ts`):

| `src/` | |
|---|---|
| `boot/` | what is there before the app: the environment, what becomes of an uncaught error, how the process is told to end |
| `runtime/` | `startApp()`: the app, from the databases to the running packs |
| `transport/` | who may connect, and what each connection is served |
| `adapters/` | what this process gives the host's code to use: its console |

A window's `src/` ([renderer](../renderer/CLAUDE.md)) has the same four, so what is found in one is looked for in the
same place in the other. Imports here are relative.

## The app (`src/runtime/index.ts`)

`startApp()` starts the app in the data folder the process was told of and returns it as one `App`: `data` and
`runHistory` (each its database's engine and what is in it), `packs`, `services`, `views`, `bus`, `stop()`. It is one
function, with the reason for a step's place beside the step.

- **Importing a module opens, binds and starts nothing.** Whoever needs a part is given it: the transport by
  `server.ts`, a spec from its own `App`.
- A part says how it stops where it starts (`onStop`), and stopping goes back through them. A start that fails stops
  what had started and throws why. There is one app in a process at a time.
- `stop()` waits for the packs before it closes the databases, for as long as they work on their end. `stopNow()` waits
  for nothing, which is all the end of a process has time for.
- It doesn't start while a tool holds the database's write lock (`apack db reset`, an import, an install).
- When the installed packs refuse the settings that are stored, the app's own features start alone, for the person to
  repair them.
- Main acts on two things this process says: that it is `ready` (`boot/lifecycle.ts`), and one line on stderr when it
  fails, `{"__fatal": true, …}` (`boot/errors.ts`). Change them together with
  `packages/main/src/modules/api-server/process-manager.ts`.

## Connections (`src/transport/`)

How the parts talk is written once, at the top of `packages/sdk/src/events/index.ts`.

- **No TCP port is open.** A window's end comes from main as a `MessagePort`. A tool comes by a socket that only this
  user can open, and says this run's token first. That socket is there in a development or test app, or with
  `APACK_TOOL_SOCKET=1`. `api-runtime.json` in the app's data says which process runs and, to this user alone, where the
  socket is and its token.
- **A connection's name is made here and never read from what it says**, so no window can speak as another. A window
  that loads again is a new one.
- `link-bus.ts` serves windows and tools alike. What a window tells is held against what the system takes, and nothing
  answers it, so a refusal is reported to that window alone.
- **The log gets the name of what was told or asked and never what it carries.** A key's value comes in only with an ask
  of `host/secrets`, and is in no event, no log line and no answer.
- `tests/transport/order.spec.ts` runs through every order in which a window's messages, its views and its answers can
  arrive. A change to the transport is proved there.

## Logs (`src/adapters/logging.ts`)

`startApp()` takes the console over: whatever is written to it, and each entry of a logger, is redacted, printed once
and kept in `app-events.log`.

## The bundle

- It holds the host and the SDK, from their source, and **no pack**. Each pack's backend is loaded from its own `dist`,
  so `npm run build:default-setup` comes before a start by hand and before the specs that run the shipped pack.
- **What `dependencies` names stays outside it, and goes into the packaged app as it is.** All else that the host and
  the SDK import is inside. So a package the host takes is named here too when it can't be bundled, as one with native
  code or with files of its own can't, and gets a line in `TAKEN_UNNAMED`
  (`packages/internal-repo-checks/tests/unused-dependencies.tree.spec.ts`), since no file here names it.
- `elmdb` and `@elmdb/ears` stay outside it, so that all of the app has one copy. They are dependencies here because
  that is what puts them into the packaged app, and `msgpackr-extract` for the same reason: the packager leaves out what
  is optional to a dependency's dependency.
- Under `npm run dev` an edit here, in the host or in the SDK builds it again, and main starts a new process. The window
  stays, and what was only in memory is gone, a running flow or a turn of an agent among it. Which folders are watched
  stands in `build:dev:watch` (`tests/dev-watch.spec.ts`).

By hand, after `npm run build:app` and on a **copy** of the data:

```bash
APACK_ENV=development APACK_USER_DATA_DIR=<copy> SHIPPED_PACKS_DIR=$PWD/packages npm run start -w @app/server
```

## Specs

A spec that needs the app calls `useDataDir(name)` (`tests/_support/data-dir.ts`) for a folder of its own, then
`startApp()`, and stops it. With `{ shipping: true }` the app has the shipped pack too. What the host does is tested
there, without this process.
