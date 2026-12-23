import * as path from 'node:path';
import { defineConfig, type TestProjectConfiguration } from 'vitest/config';
import { defaultServerConditions } from 'vite';

const root = import.meta.dirname;
// Vitest's own defaults: Vite's server conditions without 'module'
const conditions = ['@apackdev/source', ...defaultServerConditions.filter((c) => c !== 'module')];

const shared = {
  root,
  // Workspace @apackdev/* packages resolve to source (see their package.json exports)
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    // Large (`SIZE_MS` × `DEADLINE_FACTOR`, scripts/lib/unit-suites.ts): the CPU one test may spend. A test that
    // needs more declares a reviewed `meta.cpuBudgetMs` (`suite-timeouts.spec.ts`)
    provide: { 'apack.testCpuMs': 120_000 },
    // Vitest's clock is off: the progress guard in setupFiles fails a test or hook whose process tree stalls, and a
    // test that spends the CPU budget above (`vitest-progress-guard.ts`, `@apackdev/testing`)
    testTimeout: 0,
    hookTimeout: 0,
    setupFiles: [
      path.resolve(root, '../apack-testing/src/vitest-exit-with-parent.ts'),
      path.resolve(root, '../apack-testing/src/vitest-progress-guard.ts'),
      path.resolve(root, '../apack-testing/src/vitest-git-config.ts'),
      path.resolve(root, 'tests/_support/turn-event-loop.ts'),
    ],
  },
};

/** The specs over the pack the app ships, which read its build. No other spec here does (`tests/shipped-pack-reads.spec.ts`) */
const DEFAULT_PACK = 'tests/default-pack/**/*.integration.spec.ts';

/**
 * Two projects because they read different things: the first needs only the packages built, so nothing in the shipped
 * pack is a reason to run it again.
 */
export const projects: TestProjectConfiguration[] = [
  {
    ...shared,
    test: {
      ...shared.test,
      name: '@apackdev/cli',
      include: ['tests/**/*.integration.spec.ts'],
      exclude: ['**/node_modules/**', DEFAULT_PACK],
    },
  },
  {
    ...shared,
    test: { ...shared.test, name: '@apackdev/cli:default-pack', include: [DEFAULT_PACK], exclude: ['**/node_modules/**'] },
  },
];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: { projects },
});
