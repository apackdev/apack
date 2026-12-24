// The user's API keys as a window changes and sees them, over the app's own store. A value goes in and never comes out:
// not in what is followed, not in an answer or a refusal, not in what systems are told
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SecretsSnapshot } from '@apackdev/sdk/services';
import { state } from '@apackdev/state';
import { startTestRuntime, testRootEvents } from '@apackdev/sdk/testing';
import { _getSecretsFilePath } from '@apackdev/sdk/utils';
import { testPack } from '@apackdev/host/testing';
import { HOST_ENTITY_TYPES } from '../../../src/app-state/index.ts';
import { createPackRegistry } from '../../../src/packs/registry.ts';
import { forwardSecretsChanges, secretsStore } from '../../../src/secrets/index.ts';
import { runHostFeatures } from '../host-features.ts';

// The test environment keeps the data key in a file vault; `vaultDown` swaps it for an OS credential store that fails,
// the way a system without one (or a locked keyring) does
const vaultDown = vi.hoisted(() => ({ value: false }));
vi.mock('../../../src/secrets/vault.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/secrets/vault.ts')>();
  const fail = () => {
    throw new actual.KeyVaultUnavailableError('Secret Service', new Error('no dbus'));
  };
  const down = { backend: 'Secret Service', protection: 'os-keystore' as const, get: fail, set: fail, delete: fail };
  return { ...actual, fileKeyVault: (file: string) => (vaultDown.value ? down : actual.fileKeyVault(file)) };
});

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-secrets-'));
process.env.APACK_ENV = 'test';
process.env.APACK_USER_DATA_DIR = dataDir;

const KEY = 'sk-proj-SPECKEY1234567890abcdefghij';
const registry = createPackRegistry();
startTestRuntime({ packs: registry, entityTypes: HOST_ENTITY_TYPES });
const host = runHostFeatures(registry);

let followed: ReturnType<typeof host.follow>;
const stored = () => followed.last() as SecretsSnapshot;

beforeEach(async () => {
  secretsStore.clearAll();
  followed = host.follow('secrets', 'stored');
  await Promise.resolve();
});
afterEach(() => followed.stop());
afterAll(() => {
  host[Symbol.dispose]();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

it('adds, selects, renames and deletes keys, showing each change to whoever follows and no value to anyone', async () => {
  const answers = [await host.ask('secrets', 'add', { provider: 'openai', label: 'Work', value: KEY })];
  answers.push(await host.ask('secrets', 'add', { provider: 'openai', label: 'Personal', value: 'sk-personal-1234567890abcdef' }));
  const [work, personal] = stored().secrets;
  answers.push(await host.ask('secrets', 'select', { id: personal.id }));
  answers.push(await host.ask('secrets', 'rename', { id: work.id, label: 'Old work' }));

  expect(answers).toEqual(Array(4).fill({ ok: true, value: undefined }));
  expect(stored().secrets.map((secret) => [secret.label, secret.selected])).toEqual([
    ['Old work', false],
    ['Personal', true],
  ]);
  expect(stored().status).toEqual({ protection: 'unprotected', backend: 'a file on this computer' });
  expect(secretsStore.keyFor('openai')).toBe('sk-personal-1234567890abcdef');

  expect(await host.ask('secrets', 'replaceValue', { id: work.id, value: `${KEY}-new` })).toMatchObject({ ok: true });
  expect(await host.ask('secrets', 'delete', { id: personal.id })).toMatchObject({ ok: true });
  expect(stored().secrets.map((secret) => secret.label)).toEqual(['Old work']);
  expect(JSON.stringify(followed.updates)).not.toContain('sk-');
});

it('refuses what names no provider or holds no value, and never repeats a value it was given', async () => {
  const add = (args: object) => host.ask('secrets', 'add', { provider: 'openai', label: 'Work', value: KEY, ...args });
  expect(await add({ provider: 'nope' })).toMatchObject({
    ok: false,
    failure: { kind: 'refused', message: expect.stringContaining('"nope"') },
  });
  expect(await add({ value: '' })).toMatchObject({ ok: false, failure: { kind: 'refused' } });
  expect(await add({ value: undefined })).toMatchObject({ ok: false, failure: { kind: 'refused' } });
  // A provider that is the key itself: pasted into the wrong field
  const pasted = await add({ provider: KEY });
  expect(pasted).toMatchObject({ ok: false, failure: { kind: 'refused', message: expect.stringContaining('[REDACTED]') } });
  expect(JSON.stringify(pasted)).not.toContain('SPECKEY');
  expect(await host.ask('secrets', 'rename', { id: 'gone', label: 'x' })).toMatchObject({ ok: false, failure: { kind: 'refused' } });
  expect(stored().secrets).toEqual([]);
});

it('says there is no credential store, so the user can allow keeping keys without one', async () => {
  // The first key stored: its data key is made now (clearing keeps the one already in use)
  fs.rmSync(_getSecretsFilePath(), { force: true });
  vaultDown.value = true;
  try {
    expect(await host.ask('secrets', 'add', { provider: 'openai', label: 'Work', value: KEY })).toMatchObject({
      ok: false,
      failure: { kind: 'refused', message: expect.stringContaining("Secret Service isn't available") },
    });
    expect(stored().status).toEqual({ protection: 'unavailable', backend: 'Secret Service' });
  } finally {
    vaultDown.value = false;
  }
  expect(await host.ask('secrets', 'allowUnprotected')).toMatchObject({ ok: true });
  expect(await host.ask('secrets', 'add', { provider: 'openai', label: 'Work', value: KEY })).toMatchObject({ ok: true });
  expect(secretsStore.keyFor('openai')).toBe(KEY);
});

it('tells every system that takes it that keys changed, whoever changed them, and never a value', async () => {
  const told: unknown[] = [];
  const stopHearing = testRootEvents.onSystemSend((message) => told.push(message));
  const stopForwarding = forwardSecretsChanges(registry);
  try {
    await host.ask('secrets', 'add', { provider: 'openai', label: 'Work', value: KEY });
    expect(told).toEqual([]);

    const keys = state<{}, { type: 'SECRETS_CHANGED' }>()({ on: { SECRETS_CHANGED: () => {} } });
    registry.registerPack(testPack({ id: 'test', features: { keys: { system: keys } } }));
    const [work] = stored().secrets;
    await host.ask('secrets', 'rename', { id: work.id, label: 'Old work' });
    secretsStore.delete(work.id);
    expect(told).toEqual(Array(2).fill({ to: 'test/keys', event: { type: 'SECRETS_CHANGED' } }));
  } finally {
    stopForwarding();
    stopHearing();
    if (registry.getPackRegistration('test')) registry.unregisterPack('test');
  }
});
