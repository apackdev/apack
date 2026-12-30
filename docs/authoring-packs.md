# How packs are written

A pack is a folder of TypeScript and Vue that adds features to apack: what they store, what they do when asked, the
pages a person uses them on, and what runs by itself. The app's own features are written this way too, in [the pack it
ships](../packages/default-setup).

Most samples here are one small pack, [`tests/packs/bundled-ui-pack`](../tests/packs/bundled-ui-pack), whose feature
`scribbles` keeps short notes. Read it beside this guide. Each sample starts with the name of its file, a line that says
only `// …` stands for what is left out, and `npm run check:links` holds every sample to its file.

## A new pack

```sh
npm run build:app                        # once, at the root: an app to run the pack in
mkdir packs && cd packs                  # git ignores this folder
npx apack pack init my-pack
cd my-pack
npm test
npm run dev
```

`init` writes a pack that works: a feature with a page, its specs, and a suite that runs it in the app. `npm run dev`
builds it, opens the app with it and follows your edits. A changed style shows in the page as it is, any other change of
the frontend loads the window's page again, and one of the backend loads that again. It takes the app that is open on
the same data, so `npm run dev` at the root can go on beside it. In a linked worktree that one has data of its own: give
the pack's the profile that it prints, `npm run dev -- --profile <name>`.

The `@apackdev` packages are published nowhere, so for now a pack is written in a checkout of this repository, and has
nothing to install: a folder in there finds what the checkout has. `packs/` is the place for it. Git ignores that
folder, so a pack in it can be a repository of its own, and the checkout's checks don't take it for one of the app's
packages, which they would in `packages/`. Nothing in the pack knows where it is: it is built and tested against the
`dist` of those packages, as one that has them from npm would be.

`npx apack pack add feature <name> --description "What it does"` writes the next feature, with `--system-only` one that
has no page. `npx apack pack add --help` lists what else it writes: steps, artifacts, message blocks, scripts, flows,
pages, slash commands, services, migrations.

## `pack.ts`

```ts
// tests/packs/bundled-ui-pack/pack.ts
import { definePack } from '@apackdev/sdk/define';
import { scribbles } from './src/features/scribbles/feature.ts';
// …
export default definePack({
  id: 'bundled-ui-fixture',
  name: 'Bundled UI Fixture',
  hostVersion: '>=0.3.0',
  features: { scribbles },
  scripts: [writeScribble],
  flows: [noteTheDay],
  settings: { assistant: { title: 'Scribbles Assistant', fields: assistant, form: './src/extensions/settings/assistant.vue' } },
  build: { bundleUi: true },
});
```

Everything a pack is made of is reached from this file, and what it doesn't reach is no part of the pack. Version and
license are its `package.json`'s.

