// Where a spec's app runs: a directory of the spec file's own, named to the process as Electron main names the user's to
// the API. The start reads it when it is called, so a spec imports what it needs as any other does
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, vi } from 'vitest';

/** Where the app's own pack is, built (`npm run build:default-setup`) */
export const PACKAGES_DIR = path.resolve(import.meta.dirname, '..', '..', '..');

/**
 * Makes the directory apps started in this file run in, gone once the file ends. They have the host's own features;
 * with `shipping`, the pack the app ships too, installed and loaded as in the real app.
 */
export function useDataDir(name: string, { shipping = false } = {}): string {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), `api-${name}-`));
  vi.stubEnv('APACK_ENV', 'test');
  vi.stubEnv('APACK_USER_DATA_DIR', dataDir);
  vi.stubEnv('SHIPPED_PACKS_DIR', shipping ? PACKAGES_DIR : undefined);
  afterAll(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });
  return dataDir;
}
