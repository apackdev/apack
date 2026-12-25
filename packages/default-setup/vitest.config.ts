import { defineConfig } from 'vitest/config';
import { definePackTestConfig } from '@apackdev/tools/testing/vitest';

// Backend specs run on the pack's in-memory runtime, with their SFCs stubbed. Frontend specs compile the real views in jsdom,
// and one that needs the backend imports `tests/setup.ts` before anything of the pack. Both use the published packages.
const backend = await definePackTestConfig({ dataDirPrefix: 'default-setup-tests-' });
const frontend = await definePackTestConfig({ dataDirPrefix: 'default-setup-frontend-tests-', vue: true, setupFiles: [] });

export default defineConfig({
  cacheDir: backend.cacheDir,
  test: {
    projects: [
      { ...backend, test: { ...backend.test, name: '@app/default-setup:backend', include: ['tests/**/!(*.frontend).spec.ts'] } },
      {
        ...frontend,
        test: { ...frontend.test, name: '@app/default-setup:frontend', environment: 'jsdom', include: ['tests/**/*.frontend.spec.ts'] },
      },
    ],
  },
});
