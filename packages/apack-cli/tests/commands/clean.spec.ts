import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { clean } from '../../src/commands/clean.ts';

const roots: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

it("removes what the pack's builds wrote and nothing else, from any folder of the pack", async () => {
  const root = packFixture({
    files: {
      'dist/runtime/index.cjs': '',
      '.apack/codegen.json': '{}',
      'src/__generated__/ears.ts': '',
      'src/dist/table.ts': 'export {};\n',
    },
  });
  roots.push(root);
  const authored = () =>
    (fs.readdirSync(root, { recursive: true }) as string[])
      .filter((file) => !/^(dist|\.apack|src\/__generated__)(\/|$)/.test(file.split(path.sep).join('/')))
      .sort();
  const before = authored();
  const said: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((line: string) => void said.push(line));
  vi.spyOn(process, 'cwd').mockReturnValue(path.join(root, 'src'));

  await clean([]);
  expect((fs.readdirSync(root, { recursive: true }) as string[]).sort()).toEqual(before);
  expect(before).toContain(path.join('src', 'dist', 'table.ts'));
  expect(said.join('\n')).toContain('cleaned 3 directories');

  await clean([]);
  expect(said.at(-1)).toContain('nothing to clean');
});
