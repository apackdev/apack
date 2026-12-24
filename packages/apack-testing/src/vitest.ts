// A pack's vitest config, and the isolated data dir under it.
//
//   import { definePackTestConfig } from '@apackdev/testing/vitest';
//   export default definePackTestConfig();
//
// `isolatedDataDir` is exported beside it for a pack that needs a config `definePackTestConfig` cannot express.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TaskMeta } from 'vitest';
import type { ViteUserConfig } from 'vitest/config';

export interface IsolatedDataDir {
  /** The run's data dir; each worker uses a `worker-<n>` subdir of it */
  dir: string;
  /** `test.env`: the test environment and the run's data dir */
  env: { APACK_ENV: 'test'; APACK_USER_DATA_DIR: string };
  /** `test.globalSetup`: removes the run's data dir when the run ends */
  globalSetup: string[];
  /**
   * `test.setupFiles`, first: ends a worker whose vitest is gone, keeps the machine's git config from its git, has an event
   * reach every listener however fresh it is, and points the worker at its own subdir before anything opens a store
   */
  setupFiles: string[];
}

declare module 'vitest' {
  interface ProvidedContext {
    /**
     * How long a test may go without CPU (`vitest-progress-guard.ts`): `IDLE_MS` unless a config says otherwise, which
     * only the guard's own specs do
     */
    'apack.idleMs': number;
  }
}

/** What a test's `meta` tells the progress guard */
export interface ProgressMeta {
  /** The CPU this test may spend, in milliseconds, where it needs more than the guard gives every test */
  readonly cpuBudgetMs?: number;
}

/**
 * A test's own CPU budget, for the one that needs more than the guard gives every test:
 * `it(name, { meta: cpuBudget(ms) }, fn)`.
 *
 * A function rather than an object literal written at the call, because vitest's `TaskMeta` is declared in
 * `@vitest/runner`, which this package does not depend on, and augmenting it would put that import into the
 * published declarations. So the field is typed here (`ProgressMeta`) and handed over as vitest's own type.
 */
export const cpuBudget = (ms: number): Partial<TaskMeta> => ({ cpuBudgetMs: ms }) satisfies ProgressMeta as Partial<TaskMeta>;

/** A sibling module of this one, with this module's extension (source .ts, or the bundle's .js) */
function sibling(name: string): string {
  const self = fileURLToPath(import.meta.url);
  return path.join(path.dirname(self), `${name}${path.extname(self)}`);
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Removes data dirs with this prefix left by runs that crashed before their teardown. A run's dir
 * is named after its process, so only dirs of processes that are gone are removed.
 */
function removeStaleDirs(prefix: string): void {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${escaped}(\\d+)-[A-Za-z0-9]{6}$`);
  let names: string[];
  try {
    names = fs.readdirSync(os.tmpdir());
  } catch {
    return;
  }
  for (const name of names) {
    const pid = pattern.exec(name)?.[1];
    if (!pid || isRunning(Number(pid))) continue;
    try {
      fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
    } catch {
      // Another run's leftovers: not this run's concern
    }
  }
}

/** Creates the run's data dir and the vitest settings that isolate and clean it up */
export function isolatedDataDir(prefix = 'apack-tests-'): IsolatedDataDir {
  removeStaleDirs(prefix);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}${process.pid}-`));
  return {
    dir,
    env: { APACK_ENV: 'test', APACK_USER_DATA_DIR: dir },
    globalSetup: [sibling('vitest-teardown')],
    setupFiles: [
      sibling('vitest-exit-with-parent'),
      sibling('vitest-progress-guard'),
      sibling('vitest-git-config'),
      sibling('vitest-fresh-listeners'),
      sibling('vitest-worker'),
    ],
  };
}

/**
 * What a pack's SFCs become in its tests, and why they are not compiled.
 *
 * A spec of a pack's backend renders nothing. What it needs is a module graph that *resolves*: a backend
 * module may name a component (a step's node is one), and `vitest related` and `--changed` walk the graph from
 * the file you edited. Without this they die on the first `.vue` they reach.
 *
 * `apack pack init`'s `env.d.ts` answers the same question for `tsc`, which can't read one either, by declaring
 * `*.vue` as a generic component. A stubbed SFC is also never *parsed*, so nothing inside one has to resolve.
 *
 * It throws when rendered rather than returning an empty component, because a component test that silently
 * asserts against nothing is worse than one that fails.
 */
