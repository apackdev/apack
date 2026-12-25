// What `apack pack init` says about an npm that can't install the test setup it writes
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { npmUpgradeStep } from '../../src/commands/init.ts';

const dirs: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function pack(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-unit-setup-'));
  dirs.push(root);
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  return root;
}

// A stand-in npm on PATH that reports `version`; a shell script, so not on Windows
function npmReporting(version: string): void {
  const bin = pack({ npm: `#!/bin/sh\necho ${version}\n` });
  fs.chmodSync(path.join(bin, 'npm'), 0o755);
  vi.stubEnv('PATH', `${bin}${path.delimiter}${process.env.PATH}`);
}

describe.skipIf(process.platform === 'win32')('npmUpgradeStep', () => {
  it("names the upgrade for an npm that cannot install the setup's vitest", () => {
    npmReporting('10.9.9');
    expect(npmUpgradeStep()).toMatch(/^npm install -g npm@11\b.*npm 10\.9\.9/);
  });

  it('asks nothing of an npm that can', () => {
    npmReporting('11.0.0');
    expect(npmUpgradeStep()).toBeUndefined();
  });
});
