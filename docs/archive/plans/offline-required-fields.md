# Required fields when a data dir is opened outside the app

Status: **done**, 2026-12-23: see [the outcome](#outcome-2026-12-23). Deferred by request on 2026-10-23, as notes to
come back to.

## Outcome (2026-12-23)

A pack's manifest carries the fields of its entities, which of them have to be there, what a new row starts with and the
prefix of its short code. The build writes it from the definition, and `readInstalledSchema` reads it
(`packages/apack-host/src/database/schema.ts`). So `apack db exec`, `db repl` and `db script` with the app closed start
a row as the app does, number it, and refuse one without a field that has no default, by the field's name
(`packages/apack-host/tests/database/open-app-database.spec.ts`).

The question below is answered too: a pack that was built before is refused whole, by its name, and has to be built
again. And `--schema-from` takes a manifest, a pack's folder or a folder of packs, never a snapshot.

## The gap

Inside the app, the engine refuses a row without its required fields for every pack's shapes: codegen reads them
off each shape into the pack's registration (`PackEARS.rowRules`), with the prefix a shape numbers its short code with. A data dir opened by `apack db`
(`openAppDatabase`, `packages/apack-host/src/database/`) builds its schema from the installed packs' manifests, and
a manifest names a shape as `path#Export` without carrying it, so the tool checks only the SDK's own
(`SDK_ROW_RULES`). `apack db exec` and `db script` can therefore write a `Note` the app would refuse, and create a
`Thread` without the short code the app would number it with.

## The idea

Put each pack's row rules in its built snapshot (`snapshot.types`, beside `relKinds` and `roles`), which
codegen already computes, and have `readInstalledSchema` read them from there. A `--schema-from` snapshot would
then carry them too.

## Questions before building

- Whether a pack built before the field existed reads as "requires nothing" or refuses to open for writing.
