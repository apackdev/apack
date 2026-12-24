// The vitest configuration of every suite here but the shipped pack's: it resolves the workspaces to their source, where
// a pack takes the packages as they are published (`definePackTestConfig`), and like a pack's it fails a test by what the
// test's processes do and never by the clock.
import * as path from 'node:path';
import { defaultServerConditions } from 'vite';
import { mergeConfig, type ViteUserConfig } from 'vitest/config';

const TESTING = path.join(import.meta.dirname, '../../packages/tools/src/testing');
/** Vitest's own, which are Vite's for a server without `module`, and the source of a workspace before its build */
const conditions = ['@apackdev/source', ...defaultServerConditions.filter((condition) => condition !== 'module')];

/**
 * What is in `file`, a workspace's `vitest.config.ts` or `vitest.<half>.config.ts`, besides what it adds. A half runs the
 * specs called `*.<half>.spec.ts`, and `vitest.config.ts` those that name none.
 */
export function hostSuite(file: string, adds: ViteUserConfig = {}): ViteUserConfig {
  const half = /^vitest\.(\w+)\.config\.ts$/.exec(path.basename(file))?.[1];
  return mergeConfig<ViteUserConfig, ViteUserConfig>(
    {
      root: path.dirname(file),
      // One that says how it resolves is asked for no more
      ...(adds.resolve?.conditions ? {} : { resolve: { conditions }, ssr: { resolve: { conditions } } }),
      test: {
        setupFiles: ['exit-with-parent', 'progress-guard', 'git-config', 'fresh-listeners'].map((name) =>
          path.join(TESTING, `vitest-${name}.ts`),
        ),
        testTimeout: 0,
        hookTimeout: 0,
        include: [`tests/**/*${half ? `.${half}` : ''}.spec.ts`],
        exclude: ['**/node_modules/**', ...(half ? [] : ['tests/**/*.*.spec.ts'])],
      },
    },
    adds,
  );
}
