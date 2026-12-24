# Completions in the script editors

A script, and what is typed in the console of Developer's Data page, are each the body of a function, in JavaScript, whose
names come from outside it. The editor knows those names from the pack that declares that kind of script.

```
packages/default-setup/src/defs/<kind>.ts       what a script of that kind may name, written by hand
        ↓  apack pack build
`dslDefinitions` of the built pack's snapshot   one text of declarations for each kind
        ↓  the view `dslDefinitions` of `host/packs`, which a window follows once an editor of scripts opens
the editor's TypeScript worker                  data all the way: no module of the pack is loaded for it
```

- **A pack declares a kind under `dsl` in its `pack.ts`**: `entry` is the module, and `globals` says which names a script has
  and what of the module each is. A name in `globals` that the scripts don't get at runtime completes and then fails, so the
  console's are held to what its runner gives
  ([`database-console-globals.spec.ts`](../../packages/default-setup/tests/defs/database-console-globals.spec.ts)).
- **What the text doesn't hold, the editor doesn't know, and it says nothing.** Monaco has no `node_modules`. The build puts in
  the pack's own modules, every `@apackdev/*` package and the EARS engine
  ([`dsl-defs.ts`](../../packages/apack-cli/src/build/dsl-defs.ts)), and the packages the entry lists in `inline`; any other
  stays an import that leads nowhere. A type of `services.inference` reaches into the AI SDK's packages, so the entry that
  offers it inlines those. For the pack the app ships,
  [`dsl-defs.shipped.spec.ts`](../../packages/apack-cli/tests/build/dsl-defs.shipped.spec.ts) fails on a name without a type
  and on a package that was left out.
- **A disabled pack's kinds count too**, since what was saved is still to be read. A kind that two packs declare gets nothing.
- **An editor of your own** takes them with `useDslLibs(kind, params)` and hands them to the kit's `CodeEditor`
  ([`scripts.ts`](../../packages/apack-ui/src/monaco/scripts.ts)). It follows the packs, so what it completes from is new as
  soon as a pack is built again.

`npm run dev` builds them again after an edit, as `npm run build:default-setup` does.
