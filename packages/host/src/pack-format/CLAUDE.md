# `@apackdev/host/pack-format`

What a pack is once it is built, and what an app may believe of one before any of its code runs.

- `layout.ts`: where each file of a build is (`PACK_LAYOUT`), and what `integrity.json` holds.
- `manifest-schema.ts`, `read.ts`: `parseManifest` and `parseSnapshot` read `apack.json` and `snapshot.json`, and throw with
  everything that is wrong with one. Only the SDK's `describePack` writes a manifest, so what is refused here was damaged,
  changed by hand or built by another version. What a pack may not say of itself is the SDK's to know
  (`_manifestProblems`), and is asked there when a pack is described and here when one is read.
- `host-compatibility.ts`: whether an app runs a pack that names the versions it is for.

Two rules:

- **The schema is the SDK's `PackManifest`, part for part.** `packages/host/tests/pack-format/manifest.spec.ts` holds the two types to each other, so a
  part added to the one doesn't compile until it is in the other.
- **It runs where there is no Node.** `packages/host/tests/pack-format/workers-safe.spec.ts` bundles it for a platform without Node's modules and
  calls it there. It compiles no schema to a function either (`ajv`), which such a platform refuses.
