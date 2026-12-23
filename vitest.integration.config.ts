import { defineConfig } from 'vitest/config';
import { defaultServerConditions } from 'vite';

// Vitest's own defaults: Vite's server conditions without 'module'
const conditions = ['@apackdev/source', ...defaultServerConditions.filter((c) => c !== 'module')];

export default defineConfig({
  // Every project here is a host package, as in `vitest.config.ts`: the expensive halves all resolve the
  // workspace @apackdev packages to source. No pack suite has a second config, so the split that forces two
  // unit pools does not arise here.
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    /**
     * The specs that start a build, an install or another process, as one vitest run. Written out, because
     * `check:specifiers` reads this file as text and cannot read a computed list. A suite missing here leaves specs that
     * nothing finds, which `spec-placement.integration.spec.ts` reports.
     */
    projects: [
      'packages/apack-cli/vitest.integration.config.ts',
      'packages/internal-repo-checks/vitest.integration.config.ts',
      'packages/renderer/vitest.integration.config.ts',
    ],
    /**
     * Half the cores: each spec keeps more than one busy with what it starts, and on ten cores half was the faster, 48s
     * against 52s (2026-09-29). A share, because a number would raise the count on a machine smaller than it.
     */
    maxWorkers: '50%',
  },
});
