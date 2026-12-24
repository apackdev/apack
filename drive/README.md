# drive/

Run these npm scripts from the root of the apack source monorepo. This directory contains
app-contributor automation. External pack authors use `apack pack drive` in their pack repository.

Scripts that drive the app — navigate, send events, read state, screenshot.

**This is mainly for an agent.** It is how a coding agent debugs and develops against the app it is
changing: open what it just built, click through it, read the state back, screenshot it, and see for
itself whether the change worked. A person can use it the same way, and `npm run dev:drive` shows the app's
windows so you can watch — but the reason it exists is that an agent has no other way to look at a
running app.

**These are not tests.** Nothing here is collected by `npm test`, nothing gates on it, and a script that
asserts nothing is exactly right. A throwaway script goes here rather than under `tests/e2e`, which is the runner's
`testDir`: anything there is collected.

```ts
// drive/pages.ts
import { drive } from '@apackdev/tools/testing';

drive('open Pages and look at it', async ({ app, appPage }) => {
  await app.navigate('default-setup/pages');
  await app.screenshot('pages');
  // appPage is a Playwright Page: click, type, evaluate — whatever you need
});
```

```bash
npm run dev:drive                    # every script here, windows shown
npm run dev:drive -- drive/pages.ts  # just one
```

**It drives the *built* app**, loaded from `file://`. `npm run build:app` puts what you changed on disk, and the run warns
when that has gone stale rather than quietly showing you the previous build. So this is not the tool for a question about
a dev server: nothing here stands one up, and the source watcher servers from `npm run dev` are not in the picture.

**Every script here uses `npm run dev:drive --`.** The npm scripts use a repository-only entry point, so
`npm run dev:drive -- --help` is the reference. This runner always targets the app and never
installs a pack inferred from the working directory. Pack authors use `apack pack drive`.

**Each run gets a fresh data dir under `$TMPDIR` and throws it away**, so a script cannot touch your
development or production data, and every session starts clean. `--profile <name>` keeps a data dir
between sessions: `npm run dev:drive -- --profile probe`.

**For an answer you want to read rather than watch**, `app.report(name, value)` writes
`.apack/drive/results/<name>.json` and prints one `[drive:report] <name> <json>` line — so a program reading the
run does not have to grep for a prefix the script invented:

```ts
drive('how long the renderer takes', async ({ app, appPage }) => {
  const nav = await appPage.evaluate(() => performance.getEntriesByType('navigation')[0].toJSON());
  await app.report('startup', nav);
});
```

## Every screen at once

`look.ts` is the one script that is kept here. It fills a fresh app with data that looks like somebody's and takes a picture
of every surface, page of Settings, menu and dialog, in both themes and at two widths, and of the kit in both themes:

```bash
npm run dev:drive -- drive/look.ts
LOOK_ONLY=settings,code-file LOOK_THEMES=light LOOK_WIDTHS=1400 npm run dev:drive -- drive/look.ts
```

`LOOK_ONLY` takes parts of the pictures' file names. `.apack/drive/screenshots/look/index.html` has them all side by side.
The report, `look`, has every text that is too faint to read, with the colour it is on, what scrolls by less than a row,
which is a sign that something in it is larger than its place, and what could not be drawn, each with a picture of where it
came to a stand in `not-drawn`. The script asks the app what there is, so a new surface, page or menu is in the pictures by
itself. What shows only once something else was pressed is a line in `look/scenes.ts`. A page in the in-app browser is the
one thing no picture has: it is a view of its own over the window.

## One question

No script needed, and no session to stand up: a question is asked of the app `npm run dev` is holding, over
the debug port that app published.

```bash
npm run dev                                       # one terminal: source watchers and a drive session
# Or: npm run dev:open                                # hold the built app; no builds or watchers
npm run dev:state                               # another: 0.9s
npm run dev:eval -- 'return document.title'     # {"value":"apack","state":"attached",…}
npm run dev:query -- 'return query(EARS.Entity.Document).count()'
```

**It is a function body, not an expression** — so `return` is required, and a body without one answers no
value rather than failing. One JSON object on stdout and nothing else there: `value` is the answer, `state`
is `attached` or `spawned`, `startedBy` says whose app answered and `supervisorPid` is what ends it. The
app's output and any staleness warning go to stderr, and the exit code is the status — 0 with a value, 3
when no app is running, 1 when the verb failed. Headless, so no window appears for a question.

**With no app running it exits 3 and says so**, rather than starting one: a question should not acquire a
process nobody asked for. `--spawn` is how you ask, and the app it starts stays up, so a cold checkout
costs one flag on the first question and an attach on every one after.

```bash
npm run dev:state -- --spawn                    # 3.3s: starts the app, answers, leaves it running
npm run dev:state                               # 0.9s from then on
```

`apack profiles` says which data dirs have a live app and who started it, which is where a forgotten one
is found. `npm run dev:open --` takes the directory back from an app a question started.

## What a question can ask

`dev:eval` runs a function body in the window, `dev:query` runs query code against the **live** database, and
`dev:state` answers the shell's state path with the surface open and those running. Anything longer (clicking, waiting,
a screenshot, a write) is a script, whose `app` and `appPage` have the verbs.

A script's window is the app's own, so it is as large as the app opened it; the emulated viewport a suite is pinned to
would letterbox the app against the desktop.

A pack author gets the same thing from `apack pack drive`, which also takes `--profile <name>` to keep the
app's data between sessions. In a pack everything here but this file and `playwright.config.ts` is
gitignored.

`playwright.config.ts` is a call to `@apackdev/tools/testing/playwright`'s `defineDriveConfig`, so a setting lives
in the package rather than going stale in a copy here.
