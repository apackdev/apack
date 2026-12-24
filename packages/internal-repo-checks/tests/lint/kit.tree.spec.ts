// The screens that eslint does not hold to the kit yet (`NOT_ON_THE_KIT`, `scripts/lint/kit.ts`): each still has to be
// left out, and no other is.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ESLint, type Linter } from 'eslint';
import { expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { isUnder } from '../../../../scripts/lib/runner.ts';
import { NOT_ON_THE_KIT } from '../../../../scripts/lint/kit.ts';
import { kitProblems, SCREEN } from '../_support/kit-lint.ts';
import { repoFiles } from '../_support/repo-files.ts';

const leftOut = Object.values(NOT_ON_THE_KIT).flat();

it.each(leftOut)('is drawn another way: %s', (pattern) => {
  const files = repoFiles((file) => isUnder(file, pattern.replace('/**', '')) && /\.(?:vue|ts)$/.test(file) && !file.includes('/be/'));
  const read = (file: string) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
  expect(
    files.some((file) => kitProblems(read(file), file).length > 0),
    'All of it passes now, so take it out of NOT_ON_THE_KIT (scripts/lint/kit.ts), which holds it to that',
  ).toBe(true);
});

it('is on the list if eslint leaves it out', async () => {
  const eslint = new ESLint({ cwd: REPO_ROOT });
  const isHeld = async (file: string) => 'apack/theme-classes' in ((await eslint.calculateConfigForFile(file)) as Linter.Config).rules!;
  expect(await isHeld(SCREEN)).toBe(true);
  for (const pattern of leftOut) expect(await isHeld(pattern.replace('**', 'Screen.vue')), pattern).toBe(false);
});
