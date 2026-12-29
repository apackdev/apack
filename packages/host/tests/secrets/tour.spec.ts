// The copy of the app that shows a person around has the app's name, and so the same entry of the credential store, where
// the key to their secrets is.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

const osKeyVault = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('The credential store was asked');
  }),
);
vi.mock('../../src/secrets/vault.ts', async (original) => ({
  ...(await original<typeof import('../../src/secrets/vault.ts')>()),
  osKeyVault,
}));

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tour-secrets-'));
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(folder, { recursive: true, force: true });
});

it('keeps what is stored in the copy by a key in the folder of the copy', async () => {
  vi.stubEnv('APACK_ENV', 'production');
  vi.stubEnv('APACK_USER_DATA_DIR', folder);
  vi.stubEnv('APACK_TOUR', '1');
  const { secretsStore } = await import('../../src/secrets/index.ts');

  secretsStore.setOwned('a-pack', 'token', 'a value of theirs');

  expect(secretsStore.getOwned('a-pack', 'token')).toBe('a value of theirs');
  expect(osKeyVault).not.toHaveBeenCalled();
});
