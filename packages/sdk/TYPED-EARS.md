# Typed data: what the types promise

A pack reaches its data through `#generated/ears.ts`, so these types are what its author has in front of them all day.
They were specified, and specs hold them. **Don't change them to make a single call site compile.** Paths start at
`packages/sdk`.

They come from two places. The engine's own (`QueryBuilder`, `WriteBuilder`, `TypedEars`, `EARS.EntityId`) are
`@elmdb/ears`', changed in elmdb and brought here by `npm run deps:pin -- elmdb <commit>`. A pack's come from its
definitions: its rows from `src/define/{entity,fields}.ts`, and the names it may use and the door itself from
`src/generated/index.ts`.

## The promise

**No `any`**, written or inferred. What nobody declared reads as `unknown`, and has to be narrowed.

**Where a name goes, an editor lists the names, and a misspelled one is an error that says what it could have been.**

| Where | What is listed |
|---|---|
| an entity: `query('…')`, `create('…')`, `newId('…')`, `.ofType('…')`, `.out(relation, '…')` | the pack's. A name typed `string` passes, and is checked as it runs |
| a field to read: `where`, `pick`, `pickOne`, `orderBy`, `has`, `groupBy`, `getAttr`, the fields of a search | the row's, the engine's own among them; of a union, those that each member has |
| a field to write: `set`, `append`, `update`, `create` | the declared ones. `create` also takes what a row may bring along: `id`, `createdAt`, `updatedAt`, its `shortCode` |
| a field to clear: `delete`, `update(id, { field: null })` | those that may be absent |
| a relation, a role, a rank | the pack's, and nothing else passes |
| the options of a `link` | `weight` only where the relation carries one |

**A value is what its field says**, and `create` needs every field that has no default and may not be absent. The
database holds every writer to the same definition as it runs, checked or not; only a field that nobody declared it
keeps.

**An id knows its entity.** A query, `create` and `newId` answer an `IdOf<'Note'>`, and following a relation answers
those of the entity it was asked for. An `IdOf` without a type passes wherever one is taken, but what is written with it
is not checked. Where the id of one entity is wanted, that of another never passes.

**A name and an id go to different functions**: `query('Note')` and `create('Note', …)`; `query.ids(id)`,
`update(id, …)` and `write(id)`.

**What is known only as it runs has a twin that says so**: `untypedQuery`, `untypedCreate`, `untypedUpsert` and
`untypedWrite` of `@apackdev/sdk/ears`.

## Before you change one

1. Agree on the new behavior first: it is a design change. A call that doesn't fit is what changes: an entity's name in
   place of a `string`, `E extends EntityName` in a helper for several, an id with its type, or the untyped twin.
2. Put the behavior in the spec that holds it, and break each rule you touched once, to see that spec fail:
   - what an editor lists, place by place: `packages/tools/tests/pack-build/pack/completions.spec.ts`. A type can take
     and refuse the right things and list nothing, which no type check sees.
   - what compiles and what doesn't: `tests/generated/doors.spec.ts`, `tests/define/types.spec.ts`, and in the shipped
     pack `tests/{typed-query-builder,branded-entity-id,entity-shape-registry,sdk-type-safety}.spec.ts`. The type check
     is what fails there (`npm run typecheck:sdk`, `npm run typecheck:pack`), not the run.

## Two repairs that don't work

**A field parameter made of conditional or mapped types**, so that each member of a union brings its own fields. It
compiled and passed every type test, but no editor listed a field any more, and a misspelled one was "not assignable to
type 'never'". A field is read off the row by index (`keyof ShapeOf<…>`). A query whose fields depend on the member is
an untyped one.

**Telling a name from an id by its type.** An id is any text with a dash, which is what lets one be written out
(`'TNode-Root'`), and a misspelled name may have a dash too. Looking at the text before the dash lost the types of the
rows; a mark required on every id refused those written out. Both failed on calls that were right, which is why names
and ids go to different functions.
