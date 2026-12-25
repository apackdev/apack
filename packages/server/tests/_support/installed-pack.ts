// A pack installed in a spec's data directory, as `apack pack install` leaves it
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installPackFromLocal } from '@apackdev/host/packs';
import { runnablePack, writeBuild, type RunnablePack } from '@apackdev/host/testing/builds';
import { resolveAppEnvironment } from '@apackdev/sdk/utils';

/** Installs the pack of a definition, which is JavaScript: its code runs in the app that loads it */
export async function installPack(pack: RunnablePack): Promise<void> {
  const { manifest, files } = runnablePack(pack);
  const source = fs.mkdtempSync(path.join(os.tmpdir(), `${manifest.id}-`));
  try {
    writeBuild(path.join(source, 'dist'), manifest, { files });
    await installPackFromLocal(source, resolveAppEnvironment().packsDir);
  } finally {
    fs.rmSync(source, { recursive: true, force: true });
  }
}
