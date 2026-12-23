// The user's own configuration of Claude Code: `settings.json` in its folder. It is their file, and holds their hooks and
// permissions beside what is changed here, so a file that can't be understood is refused, naming it, and one is replaced
// whole or not at all.
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { valueAt, withValueAt } from '../../key-path.ts';
import type { AgentConfig } from '../../provider.ts';
import { configFolder } from './program.ts';

export const claudeConfig: AgentConfig = {
  folders: 'permissions.additionalDirectories',
  read: async (key) => valueAt(await readSettings(), key),
  write: async (key, value) => writeSettings(withValueAt(await readSettings(), key, value)),
};

const settingsFile = () => path.join(configFolder(), 'settings.json');

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';

async function readSettings(): Promise<Record<string, unknown>> {
  const file = settingsFile();
  let text: string;
  try {
    text = await fs.promises.readFile(file, 'utf8');
  } catch (error) {
    if (isMissing(error)) return {};
    throw new Error(`Claude Code's settings could not be read from ${file}: ${(error as Error).message}`, { cause: error });
  }
  let settings: unknown;
  try {
    settings = JSON.parse(text);
  } catch (error) {
    throw new Error(`${file} is not valid JSON, so nothing was changed in it: ${(error as Error).message}`, { cause: error });
  }
  if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new Error(`${file} does not hold a JSON object, so nothing was changed in it`);
  }
  return settings as Record<string, unknown>;
}

/** Replaces the settings, through a link to where the file really is, keeping who may read it */
async function writeSettings(settings: Record<string, unknown>): Promise<void> {
  const file = await fs.promises.realpath(settingsFile()).catch((error: unknown) => {
    if (isMissing(error)) return settingsFile();
    throw error;
  });
  const mode = await fs.promises.stat(file).then(
    (stats) => stats.mode & 0o777,
    () => 0o600,
  );
  const written = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.promises.writeFile(written, JSON.stringify(settings, null, 2), { mode, flush: true });
    // A new file is made with less than it asks for, by what the process's umask takes away
    await fs.promises.chmod(written, mode);
    await fs.promises.rename(written, file);
  } catch (error) {
    await fs.promises.rm(written, { force: true });
    if (isMissing(error)) throw new Error(`There is no folder ${configFolder()}. Is Claude Code installed?`, { cause: error });
    throw error;
  }
}
