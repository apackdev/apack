// How a build reads a `pack.ts`: the pack is bundled and the bundle is run, so what is described is what ships.
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { ContentCompileContext } from '@apackdev/sdk/build';
import type { ContentFormat } from '@apackdev/sdk/define';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { PACK_WORK_DIR } from '@apackdev/host/build/pack-workdir';
import { readPackDefinition } from '../../src/build/pack-definition.ts';
import { write } from '../_support/pack-builds.ts';

await packagesBuiltOrRefuse();

let root: string;
beforeEach(() => {
  root = fs.realpathSync(packFixture({ nodeModules: path.join(REPO_ROOT, 'node_modules') }));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** `pack.ts` of a pack with `parts` beside its one feature */
const packOf = (parts: string, imports = '') => `import { definePack } from '@apackdev/sdk/define';
import { memos } from './src/features/memos/feature.ts';
${imports}
export default definePack({ id: 'demo-pack', name: 'Demo', features: { memos }, ${parts} });
`;

const failure = async (): Promise<string> => {
  const problem = await readPackDefinition(root).then(
    () => undefined,
    (error: Error) => error.message,
  );
  expect(problem, 'the pack was read').toBeDefined();
  return problem!;
};

it('describes the pack its pack.ts defines, from the files it says it read, and leaves nothing behind', async () => {
  const { manifest, generated, read } = await readPackDefinition(root);
  expect(manifest).toMatchObject({
    id: 'demo-pack',
    version: '1.0.0',
    features: { memos: { description: 'Fixture memos' } },
  });
  expect(Object.keys(generated)).toEqual(expect.arrayContaining(['src/__generated__/ears.ts', 'src/__generated__/frontend.ts']));
  expect(read.map((file) => path.relative(root, file))).toEqual(expect.arrayContaining(['pack.ts', 'src/features/memos/feature.ts']));
  expect(fs.readdirSync(path.join(root, PACK_WORK_DIR))).toEqual([]);
});

it('takes a path from the file that names it, wherever in the pack that is', async () => {
  write(root, {
    'pack.ts': packOf("help: './docs/help'"),
    'docs/help/start.md': '# Start\n',
    'src/features/memos/feature.ts': `import { defineFeature } from '@apackdev/sdk/define';
import { blocks } from '../../blocks/index.ts';
export const memos = defineFeature({
  description: 'Fixture memos',
  blocks,
  surface: { label: 'Memos', icon: 'NotebookPen', page: './page.vue' },
});
`,
    'src/blocks/index.ts': `import { defineBlocks } from '@apackdev/sdk/define';
export const blocks = defineBlocks({ memo: { kind: 'input', fe: './Memo.vue' } });
`,
    'src/blocks/Memo.vue': '<template>Memo</template>\n',
  });
  const { generated, help, warnings } = await readPackDefinition(root);
  expect(warnings).toEqual([]);
  const frontend = generated['src/__generated__/frontend.ts'];
  expect(frontend).toContain("import('../features/memos/page.vue')");
  expect(frontend).toContain("from '../blocks/Memo.vue'");
  expect(help).toEqual([{ id: 'start', title: 'Start', body: '' }]);
});

it("runs with the packages the pack's own imports find, those a module asks for later included", async () => {
  write(root, {
    'pack.ts': packOf(
      `content: {
    memos: { path: './src/content', format: { entity: 'Memo', identity: ['title'], compile: async () => [{ name: (await import('./src/later.ts')).name }] } },
  }`,
    ),
    'src/content/first.txt': 'First\n',
    'src/later.ts': "import { createInspector } from '@apackdev/state/inspect';\nexport const { name } = createInspector;\n",
    'src/features/memos/feature.ts': `import { state } from '@apackdev/state';
import { defineFeature, entity, text } from '@apackdev/sdk/define';
export const Memo = entity({ title: text() });
export const memos = defineFeature({
  description: 'Fixture memos',
  entities: { Memo },
  system: state<{ states: { idle: {} } }, { type: 'START' }>()({ initial: 'idle', states: { idle: {} } }),
});
`,
  });
  const { content } = await readPackDefinition(root);
  const { compile } = content.sources.memos!.format as Extract<ContentFormat, { compile: unknown }>;
  expect(await compile({} as ContentCompileContext)).toEqual([{ name: 'createInspector' }]);

  // The suite's runner has the process read this repository's source, and a pack is still built against what is published
  const required = Object.keys(createRequire(import.meta.url).cache).filter((file) => file.includes('/apack-sdk/'));
  expect(required).toContain(path.join(REPO_ROOT, 'packages/apack-sdk/dist/define/index.js'));
  expect(required.filter((file) => file.includes('/apack-sdk/src/'))).toEqual([]);
});

it('takes the text of a script as its author wrote it, though the bundle has other names where the pack has the same at its top', async () => {
  write(root, {
    'pack.ts': packOf('scripts: [greet], onInit: () => log(services)', "import { greet, log, services } from './src/greet.ts';"),
    'src/greet.ts': `import { defineAction, text } from '@apackdev/sdk/define';
import { services } from '@apackdev/sdk/services';
export { services };
export const log = (given: unknown) => void given;
export const greet = defineAction({
  id: 'greet',
  label: 'Greet',
  params: { names: text() },
  run({ params, services, log }) {
    // Each by itself
    for (const greet of params.names.split(',') as string[]) log.info(greet, { services });
  },
});
`,
  });
  const { manifest } = await readPackDefinition(root);
  expect(manifest.scripts?.[0]?.code).toBe(`// Each by itself
for (const greet of params.names.split(',')) log.info(greet, { services });`);
});

it('refuses a script that uses what its text will not have, by the names its author gave them', async () => {
  write(root, {
    'pack.ts': packOf('scripts: [greet]', "import { greet } from './src/greet.ts';"),
    'src/words.ts': 'export const shout = (word: string) => word.toUpperCase();\n',
    'src/greet.ts': `import { defineAction, paramsSchema, text } from '@apackdev/sdk/define';
import { shout } from './words.ts';
export const greet = defineAction({
  id: 'greet',
  label: 'Greet',
  params: { name: text() },
  run: ({ params }) => [shout(params.name), paramsSchema({})],
});
`,
  });
  expect(await failure()).toContain('The script "greet" uses shout, paramsSchema from outside its `run`.');
});

it('says which feature its pack.ts leaves out', async () => {
  write(root, { 'src/features/boards/feature.ts': "import './nothing.ts';\n" });
  const { manifest, warnings } = await readPackDefinition(root);
  expect(Object.keys(manifest.features ?? {})).toEqual(['memos']);
  expect(warnings).toEqual(["src/features/boards/feature.ts is no part of the pack: pack.ts doesn't list boards"]);
});

it('reads the pack again after an edit', async () => {
  await readPackDefinition(root);
  write(root, { 'pack.ts': packOf("description: 'Edited'") });
  expect((await readPackDefinition(root)).manifest.description).toBe('Edited');
});

it('says which module did something when it was imported, and on which line', async () => {
  write(root, {
    'pack.ts': packOf('', "import './src/features/memos/be/load.ts';"),
    'src/features/memos/be/load.ts': `import { readFileSync } from 'node:fs';

export const memos = JSON.parse(readFileSync('/nowhere/memos.json', 'utf8')) as unknown;
`,
  });
  expect(await failure()).toMatch(/^src\/features\/memos\/be\/load\.ts:3 failed when it was imported: ENOENT/);
});

it('says so when modules that import each other left a part undefined', async () => {
  write(root, {
    'src/features/memos/feature.ts': `import { defineFeature } from '@apackdev/sdk/define';
import { views } from './be/views.ts';
export const memos = defineFeature({ description: 'Fixture memos', views });
`,
    'src/features/memos/be/views.ts': `import { memos as other } from './more.ts';
export const views = { list: () => other };
`,
    'src/features/memos/be/more.ts': "import { views } from './views.ts';\nexport const memos = [views];\n",
  });
  await expect(readPackDefinition(root), 'a cycle nothing is read through').resolves.toBeDefined();
  write(root, {
    'src/features/memos/be/views.ts':
      "import { first } from './more.ts';\nexport const list = () => [];\nexport const views = { first };\n",
    'src/features/memos/be/more.ts': "import { list } from './views.ts';\nexport const first = list;\n",
  });
  expect(await failure()).toContain('features.memos.views.first is undefined');
});

it.each([
  ["import { memos } from './src/features/memos/feature.ts';\nexport const pack = memos;\n", 'definePack'],
  ["export default definePack({ id: 'demo-pack', features: {} });\n", 'definePack is not defined'],
  ['export default {\n', 'pack.ts:2'],
])('says what a pack.ts has to be: %s', async (text, problem) => {
  write(root, { 'pack.ts': text });
  expect(await failure()).toContain(problem);
});

it('names everything that has to change at once', async () => {
  fs.rmSync(path.join(root, 'src/features/memos/page.vue'));
  write(root, { 'package.json': JSON.stringify({ name: 'demo-pack', type: 'module' }) });
  const problem = await failure();
  expect(problem).toContain('package.json has to say the version of the pack');
  expect(problem).toContain('src/features/memos/page.vue');
});
