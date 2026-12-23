# @app/renderer

The Vue 3 app every apack window runs. It hosts surfaces; it doesn't implement them. Every pack's surfaces, the ones the app ships included, load at runtime from `pack://`, or from source under the dev server. The renderer owns the window: the `MessagePort` transport (`@apackdev/link` + Control RPC), the shared-dependency globals packs import through, the views that are the app's own, and the composition that ties them to the host's state machines. What decides anything — the app shell, the Settings surface's machine, pack-frontend loading — is `@apackdev/host/fe`, as the app runtime behind the API is `@apackdev/host`. What this package renders is a feature's frontend half, which is a **surface**; `plugin` is reserved for a ProseMirror `Plugin` or a bundler plugin, and `packages/internal-repo-checks/tests/surface-vocabulary.spec.ts` is the rule. The root `CLAUDE.md` covers the model, and `packages/apack-host/src/packs/runtime/CLAUDE.md` the backend half of pack loading.

## Layout

`src/` is one folder per job this package does, and `packages/server/src` is the same five minus the last, so a concept
found in one is looked for in the same place in the other (`tests/source-layout.spec.ts` says so on both sides):

| Folder | What belongs there | The server's counterpart |
|---|---|---|
| `boot/` | what runs before the app exists: error reporting, the window's environment | `boot/` |
| `runtime/` | this window's resources and the frontend port binding | `runtime/` |
| `transport/` | the wire to the server: `windowTransport` (`@apackdev/link` + Control RPC), `ShellClient`, the secrets client | `transport/` (the link bus & Control RPC server) |
| `adapters/` | this window's implementations of ports the host defines (`ShellStorage`, `ShellNotify`, `PackFrontendIO`) | `adapters/` |
| `views/` | Vue: the app's roots, the layout, and the screens that are the app's own (Settings, Developer, the palette) | — the server renders nothing |

`main.ts`, `types.ts` and the ambient declarations sit at the root. There is no `core/`, `shared/`, `lib/` or
`utils/`: a folder named for a layer rather than a job takes whatever nobody placed, and the guard rejects one.

Tests live in `tests/`, mirroring `src/`, as in every other package.

## Boot (`src/main.ts`)

It runs in this order:

1. `installGlobalErrorHandling()` (`src/boot/errors.ts`): the Monaco error filter, then this window's `window.error` / `unhandledrejection` reporters (`electronAPI.rendererLog.write`, `fatal: true`). One call, because the filter only works when it is registered first. Reads `?popout=surface&surfaceId=…` (set by main's `surface:popout`): a popout closes on Cmd/Ctrl+W, once everything in it has had the key and left it (`closeOnItsKey()`, `src/boot/close-key.ts`), so a surface with something of its own to close calls `preventDefault()` on it.
2. Sets `window.appVersion` (`__APP_VERSION__`, the root `package.json` version) and runs `runWindowStorageMigrations(localStorage, __APP_VERSION__)` (`@apackdev/host/fe`), which moves what this window keeps in its storage forward before the shell reads those keys. The migrations are the host's (`src/fe/window-storage/`); the window only says where its storage is and which version it is.
3. The host's own frontend: `fePacks.registerPackFE({ kind: 'native', declaration: hostDeclaration }, hostFrontend)`, native rather than an installed pack's, so it can't be unregistered. **No pack's frontend is registered here** — every one, the app's own included, is loaded by the shell once the bus says which packs are running. `fePacks` (`src/runtime/packs.ts`) is this window's registered pack frontends, `createFePackRegistry()` from `@apackdev/host/fe`: the pack loader registers each pack's in it, `App.vue` reads the `welcome` app extension from it, and the SDK's frontend registries (steps, designations, text editor extensions, DSL types) read it once bound.
4. Binds the SDK's frontend port, `bindRendererHost(() => …system)` (`src/runtime/index.ts`, over `bindFeHost`), before the shell exists, since creating the shell builds its surfaces' state. The shell's `@apackdev/state` system is handed over as a function, which throws until step 5 has run:
   - `stateSystem` is that system, which `@apackdev/sdk/fe`'s lookups and navigation (`untypedOpenSurface` and its neighbours) read;
   - `secrets` is `src/transport/secrets.ts`, the `secrets.*` Control RPC calls behind `secretsClient`, so a value never enters the bus;
   - `settings` is `src/runtime/settings.ts`, the `SettingsPort` behind `@apackdev/sdk/fe`'s settings composables: this window's one settings runtime (`createWindowSettingsRuntime`, `@apackdev/host/fe`), created before the shell, which the Settings view reads and edits as any other subscriber does;
   - `catalog` is `src/runtime/catalog.ts`, the installed packs' declarations, and `packs` is `fePacks`;
   - `clock` and `onDispose` are the window's one clock (`src/runtime/clock.ts`), closed when the page goes;
   - `terminalViews` opens a connection to the terminal broker through the preload;
   - `prompts` is `windowPrompts` (`src/runtime/prompts.ts`), what surfaces and the window tell the person and ask them (`notify`, `confirm`, `ask` of `@apackdev/sdk/fe`): the notices shown and the questions waiting, one at a time, which `views/prompts/ShellPrompts.vue` draws. A question still open when the page goes is answered as if the person had backed out;
   - `client` is `feClient` (`src/transport/client.ts`), the window's one client to the server: the `ShellClient` from `@apackdev/host/fe`, backed by `windowTransport` (`src/transport/index.ts`). Its `send` is how `@apackdev/sdk/events`' `tell` sends here, over `windowTransport.linkSend`, reporting a rejected send to the console, the app's log (`fe-client` source) and the person, in a notice without the payload. The shell (`createAppShell()`) subscribes through it, and reads the loaded packs and asks for packs' startup data through it; `windowTransport` follows the server across a restart automatically whenever preload hands over a fresh `MessagePort` generation. Views do not touch `windowTransport` directly. `runtime/catalog.ts` owns the independent `packs.catalog` Control RPC declaration subscription; the shell client starts/stops its connection lifetime without gating pack activation on it. Surface sends and subscriptions throw (no backend app is bound in the renderer).
