import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export interface PackFixtureOptions {
  /** Where to write it. A fresh temp directory by default, which the caller owns and removes. */
  readonly at?: string;
  /** Written over the base, by path in the pack: what a case is about. */
  readonly files?: Record<string, string>;
  /** Symlinked as the pack's `node_modules`, for a case that builds or bundles it. One that only reads its files has no need of any */
  readonly nodeModules?: string;
}

/**
 * The source of a pack on disk, complete: one feature with a page. The feature's id is one that no pack in this repo has, so
 * that a path or a message naming it can only be about a fixture.
 *
 * No pack can reach this: `@apackdev/sdk/testing/pack-fixture` is an entry whose only branch is `@apackdev/source`, a
 * condition a pack's config may not declare (the pack rule `source-resolution`), and `testing/index.ts`, which packs do import,
 * doesn't re-export it. A pack's author tests the pack they have.
 */
export function packFixture({ at, files = {}, nodeModules }: PackFixtureOptions = {}): string {
  const dir = at ?? fs.mkdtempSync(path.join(os.tmpdir(), 'apack-pack-fixture-'));
  const base: Record<string, string> = {
    'package.json': JSON.stringify({
      name: 'demo-pack',
      version: '1.0.0',
      type: 'module',
      imports: { '#generated/*': './src/__generated__/*' },
    }),
    'pack.ts': `import { definePack } from '@apackdev/sdk/define';
import { memos } from './src/features/memos/feature.ts';

export default definePack({ id: 'demo-pack', name: 'Demo', features: { memos } });
`,
    'src/features/memos/feature.ts': `import { defineFeature } from '@apackdev/sdk/define';

export const memos = defineFeature({
  description: 'Fixture memos',
  surface: { label: 'Memos', icon: 'NotebookPen', page: './page.vue' },
});
`,
    'src/features/memos/page.vue': '<template>Memos</template>\n',
  };
  for (const [rel, body] of Object.entries({ ...base, ...files })) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }
  if (nodeModules !== undefined) fs.symlinkSync(nodeModules, path.join(dir, 'node_modules'), 'dir');
  return dir;
}
