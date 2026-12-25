/**
 * The pack's own working directory: what a build and the tooling keep for themselves rather than in `dist/`.
 *
 * Not part of `PACK_LAYOUT` (`packs/layout.ts`), which names what is published. `apack pack clean` removes this folder, no
 * fingerprint walks it (dot-prefixed entries being skipped), and `electron-builder.mjs` leaves it out of the installed app.
 */

/** The pack-relative working directory: the build's lock and staging, codegen's record, kept definitions, archives, driving output */
export const PACK_WORK_DIR = '.apack';

/**
 * Where `apack pack build` builds a pack before it renames the result over `dist/`. A bundle's source map is written
 * there, so its relative `sources` are relative to this directory, not to the `dist/` that ships.
 */
export const PACK_BUILD_STAGING_DIR = `${PACK_WORK_DIR}/build`;
