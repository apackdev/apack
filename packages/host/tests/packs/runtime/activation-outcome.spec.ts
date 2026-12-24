import './test-host.ts';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { activationProblem } from '../../../src/packs/runtime/activation-outcome.ts';
import { _appDirOf } from '@apackdev/sdk/utils';

let tmpDir: string;
const saved = { env: process.env.APACK_ENV, dir: process.env.APACK_USER_DATA_DIR };

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'activation-outcome-'));
  fs.mkdirSync(_appDirOf(tmpDir), { recursive: true });
  process.env.APACK_ENV = 'test';
  process.env.APACK_USER_DATA_DIR = tmpDir;
});

afterEach(() => {
  for (const [key, value] of [
    ['APACK_ENV', saved.env],
    ['APACK_USER_DATA_DIR', saved.dir],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function writeRegistry(entry: Record<string, unknown>) {
  fs.writeFileSync(
    path.join(_appDirOf(tmpDir), 'installed-packs.json'),
    JSON.stringify({
      packs: [{ name: 'p', version: '1.0.0', dir: '', enabled: true, installedAt: '', ...entry }],
    }),
  );
}

/** A registry that recorded `problems` as the packs' load problems */
const registry = (problems: Record<string, string> = {}) => ({ loadProblem: (packId: string) => problems[packId] });

describe('activationProblem', () => {
  it('reports a pack whose runtime failed to load, which records no apply error', () => {
    writeRegistry({ id: 'broken' });
    expect(activationProblem(registry(), 'broken', false)).toMatch(/isn't running/);
  });

  it('says why a pack failed to load when the registry recorded it', () => {
    writeRegistry({ id: 'broken' });
    expect(activationProblem(registry({ broken: 'its snapshot is format 2' }), 'broken', false)).toContain('its snapshot is format 2');
  });

  it('reports the apply error of a pack that activated', () => {
    writeRegistry({ id: 'bad-content', lastError: 'flows: invalid' });
    expect(activationProblem(registry(), 'bad-content', true)).toContain('flows: invalid');
  });

  it('is undefined for a pack that activated and written', () => {
    writeRegistry({ id: 'fine' });
    expect(activationProblem(registry(), 'fine', true)).toBeUndefined();
  });
});
