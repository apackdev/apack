// Getting a release ready for a Mac: downloaded, unpacked, checked, and beside the app it is to replace.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { stagingDirName } from '../replace-dir.ts';
import { assertSigned, runProgram, validateAppBundle, type RunProgram } from './mac-app.ts';
import { PRODUCT_NAMES, type PublishedAppChannel } from './products.ts';
import { downloadVerified, type AppRelease, type Download } from './releases.ts';

/**
 * Puts a release beside `appPath` and answers where, for `replaceDir` to put it in place, which takes two renames. Until
 * then the installed app is as it was, and when this rejects there is nothing left of the new one. The caller holds the
 * place (`holdAppPlace`)
 */
export async function stageRelease({
  release,
  channel,
  appPath,
  requirement,
  download,
  run = runProgram,
  onProgress,
  signal,
}: {
  release: AppRelease;
  channel: PublishedAppChannel;
  appPath: string;
  /** What its signature has to show (`requirementOf`, `firstRequirement`) */
  requirement: string;
  download?: Download;
  run?: RunProgram;
  /** Hears how much of the download is there, from 0 to 1 */
  onProgress?: (part: number) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const beside = () => path.join(path.dirname(appPath), stagingDirName(path.basename(appPath), 'installing'));
  const downloaded = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-install-'));
  // On the disk that it stays on, so that it is written once: it is large
  const unpacked = beside();
  try {
    const zip = path.join(downloaded, release.file.name);
    await downloadVerified({ file: release.file, checksum: release.checksum, to: zip, download, onProgress, signal });
    await run('ditto', ['-x', '-k', zip, unpacked], signal);
    const incoming = path.join(unpacked, `${PRODUCT_NAMES[channel]}.app`);
    validateAppBundle(incoming, channel, release.version);
    await assertSigned(incoming, requirement, run, signal);
    // Out of that folder: the app it replaces is set aside next to it, and what is left of the folder is deleted
    const staged = beside();
    fs.renameSync(incoming, staged);
    return staged;
  } finally {
    await Promise.all([downloaded, unpacked].map((folder) => fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 5 })));
  }
}
