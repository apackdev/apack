# Completions in the script editors

An action, a prompt and what is typed in the Database console are each a script: the body of a function, in JavaScript,
whose names come from outside it. The editor knows those names from the pack that declares that kind of script.

```
packages/default-setup/src/defs/<kind>.ts       what a script of that kind may name, written by hand
        ↓  apack pack build
dist/types/snapshot.json, `dslDefinitions`      one text of declarations for each kind
        ↓  the catalog of packs
the editor's TypeScript worker                  data all the way: no module of the pack is loaded for it
```

- **A pack declares a kind in its `dsl`**: `entry` is the module, `targets: ['monaco']` makes it the editor's, and `globals`
  says which names a script has and what of the module each is. A name in `globals` that the scripts don't get at runtime
  completes and then fails, so the console's are held to what its runner gives
  ([`database-console-globals.spec.ts`](../../packages/default-setup/tests/defs/database-console-globals.spec.ts)).
- **What the text doesn't hold, the editor doesn't know, and nobody is told.** Monaco has no `node_modules`. The build puts in
  the pack's own modules and every `@apackdev/*` package ([`dsl-defs.ts`](../../packages/apack-cli/src/build/dsl-defs.ts)),
  and the packages the entry lists in `inline`; anything else stays an import that leads nowhere. A type of
  `services.inference` reaches into the AI SDK's packages, so the entry that offers it inlines those.
- **A disabled pack's kinds count too**, since what was saved is still to be read. A kind that two packs declare gets nothing.
- **An editor of your own** takes them with `useDslLibs(kind, params)` and hands them to the kit's `CodeEditor`
  ([`scripts.ts`](../../packages/apack-ui/src/monaco/scripts.ts)). It follows the catalog, so a pack built again while the
  editor is open is what it completes from next.

`npm run dev` builds them again after an edit, as `npm run build:default-setup` does.