| Key | |
|---|---|
| `id` | Lower case with dashes. What the pack owns goes by it (`<id>/<feature>`), so it stays as it is |
| `hostVersion` | The versions of the app it runs in, a semver range |
| `features` | In the order of their icons |
| `settings` | What a person sets for the pack as a whole, in groups, each a page of Settings |
| `scripts`, `flows`, `documents`, `content`, `help` | [What it ships](#what-a-pack-ships) |
| `migrations`, `onInit`, `onShutdown` | [Its data over time](#data-over-time) |
| `textEditor`, `dsl`, `appExtensions` | Parts for the app's text editor, types for a script editor, the welcome screen and the tour |
| `build` | `workers`: code for a thread or process of its own. `bundleUi`: its own copy of the UI kit. `opaqueDeps`: packages bundled unread |
| `checks` | `{ allow: […] }`: [source rules](#what-a-build-refuses) it leaves out |

- **A module of a pack defines things and does nothing else when it is imported.** Reading `pack.ts` runs it, in a build
  and in the app. A process, a watcher or a timer starts in a system's `setup`, never at the top of a file.
- A path in a definition starts at the file that writes it. An import and a path name the file that is there, extension
  and all.
- The id, and the names of features and workers, are written out. The pack's doors are made from the text of `pack.ts`,
  before anything of it runs.

## A feature

A feature is the folder `src/features/<id>/`, and its `feature.ts` exports it under that id: letters and digits, the
first one small.

```ts
// tests/packs/bundled-ui-pack/src/features/scribbles/feature.ts
import { defineFeature, entity, text, type ChangesOf, type CommandScope, type IdOf, type ServicesOf } from '@apackdev/sdk/define';
import { create, destroy, get, query, transact, update } from '#generated/ears.ts';
// …
export const Scribble = entity({ title: text(), body: text({ default: '' }) }, { search: ['title', 'body'] });

export const scribbles = defineFeature({
  description: 'Short notes, written in an editor the pack ships itself.',
  entities: { Scribble },
  settings,
  surface: {
    label: 'Scribbles',
    icon: 'NotebookPen',
    page: './page.vue',
    opens: ['Scribble'],
// …
  },
  views: {
    all: () => {
      const { order } = settingsOf('scribbles').get();
      const scribbles = query.of('Scribble');
      const inOrder = order === 'title' ? scribbles.orderBy('title', 'asc', { locale: 'en' }) : scribbles.orderBy('updatedAt', 'desc');
      return inOrder.all(['title']);
    },
    byId: ({ id }: { id: IdOf<'Scribble'> }) => get(id),
  },
  commands: {
    add: () => create('Scribble', { title: 'Untitled' }),
    save: (
      { id, changes }: { id: IdOf<'Scribble'>; changes: ChangesOf<typeof Scribble> },
      { refuse }: CommandScope<'not-found' | 'untitled'>,
    ) => {
      const scribble = get(id);
      if (!scribble) throw refuse('not-found', 'This scribble was deleted');
      if (changes.title?.trim() === '') throw refuse('untitled', 'A scribble needs a title');
// …
    },
    remove: ({ id }: { id: IdOf<'Scribble'> }) => {
      destroy(id);
    },
  },
```

Only `description` has to be there. As a feature grows, its parts move into files beside it:

| File | Holds |
|---|---|
| `entities.ts` | What it stores, each entity exported under its name as a value and as a type (`RowOf`); its `relations` |
| `settings.ts` | What a person sets. Always a file of its own |
| `flow-events.ts` | What happens here that a flow can start on |
| `page.vue` | Its page, and `fe/` for the components in it |
| `be/contract.ts`, `be/system.ts` | [What goes on over time](#what-goes-on-over-time) |
| `fe/contract.ts`, `fe/state.ts` | A surface that a machine drives |

**The first three and the contracts import nothing that leads back to `feature.ts`**: the types of the doors are read
from them, and would otherwise go in a circle. A contract holds types and nothing else.

### The doors

What code imports from `#generated/…` is typed by the pack's own definitions. An editor lists the names, and a wrong one
doesn't compile.

| `#generated/` | Runs in | |
|---|---|---|
| `ears.ts` | the backend | The data: `query`, `get`, `create`, `update`, `link`, `destroy`, `transact` |
| `settings.ts` | the backend | `settingsOf`, `packSettingsOf`, and `ownSecrets`, which no other pack can read |
| `events.ts` | both | `ask`, `tell`, `emitFlowEvent`; from the backend `broadcast` and `sendToWindow`, from a window `sendToSurface` |
| `state.ts` | the backend | `state`, which defines a machine |
| `fe.ts` | a window | `useFeature`, `useState`, `openSurface`, `useSettings`, `usePackSettings`, `useAppSettings`, and the `state` for a machine there |
| `ref.ts` | both | `packId`, `ref('scribbles')` |
| `workers.ts` | the backend | `workerPath('name')` |

The build writes them from the folders and files there are. After adding one of those files by hand, a `settings.ts` for
one, run `npx apack pack build --codegen`; `npm run dev`, `npm run validate` and `apack pack add` do it for you. Never
edit or commit them.

**When the compiler says that a feature "is referenced directly or indirectly in its own type annotation"**, one of two
things is so:

- A file was added, and the doors weren't written again.
- Something the feature lists uses a door of that same feature, and its own type isn't written down, so each is worked
  out from the other. Write it down: with `export const stamp: StepDefinition = defineStep(…)` a step may `ask` the
  feature it belongs to. A machine is a `SystemOf<…>`, and what `attention` answers is `AttentionItem[]`.

A page runs in a window, and `feature.ts` in the backend. So a page takes types from the feature, and shares code with
it only through a module that needs neither Node nor the database.

## What it stores

| Field | |
|---|---|
| `text`, `number`, `bool`, `choice` | A value. Their options say what it starts as and what a form draws: `default`, `label`, `help`, `min`, `max`, `pattern`, `control` |
| `id('Scribble')` | The id of such an entity |
| `list(of)`, `record(of)`, `object({…})` | Several. `json<T>()` is a value that nothing checks, for what these can't say |
| `optional(…)`, `nullable(…)` | It may be absent; it is always there, and may be `null`. A text that may be empty is neither, but `text({ default: '' })`, which the kit's fields take as it is |

Every row also has `id`, `entityType`, `createdAt` and `updatedAt`. What `entity` takes after the fields:

| Option | For |
|---|---|
| `indexed` | Fields that `where` looks up. A list of fields in it is one index over all of them: the first ones by a value, the last one also by a range or as the order |
| `search`, `substrings`, `embed` | Finding by words, by any part of a text, and by meaning |
| `shortCode: 'DOC'` | Numbers each row, `DOC-12`, for people to call it by |

A row that belongs to one other keeps that one's id in a field (`id('Thread')`), indexed with what its rows are sorted by. A
link between rows that anything may share is a `relation`, which is followed from either end. `acyclic` refuses a circle, and
`weighted` gives each link a place among the others:

```ts
// packages/default-setup/src/features/pages/entities.ts
export const relations = {
// …
  has_page: relation({ acyclic: true, weighted: true }),
};
```

An entity's name is `PascalCase`, a field's `lowerCamelCase`, a relation's `snake_case`. **All packs that are on share
one set of names** for entities, relations, services, flow events, artifacts and message blocks. A pack with a name that is taken isn't loaded, and Settings → Installed packs says whose it is. Among the shipped pack's
are `Thread`, `Document` and `Script`.

```ts
// tests/packs/bundled-ui-pack/tests/data.spec.ts
  const milk = create('Scribble', { title: 'Milk', body: 'Two litres' });
  const bread = create('Scribble', { title: 'Bread' });
  expect(get(bread)).toMatchObject({ title: 'Bread', body: '' });

  update(milk, { title: 'Oat milk' });
  expect(query.ids(milk).first()).toMatchObject({ title: 'Oat milk', body: 'Two litres' });

  expect(query.of('Scribble').where('title', 'Bread').ids()).toEqual([bread]);
  expect(query.of('Scribble').orderBy('title', 'desc').limit(1).all(['title'])).toMatchObject([{ id: milk, title: 'Oat milk' }]);
  expect(query.of('Scribble').search('litres').ids()).toEqual([milk]);

  destroy(bread);
  expect(query.of('Scribble').count()).toBe(1);
```

A query starts from an entity (`query.of('Scribble')`), from several (`query.ofTypes`) or from ids (`query.ids`), without the
rows in the trash unless it says `{ includeTrashed: true }`. Each step narrows or orders what the one before it left, and the
last one answers:

| | |
|---|---|
| `where(field, value)`, `where(field, { gte: 1, lt: 5 })` | Rows whose field is that. Beside the ranges there are `ne`, `in`, `startsWith`, `contains`, `regex`, `isNull` and `isPresent` |
| `hasLink`, `hasNoLink` | Rows that have such a link, or none |
| `out`, `in`, `descendants`, `ancestors` | The rows that a relation leads to, over one link or over any number |
| `search(text)`, `near`, `like`, `hybrid` | By words, by meaning, or by both, the best first |
| `filter(row => …)` | What no other step can say. It reads whole rows, so it comes after the steps that leave few |
| `orderBy`, `offset`, `limit` | Without `orderBy` rows come as they were created, those of `ids` as they were given, and links in the order they were made. Text goes by its code points, which has `Zebra` before `apple`: give `{ locale: 'en' }` for a list that a person reads |
| `all()`, `first()`, `ids()`, `count()`, `exists()` | The answer. `all(['title'])` and `first(['title'])` read those fields alone, and `first` is `null` where there is none |
| `groupBy`, `groupCounts`, `hits`, `outEdges`, `inEdges` | Ids or counts by the value of a field; what a search found and where in the text; the links themselves |
| `explain()` | How the database looks it up, and how many rows it reads for it |

- **Reads and writes are synchronous. Never `await` one.**
- A new row is given whole: every field without a default that may not be absent. `update` changes the fields it is
  given, and `null` clears one that may be absent.
- **A row is held to the kind of each field and to nothing more**: a text, a number, one of a `choice`'s names, the id
  of such an entity, a list of those. `min`, `max` and `pattern` are for a setting, and the first two also for what a
  script or a flow's step is started with. What is inside an `object` or a `record` only the types say. So what else has
  to be true of a row, the command that writes it checks.
- Rows that belong together are written in one unit, `transact(() => …)`: when it throws, nothing in it is kept. A
  command is one already, and so is each step of a machine. Elsewhere in the backend a write outside of one is refused.
  In a spec a write may stand alone, and each write of `services.data`, which scripts have, is a unit of its own.
- One query answers many rows. A loop that reads one row at a time crosses into the database each time.
- [What the types promise](../packages/sdk/TYPED-EARS.md) says when a name or an id is checked. `QueryBuilder` and
  `TypedEars` (`@apackdev/sdk/ears`) have every query and write, with what each takes.

## Views, commands and news

**Data is a view, a result is an ask's answer, news is a broadcast.** Which one something is decides how it travels:

| | Who gets it | Written as |
|---|---|---|
| What a page shows | Every window that shows it, now and after each change | `views` |
| What came of something that was asked | Whoever asked, and nobody else | what a command returns |
| Something that happened, which nobody asked for | Every window, or one | `broadcast`, `sendToWindow` |

**A view** is a function of one object that answers plain data, and `null` rather than nothing.

- It is read again after each commit that changes what it read, so nobody tells a page that something changed. A setting
  it reads counts as well.
- It reads the database and nothing else. Of the time, a file or a variable of a module it hears no change. What would
  change its answer comes from the window, as an argument.
- It reads what the window shows and no more: a list its titles, an open thing the whole row.

**A command** is a function of one object, and what it returns is the answer.

- It is one unit: one that throws has written nothing. An `async` one opens a unit for each write (`transact`), since
  nothing can be held open while it waits.
- `throw refuse('untitled', 'A scribble needs a title')` says no, in words for the person: one sentence has no period.
  `CommandScope<'not-found' | 'untitled'>` names the kinds there are. **A refusal somebody can act on has a kind of its
  own, and a page branches on the kind, never on the wording.**
- Anything else that is thrown is a bug: it is reported, and whoever asked hears `failed`.
- One that takes long says how far it is (`progress`) and stops when nobody waits any more (`signal`), both from its
  second argument.
- When one feature uses another's, write down what its commands and views return. Types that are worked out from each
  other go in a circle.

**News** says what happened, not which rows it touched. It is an event for a surface's machine, so a page has none: what
a page has to show is a view.

From the backend, `ask('scribbles', 'save', { id, changes })` asks any feature of the pack as a page does, and `tell`
hands an event to a feature's machine, which answers nothing. What a pack wants of the app itself is in [its
services](#what-the-app-does-for-it).

## Its page

```vue
<!-- tests/packs/bundled-ui-pack/src/features/scribbles/page.vue -->
import type { IdOf } from '@apackdev/sdk/define';
import { useDraft, usePageCommands, usePlace } from '@apackdev/sdk/fe';
<!-- … -->
import Button from '@apackdev/ui/design/Button';
<!-- … -->
import { useFeature } from '#generated/fe.ts';

const place = usePlace<{ Scribble: { id: IdOf<'Scribble'> } }>();
const { view, run } = useFeature('scribbles');

const all = view.all();
const open = view.byId(() => place.at('Scribble'));
place.breadcrumbs(() => [{ label: open.data?.title }]);

async function add() {
  const added = await run.add();
  if (added.ok) place.go('Scribble', { id: added.value });
}
usePageCommands({ new: add });

const form = useDraft(() => open.data);
const save = () => form.save((changes) => run.save({ id: open.data!.id, changes }));
<!-- … -->
    <section v-if="place.at('Scribble') && open.data !== null" class="flex min-w-0 flex-1 flex-col">
      <LoadState :of="open" what="the scribble" />
      <form v-if="form.fields" class="flex min-h-0 flex-1 flex-col gap-3 p-3" @submit.prevent="save">
        <TextField v-model="form.fields.title" label="Title" :error="form.failure?.message" />
        <TiptapEditor v-model="form.fields.body" label="Text" mode="editor" class="min-h-0 flex-1" />
        <div class="flex items-center gap-2">
          <Button type="submit" variant="solid" tone="accent" :disabled="!form.dirty" :loading="form.saving">Save</Button>
```

- **`view.byId(…).data` stays current.** Call it in setup. Arguments that change are given as a function, and while that
  answers nothing, nothing is asked.
- **A view has nothing to show at first, and it can fail.** `LoadState` says either in the place of what isn't there.
  When a view can't be read again, what was there stays, and `LoadState` is a line over it with "Try again".
- **`run.add()` never throws for a no.** It answers an `Outcome`: `ok` with a `value`, or a `failure` with its `kind`
  and a `message` to show. By the time it says `ok`, the views in this window show what it wrote.
- **What a person types is a draft** (`useDraft`). A field nobody touched follows what is stored; one that was typed in
  keeps what was typed until a save says `ok` or `reset()` gives it up, also when the person opens something else
  meanwhile, or quits: nobody is asked to save first, so what is in a `ref` alone is lost without a word. A draft lies
  on disk as plain text, so a password or a key is never one.
- **Where the page is, is its place** (`usePlace`), so going back, the breadcrumbs and a link from elsewhere work, and
  it opens where it was. A place holds the id of what is open and never the thing, which may be gone by then.
- What is kept from an answer is kept under what was asked, so an answer that comes late is never shown for something
  else.
- One component asks and sends. Those that only draw take props and emit.

It is drawn with [the UI kit](../packages/ui/CLAUDE.md) and the theme's colors (`text-fg`, `border-line`). Make no
button and no color by hand: it would miss the theme, the keyboard and the screen reader. In this repository lint
refuses both. The names of the colors are in [`tokens.css`](../packages/ui/src/tokens.css), and those of the text sizes,
layers, durations and the shadow in [the kit's Tailwind preset](../packages/ui/src/tailwind-preset.ts). They stand in the
place of Tailwind's own, which make no CSS: no `bg-neutral-800`, no `text-2xl`, no `z-50`.

**Its words are for the person who uses the app**, and the kit's guide says how they are written. A description says
what they get, a command is a verb with its object ("Show or hide the list"), and an event that a flow can start on is
what happened ("A page was created"). `LoadState` is given the thing with its article, so that "Couldn't load the
scribbles" reads right. A question asks in its title, and says below what is lost or kept. *Delete* is for what goes
away or into the trash, *Remove* for what only leaves a list, *Restore* for what comes back from a trash or a backup,
and *Reset* for what goes to its default.

**Frontend components don't render untrusted text as markup**: a script in a window reaches everything the window can.
Markdown goes through the editor's viewer (`TiptapEditor`, `mode="viewer"`), which draws no HTML that is in the text,
and nothing goes through `v-html`.

`@apackdev/sdk/fe` has more for a window, beside `usePlace`, `useDraft` and `usePageCommands`:

| | |
|---|---|
| `notify`, `confirm`, `ask` | Tells the person, asks for a yes, asks for a line of text. `notify` answers a function that takes the notice away, for when what it says is no longer so |
| `openEntity(id)`, `openLink(url)`, `openSettings(page)`, `openHelp(…)` | Goes to a thing in whatever surface opens it, to an address, a page of Settings, an article. The page of a feature's settings is `{ kind: 'feature', featureRef: ref('scribbles') }`. `openSurface` of `#generated/fe.ts` opens a surface by name |
| `useShell()` | The window: its surfaces, which one is open, how large its parts are |
| `useSurfaceDraft(ref('scribbles'), 'reply', '')` | What a person types or picks that is no form over something stored, such as an answer. It is kept as a draft is, until it is set back to what it began as |
| `useSurfaceMemory(ref('scribbles'), 'open', [])` | What may go with the window: what is folded out, what a list is searched for |
| `surfaceStorage(ref('scribbles'))` | What this window remembers for the surface. Never `localStorage`: its keys are one space for all packs |

## Settings

```ts
// tests/packs/bundled-ui-pack/src/features/scribbles/settings.ts
export const settings = {
  order: choice({ options: { changed: 'Last changed', title: 'Title' }, default: 'changed', label: 'Order of the list' }),
};
```

A setting is declared, with its words and what it starts as, and **the app draws the page and saves each change**. Write
no form, and give no default anywhere else.

- `settingsLayout` puts them in parts, one of which may be a component of yours for what fields can't draw;
  `settingsForm` replaces the whole page. The page is listed with the icon of the surface, or without one with
  `settingsIcon`.
- A shortcut is no setting. It belongs to an entry of [the palette](#the-palette-the-search-and-what-needs-the-person),
  written `cmd+shift+p`, and the person changes it on the page Shortcuts of Settings.
- The backend reads `settingsOf('scribbles').get()`, and a component has `useFeature('scribbles').settings`.
  `useSettings` is for one that changes them. Each follows what is stored until its component goes, so call it in setup
  and never inside a `computed`.
- A machine of the feature's, in the backend or in a window, hears of a change by `FEATURE_SETTINGS_UPDATED`, which
  brings all `settings` as they are then. **It comes to that feature's machines alone.** One that goes by the settings
  of another feature of the pack follows them from its `setup`: in the backend with
  `settingsOf('terminal').onChange(…)`, which returns what stops it, and in a window with `useSettings('terminal')` in
  an `effectScope` that it stops, as `packages/default-setup/src/features/code/fe/features/terminal/state.ts` does.
- What is secret is no setting: `ownSecrets` keeps a token of the pack's. The person's own API keys are
  `services.secrets`, by name and never by value.

## Testing it

```ts
// tests/packs/bundled-ui-pack/tests/scribbles.spec.ts
it('shows what is written as it is saved', async () => {
  const app = await startApp();
  const id = await scribble('Milk');
  const open = app.watchView('scribbles', 'byId', { id });
  expect(await open.next()).toMatchObject({ value: { title: 'Milk', body: '' } });
  await ask('scribbles', 'save', { id, changes: { body: 'Two litres' } });
  expect(await open.next()).toMatchObject({ value: { title: 'Milk', body: 'Two litres' } });
```

A spec asks the feature what its page would, and follows its views, in an app without windows over an empty database.
Nothing has to be built for it. `settingsOf('scribbles').set({ path: ['order'], value: 'title' })` is the person
changing a setting.

A page is drawn in the same process, once `vitest.config.ts` has `definePackTestConfig({ vue: true })` and the pack has
`jsdom` among its `devDependencies`:

```ts
// tests/packs/bundled-ui-pack/tests/page.spec.ts
// @vitest-environment jsdom
// …
import { pageSurface } from '@apackdev/sdk/fe';
import { byRole, mount, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import { startApp, startShell } from '@apackdev/tools/testing/harness';
// …
afterEach(unmountAll);
// …
  await startApp();
  const scribbles = pageSurface({ ref: ref('scribbles'), label: 'Scribbles', page, opens: ['Scribble'] });
  await startShell({ surfaces: { scribbles } });
  await mount(scribbles.canvas);

  byRole('button', 'New scribble').click();
  const title = await vi.waitFor(() => byRole('textbox', 'Title') as HTMLInputElement);
  title.value = 'Milk';
  title.dispatchEvent(new Event('input'));
  await settle();
  byRole('button', 'Save').click();
  await vi.waitFor(() => byRole('button', 'Milk'));
```

`settle()` gives the page a moment to draw: a button that is still disabled does nothing when it is pressed.
`vi.waitFor` waits up to two minutes, so that a busy machine fails no test, and what never comes is reported as late as
that.

A suite in `tests/e2e/` runs in the real app, with `npm run test:app`. [The testing
guide](../packages/tools/src/testing/CLAUDE.md) has all of it.

## What goes on over time

A command does a thing and is done. What runs on is a machine of
[`@apackdev/state`](https://github.com/apackdev/apack-state/blob/legacy/docs/design.md): a process to hold, a queue, a
connection. In the backend it is the feature's `system`. Its contract says what others may send it and ask it:

```ts
// packages/default-setup/src/features/flows/be/contract.ts
export type Contract = {
  incoming:
    /** Something happened: starts the flows that are on and wait for it, or only `flow` */
    | (FlowEventSent & { flow?: string })
// …
  asks: {
// …
    /** Ends a run where it is. Answers whether it was still going on */
    stop: { args: { run: string }; answer: boolean };
// …
  };
};
```

```ts
// packages/default-setup/src/features/flows/be/system.ts
export const flowsSystem: SystemOf<Contract, FlowsShape> = state<
  FlowsShape,
  | IncomingOnlyEventsOf<Contract>
  | Extract<
      HostLifecycleEvents,
      { type: 'CLIENT_CONNECTED' | 'PACK_CHANGED' | 'DATA_REPLACING' | 'DATA_REPLACED' | 'FEATURE_SETTINGS_UPDATED' }
    >,
  NormalizeAsks<ContractAsks<Contract>>
>()({
  data: { isAppStarted: false, notices: [] },
  initial: 'running',
  states: {
    running: {
      setup: ({ raise }) => {
// …
        started.setFlows(findFlows());
        const watching = boundEars().watch(findFlows, (flows) => started.setFlows(flows), { label: 'flows · what runs' });
        return () => {
          engine = undefined;
          watching.stop();
          return started.close();
        };
      },
      // Its runs end here, before the data goes that they are at
      on: { DATA_REPLACING: () => ({ at: 'waiting' }) },
    },
    waiting: {
      on: {
        // What the person hasn't looked at yet may be of a run that is gone
        DATA_REPLACED: (_event, { data }) => ({
          at: 'running',
// …
        }),
      },
    },
  },
  on: {
    // A run is in the history from its start, and the history takes nothing while this step's unit is open
    FLOW_EVENT: ({ name, payload, flow }) => {
      afterCommit(() => engine?.emit({ name, payload }, flow));
    },
// …
    FEATURE_SETTINGS_UPDATED: () => {
      engine?.setPaused(settingsOf('flows').get().isPaused);
    },
  },
// …
  answers: {
    stop: ({ run }) => engine?.stop(run) ?? false,
// …
  },
});
```

- `state<…>` is told what the machine holds (`FlowsShape`), what it hears, which is its contract's `incoming` and those
  of the app's own events that it handles, and what it answers.
- **What `setup` starts, the function it returns ends.** When something still has to be written then, that function
  returns a promise, and an app that closes waits for it. `onShutdown` may do the same.
- **A machine that keeps something running has a state for it**, as `running` here, which `DATA_REPLACING` ends. The app
  waits for its cleanup, and only then puts other data in place. What the state started can't write from then on: its code
  may run on, and each write throws (`WriteAfterEndError`). A command that still runs is stopped as well, and needs
  nothing for it.
- **A handler that only does something is a block**, as these are. What a handler answers is where the machine goes, and
  the answer of a call says nothing of that, so `apack pack validate` warns of one written `=> tell(…)`.
- **An ask is answered under `answers`**, which returns the answer or throws a refusal, like a command. To whoever asks
  they are the same: `run.stop({ run })`.
- `boundEars().watch(…)` (`@apackdev/sdk/ears`) is how a machine in the backend follows rows. A view is for windows.
- With `calls`, `loads` and the `ask` of its scope it asks the other machines there. A feature's command it calls with
  `ask` of `#generated/events.ts`, as its `work`.
- What only one feature's machine starts is its own: others send the feature an event or ask it, never what runs inside
  it.
- A feature may be a machine alone, with no surface: `terminal`, `sourceControl` and `pullRequests` hold terminals,
  repositories and GitHub for the surface of `code`.

A machine may also hear what the app tells all of them. Most need none of it:

| Event | |
|---|---|
| `DATA_REPLACING` | All of the data is about to go, for a reset or a restored backup. End what writes, and begin nothing. Write nothing here: when a tool did the reset, the data is gone already, and a write is refused |
| `DATA_REPLACED` | That is over: every row is another, or, where it failed, as it was. `by` says what did it. Begin again, and let go of what you hold of rows that are gone |
| `PACK_CHANGED` | A pack came, went or was loaded again |
| `FEATURE_SETTINGS_UPDATED` | The settings of the machine's own feature changed |
| `CLIENT_CONNECTED` | A window came |
| `SEND_STATE` | Say what you hold to a surface that has it from you, and not from a view. It follows every event here but a changed setting |
| `DATA_CHANGED_ELSEWHERE` | Another process wrote to the database |

**A surface that a machine drives** has `state` and `canvas` in place of `page`, and may have a `panel` beside it, a
part in the chat column, and a `chrome` with its breadcrumbs and menus. Take one when the window itself keeps something
going: tabs, a stream, an editor's buffers. Everything else is a page. Its components read it with
`useState('<feature>')`, it follows views with `follows`, and what other features may send it is the `inbox` of its
contract. Its machine is written with the `state` of `#generated/fe.ts`, and names commands and views alike. The shell
may start it again, and then draws its components anew: what a person typed is in a draft, or is lost. A machine that
holds such text itself keeps it with `surfaceDrafts(ref('<feature>'))`. A state that was left hears no answer, so one that
may be left before a text is saved asks for that as `work` of its own, with the `ask` of `#generated/events.ts`: that goes
on, and lets go of the draft when it says `ok`.

## What it offers elsewhere

What a feature offers to the rest of the app is data in `feature.ts`. No feature imports another's frontend.

```ts
// tests/packs/bundled-ui-pack/src/features/scribbles/feature.ts
    palette: [{ id: 'new', title: 'New scribble', event: { type: 'PAGE.RUN', name: 'new' } }],
// …
  search: ({ text, limit }) => {
    const found = text ? query.of('Scribble').search(text) : query.of('Scribble').orderBy('updatedAt', 'desc');
    const scribbles = found.limit(limit).all(['title']);
    return scribbles.map(({ id, title }) => ({ id, title, open: { type: 'OPEN_ENTITY', id } }));
  },
  flowEvents,
  services: {
    scribbles: { write: (title: string, body: string) => transact(() => create('Scribble', { title, body })) },
  },
});

declare module '@apackdev/sdk/define' {
  interface ScriptServices extends ServicesOf<typeof scribbles> {}
}
```

```ts
// tests/packs/bundled-ui-pack/src/features/scribbles/flow-events.ts
/** What a flow can start on here, each with what it is handed as `$.event` */
export const flowEvents = {
  'scribble.saved': object({ scribble: id('Scribble'), title: text() }, { label: 'A scribble was saved' }),
};
```

| | |
|---|---|
| `surface.opens` | The entities it opens, from a link anywhere. A page finds the id at `place.at('Scribble')`; a machine hears `OPEN_ENTITY` |
| `surface.palette`, `search`, `attention` | What it does by name, what a search finds in it, and what of it needs the person: [three lists](#the-palette-the-search-and-what-needs-the-person) that the window draws |
| `underWay` | What goes on in it that ends when the app does, a line for each: `The terminal “site”: npm run dev`. The person is shown them before the app restarts as a newer version. It is handed what `attention` is, and read again as that is |
| `references` | What the text editor's `@` offers |
| `flowEvents` | What flows can start on. `emitFlowEvent('scribble.saved', { … })` says that it happened, and goes out once the write is committed |
| `services` | What scripts call, the person's own as well, as `services.scribbles.write(…)`: one object with what they use, no factory and no type of a library in it. Each opens its own unit. The `declare module` is what types it there. Code of the pack imports the module instead |
| `designation` | The part it plays for the app, which looks for the role and not for a name |

### The palette, the search and what needs the person

All three are plain data. What choosing one does is an event, which the feature's surface is sent once it is open: an
entry's `event`, and `open` of what was found or of what needs the person. Where that is shown by another feature, a
`surface` beside `open` names it.

**`surface.palette`** is what the surface does by name. ⌘K lists it, and the page Shortcuts of Settings, where the
person changes its keys: `shortcut` is what they are at first. So a button shows those it has now,
`:shortcut="shortcuts.new"` with the `shortcuts` of `useFeature('scribbles')`. A component of the page does what an
entry asks for: `usePageCommands({ new: add })`.

| | |
|---|---|
| `when: 'tabs.active'` | It applies while that field of the surface's data holds something; of a page, `when: 'at.Prompt'`, while it is at that place. Until then it isn't listed, and its keys are left to others |
| `everywhere: true` | It is done wherever the person is, and opens nothing. Otherwise its keys work while its surface is open |
| `released`, `repeats` | For keys that are held: what letting go of them sends, and that it is done again and again |

**`search`** finds things for ⌘K, best first, and without a text what was used last. Every feature is asked at once and
shown as it answers, and `signal`, of its second argument, says that the person has typed on. A hit's `detail` tells two
of one name apart.

**`attention`** is what needs the person now, in the one list the window has of it. While they are in another app, each
item is a notification too.

```ts
// packages/default-setup/src/features/agents/be/attention.ts
/** What the agent is let do something by, once it is answered. A plan is let go ahead as an action is */
const LETS = new Set<AgentRequest['kind']>(['permission', 'plan', 'repository']);

export const agentAttention = (): AttentionItem[] =>
  agentViews.waiting().map(({ kind, threadId, topic, messageId, blockId, title, since }) => ({
    id: blockId,
    reason: LETS.has(kind) ? 'permission' : 'question',
    title: topic || 'Untitled thread',
    ...(title && { detail: title }),
    since,
    surface: 'threads',
    open: { type: 'OPEN_MESSAGE', threadId, messageId },
  }));
```

- It is read again as a view is, and as the feature's machine changes, whose state it is handed. An item goes when it
  isn't listed any more, and never because the person opened it.
- Its `reason` says why: something waits for them (`permission`, `question`, `auth`, `waiting`), or there is something
  they haven't seen yet (`done`, `error`, `notice`).
- **What needs them again is an item with another `id`**: they are told of each once.
- While the feature can't say, as when its machine starts, it answers `undefined`, and what it listed stays.

## What a pack ships

```ts
// tests/packs/bundled-ui-pack/src/scripts/write-scribble.ts
export const writeScribble = defineAction({
  id: 'write-scribble',
  label: 'Write a scribble',
  params: { title: text({ label: 'Title' }), body: text({ label: 'Text', default: '', multiline: true }) },
  output: { scribble: id('Scribble') },
  run: ({ params, services }) => ({ scribble: services.scribbles.write(params.title, params.body) }),
});
```

```ts
// tests/packs/external-pack/src/flows/stamp.ts
export const stampFlow = defineFlow({
  id: 'stamp',
  label: 'Stamp each memo',
  triggers: [
    {
      id: 'added',
      on: { event: 'memo.added' },
      steps: [
        { id: 'stamp', type: 'e2e-fixture/stamp', params: { note: 'stamped by the shipped flow' } },
        { id: 'add', type: 'action', action: 'e2e-fixture/add-memo', params: { text: '$.event.text' } },
      ],
    },
  ],
});
```

- **An action** (`defineAction`) or **a prompt** (`definePrompt`) is a script: its `params` are the form it is started
  with, and what it returns is what a flow's later steps read. **`run` uses nothing but what it is handed**, since a
  script runs from its text, and a person may change it: what they see is what you wrote, comments too, without its
  types. A build refuses one that uses a name from outside.
- **A flow** is off until the person turns it on. What starts it is an `event`, by the name its feature gave it, or a
  `schedule`, as `'0 8 * * 1-5'` is weekdays at eight. A step runs an action, asks a `model`, takes a `branch`, runs
  another flow, or is a kind that a pack adds. A value may be a path, to what the event carried or to what an earlier
  step answered: `'Hello {{ $.event.title }}'`, `$.steps.add.memoId`. [How flows run](references/flow-runtime.md) has
  every path, and what ends a run.
- A build refuses a flow that names an action, a prompt, a step or a flow of its own pack that isn't there. For another
  pack's, the flow's page in the app says so. Nothing tells of an event that nobody sends: the flow just never starts.
- **Pages** are a folder of Markdown files (`documents`). One that the person changes or deletes is theirs from then on.
- **Rows of its own entities** (`content`) are made from files as the pack is built: a JSON file, a folder of Markdown
  files, or anything that a function of the pack reads. `identity` names the fields that say which row an item is. A row
  that the person changed is theirs too, the whole of it, whatever the pack ships later. The name of a source stays:
  under a new one its rows are written again, beside those there are. [The fixture
  pack](../tests/packs/external-pack/pack.ts) ships memos in two ways.
- **Help** is a folder of Markdown articles, found under Settings → Help. It says what the interface can't.
- Everyone else calls what a pack ships `<pack>/<id>`.

A pack may add kinds of its own, each listed in the feature that owns it. `apack pack add` writes the files:

| | |
|---|---|
| a step (`defineStep`) | Something a flow can do with the pack's own code, which a script can't import. Flows name it `<pack>/<step>` |
| an artifact (`defineArtifacts`) | What a chat shows beside it: an icon and the component that shows one. It works out what was decided from the artifact it is given, and holds only what is being typed. What the person does there it tells the feature; no feature has code for one kind of artifact |
| a message block (`defineBlocks`) | A part of a message; `kind: 'input'` for one that asks the person something, and says so with `submit` or `cancel`. A message is as wide as what is in it, so a block with a field or a table sets its width (`w-[480px] max-w-full`) |

A step, which the feature lists as `steps: { stamp }`:

```ts
// tests/packs/external-pack/src/features/memos/steps/stamp.ts
export const stamp = defineStep({
  label: 'Stamp a memo',
  icon: 'Stamp',
  params: { note: text({ default: 'stamped', label: 'Note' }) },
  output: { id: text() },
  run: ({ params }) => ({ id: memoStamp.write(params.note).id }),
});
```

Nothing opens a unit for it: what it calls to write has a `transact` of its own, as `memoStamp.write` does, or it asks a
command of the feature.

What it adds to the app's text editor is listed in `pack.ts` (`textEditor`), one file for each extension.

## Data over time

- **A migration changes what is stored when a new version needs it**: `npx apack pack add migration 0.2.0` writes it. It
  changes only what still needs it, since it can run again. [When each runs](../packages/host/src/migrations/CLAUDE.md),
  and what happens when one fails.
- **A row keeps the fields it was written with.** One that was added or renamed since is missing from it, whatever its
  type says, and nothing reports that; a `default` is given to a new row only. A migration is what gives the older ones
  theirs. While nobody else has the pack, begin with new data instead: `npm run dev -- --fresh`.
- **Rows made of other rows are a projection**, never kept in step by whoever writes the others. It runs in the unit of
  the write, whoever made that, and again for rows it has seen; some may be gone:

```ts
// packages/default-setup/src/features/pages/projections.ts
export const projections = {
  links: {
    from: ['Document'],
    apply(ids: readonly string[]) {
      for (const { id, content, links } of query.ids(ids as readonly PageId[], { includeTrashed: true }).all(['content', 'links'])) {
        const linked = linksIn(content).filter((other) => other !== id);
        if (linked.join() !== links.join()) update(id, { links: linked }, { touch: false });
      }
    },
  },
};
```

- `onInit` runs each time the pack starts, before its migrations, as one unit. `onShutdown` runs when it stops. A reset and
  a restored backup do both, one before and one after.

## What the app does for it

| | |
|---|---|
| `services.inference` | Models: text, objects, images, speech, embeddings, with the person's own keys. A pack has no model code of its own |
| `services.terminal` | Terminals that outlive the backend |
| `services.secrets`, `services.settings`, `services.onboarding` | The person's keys by name, settings, whether they are past the welcome |
| `services.runHistory` | What flows did. `historyView(…)` makes a view of it |
| `createLogger('scribbles')` | The log (`@apackdev/sdk/events`). No `console` in the backend: nobody would find it. `reportError` is for one that a person should hear of |
| `packDataDir(packId, name)` | A folder for files of the pack's own (`@apackdev/sdk/utils`) |
| `workerPath('name')` | The built file of a `build.workers` entry, to start as a thread or a process |

`services` is from `@apackdev/sdk/services`. For files, processes and the network a pack uses Node: it runs with the
person's own rights.

## What a build refuses

`npx apack pack validate` says this without a build. A refusal names the place and what to write instead.

| Refused | Because |
|---|---|
| `@apackdev/host`, `@elmdb/ears`, `elmdb`, an export named `_x` | They are the app's own. The SDK has what a pack may use, its data in `@apackdev/sdk/ears` |
| Another feature's frontend | What a feature offers is in its `feature.ts` and its contract |
| `untypedTell` and the other sends that check no name | `#generated/events.ts` has the checked ones |
| `console`, `localStorage` | `createLogger`, `surfaceStorage` |
| `@/…`, or an import that names no file | A pack names its own modules by path, or by a `#…` of its `package.json` |
| A setting that resolves the packages' source (`resolve.conditions`) | A pack is built and tested against what its author would have |

Some may be left out with `checks: { allow: ['backend-console'] }`; the refusal says so where that is so.

## Running and releasing it

[The tools' guide](../packages/tools/CLAUDE.md) says how a build goes and what `dev` does. `npm run dev -- --fresh`
starts with data of its own and prints the name to come back to it by; with `--rm` as well, the data is gone afterwards.
`npx apack pack build --release` and `npx apack pack export --out release` write an archive, its checksum and
`<archive>.integrity.json`. With all three attached to a GitHub release named for the version (`v1.2.3`), the pack is
installed by `apack pack install <owner>/<repo>`, or from Settings → Installed packs, and hears of its next version.
