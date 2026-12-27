# drive/

Scripts that drive the app of this repository: open what you built, click through it, read its state, take a picture.
They are mostly for a coding agent, which has no other way to see whether a change worked; a person can use them the
same way.

**These are not tests.** Nothing collects them, nothing gates on them, and a script that asserts nothing is exactly
right. A throwaway script goes here and never under `tests/e2e`, where it would run as a spec. Git ignores what you
write here.

## A script

One of your own, `drive/pages.ts` for example:

```ts
import { drive } from '@apackdev/tools/testing';

drive('open the pages and look', async ({ app, appPage }) => {
  await app.navigate('default-setup/pages');
  await app.screenshot('pages');
  // appPage is a Playwright Page: click, type, evaluate
  await app.report('heading', await appPage.getByRole('heading').first().textContent());
});
```

`npm run dev:drive -- drive/pages.ts` runs it, with the app's windows shown; without a name, every script runs. What
`app` can do is in [the testing guide](../packages/tools/src/testing/CLAUDE.md#the-running-app).

- **It drives the built app.** `npm run build:app` builds what you changed, and a run warns about a build that is older
  than its source. The dev servers of `npm run dev` have no part in it.
- **Its data is its own.** In the main checkout it is new for each run and thrown away after; a linked worktree has a
  profile that is kept. `--profile <name>` keeps one anywhere, and `--fresh --rm` starts clean.
- Pictures land in `.apack/drive/screenshots/`. `app.report(name, value)` writes `.apack/drive/results/<name>.json` and
  prints one line, `[drive:report] <name> <json>`: the way to read an answer rather than look at it.
- The window is as large as the app opens it.
- **Don't look for a row of thousands by its role.** To read their names Playwright makes a live `Range` for each text there,
  and until those are collected each row that goes walks over all of them: a folder of 2,000 files took 2 to 15 seconds to
  close, and 30 ms without (2026-12-24). Find its place with `appPage.evaluate`, and press there with `appPage.mouse`.

## Every screen at once

[`look.ts`](look.ts) is the one script that is kept. It fills a fresh app with data that looks like somebody's and takes
a picture of every surface, page of Settings, menu and dialog, in both themes and at two widths, and of the kit in both
themes:

```bash
npm run dev:drive -- drive/look.ts
LOOK_ONLY=settings LOOK_THEMES=light LOOK_WIDTHS=1400 npm run dev:drive -- drive/look.ts
```

`LOOK_ONLY` takes parts of the pictures' names. `.apack/drive/screenshots/look/index.html` has them side by side. The
report, `look`, names every text that is too faint to read, what scrolls by less than a row, which is a sign that
something in it is larger than its place, and what could not be drawn, each with a picture of where it stopped. The
script asks the app what there is, so a new surface, page or menu is in the pictures by itself; what shows only once
something else was pressed is a line in `look/scenes.ts`. A page in the in-app browser is in none: it is a view of its
own over the window.

## One question

A question needs no script. It is asked of the app that `npm run dev` holds, or `npm run dev:open`, which holds the
built one:

| | |
|---|---|
| `npm run dev:state` | Where the shell is, the surface that is open and those that run |
| `npm run dev:eval -- 'return document.title'` | A function body, run in the window. Without `return` it answers nothing |
| `npm run dev:query -- 'return query.of("Thread").count()'` | Code that reads the live database |

One JSON object comes out on stdout, `{ value, state, startedBy, supervisorPid }`, and all else on stderr. The exit code
is 0 with an answer, 1 when the question failed and 3 when no app runs. **To wait for an app that is still starting, ask
again until the exit code is 0**; what is printed is an object, so a loop that looks for a bare `true` never ends.

A question starts no app unless you add `--spawn`, and that app stays for the next question. `apack profiles` lists what
runs, says who started it and stops it.
