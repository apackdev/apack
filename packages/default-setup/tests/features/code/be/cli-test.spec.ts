// Testing a CLI provider is the code feature's: `resolve-cli` is its own, and so are the stored paths
// (`features['default-setup/code'].cliPaths`). The app's Settings view asks it of whichever feature plays the role `code`.
//
// What this covers is what is answered and what is stored. Whether a CLI is installed on this machine is not, so the known
// provider is pointed at a program every test run has, the Node running it, which answers `--version`.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { startApp } from '@apackdev/testing/harness';
import { getDesignated } from '@apackdev/sdk/designations';
import { featureSettings } from '#generated/settings.ts';

const cliPaths = () => featureSettings.forFeature('code').get().cliPaths ?? {};

describe('TEST_CLI_PROVIDER', () => {
  it('refuses a provider that no CLI answers to, and stores nothing', async () => {
    const app = await startApp({ systems: ['code'] });

    expect(await app.ask(getDesignated('code'), { type: 'TEST_CLI_PROVIDER', provider: 'not-a-cli' })).toEqual({
      ok: false,
      failure: { kind: 'not-usable', message: 'Unknown CLI provider: not-a-cli' },
    });
    expect(cliPaths()).not.toHaveProperty('not-a-cli');
  });

  it('tests a known provider at its stored path, answers with where it is and keeps that', async () => {
    const app = await startApp({ systems: ['code'] });
    featureSettings.forFeature('code').set({ path: ['cliPaths', 'codex'], value: process.execPath });

    expect(await app.ask('code', { type: 'TEST_CLI_PROVIDER', provider: 'codex' })).toEqual({
      ok: true,
      value: { resolvedPath: process.execPath },
    });
    expect(cliPaths().codex).toBe(process.execPath);
  });

  it('refuses a CLI that is there and cannot be run, saying why', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-cli-test-'));
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    const broken = path.join(dir, 'codex');
    fs.writeFileSync(broken, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    const app = await startApp({ systems: ['code'] });
    featureSettings.forFeature('code').set({ path: ['cliPaths', 'codex'], value: broken });

    expect(await app.ask('code', { type: 'TEST_CLI_PROVIDER', provider: 'codex' })).toEqual({
      ok: false,
      failure: { kind: 'not-usable', message: expect.stringContaining(broken) },
    });
  });
});
