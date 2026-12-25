# @apackdev/pack-format

What a pack is once it is built, and how one is read. The app, the command line and whoever else reads a pack ask this
package, so that none of them says something else of the same pack.

- **It runs where there is no Node**, on Cloudflare Workers among others. So it takes no Node module and no Ajv
  (`tests/workers-safe.spec.ts`), and of this repository's packages the SDK alone. Whoever checks settings against their
  schema does that beside it, as the host does.
- A manifest is checked by one schema in code (`src/manifest-schema.ts`), which the type checker holds to the SDK's
  `PackManifest`, part for part. Only a build writes one, so what the schema refuses was damaged, changed by hand or built
  by another version. What a pack may not say of itself is the SDK's to know (`_manifestProblems`).
- `PACK_SNAPSHOT_FORMAT` and `PACK_LAYOUT_VERSION` are not yours to bump (the root guide, "Backward compatibility").

`npm run typecheck:pack-format` checks the types, and `npm run spec -- packages/pack-format/src/<file>` runs the specs a
file reaches.
