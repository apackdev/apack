// What `npm run typecheck` runs besides its legs: the prerequisite that regenerates the pack's barrel.
//
// **Not in `typecheck-legs.ts`, though that is where a reader would look first.** That file is one of
// `STEP_TABLES`, where a run finds a step's declaration by its `name:` — so naming a step there that is
// declared elsewhere would point a run at the wrong line.
import path from 'node:path';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';

const defaultSetupDirectory = path.join(REPO_ROOT, 'packages/default-setup');

/**
 * Codegen, ordered ahead of everything that reads it — the second prerequisite, and the same shape as
 * `packages:ensure`.
 *
 * It writes `packages/default-setup/src/__generated__`, which `typecheck:pack` compiles and the two
 * repo-scope legs walk, so it cannot be one of the concurrent jobs. Ordered, the pack's typecheck compiles
 * the generated code its sources have now rather than whatever was on disk. Costs a hash comparison in
 * milliseconds when nothing moved, and a measured 1.6s when it did (median of 3, 2026-10-08).
 */
export const CODEGEN = 'generate:entries';
export const GENERATE_ENTRIES = {
  name: CODEGEN,
  command: 'node ../apack-cli/bin/apack.mjs pack generate-entries',
  cwd: defaultSetupDirectory,
};
