// `npm run lint:check` keeps what eslint found in a file until the file changes or the rules do. What eslint compares of
// the rules is their configuration as text, in which a rule of ours is the version of our plugin
import { ESLint } from 'eslint';
import { expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';

it.each([
  'packages/apack-sdk/src/progress.ts',
  'packages/apack-ui/src/design/Button.vue',
  'packages/renderer/vite.config.ts',
  'packages/renderer/tests/sample.spec.ts',
])('goes by the content of the rules and of the lockfile in %s', async (file) => {
  const configuration: unknown = await new ESLint({ cwd: REPO_ROOT }).calculateConfigForFile(file);
  expect(JSON.stringify(configuration)).toMatch(/"apack:apack@[\da-f]{64}"/);
});
