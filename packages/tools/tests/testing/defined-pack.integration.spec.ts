// The unit tests of a pack that its `pack.ts` defines, as an author writes and runs them: one import, nothing built.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { callCli } from '../_support/pack-builds.ts';
import { runCommand } from '../_support/run-command.ts';

const VITEST = path.join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs');

const files = {
  'pack.ts': `import { definePack } from '@apackdev/sdk/define';
import { memos } from './src/features/memos/feature.ts';

export default definePack({
  id: 'demo-pack',
  name: 'Demo',
  features: { memos },
  content: { memos: { path: './src/content/memos.json', format: { format: 'json', entity: 'Memo', identity: ['title'] } } },
});
`,
  'src/content/memos.json': JSON.stringify([{ title: 'Shipped' }]),
  'src/features/memos/entities.ts': `import { entity, text } from '@apackdev/sdk/define';

export const Memo = entity({ title: text() });
`,
  'src/features/memos/settings.ts': `import { text } from '@apackdev/sdk/define';

export const settings = { prefix: text({ default: '- ', label: 'Before each title' }) };
`,
  'src/features/memos/feature.ts': `import { defineFeature, type CommandScope } from '@apackdev/sdk/define';
import { create, query } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import { Memo } from './entities.ts';
import { settings } from './settings.ts';

export const memos = defineFeature({
  description: 'Fixture memos',
  entities: { Memo },
  settings,
  views: { titles: () => query('Memo').pickAll().map((memo) => settingsOf('memos').get().prefix + memo.title) },
  commands: {
    add: ({ title }: { title: string }, { refuse }: CommandScope<'taken'>) => {
      const id = create('Memo', { title }).id();
      if (query('Memo').where('title', title).pickAll().length > 1) throw refuse('taken', 'There is one called that');
      return id;
    },
  },
  surface: { label: 'Memos', icon: 'NotebookPen', page: './page.vue' },
});
`,
  'vitest.config.ts': `import { definePackTestConfig } from '@apackdev/tools/testing/vitest';

export default definePackTestConfig({ dataDirPrefix: 'defined-pack-' });
`,
  'tests/setup.ts': `import { setupPackTests } from '@apackdev/tools/testing/harness';
import pack from '../pack.ts';

await setupPackTests({ pack });
`,
  'tests/memos.spec.ts': `import { createRequire } from 'node:module';
import { importContent, startApp } from '@apackdev/tools/testing/harness';
import { expect, it } from 'vitest';
import { settingsOf } from '#generated/settings.ts';

it('answers what is asked of it, and a page follows what that changed', async () => {
  const app = await startApp();
  const titles = app.watchView('memos', 'titles');
  expect(await titles.next()).toMatchObject({ value: [] });
  expect(await app.ask('memos', 'add', { title: 'Milk' })).toMatchObject({ ok: true });
  expect(await titles.next()).toMatchObject({ value: ['- Milk'] });
  expect(await app.ask('memos', 'add', { title: 'Milk' })).toMatchObject({ ok: false, failure: { kind: 'taken' } });
  expect(titles.updates).toHaveLength(2);
});

it('reads what the user set, and starts each test with nothing of the last', async () => {
  settingsOf('memos').set({ path: ['prefix'], value: '* ' });
  const app = await startApp();
  await app.ask('memos', 'add', { title: 'Bread' });
  expect(await app.watchView('memos', 'titles').next()).toMatchObject({ value: ['* Bread'] });
});

it('writes the content it ships', async () => {
  expect(await importContent()).toMatchObject({ memos: { created: 1 } });
  const app = await startApp();
  expect(await app.watchView('memos', 'titles').next()).toMatchObject({ value: ['- Shipped'] });
});

it('is set up without a compiler, which every file of the tests would load again', () => {
  const packages = Object.keys(createRequire(import.meta.url).cache).map((file) => file.split('/node_modules/').at(-1).split('/')[0]);
  expect(packages).toContain('ajv');
  expect(packages).not.toContain('typescript');
});
`,
};

it('tests what a pack defines: its commands, views, settings and content', async () => {
  const root = fs.realpathSync(packFixture({ files, nodeModules: path.join(REPO_ROOT, 'node_modules') }));
  onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
  // What the pack's `prepare` script runs: its own modules import the doors this writes
  expect(await callCli(root, 'codegen')).toMatchObject({ code: 0 });
  // inherent: runs a pack's own vitest suite — the nested runner is the thing under test
  const { output } = await runCommand(process.execPath, [VITEST, 'run'], root, { env: { CI: '', NO_COLOR: '1' } });
  expect(output).toMatch(/Tests\s+4 passed/);
  expect(fs.existsSync(path.join(root, 'dist'))).toBe(false);
});
