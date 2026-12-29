# @apackdev/ui

The Vue components, editors and composables every screen is drawn with, the app's own and every pack's. A pack imports a
module by its path (`@apackdev/ui/design/Button`) and runs on the app's copy of it, unless its `pack.ts` sets
`build.bundleUi`. Paths below start at `packages/ui`.

## What is here

| Where | What |
|---|---|
| `src/tokens.css`, `src/tailwind-preset.ts`, `src/theme.ts` | The colors of the dark and the light theme; the names of those colors, and of the text sizes, layers and durations, as Tailwind classes; the theme in effect, for what draws without classes |
| `src/design/` | The controls. To press: `Button`, `IconButton`, `CopyButton`, `RowButton`, `Disclosure`. To fill in: `TextField`, `TextArea`, `NumberField`, `Select`, `Segmented`, `Switch`, `Checkbox`, `Slider`, `TagField`, `ShortcutField`, `DirectoryField`, `RenameField`, `SearchBox`, `FindBar`, `ColorPicker`, `EmojiPicker`. Over the page: `Dialog`, `Popover`, `Menu`, `ContextMenu`, `Picker`, `Tooltip`, `ImageLightbox`. Many things at once: `Tree`, `TabStrip`, `ReorderList` with its `ReorderHandle`, `NamesToRemove`, `ScrollToBottomFob`. A page: `Section`, `ActionRow`, `EmptyState`, `Banner` for what there is to know of it, `LoadState` for what is loaded (in its place until it is there or where it can't be, and a line over it once it can't be loaded again), and `PanelResizer` between two parts. To look at: `Badge`, `Kbd`, `Highlight`, `Spinner`, and `dotOf(color)` where a color stands in an icon's place. Code: `CodeEditor`, `DiffEditor` |
| `src/monaco/` | What the two code editors run on. Monaco itself loads when the first editor opens |
| `src/components/` | Larger pieces: a form drawn from a JSON schema (`SchemaForm`), bringing in and writing out what is kept (`TransferPanel`, and `TransferEnd` alone for how it ended), the rich text editor (`tiptap/`), a value shown whole (`DataRenderer`) |
| `src/composables/` | Keys for what a mouse does: opening a menu, moving an item; files dragged in from outside; saving after a pause; more of a list as it is scrolled, and the way to its end; the time, as it goes on; what a screen reader is told; where the focus goes back to |
| `src/tabs.ts` | The open tabs a `TabStrip` draws, as plain data for a machine to hold: their order and groups, which one comes up when another closes, what can be opened again, and how they are stored |
| `src/format.ts` | Dates, durations, sizes and counts in words. A shortcut's are `@apackdev/sdk/utils/pure`'s |

**To see them**, `gallery.html` of the window shows each in its variants, in both themes
(`packages/renderer/src/views/gallery/`): on the server of `npm run dev`, whose address
`npm run dev:eval -- 'return location.origin'` answers, or in the built app, for a script run by `npm run dev:drive`:
`await appPage.goto(new URL('gallery.html?theme=light', appPage.url()).href)`.

A menu is a `ContextMenu` or a `Menu`, and a row that opens what is under it a `Disclosure`. A screen tells or asks the
person with `notify`, `confirm` and `ask` of `@apackdev/sdk/fe`, which the window draws.

## Adding a component

1. Write `src/design/<Name>.vue` with typed props and emits, and `src/design/<Name>.ts` beside it, which makes it
   public:

   ```ts
   export { default } from './Name.vue';
   export * from './Name.vue';
   ```

   Others import that module, since TypeScript can't resolve an export that is a `.vue` file. A component without one is
   this package's own, as is everything in a folder named `internal`.
2. `npm run exports:update -w @apackdev/ui` writes the `exports` of `package.json` from `src/`.
   `npm run exports:check -w @apackdev/ui`, which `npm run typecheck` runs too, fails when they differ, and when
   somebody imports a component that has no such module.
3. Test what a person can tell in `tests/design/`: the keys, the focus, what a screen reader is told, what is emitted.
   Not its classes.
4. Show it in the gallery, in each of its variants, and look at it in both themes.
   `packages/renderer/tests/views/gallery.spec.ts` fails for one that is missing there.

The app compiles `src/`. Packs and their tests use `dist/`, which `npm run packages:ensure` brings up to date.

## Rules

- **Tokens, never a color.** `bg-raised`, `text-fg-muted`, `border-line`, `z-popover`, `duration-fast`: each follows the
  theme. The names stand in the place of Tailwind's own, so `bg-neutral-800`, `text-2xl` and `z-50` make no CSS. Lint
  refuses them, and a color that is written out (`scripts/lint/kit.ts`, at the root of the repository).
  `tests/tokens.spec.ts` holds every text color to its contrast on what it is written on.
- **One component for one job.** Look for it here first, and give the one there is what it lacks before writing a
  second. What is drawn by hand on a screen misses the keys, the focus and the names these have, so lint refuses a
  `<button>`, `<input>`, `<select>` or `<textarea>` outside `src/design/`.
- **No compatibility copies.** A new name or a changed prop changes every user in the same commit: no alias, and no old
  component beside the new one.
- **What closes gives the focus back as it was**, with `useFocusBack`. Chromium outlines nearly whatever a script gives the
  focus to, and a button that the mouse pressed has no outline. `tests/e2e/ui/kit.spec.ts`, at the root of the repository,
  opens and closes all that the gallery has.
- **Every control has a name.** `label` is required where the control has no text of its own, and `hideLabel` is for one
  that is not to be seen.
- **Words.** Use the word people know, and the one the app already has for the thing; name the thing instead of writing
  "it". A button is a verb with its object, a label is a noun without a period, and help is one sentence with a period
  that says what the setting does. When something fails, say "Couldn't …", why, and what to do next. Numbers, sizes,
  times and durations go through `format`, apostrophes are straight, and names stand in curly quotes.
- **A name that ends with `…` asks before it acts**: a question, a form or the system's file dialog comes first, and
  what has no `…` acts at once. The pictures of every screen go by it too (`drive/look.ts`, at the root of the
  repository), which press what has one.
- **Importing a module does nothing**, since any screen may be the first to load it: no listener and no registration at
  the top of a file (`tests/import-side-effects.spec.ts`).
- **It imports `@apackdev/sdk` and nothing else of the app's**, and the SDK never imports it. What there is one of in a
  window, and a pack needs with or without this package, is in `@apackdev/sdk/fe`: the shell, the settings, whether a
  menu is open.
- **Classes are written whole** in the source, since the app's Tailwind, not this package's build, reads them there, and
  never two that set the same property. What no class says is plain CSS in `<style scoped>`.
- `v-model` is the prop `modelValue` and the event `update:modelValue`. A relative import names the file with its
  extension.

`npm run typecheck:ui` checks the types, and `npm run spec -- packages/ui/src/<file>` runs the specs a file reaches.