const STUBBED_SFC = `export default {
  name: 'ApackStubbedSfc',
  render() {
    throw new Error(
      'This pack\\'s test config stubs .vue files, so components are not compiled or rendered. To render '
      + 'them, install @vitejs/plugin-vue and pass { vue: true } to definePackTestConfig().',
    );
  },
};
`;

/**
 * `enforce: 'pre'` with `load` rather than `resolveId`, measured: Vite's own resolver wins the id, so a
 * `resolveId` hook at normal order never sees `./form.vue` and `load` then gets an absolute path that the
 * real file is read from. Matching the id in `load` works however it was resolved.
 */
const stubSfcPlugin = (): NonNullable<ViteUserConfig['plugins']>[number] => ({
  name: 'apack-stub-sfc',
  enforce: 'pre',
  load: (id: string) => (id.split('?')[0]!.endsWith('.vue') ? STUBBED_SFC : null),
});

/** The real compiler, for a pack that renders. An optional peer, so a pack that does not need it installs nothing. */
async function vueSfcPlugin(): Promise<NonNullable<ViteUserConfig['plugins']>[number]> {
  try {
    const { default: vue } = await import('@vitejs/plugin-vue');
    return vue();
  } catch (err) {
    throw new Error(
      "definePackTestConfig({ vue: true }) compiles this pack's .vue files and needs "
        + `@vitejs/plugin-vue, which could not be loaded: ${(err as Error).message}\n`
        + 'Install it in the pack (npm i -D @vitejs/plugin-vue), or drop `vue: true` to stub SFCs instead.',
    );
  }
}

export interface PackTestConfig {
  /** Prefix for the run's throwaway data dir, so leftovers name the suite that made them */
  readonly dataDirPrefix?: string;
  /** Globs to leave out beyond `tests/e2e/**` and `tests/_support/**`, which are excluded already */
  readonly exclude?: readonly string[];
  /** Plugins this pack needs on top of the SFC handling */
  readonly plugins?: NonNullable<ViteUserConfig['plugins']>;
  /** Setup files after the data dir's own, which must come first. Defaults to the pack's `tests/setup.ts` */
  readonly setupFiles?: readonly string[];
  /** Compile the pack's SFCs instead of stubbing them; needs `@vitejs/plugin-vue` installed */
  readonly vue?: boolean;
}

/**
 * A pack's vitest config: the settings every pack's suite has, held here so that a change to one reaches a pack
 * with its next update of this package.
 *
 * **No `resolve.conditions`, ever.** A pack resolves the `@apackdev` packages' published `dist`, which is the
 * one layout a pack author has, and the pack rule `source-resolution` refuses a config that declares the source
 * condition. A helper that quietly declared it would break that for every pack at once.
 */
export async function definePackTestConfig(options: PackTestConfig = {}): Promise<ViteUserConfig> {
  const dataDir = isolatedDataDir(options.dataDirPrefix);
  return {
    // With what else the tooling leaves in a pack, rather than in a `node_modules` the pack may not have
    cacheDir: '.apack/tests/vite',
    plugins: [options.vue === true ? await vueSfcPlugin() : stubSfcPlugin(), ...(options.plugins ?? [])],
    test: {
      globals: true,
      environment: 'node',
      // A spec's path mirrors the source it covers, so one pattern finds every one of them
      include: ['tests/**/*.spec.ts'],
      // `tests/e2e/` is Playwright's, run by `apack pack test` — a different runner, not a cost half. `_support/`
      // is helpers and fixture packs: a fixture that grew a spec would otherwise join this suite.
      exclude: ['**/node_modules/**', '**/dist/**', 'tests/e2e/**', 'tests/_support/**', ...(options.exclude ?? [])],
      // Vitest's clock is off: the progress guard among the data dir's setup files fails a test or hook whose process
      // tree stalls, and a test that loops, so a busy machine fails nothing (`vitest-progress-guard.ts`)
      testTimeout: 0,
      hookTimeout: 0,
      // Each worker's tests create their own EARS engines, so files may run in parallel
      fileParallelism: true,
      env: dataDir.env,
      globalSetup: dataDir.globalSetup,
      // The data dir's setup files come first: they end an orphaned worker and point it at its own subdir
      setupFiles: [...dataDir.setupFiles, ...(options.setupFiles ?? ['./tests/setup.ts'])],
    },
  };
}
