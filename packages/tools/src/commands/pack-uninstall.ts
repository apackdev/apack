import * as path from 'node:path';
import { withPackMutation } from '../app/pack-mutation.ts';
import { PACK_ID_PATTERN } from '@apackdev/sdk/define';
import { PACK_LAYOUT, readInstalledPacks, readManifestFile, uninstallPack } from '@apackdev/host/packs';
import { parseStorageProfile, targetDataContext, profileLabel } from '../utils.ts';

/** What an installed pack calls itself, unless its files are broken, which is a reason to uninstall it */
function nameOf(dir: string): string | undefined {
  try {
    return readManifestFile(path.join(dir, PACK_LAYOUT.manifest)).name;
  } catch {
    return undefined;
  }
}

export async function uninstall(args: string[]) {
  const { env, profile, args: filtered } = parseStorageProfile(args);
  const packId = filtered[0];

  if (!packId || filtered.length !== 1 || !PACK_ID_PATTERN.test(packId)) {
    throw new Error('Usage: apack pack uninstall <pack-id> [--profile <name>]');
  }

  const context = targetDataContext(env, profile);
  const name = await withPackMutation(context, 'uninstall', async () => {
    const { packsDir, installedPacksFile } = context;
    readInstalledPacks(installedPacksFile, { strict: true });
    const name = nameOf(path.join(packsDir, packId));
    await uninstallPack(packId, packsDir, { installedPacksFile });
    return name ?? packId;
  });

  console.log(`Uninstalled "${name}"${profileLabel(env, profile)}`);
  console.log(`\nOpen apack to apply changes.`);
}
