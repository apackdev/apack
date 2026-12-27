# @apackdev/pack-format

What a pack is once it is built and released, and how one is read. The app, the command line and whoever else reads a pack
ask this package, so that none of them says something else of the same pack. What one takes, the others take.

| Read | By | It is |
|---|---|---|
| A release | `parseRelease` (`src/release.ts`) | A GitHub release's three files: the archive, its checksum, and a copy of its `integrity.json` |
| An archive | `unpackArchive` (`src/archive.ts`) | A gzipped tar with everything in one folder, unpacked in memory |
| A build | `parseBuild` (`src/build.ts`) | What the archive holds, a pack's `dist` and an installed pack alike |
| The seal of one | `verifyBuild` (`src/integrity.ts`) | `integrity.json`, with a hash of every file |
| What it says of the pack | `parseManifest`, `parseSnapshot` (`src/read.ts`) | `apack.json` and `snapshot.json` |

- **It runs where there is no Node**, on Cloudflare Workers among others. So it takes no Node module and no Ajv
  (`tests/workers-safe.spec.ts`), and of this repository's packages the SDK alone. Whoever checks settings against their
  schema does that beside it, as the host does.
- **What is wrong with a pack is thrown as a sentence**, for whoever has the pack: an author in a terminal, a person in
  the app, a page. So it names the file, and what to do where something can be done.
- **Nothing of a pack is run here, and nothing is written.** The files come as bytes, read once by whoever has them
  (`BuildFiles`), so what was checked is what is believed.
- **An archive may be anybody's.** It is read by code of our own (`src/archive.ts`), which refuses what a pack can't hold
  and what two programs could read in two ways. node-tar writes ours, so each checks the other (`createPackArchive`
  reads back what it wrote). How much of a release is taken is its reader's to say (`ReleaseLimits`), with nothing to
  fall back on.
- **What reading a pack costs grows with how much it is, and no faster** (`tests/cost.spec.ts`), since a file of 100 KB may be
  written to cost gigabytes. Ask a set or an object whether it has a name, never a list, and take many values of one schema
  with `byName` and `listOf` (`src/collections.ts`), which stop at the first that is wrong.
- A zip, which the app takes from the disk, is the host's to unpack.
- A manifest is checked by one schema in code (`src/manifest-schema.ts`), which the type checker holds to the SDK's
  `PackManifest`, part for part. Only a build writes one, so what the schema refuses was damaged, changed by hand or built
  by another version. What a pack may not say of itself is the SDK's to know (`_manifestProblems`).
- `PACK_SNAPSHOT_FORMAT` and `PACK_LAYOUT_VERSION` are 1 until a release has users (the root guide, "Backward
  compatibility").

`npm run typecheck:pack-format` checks the types, and `npm run spec -- packages/pack-format/src/<file>` runs the specs a
file reaches.

## Outside this repository

The app and the tools take this package's source. [Whoever lists packs](../../docs/references/adr/packs-are-listed-by-their-releases.md)
installs it from a file, which `npm run pack-format:tarball -- <folder>` packs (`scripts/pack-format-tarball.ts`) and the workflow
`publish-pack-format.yml` attaches to a GitHub release `pack-format-<commit>`, by hand and for a commit on `master`.

- **The file stands alone.** The SDK's and EARS' part of it is written into its one module and its one file of types, so it asks for
  `zod` and `semver` and for nothing of ours. `packages/internal-repo-checks/tests/pack-format-tarball.integration.spec.ts` uses it
  in a project that has only those.
- **The types say what is in a file, and so name no type of what a pack is written with** (`framework/pack-manifest.ts` in the SDK):
  one that did would bring half of the SDK's into the package.
- **`example/` is a release of `tests/packs/external-pack`**, made by `apack pack build` and `apack pack export` each time the
  package is packed. What reads packs somewhere else has its tests read that, and makes none of its own. When a pack can have
  something new, give that pack one.
- `README.md` is for whoever installs the file.
