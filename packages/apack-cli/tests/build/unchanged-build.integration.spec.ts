// @slow: real builds of a pack and its dependency show what a build with nothing to do leaves alone, and what ends it.
//
// It keeps the `dist` it verified, so the risk is keeping one that is out of date. What moves the hash it compares is
// `phase-cache.spec.ts`; here is what takes a whole build to see, a dependency's build above all, which is no file of
// this pack's.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { readPackBuild } from '@apackdev/host/packs';
import { cpuBudget } from '@apackdev/testing/vitest';
import { build } from '../../src/commands/build.ts';
import { packageJson, preparePack, tsconfig } from '../_support/pack-builds';

const PACKAGES_BUILT = packagesBuiltOrRefuse('npm run packages:ensure');

let parent: string;
afterEach(() => {
  if (parent) fs.rmSync(parent, { recursive: true, force: true });
});

const pack = (id: string, extra: Record<string, unknown> = {}, files: Record<string, string> = {}) => ({
  'package.json': packageJson(id),
  'tsconfig.json': tsconfig,
  'apack.json': JSON.stringify({ id, name: id, version: '1.0.0', lifecycle: { onInit: 'src/lifecycle.ts#apply' }, ...extra }),
  'src/lifecycle.ts': 'export function apply() {}\n',
  ...files,
});

/** One build, and what it said */
async function run(root: string, args: string[] = []): Promise<string> {
  const said: string[] = [];
  const spies = (['log', 'warn'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation((...line) => {
      said.push(line.join(' '));
    }),
  );
  try {
    await build(args, root);
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
  return said.join('\n');
}

const UP_TO_DATE = 'is up to date';

describe.skipIf(!PACKAGES_BUILT)('a build none of whose inputs changed', () => {
  it(
    'keeps dist and repeats its warnings, until it is forced or a dependency was built again',
    { meta: cpuBudget(5 * 60_000 + 20_000) },
    async () => {
      parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-unchanged-')));
      const modules = path.join(REPO_ROOT, 'node_modules');
      const base = preparePack(parent, 'base-pack', pack('base-pack', { data: { entities: { Memo: {} } } }), modules);
      const root = preparePack(
        parent,
        'app-pack',
        pack(
          'app-pack',
          { dependencies: { 'base-pack': '*' } },
          {
            'etc/pack-types.api.md': 'A report from before the facade changed\n',
          },
        ),
        modules,
      );
      const dist = path.join(root, 'dist');
      const placed = () => fs.statSync(dist).ino;
      await run(base, ['--skip-fe']);

      const first = await run(root, ['--skip-fe']);
      expect(first).not.toContain(UP_TO_DATE);
      const warning = first.split('\n').find((line) => line.startsWith('Warning: '));
      expect(warning).toContain('pack-types.api.md');
      const kept = { directory: placed(), revision: readPackBuild(dist).revision };

      // Forcing a build isn't an input of it, and a touched file is the same file
      const forced = await run(root, ['--skip-fe', '--force']);
      expect(forced).not.toContain(UP_TO_DATE);
      expect(forced).not.toContain('unchanged, reused');
      expect(readPackBuild(dist).revision).toBe(kept.revision);
      fs.utimesSync(path.join(root, 'src/lifecycle.ts'), new Date(), new Date());
      const placedByForce = placed();
      const repeated = await run(root, ['--skip-fe']);
      expect(repeated).toContain(UP_TO_DATE);
      expect(repeated).toContain(warning);
      expect({ directory: placed(), revision: readPackBuild(dist).revision }).toEqual({ ...kept, directory: placedByForce });

      // The dependency's build is no file of this pack's, and is what this one generated and compiled against
      const manifest = path.join(base, 'apack.json');
      fs.writeFileSync(manifest, JSON.stringify({ ...JSON.parse(fs.readFileSync(manifest, 'utf8')), version: '1.1.0' }));
      await run(base, ['--skip-fe']);
      expect(await run(root, ['--skip-fe'])).not.toContain(UP_TO_DATE);
    },
  );
});
