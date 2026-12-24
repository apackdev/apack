# Content

Content sources `apack pack build` compiles to JSON, as `content` in `pack.ts` describes them, and the pages the pack ships. Actions and prompts run in a sandboxed scope at runtime: no module system, their function bodies are extracted (with inlined helpers). Flows compile to Flow/Node graphs.

## Actions

- Export `meta: ActionMeta` and `async function action(params, services)` (add `z` / `flowId` parameters when the action body reads them). Both the flow action step and `services.action` run it with `runActionCode` (`extensions/steps/action/sandbox.ts`), which passes `params`, `services`, `z`, and `flowId` (`flowId` only from a flow step) and gives `services.logger` the name `action:<label>`
- Import types: `import type { ActionMeta } from '@apackdev/sdk/build'` and `import type { Services } from '../../../replaced/services.ts'` (and `import type { z as Zod } from 'zod'` with `z: typeof Zod` when typing the injected `z` parameter)
- Bare package imports fail the build, except `@apackdev/sdk/actions`, an allowlisted sandbox-safe module whose source is inlined into the compiled body (`INLINABLE_PACKAGE_IMPORTS` in `packages/apack-pack-build/src/compile-utils.ts`). Type-only imports (`import type`) are erased before bundling and are always fine. References to Node-only globals in the bundle are reported as warnings, not errors
- Relative imports (`./_helpers/...`) are bundled in. A `.ts` file without `export const meta` is a helper, not an action, whatever its name; `.example.ts` files are skipped

## Prompts

- Export `meta: PromptMeta` and `function template(params, usePrompt)` (synchronous, returns string)
- Import types: `import type { PromptMeta } from '@apackdev/sdk/build'`
- Helper detection is the same as for actions (no `export const meta`)

## Flows

- Default export a `FlowDSL` object (`export default { ... } satisfies FlowDSL`), `import type { FlowDSL } from '@apackdev/sdk/build'`
- Import helpers from `src/extensions/steps/flow-helpers.ts`, one for each step the flows use
- Files prefixed with `_` (and `.example.ts` files) aren't compiled; the `_` rule applies only to flows

## Settings

Each feature declares its fields and their defaults in its `settings.ts`. The registry keeps values under `<packId>/<featureId>`; whether a feature's page is in the navigation at first is its surface's `defaultVisible`.

**Settings are declarations, not content.** Groups of the pack live in `src/settings.ts`,
feature preferences in `features/<id>/settings.ts`, and app preferences belong to the host. The host
composes declared defaults beneath explicit user overrides. Content import does not write settings;
reset removes the addressed owner's overrides so current defaults apply.

**`content` is for what imports rows into the database.** Settings and help articles aren't:
`pack.ts` lists those by themselves. Help lives in `src/extensions/help`.

Onboarding, versions and content hashes belong to the host's `AppState`, not preferences. Feature
navigation visibility is declared in its surface (`defaultVisible`); user visibility choices
also belong to `AppState`. A feature with only navigation visibility needs no settings definition.

## Pages

`pages/` holds the pages the pack ships (`documents` in `pack.ts`): one Markdown file for each, with front matter as an exported page has it, `title`, `icon`, `tags`, `type` and the rest (`features/pages/codec.ts`). A folder holds what is under the page beside it that has its name. The build carries the folder along as it is, and the Pages feature writes them (`features/pages/pack-pages.ts`) at every start and whenever a pack changes. A page keeps its place and its id as long as its file keeps its name.

It holds a hash of what it wrote for each page. A page that is still as it was written follows its file; one the user changed is theirs, and its menu puts it back; one the user deleted stays deleted until the pack's pages are brought back in Settings, on the pack's own page. A page whose file is gone goes too, unless the user changed it.

A page of type `command` is a slash command: its title is what is typed, its text what is sent. Without a text it only names a command, which a flow carries out by its `user.command`.

## Re-applying

Written entities keep their item's `contentHash` and `contentKey`, and the app records a hash per part of what each apply wrote in the pack's applied content. A later apply writes an item only when the hash changed and every part still holds what we wrote; it leaves an edited item alone and names the parts that differ, leaves an entity with no stored hash (the user's) alone, and adopts one we wrote but have no parts for. An update resets the fields the last apply set that the item no longer sets; fields no apply set stay. Entities are found by `contentKey`: `<packId>:<entry key>/<item identity>`, so a renamed entity is not written again. A flow's parts are its own fields, one per node and one for its wiring. Flow and node ids come from the flow's name, so a flow whose name another pack's flow has (or whose ids a user's flow has) is not written and the apply reports it. Content this pack stops shipping is removed, unless the user has edited it. `keep-existing` skips what exists, `wipe-and-replace` first removes every entity of the entry's types, the user's and other packs' included. `packages/apack-sdk/CLAUDE.md` ("Content engine") has the merge.

## Commands

What a message in the chat can begin with for this pack's flows to carry out is a list in code, `features/threads/fe/chat/commands.ts`. To add one:

1. Create the action (its `category` only groups it in the Actions UI)
2. Add an `on("user.command", ...)` branch in a flow (`command-listener-flow.ts`)
3. Add its name to the list, with what is typed after it

A command of the coding agents (`/model`, `/fork`) is code, not content: `features/agents/be/slash-commands.ts`, or `commands.ts` of an agent's
provider for one that agent alone has. The chat offers those of the thread's agent before these.