5. Creates the app shell, `createAppShell()` (`src/runtime/shell.ts`), with `{ initialSurfaceId, ownsLastActiveSurface: !popout }` (a main window opens on the surface last open and records the one it opens; a popout does neither) and what to do with a defect in it, which is the error page. It starts with the surfaces registered in `fePacks` and the default a pack claims, is exported as `applicationState`, and is started here.
6. Sets the globals:
   - `window.applicationState` is the shell (`ShellRuntime`). The E2E fixture (`@apackdev/testing`) finds the main window by it and drives it.
   - `window.__disableOnboardingUI()` sends `ONBOARDING_COMPLETE`.
   - `window.__e2eSystems` is the E2E suite's door to the backend's systems (`src/transport/e2e-door.ts`), which `app.send` and `app.ask` (`@apackdev/testing`) call and specs never touch: `send` over this window's connection, rejecting with the API's refusal, and `ask`, which resolves with the system's answer as the event an asker receives (`ASK_ANSWERED` or `ASK_FAILED`). The link pairs the two, so it claims no name.
7. Subscribes to `protocolAction`: `apack://install?pack=…&sourceKind=…&sha256=…` → `installFromLink` (`src/runtime/install-link.ts`). **A link never installs by itself**: any web page can open one, so it asks the person, naming exactly what a yes installs. It takes a GitHub `owner/repo[@tag]` or an https archive with its checksum, and says why it refuses a local path, plain http, an address without a checksum and a malformed checksum. What it asks and says waits while the welcome letter or the connecting cover is over the window (`ShellPrompts`' `covered`).
8. Provides the shell's state system to the components (`provideHostState`), sets a Vue `errorHandler`, mounts `views/App.vue`, then calls `electronAPI.rendererReady()`, which tells main to show the window. The error page calls it too, for an app that failed before it got here.
9. `loadMonacoWhenIdle()` (`src/boot/monaco.ts`), a few seconds later (see [Monaco](#monaco)).

`App.vue` renders `SurfacePopoutApp.vue` (one surface, with the window's buttons in its header) for popouts, else `WebApp.vue` (toolbar, canvas, chat, inspection panel), plus the `welcome` app extension while the shell is at `onboarding.letter`, and an overlay while it is at `running.connecting`. Stored settings the catalog refuses draw `SettingsRecovery.vue` in place of all of it. The toolbar begins with what is the window's own: a button for the palette, and one for what needs the person, with how many wait (`attention/AttentionButton.vue`, whose list is the shell's). The palette (`palette/WindowPalette.vue`, over the shell's) and `ShellPrompts.vue` are drawn over each of them. What a feature finds for the palette is asked over this window's connection (`src/runtime/search.ts`), and what Settings finds of its own search, in the window (`views/settings/search.ts`). The error page is `index.html`'s own markup and `public/error-page.js`, a script of its own that runs before the app and loads nothing, so it can say that the app didn't load: `window.__showErrorPage(title, detail)`, and buttons that call `electronAPI.apiStatus.reload/relaunch/openLogFile`.

## Vite (`vite.config.ts`)

- **`devPackFrontendsPlugin(command === 'serve')`**, over `discoverDevPackFrontends` (`@apackdev/host/build/discover`):
  - `virtual:dev-pack-frontends` exports `{ [packId]: () => import('<abs path to pack-entry-fe.ts>') }` for each local pack whose codegen wrote that file — the packs under `packages/`, plus any directory `APACK_DEV_PACK_DIRS` names. **Serving a pack's frontend from source is the whole of what the dev server adds, and the only reason a `.vue` edit patches the component**: the pack's modules are in this graph, so Vite has an accepting importer to stop the update at. The map is empty for `vite build`, where each pack's frontend is fetched over `pack://` from the bundle its own `apack pack build` wrote. It grants no manifest shipping privilege — a pack is in it because its source is on this disk.
  - `@/…` resolves into `renderer/src/`, whoever imports it — the renderer's own alias and nothing else's (`tsconfig.app.json` maps it the same way). A pack names its own modules with `#` subpath imports, which Node, Vite and esbuild resolve from the pack's own `package.json` without this hook, so the alias is not per-importer and no other bundler config implements it; `check:specifiers`' `pack-own-aliases` refuses a `@/` in pack code, which would resolve for `tsc` and for nothing else.
- **`hostSharedModulesPlugin`** is how a pack gets *this app's* Vue, `@apackdev/state` and SDK instance (with the
  frontend host it binds): **by resolution**, not through a global. `sharedFeModules()`
  (`@apackdev/host/build/shared-deps`) maps every specifier a pack may leave external to the module the host
  loads for it — the shared deps, `getSdkFeModules()`, and every `@apackdev/ui` export. The Vite plugin then:
  - serves each distinct module. In `vite build` each is an extra `rollupOptions.input` entry with
    `preserveEntrySignatures: 'exports-only'`; **only when building**, because naming `input` also makes the
    dev server crawl those entries for dependency discovery in place of `index.html`, and a bare specifier
    is not something it can crawl.
  - injects `<script type="importmap">` ahead of the app's script (`transformIndexHtml`, `head-prepend`), so
    it is parsed before any module resolves against it. A popout loads this same document and inherits it.
  - reads the map, in **dev**, from `virtual:host-shared-modules`, which imports every one of them lazily and
    which nothing imports, so a window loads a shared module only when something needs it. Transforming it
    hands back the URLs Vite serves each module at, which cannot be derived (measured 2026-10-08, this app's
    deps carried four different `?v=` hashes at once, and a URL differing by one is a second copy of the module).

  **A shared module is served whole**, since any pack may use any part of it, and a window reads all of it once a pack
  names it. A library of many parts that hold nothing between them, the icons for one, is bundled by whoever uses it.

  The pack FE bundler leaves those same specifiers external. The two cannot drift because
  `sharedFeModules()` is *derived* from the three lists the bundler checks against rather than written
  beside them — and `fe-bundler-externals.spec.ts` asks the question directly, that every specifier a
  bundle leaves bare is one this map names.
- **`loadedOnDemand(name)`** (`scripts/start-graph.ts`) fails the build when a window would load that package as it
  starts, and names the modules it comes through. It holds Monaco and the languages that colour code in a text.
- **`pagePolicyPlugin`** gives the page its content security policy. `content-security-policy.ts` is the policy, with what
  needs each entry beside it: what no entry allows is refused, so **a feature that loads something new from somewhere new
  adds it there**. The built page is a file, so its policy is a `<meta>`; the dev server's is a response header. No script
  written in the page runs but the import map, by its hash, and no text is made into code (`eval`, `new Function`), so a
  library that compiles at run time, as Ajv does, can't be used in a window.
  A checkout's build has a second page, `index.development.html`, under a policy that also lets in a pack's dev server:
  the one a built app loads in the development environment (`apack pack dev`). `tests/e2e/smoke/window-sandbox.spec.ts`
  holds the policy in a real window, and fails if opening any surface asks for what it refuses.
- **`gallery.html`** is the kit's components on one page, over made-up data and with no app behind it
  (`src/boot/gallery.ts`, `src/views/gallery/`). The dev server has it, and so has a checkout's build. A packaged app hasn't.
- **Resolution:** conditions include `@apackdev/source`.
- `base: './'` (loaded from `file://` in builds) and `modulePreload: false`.
- **The packages the dev server prepares** (`optimizeDeps`) are found by reading the page and each local pack's frontend
  entry as it starts. One it first hears of from an open window reloads that window, so what neither names is listed in
  `include`: ProseMirror's modules, which only the import map names, and TypeScript's, which only a worker does.
  `tests/dev-pack-hmr.integration.spec.ts` holds that nothing is found late.
- `tsconfig.app.json` includes `../apack-sdk/src/fe/**/*` (the `Window.electronAPI` declaration, see `packages/preload/CLAUDE.md`) and maps `@/*` → `src/*`.

## Window transport (`src/transport/index.ts`)

- Connects over Electron's brokered `MessagePort` (`window.electronAPI.backendPort.connect`), with no loopback TCP port or token header.
- Multiplexes one `MessagePort` per backend generation with `muxTransport` into two lanes:
  - `mux.link` → `@apackdev/link` (`dial` + `join`) for bus sends (`linkSend`), direct asks with `AbortSignal` (`linkAsk`), incoming bus messages, and EARS view `follow` subscriptions (`linkFollow`).
  - `mux.control` → `createHostControlClient` for off-bus Host Control RPC calls (`controlCall`: `secrets.*`, `settings.*`, `packs.*`) and subscriptions (`controlSubscribe`: `packs.catalog`).
- Eagerly attaches to `window.electronAPI.backendPort` on module load so pre-shell calls await the first port cleanly; whenever the backend restarts or reloads, preload delivers a new `MessagePort` generation and `windowTransport` tears down the prior session, installs the new one, and notifies subscribers (`onDisconnected` / `onConnected`).

## App shell (`src/runtime/shell.ts`)

The shell's state machine is the host's: `createShell` in `@apackdev/host/fe` (`packages/apack-host/src/features/application/fe/`, described in `packages/apack-host/CLAUDE.md`). This file only composes it with the window's I/O, as `createAppShell()`:

| Option | The renderer's |
|---|---|
| `packs` | `fePacks` (`src/runtime/packs.ts`): the surfaces the shell starts with, and its default |
| `catalog` | `windowCatalog` (`src/runtime/catalog.ts`): the installed packs' declarations |
| `client` | `feClient` (`src/transport/client.ts`): the bus subscription, sends, views, the loaded packs, `packClientReady`, and the connection's description for the error page (Electron's `apiStatus`) |
| `packFrontends` | `createPackFrontends(packFrontendIO, fePacks)` (`@apackdev/host/fe`), over this window's `import()` and stylesheets (`src/adapters/pack-frontends.ts`) |
| `storage` | `windowStorage` (`src/adapters/storage.ts`): `localStorage`, under `apack-panel-sizes` |
| `notify` | `windowNotify` (`src/adapters/notify.ts`), over `windowPrompts` (`src/runtime/prompts.ts`) and `window.__showErrorPage` |
| `target` | `window`, which the key and mouse listeners attach to |
| `pageKeys` | `electronAPI.pageKeys`: which keys a page of the in-app browser leaves to the window, and what is pressed over one |
| `attention` | `electronAPI.attention`: what the system tells of the things that need the person, and which of its notifications was clicked |

It re-exports nothing: `WebApp.vue` takes `neighbourOf` from `@apackdev/host/fe`. Saved panel sizes that aren't JSON fall back to the defaults rather than failing the window's shell (`tests/runtime/shell.spec.ts`). With no pack running, the window has the app's own surfaces alone and is in Settings, at the packs (`tests/runtime/no-pack-runs.spec.ts`).

## External pack frontends

The shell owns loading (see the host doc), and the rules are the host's too (`@apackdev/host/fe`, `packages/apack-host/src/features/packs/fe/frontends.ts`):
a pack's file URLs, what counts as a registration, and what unloading undoes. This window supplies the two things only
a browser can do, as `PackFrontendIO` (`src/adapters/pack-frontends.ts`):

- `importModule(url)` is the dynamic `import()` of `pack://<id>/<feEntry>`.
- `styles.prepare(packId, href)` fetches a pack's stylesheet without applying it and answers a lease: `ready` says it
  has loaded, `commit()` applies it, `dispose()` takes it out. `styles.remove(packId)` disposes all of a pack's.
- `devFrontends` is `virtual:dev-pack-frontends`, the packs this window serves from source; `settingsForPack` gives a
  pack's frontend the settings access of the build it came from.

When a pack stops running, the shell unloads its frontend and drops its surfaces — it loads them, so it takes them out.

`src/views/host-frontend.ts` is the app's own frontend, `hostFrontend`: the surfaces and the editor's reference pill that
the pack `host` registers.

## Settings view (`src/views/settings/`)

One list of pages with a search, over the host's `settingsMachine` (`@apackdev/host/fe`), which holds the page
that is open and what is searched for. The settings themselves are the app's
(`packages/apack-host/src/features/settings/`) — this is only what draws them.

- `page-list.ts` has every page: the app's own (`APP_PAGES`), and one for each feature and each pack group that the
  catalog declares settings of. One more of the app's own is a component in `pages/`, its entry there, and its name in
  `AppSettingsPage` (`@apackdev/sdk/fe`), whose `openSettings(page)` opens any page from anywhere.
- `SettingsForm.vue` draws settings from what their owner declares of them, with the kit's `SchemaForm`, and saves each
  as it is changed. `pages/Owner.vue`, every feature's and pack group's page, takes the form its pack registered where
  there is one (`forms.ts`).
- `search.ts` has what a text finds, for the list's own search and for the palette. The settings that a page's entry names
  are found one by one, and `SettingsSearch.vue` draws them with the same form; a page that draws its own is found by its
  title and its `words`.
- `pages/shortcuts/` lists every command of the window with its keys, as a form of the kit's (`shortcut-form.ts`). It is made
  of what the shell has and not of what somebody declares, so its entry brings what a search finds on it and the form that
  shows it (`finds`).
- What a page saves without that form goes through `save.ts`, and `SaveStatus.vue` says whether it was stored.
- `pages/Packs.vue` shows the installed packs (`PackRow.vue`, and `PackDetails.vue` once one is open) and what the app
  ships that isn't installed. What it changes is asked of `host/packs` through `changePack` (`src/runtime/pack-changes.ts`),
  which keeps what is under way when the page is closed.
- `pages/data/YourData.vue` backs the app's data up, restores a backup and resets the app. What goes on and how it ended is
  the app's to keep (`dataWork`, the host's `features/settings/be/data.ts`), so it is there for a page that was left or a
  window that was loaded again; an end that no page shows is told in a notice.
- `pages/ToolbarSurfaces.vue` shows and hides every surface, one with no settings of its own too. What leads to a surface's
  settings asks `useHasSettings` (`src/runtime/settings.ts`) first: a page there isn't opens the first one.

## Developer view (`src/views/developer/`)

The app's data and its logs, over what the host reads of them (`packages/apack-host/src/features/developer/`). It is one
page (`pageSurface`), hidden until a person shows it, and is loaded when it is first opened.

- `places.ts` has where the page can be: the rows of a type with what was looked for and the row beside them, the two
  consoles, the logs. Back, forward and a restart lead there. What a person is in the middle of (the code, how its last run
  ended, what is looked for in a log) is a `useSurfaceDraft` instead: kept while the window lives, and no place to go back to.
- A press on something in the list beside the data takes the place of code in the editor, but never of code a person wrote
  and can't see (`data/console.ts`, `isOwn`).
- `row-keys.ts` gives a table and a log one stop for Tab, from which the arrows go from row to row.

## Tests and checks

- `npm test -w @app/renderer` runs vitest in jsdom over `tests/` (`vitest.config.ts` merges `vite.config.ts`), and `npm run spec -- <name>` runs one of them. Root `npm run test:unit` runs the suite too, as CI does.
  - `tests/source-layout.spec.ts` keeps each folder to its job; the rest mirror `src/`.
  - The shell's specs, the Settings machine's and the pack-frontend loader's live with them, in `packages/apack-host/tests/features/` and `packages/apack-host/tests/fe/`.
- `npm run typecheck:renderer` (root) runs `vue-tsc --app`. `npm run build -w @app/renderer` type-checks and runs `vite build` in parallel. The root's `npm run lint:check` lints it with the rest of the repo.

## Monaco

`loadMonaco()` (`@apackdev/ui/monaco/load`) loads it, once, for whoever asks first: the first editor to open, or
`loadMonacoWhenIdle()`, which has it ready some seconds after the window is up. Nothing a window starts with may import
it: the build refuses that here (`loadedOnDemand`), and a pack's build refuses it in a pack.

**A file that failed to load has no second try in a page**: Chromium keeps what became of a module, so `import()` answers
with the same failure for as long as the page lives (measured in Electron 44, for a missing file, a missing import of it and
a throw alike). An editor that can't be loaded says so in its place and offers the window loaded again, through
`electronAPI.apiStatus.reload`, and so does the shell for a pack's page.

`src/boot/monaco.ts` gives it its workers, which Vite builds and the app serves itself, by the language they are for. The
TypeScript one is the app's own (`typescript.worker.ts`): it also reads the text of a function's body, which is what a
script of a pack is (`typescript-scripts.ts`).

An editor that goes cancels the work it was waiting for, and Monaco throws that at whoever waits. The window knows such an
error by its name and its words, as Monaco itself does, and drops it (`@apackdev/ui/monaco/errors`): the file it is thrown
from is known to be Monaco's (`assets/monaco/`) in a built window alone. Every other error reaches the reporter.
