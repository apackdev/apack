// Every spec is run. One that no configuration of vitest finds reads as coverage and never runs, so vitest is asked which
// files it finds: under the root's configurations, which `npm run spec` runs from, and under the pack's own.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { SUITES } from '../../../scripts/lib/steps.ts';
import { repoFiles } from './_support/repo-files.ts';

/** The spec files vitest finds under a configuration, from the repository's root */
async function foundUnder(config: string): Promise<string[]> {
  using temporary = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'spec-placement-'));
  const listing = path.join(temporary.path, 'files.json');
  await execFileWhileWorking(
    process.execPath,
    [path.join(REPO_ROOT, 'node_modules/vitest/vitest.mjs'), 'list', '--filesOnly', `--json=${listing}`, '--config', path.basename(config)],
    { cwd: path.join(REPO_ROOT, path.dirname(config)) },
  );
  return (JSON.parse(fs.readFileSync(listing, 'utf8')) as { file: string }[]).map(({ file }) => path.relative(REPO_ROOT, file));
}

it('leaves no spec that vitest does not find', async () => {
  const ofPacks = SUITES.filter(({ ofPack }) => ofPack).map(({ cwd, config }) => path.join(cwd, config));
  const found = await Promise.all(['vitest.config.ts', 'vitest.integration.config.ts', ...ofPacks].map(foundUnder));
  const specs = repoFiles('packages').filter((file) => file.endsWith('.spec.ts') && !file.includes('/templates/'));

  expect(specs.length).toBeGreaterThan(300);
  expect(specs.filter((spec) => !found.flat().includes(spec))).toEqual([]);
});
