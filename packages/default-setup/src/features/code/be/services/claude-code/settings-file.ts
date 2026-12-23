/**
 * The CLI's user-scope settings (`settings.json` in its config folder). It is the user's file, holding their hooks and
 * permissions beside what this app changes in it: a reader is given all of it or refused, and a writer replaces it
 * whole, so neither a file that can't be understood nor a write cut short costs the user what it held.
 */

import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { configDir } from './sessions.ts';

/** What the file holds: the settings this app reads, by the types the CLI gives them, and whatever else the user keeps there */
export interface ClaudeSettings {
  model?: string;
  permissions?: { additionalDirectories?: string[]; [key: string]: unknown };
  [key: string]: unknown;
}

const settingsFile = () => path.join(configDir(), 'settings.json');

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT';

/** The settings; none when there is no file. Throws, naming the file, for one that can't be read as settings */
export async function readSettings(): Promise<ClaudeSettings> {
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
  return settings as ClaudeSettings;
}

/** Replaces the settings with these, through a link to where the file really is, keeping who may read it */
export async function writeSettings(settings: ClaudeSettings): Promise<void> {
  const text = JSON.stringify(settings, null, 2);
  const file = await fs.promises.realpath(settingsFile()).catch((error) => {
    if (isMissing(error)) return settingsFile();
    throw error;
  });
  const mode = await fs.promises.stat(file).then(
    (stats) => stats.mode & 0o777,
    () => 0o600,
  );
  const written = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.promises.writeFile(written, text, { mode, flush: true });
    // A new file is made with less than it asks for, by what the process's umask takes away
    await fs.promises.chmod(written, mode);
    await fs.promises.rename(written, file);
  } catch (error) {
    await fs.promises.rm(written, { force: true });
    if (isMissing(error)) {
      throw new Error(`Claude Code config directory not found (${configDir()}). Is Claude Code installed?`, { cause: error });
    }
    throw error;
  }
}
