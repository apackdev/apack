// eslint holds every screen of the app to the kit (`scripts/lint/kit.ts`): none is left out of its configuration
import { ESLint, type Linter } from 'eslint';
import { expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { repoFiles } from '../_support/repo-files.ts';

it('leaves no screen out', async () => {
  const eslint = new ESLint({ cwd: REPO_ROOT });
  const isHeld = async (file: string) => 'apack/theme-classes' in ((await eslint.calculateConfigForFile(file)) as Linter.Config).rules!;
  const leftOut: string[] = [];
  for (const file of repoFiles((each) => /^packages\/[^/]+\/src\/.*\.vue$/.test(each))) if (!(await isHeld(file))) leftOut.push(file);
  expect(leftOut).toEqual([]);
});
