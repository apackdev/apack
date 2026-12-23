// Every spec is run. One that no configuration of vitest finds reads as coverage and never runs, so vitest is asked which
// files it finds: under the root's two configurations, and under its own that of each suite they leave out, which are the
// pack's and any half that is neither of those two.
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
  const leftOut = SUITES.filter(({ ofPack, half }) => ofPack || (half !== 'unit' && half !== 'integration'));
  const configs = ['vitest.config.ts', 'vitest.integration.config.ts', ...leftOut.map(({ cwd, config }) => path.join(cwd, config))];
  const found = await Promise.all(configs.map(foundUnder));
  const specs = repoFiles('packages').filter((file) => file.endsWith('.spec.ts') && !file.includes('/templates/'));

  expect(specs.length).toBeGreaterThan(300);
  expect(specs.filter((spec) => !found.flat().includes(spec))).toEqual([]);
});
