// A vitest global setup module (isolatedDataDir().globalSetup): refuses packages that are older than their checkout's
// source, gives the test workers the project's root, where the harness looks for the pack, and removes the run's data
// dir when the run ends.
import * as fs from 'node:fs';
import { packagesBuiltOrRefuse } from '@apackdev/host/build/packages-built';

/** The `inject` key under which workers find the vitest project's root (`--root`, `test.root`, a workspace project's dir) */
export const PROJECT_ROOT_KEY = 'apackProjectRoot';
/** The one under which they find why not to test: the packages are behind, and vitest watches */
export const PACKAGES_BEHIND_KEY = 'apackPackagesBehind';

export default async function setup(project: {
  config: { root: string; env?: Record<string, string | undefined> };
  vitest: { config: { watch: boolean } };
  provide(key: string, value: unknown): void;
  onTestsRerun(before: () => Promise<void>): void;
}) {
  const tellWhetherBuilt = async () => {
    const [asked] = await Promise.allSettled([packagesBuiltOrRefuse()]);
    project.provide(PACKAGES_BEHIND_KEY, asked.status === 'rejected' ? (asked.reason as Error).message : undefined);
  };
  // The harness inlines the host, so an older one would test yesterday's and say nothing. `apack pack test` brings the
  // packages up to date first, and a bare vitest does not. One that watches runs no spec any more after an error here,
  // so there each spec file refuses instead (`setupPackTests`), until they are built
  if (project.vitest.config.watch) await tellWhetherBuilt();
  else await packagesBuiltOrRefuse();
  project.onTestsRerun(tellWhetherBuilt);
  project.provide(PROJECT_ROOT_KEY, project.config.root);
  const dir = project.config.env?.APACK_USER_DATA_DIR;
  return () => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  };
}
