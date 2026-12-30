# @app/renderer

The page that each window of the app runs, in a process of its own: the frame around the features, the app's own
screens, and what only a window can give the host's code. **It decides nothing.** The shell, the loading of packs'
frontends, an install that a link asks for and the settings are machines and code of the host (`@apackdev/host/fe`); a
component here draws a state and says what a person did.

| `src/` | |
|---|---|
| `boot/` | what is there before the app: reports of errors, the theme, Monaco |
| `runtime/` | what this window has one of (its packs, settings, clock, notices and questions, drafts, the shell), and its binding to the SDK |
| `transport/` | its connection to the backend |
| `adapters/` | what this window gives the host's code to use: its storage, its notices, a pack's files |
| `views/` | everything that is drawn |

The backend's `src/` ([server](../server/CLAUDE.md)) has the same four but for `views/`. `@/` is `src/` here, and
nothing outside this package may write it.

## Starting (`src/main.ts`)

It runs from top to bottom, with the reason for a step's place beside it. A main window and a popout, which shows one
surface, load the same page.

- What was typed here before and isn't saved is read first (`runtime/drafts.ts`), since no component waits for its draft.
- **No pack's frontend is registered here.** The shell loads each, the shipped one's too, once the backend says which
  packs run. Only the app's own screens are there from the start.
- The page that says the app could not start is a script of its own (`public/error-page.js`), which imports nothing:
  what it has to say may be that the app never loaded.

## The connection (`src/transport/`)

- There is one for as long as the window lives, whichever backend is behind it. What is told, asked or followed while
  there is none waits for the next, in order. An ask ends with the connection it was made over; a view is followed again
  over the next.
- A view uses `useFeature` and what `runtime/` has, never `windowTransport` itself. A change to the user's keys goes
  through `changeSecrets`, which marks the ask private, so that no log holds a value.

## What the page may load (`content-security-policy.ts`)

What no line of the policy allows is refused, and beside each line stands what needs it. **A feature that loads
something new from somewhere new adds it there.** No text is made into code: a library that compiles as it runs can't be
used in a window. `tests/e2e/smoke/window-sandbox.spec.ts` opens every surface and fails when one asks for more.

## A pack's frontend

- The dev server serves it from its source, so an edit to a component shows without a reload and the window keeps what
  it held. A built app takes it from the pack's own build, by `pack://`.
- It runs with this window's Vue, SDK and kit, which the page's import map names: a second copy of Vue would never see a
  change, and a second SDK would know no app. One list says what is shared (`sharedFeModules`,
  `@apackdev/host/build/shared-deps`), and a pack's bundler leaves out exactly that. A shared module is loaded whole, so
  a library of many small parts, as icons are, is bundled by whoever uses it.
- **A file that failed to load can't be loaded again in the same page**: Chromium answers with the first failure for as
  long as the page lives. So whoever can't load something says so where it would have been, and offers to load the
  window again.

## What a window starts with

- Screens load when they are first opened: register one with `defineAsyncComponent`.
- Monaco and the languages that color code in a text are loaded where they are first needed (`loadMonaco`,
  `@apackdev/ui/monaco/load`), or some seconds after the window is up. The build fails when a window would start with
  them and names the imports it comes through (`loadedOnDemand`, `scripts/start-graph.ts`).
- The dev server prepares the packages that the page and the packs import, which it reads as it starts. One it hears of
  only from an open window reloads that window, so what neither names is listed in `optimizeDeps.include`
  (`tests/dev-pack-hmr.integration.spec.ts`).

## The app's own screens

They are the surfaces of the pack `host`, registered in one place, `views/host-frontend.ts`. They ask and follow as a
pack's do, `useFeature<SettingsFeature>(HOST.settings)`, and are made of the same kit.

Settings is one list of pages (`views/settings/page-list.ts`). A page of the app's own is a component in `pages/`, an
entry in that list, and a name in `AppSettingsPage`, by which `openSettings(page)` opens it from anywhere. A feature's
or a pack's page is drawn from what it declares, or by the form the pack brings, and is saved as it is changed.

Developer (`views/developer/`) shows the app's data and its logs, as the host reads them. It has no button until the
person asks for one in Settings.

`gallery.html` shows the kit's components, over made-up data and without an app behind it (`views/gallery/`). The dev
server has it, and so has a build of a checkout.

## Specs

They run in jsdom, and the shell's own are the host's. `tests/_support/feature.ts` plays a feature's backend: the views
and commands that the spec gives it.
