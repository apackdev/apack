// Whether a checkout's packages are built from its source is asked of the checkout's own command, which a stand-in is
// here: what the real one answers is the runner's (`internal-repo-checks/tests/runner.integration.spec.ts`).
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkoutAround, CHECKOUT_MARKER, PACKAGES_PREBUILT_ENV, packagesBuiltOrRefuse } from '../../src/build/packages-built.ts';

let root: string;
beforeEach(() => {
  // A step of the chain is told that they are built
  vi.stubEnv(PACKAGES_PREBUILT_ENV, undefined);
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-packages-built-'));
  fs.mkdirSync(path.join(root, path.dirname(CHECKOUT_MARKER)), { recursive: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});
const answers = (script: string) => fs.writeFileSync(path.join(root, CHECKOUT_MARKER), script);

it('is refused in the words of the checkout, which was asked to build nothing', async () => {
  answers(`console.error('packages/sdk is behind, ' + process.argv.slice(2)); process.exitCode = 2;`);
  await expect(packagesBuiltOrRefuse(root)).rejects.toThrow('packages/sdk is behind, --check');
});

it('is no refusal when the checkout has nothing to say', async () => {
  answers('');
  await expect(packagesBuiltOrRefuse(root)).resolves.toBeUndefined();
});

it('is not asked by what was started once they were built, nor outside a checkout', async () => {
  answers('process.exitCode = 2;');
  await expect(packagesBuiltOrRefuse(path.dirname(root))).resolves.toBeUndefined();
  vi.stubEnv(PACKAGES_PREBUILT_ENV, '1');
  await expect(packagesBuiltOrRefuse(root)).resolves.toBeUndefined();
});

it('finds the checkout from anywhere in it', () => {
  answers('');
  expect(checkoutAround(path.join(root, 'packages/apack-host/src'))).toBe(root);
  expect(checkoutAround(path.dirname(root))).toBeUndefined();
});
