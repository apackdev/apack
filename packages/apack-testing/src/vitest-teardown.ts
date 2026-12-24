// A vitest global setup module (isolatedDataDir().globalSetup): refuses packages that are older than their checkout's
// source, gives the test workers the project's root, where the harness looks for the pack, and removes the run's data
// dir when the run ends.
import * as fs from 'node:fs';
import { packagesBuiltOrRefuse } from '@apackdev/host/build/packages-built';

/** The `inject` key under which workers find the vitest project's root (`--root`, `test.root`, a workspace project's dir) */
export const PROJECT_ROOT_KEY = 'apackProjectRoot';
/** The one under which they find why not to test: an edit left the packages behind while vitest watched */
export const PACKAGES_BEHIND_KEY = 'apackPackagesBehind';

export default async function setup(project: {
  config: { root: string; env?: Record<string, string | undefined> };
  provide(key: string, value: unknown): void;
  onTestsRerun(before: () => Promise<void>): void;
}) {
  // The harness inlines the host, so an older one would test yesterday's and say nothing. `apack pack test` brings the
  // packages up to date first, and a bare vitest does not
  await packagesBuiltOrRefuse();
  // An error here would end the watch, so each spec file refuses instead (`setupPackTests`) until they are built
  project.onTestsRerun(async () => {
    const [asked] = await Promise.allSettled([packagesBuiltOrRefuse()]);
    project.provide(PACKAGES_BEHIND_KEY, asked.status === 'rejected' ? (asked.reason as Error).message : undefined);
  });
  project.provide(PROJECT_ROOT_KEY, project.config.root);
  const dir = project.config.env?.APACK_USER_DATA_DIR;
  return () => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  };
}
