// Playwright configurations for E2E suites and driving.
//
//   import { definePackE2EConfig } from '@apackdev/tools/testing/playwright';
//   export default definePackE2EConfig();
//
// The counterpart to `@apackdev/tools/testing/vitest` for the other runner, and it exists for the same reason: a
// setting held here reaches a pack on its next update; one copied into a pack's own config does not.
import { availableParallelism } from 'node:os';
import { defineConfig, type PlaywrightTestConfig } from '@playwright/test';

/**
 * How many apps a pack's suite runs at once. Each worker launches its own app on its own temporary data dir,
 * and the app's single-instance lock is scoped by data dir, so workers do not contend for one. An app is three
 * processes (main, renderer and the API), so one worker per three cores. A data dir the caller pins
 * (`E2E_DATA_DIR`) is one dir, so a run with one takes one worker.
 */
export function e2eWorkers(env: NodeJS.ProcessEnv = process.env, cores = availableParallelism()): number {
  return env.E2E_DATA_DIR ? 1 : Math.max(1, Math.floor(cores / 3));
}

/** A pack's driving config, which collects the scripts beside it */
const DRIVE_CONFIG_FILE = 'playwright.config.ts';

/**
 * A pack's E2E suite, run by `apack pack test`.
 *
 * Nothing in the tooling reads these back, so a pack's own word is last — pass anything Playwright takes.
 */
export function definePackE2EConfig(options: PlaywrightTestConfig = {}): PlaywrightTestConfig {
  return defineConfig({
    testDir: 'tests/e2e',
    // The large budget: an E2E test that takes longer is hung, not slow
    timeout: 60_000,
    // The one backstop for an assertion's wait: a spec states what it waits for and never how long, and an app on a
    // busy machine answers late rather than not at all. Playwright gives a wait only a clock, so this is its bound
    expect: { timeout: 30_000 },
    workers: e2eWorkers(),
    // Generated run output stays outside the authored input scope.
    outputDir: '.apack/tests/results',
    ...options,
  });
}

/** What a driving config may set: everything but where it looks, which the `drive/` layout decides */
export type DriveConfigOptions = Omit<PlaywrightTestConfig, 'testDir'>;

/**
 * A pack's driving scripts, run by `apack pack drive`. Driving is not testing: nothing asserts and nothing
 * gates on it, so there is no budget to hold and no timeout at all — you are looking at the app.
 *
 * **The config itself is ignored whatever `testMatch` says**, since it lies beside the scripts it collects.
 * That, and where it looks, is what a pack cannot override.
 */
export function defineDriveConfig(options: DriveConfigOptions = {}): PlaywrightTestConfig {
  return defineConfig({
    // Any .ts file: a driving script should not have to be named like a spec
    testMatch: '**/*.ts',
    // One app at a time; two scripts would fight over the same data dir
    workers: 1,
    // No timeout: you are looking at it
    timeout: 0,
    reporter: 'list',
    // The config lives in drive/; generated output belongs to the pack's private work directory.
    outputDir: '../.apack/drive/results',
    ...options,
    testDir: '.',
    testIgnore: [DRIVE_CONFIG_FILE, ...ignored(options.testIgnore)],
  });
}

/** A `testIgnore` as a list, whatever shape it was given: Playwright takes one or many, and a RegExp too */
function ignored(testIgnore: PlaywrightTestConfig['testIgnore']): (string | RegExp)[] {
  if (testIgnore === undefined) return [];
  return Array.isArray(testIgnore) ? [...testIgnore] : [testIgnore];
}
