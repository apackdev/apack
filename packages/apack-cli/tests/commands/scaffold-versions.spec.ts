// What a new pack installs from elsewhere is in a version that this repo runs its own code on, where another would fail it
import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { IMPORTED_PACKAGES, PLAYWRIGHT_VERSION } from '../../src/commands/init.ts';

const manifestOf = (folder: string) =>
  JSON.parse(fs.readFileSync(path.join(REPO_ROOT, folder, 'package.json'), 'utf8')) as Record<string, Record<string, string>>;

it("pins the Playwright the repo's own tests install", () => {
  expect(manifestOf('.').devDependencies).toMatchObject({
    '@playwright/test': PLAYWRIGHT_VERSION,
    'playwright-core': PLAYWRIGHT_VERSION,
  });
});

it('takes the packages its files import in the ranges the SDK has', () => {
  const { dependencies, peerDependencies } = manifestOf('packages/apack-sdk');
  expect({ ...dependencies, ...peerDependencies }).toMatchObject(IMPORTED_PACKAGES);
});
