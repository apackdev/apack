// `apack pack build --watch` as `npm run dev` runs it: a process that builds the pack, says when the app may boot on it
// and builds again when a file is saved. Its watches, builds and signals are real here; what the loop does with a save,
// one event at a time, is `watcher.spec.ts`.
import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { settles } from '@apackdev/sdk/testing/waiting';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { readPackReceipt } from '@apackdev/host/build/pack-receipt';
import { packBuildLock } from '../../src/build/build-lock.ts';
import { buildHeld, HELD_COMPILER } from '../_support/held-build.ts';
import { CLI, write } from '../_support/pack-builds.ts';

await packagesBuiltOrRefuse();

const row = (title: string) => JSON.stringify([{ title }]);
const packNamed = (name: string) => `import { definePack } from '@apackdev/sdk/define';
import { memos } from './src/features/memos/feature.ts';
import { apply } from './src/lifecycle.ts';
import compile from './src/rows.ts';

export default definePack({
  id: 'watched-pack',
  name: '${name}',
  features: { memos },
  content: { rows: { path: './content/rows.json', format: { compile, entity: 'Memo', identity: ['title'] } } },
  onInit: () => void apply(),
});
`;
const FILES = {
  'pack.ts': packNamed('Watched pack'),
  'src/features/memos/feature.ts': `import { defineFeature, entity, text } from '@apackdev/sdk/define';

export const Memo = entity({ title: text() });

export const memos = defineFeature({ description: 'Fixture memos', entities: { Memo } });
`,
  'src/lifecycle.ts': "export const apply = () => 'first backend';\n",
  'src/rows.ts': `import { readFileSync } from 'node:fs';
export default ({ path }: { path: string }) => JSON.parse(readFileSync(path, 'utf8'));
`,
  'content/rows.json': row('first row'),
};

let parent: string;
let watching: ChildProcess | undefined;
beforeAll(() => {
  parent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-watch-')));
});
afterEach(async () => {
  if (watching && watching.exitCode === null && watching.signalCode === null) {
    const exited = once(watching, 'exit');
    watching.kill();
    await exited;
  }
  watching = undefined;
});
// Windows keeps the folder of a process until that is gone, and a build ends after its watcher there
afterAll(() => fs.rmSync(parent, { recursive: true, force: true, maxRetries: 10 }));

function watch(name: string, files: Record<string, string> = {}) {
  const root = packFixture({
    at: path.join(parent, name),
    nodeModules: path.join(REPO_ROOT, 'node_modules'),
    files: { ...FILES, ...files },
  });
  const child = fork(CLI, ['pack', 'build', '--watch'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    // A data folder no app runs in, so what is built here is handed to nobody
    env: { ...process.env, APACK_USER_DATA_DIR: path.join(parent, 'data') },
  });
  watching = child;
  let output = '';
  for (const stream of [child.stdout!, child.stderr!]) stream.on('data', (chunk) => (output += String(chunk)));
  const messages: unknown[] = [];
  child.on('message', (message) => messages.push(message));
  return { root, child, output: () => output, messages };
}

it('builds the pack, and again after a save of its code, of its content and of its definition', async () => {
  const { root, child, output, messages } = watch('saved');
  const built = (file: string) => fs.readFileSync(path.join(root, 'dist', file), 'utf8');
  await settles(() => expect(messages, output()).toEqual([{ type: 'ready' }]));
  expect(readPackReceipt(path.join(root, 'dist'))!.options).toEqual(['--dev']);
  expect(built('runtime/index.cjs')).toContain('first backend');
  await settles(() => expect(output()).toContain('[watch] Watching for changes'));

  for (const [file, text, made, holds] of [
    ['src/lifecycle.ts', "export const apply = () => 'saved backend';\n", 'runtime/index.cjs', 'saved backend'],
    ['content/rows.json', row('saved row'), 'runtime/content/rows.content.json', 'saved row'],
    ['pack.ts', packNamed('Saved pack'), 'apack.json', 'Saved pack'],
  ] as const) {
    expect(built(made)).not.toContain(holds);
    write(root, { [file]: text });
    await settles(() => expect(output()).toContain(`[watch] ${file} — built, but the app did not reload (no running development app`));
    expect(built(made), file).toContain(holds);
  }

  // As it is when the session that started it is gone. A process that ends itself by a signal exits with 1 on Windows
  child.disconnect();
  expect(await once(child, 'exit')).toEqual(process.platform === 'win32' ? [1, null] : [null, 'SIGTERM']);
});

// Windows ends a process without telling it, so a build outlives its watcher there by as long as it takes to finish
it.skipIf(process.platform === 'win32')('ends the build it is running when it is told to stop', async () => {
  const { root, child, output } = watch('stopped', { 'src/rows.ts': HELD_COMPILER });
  const build = await buildHeld(root);
  child.kill('SIGTERM');
  expect(await once(child, 'exit'), output()).toEqual([null, 'SIGTERM']);
  expect(() => process.kill(build, 0)).toThrow('ESRCH');
  expect(fs.existsSync(path.join(root, 'dist'))).toBe(false);
  expect(fs.existsSync(packBuildLock(root))).toBe(false);
});
