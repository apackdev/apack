import path from 'node:path';
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { readPackIntegrity, stagedFileHashes, type PackIntegrity } from '@apackdev/host/packs';
import { assertPackBuildCurrent } from '@apackdev/host/build/pack-receipt';

/** What `dist` holds, once it is known to be a whole build of the pack's sources as they are, and the one that ships if asked */
export function assertPrebuiltPackCurrent(root: string, release: boolean): PackIntegrity {
  const { options } = assertPackBuildCurrent(root);
  if (release && !options.includes('--release')) {
    throw new Error(`The build of the pack at ${root} isn't the one that ships. Run "apack pack build --release"`);
  }
  return readPackIntegrity(path.join(root, 'dist'));
}

/** Compare an archive at installation acceptance, using staging's existing published-file projection. */
export function packArchiveAcceptance(root: string, release: boolean) {
  // An explicitly selected published archive can also be tested without a local source build.
  if (!fs.existsSync(path.join(root, 'dist'))) {
    if (release) throw new Error('Testing PACK_ARCHIVE with --release requires a local --release build for comparison.');
    return undefined;
  }
  const files = stagedFileHashes(assertPrebuiltPackCurrent(root, release));
  return (candidate: { integrity: PackIntegrity }): undefined => {
    assertPrebuiltPackCurrent(root, release);
    if (!isDeepStrictEqual(candidate.integrity.files, files)) {
      throw new Error('PACK_ARCHIVE does not match the selected build. Archive it again or unset PACK_ARCHIVE.');
    }
    return undefined;
  };
}
