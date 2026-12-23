import { defineConfig } from 'vitest/config';
import { defaultServerConditions } from 'vite';

// Vitest's own defaults: Vite's server conditions without 'module'
const conditions = ['@apackdev/source', ...defaultServerConditions.filter((c) => c !== 'module')];
// Load environment variables from .env file when present
const IGNORED_ENV_FILE_ERRORS = new Set(['ENOENT', 'EISDIR', 'ENOTDIR', 'EACCES', 'EPERM']);
try {
  process.loadEnvFile();
} catch (err) {
  const code = (err as NodeJS.ErrnoException).code;
  if (!code || !IGNORED_ENV_FILE_ERRORS.has(code)) throw err;
}

export default defineConfig({
  /* Vite‑level plugins -------------------------------------------------- */
  // Workspace @apackdev/* packages resolve to source (see their package.json exports)
  ssr: { resolve: { conditions } },

  /* Vitest‑specific options -------------------------------------------- */
  test: {
    // A worker exits when its vitest does, rather than running on orphaned
    setupFiles: [
      '../apack-testing/src/vitest-exit-with-parent.ts',
      '../apack-testing/src/vitest-progress-guard.ts',
      '../apack-testing/src/vitest-git-config.ts',
    ],
    globals: true, // use `describe/it/expect` without imports
    environment: 'node', // happy in pure Node (no jsdom needed here)
    include: ['tests/**/*.spec.ts'],
    // Integration tests spawn real subprocesses and gate themselves on env
    // vars (RUN_INTEGRATION=1) so default `npm test` runs skip them cleanly.
    // The CPU one test may spend. A test that needs more declares `meta: cpuBudget(ms)` (`@apackdev/testing/vitest`)
    provide: { 'apack.testCpuMs': 30_000 },
    // Vitest's clock is off: the progress guard in setupFiles fails a test or hook whose process tree stalls, and a
    // test that spends the CPU budget above (`vitest-progress-guard.ts`, `@apackdev/testing`)
    testTimeout: 0,
    hookTimeout: 0,
    // ❶  there is **no** `tsconfig` option – remove it
  },

  resolve: {
    conditions,
  },
});
