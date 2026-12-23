// `npm run spec`, asked about scripts of this repository and this workspace's specs: what it finds, what it says it did not
// look at, and the code it ends with, which is what a script that calls it goes by.
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { runWatched } from '../../../scripts/lib/watched-spawn.ts';

async function spec(...args: string[]): Promise<{ code: number; said: string }> {
  let said = '';
  const { code } = await runWatched([process.execPath, path.join(REPO_ROOT, 'scripts/spec.ts'), ...args], {
    cwd: REPO_ROOT,
    env: process.env,
    output: (chunk) => (said += chunk.toString()),
  });
  return { code, said };
}

it('finds the specs that import a file, and says where those run that read it in another way', async () => {
  const { code, said } = await spec('--dry', 'scripts/lib/janitor-policy.ts');
  expect(said).toContain('1 of packages/internal-repo-checks\n  packages/internal-repo-checks/tests/janitor-policy.spec.ts\n');
  expect(said).toContain('One that opens or starts it runs in `npm run chain`');
  expect(said).toMatch(
    /Not run, though they read it in another way:\n {2}npm run chain -- --only '?\S*test:integration:internal-repo-checks/,
  );
  expect(code).toBe(0);
});

it('takes a part of a name for the specs called that, and lists too many instead of running them', async () => {
  expect(await spec('--dry', 'spec-command')).toMatchObject({
    code: 0,
    said: expect.stringContaining('1 of packages/internal-repo-checks') as string,
  });
  expect(await spec('--dry', 'internal-repo-checks/')).toMatchObject({
    code: 2,
    said: expect.stringMatching(/\d+ specs are called internal-repo-checks\/\. Name one/) as string,
  });
  expect(await spec('--dry', 'no-such-spec')).toMatchObject({
    code: 2,
    said: expect.stringContaining('no spec has it in its name') as string,
  });
});

it('does not answer that all is well when no spec ran', async () => {
  expect(await spec('--dry', 'docs/README.md')).toMatchObject({
    code: 3,
    said: expect.stringContaining('No spec imports docs/README.md') as string,
  });
  expect(await spec('packages/internal-repo-checks/tests/janitor-policy.spec.ts', '-t', 'no case is called this')).toMatchObject({
    code: 3,
    said: expect.stringContaining('None of their cases ran') as string,
  });
  expect(await spec('--dry', '--passWithNoTests', 'docs/README.md')).toMatchObject({ code: 0 });
});
