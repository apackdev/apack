// Settings → Providers has the code feature try the git it works with: it answers where that is, and keeps it. The path here
// is of the Node that runs this, which every machine has and which answers `--version`.
import { describe, expect, it } from 'vitest';
import { startApp } from '@apackdev/testing/harness';
import { getDesignated } from '@apackdev/sdk/designations';
import { settingsOf } from '#generated/settings.ts';

const cliPaths = () => settingsOf('code').get().cliPaths;

describe('TEST_CLI_PROVIDER', () => {
  it('refuses a provider that no CLI answers to, and stores nothing', async () => {
    const app = await startApp({ systems: ['code'] });

    expect(await app.ask(getDesignated('code'), 'TEST_CLI_PROVIDER', { provider: 'not-a-cli' })).toEqual({
      ok: false,
      failure: { kind: 'not-usable', message: 'Unknown CLI provider: not-a-cli' },
    });
    expect(cliPaths()).not.toHaveProperty('not-a-cli');
  });

  it('runs Git at its stored path, answers with where it is and keeps that', async () => {
    const app = await startApp({ systems: ['code'] });
    settingsOf('code').set({ path: ['cliPaths', 'git'], value: process.execPath });

    expect(await app.ask('code', 'TEST_CLI_PROVIDER', { provider: 'git' })).toEqual({
      ok: true,
      value: { resolvedPath: process.execPath },
    });
    expect(cliPaths().git).toBe(process.execPath);
  });

  it('refuses where nothing is at the path that is set, and keeps that', async () => {
    const app = await startApp({ systems: ['code'] });
    settingsOf('code').set({ path: ['cliPaths', 'git'], value: '/no/such/git' });

    expect(await app.ask('code', 'TEST_CLI_PROVIDER', { provider: 'git' })).toEqual({
      ok: false,
      failure: { kind: 'not-usable', message: expect.stringContaining('/no/such/git') },
    });
    expect(cliPaths().git).toBe('/no/such/git');
  });
});
