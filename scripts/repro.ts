#!/usr/bin/env node
// `npm run check:repro`: builds everything twice from the same files, and names each built file whose bytes differ.
//
// For a person to run after a bundler moved (Vite, Rollup, esbuild, tsdown, TypeScript, a plugin of one). It is two whole
// builds, so it is no step of the chain. A step of the chain that reads a build is taken for passed while that build has
// the same bytes, so a build that writes others from the same input makes everything after it run again, as if someone
// had changed something.
//
// Two cases that do run in the chain hold a part of this for a pack's build: its definitions have one text whichever file
// is read first (`dsl-defs.integration.spec.ts`), and an edit of a page leaves what the app takes from the build as it was
// (`pack-build.integration.spec.ts`). Nothing else compares what the packages' and the app's builds write. An order that
// depends on timing comes out the same most of the time, so no difference here is no proof against one.
import { spawnSync } from 'node:child_process';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { Refusal, runCommand } from './lib/run-steps.ts';
import { builtFiles, differing } from './lib/runner.ts';
import { STEPS } from './lib/steps.ts';

/** Each builds again though nothing has changed, which the steps they stand for do not */
const BUILDS = ['npm run packages:build', 'npm run build -w @app/default-setup -- --force', 'npm run build:runtime'];
const BUILT = STEPS.filter(({ name }) => /^(package|build):/.test(name)).flatMap((step) => step.outputs!);

function build(): Map<string, string> {
  for (const command of BUILDS) {
    console.log(`\n$ ${command}`);
    if (spawnSync(command, { cwd: REPO_ROOT, shell: true, stdio: 'inherit' }).status !== 0) throw new Refusal(`${command} failed`);
  }
  return new Map(BUILT.flatMap((dir) => builtFiles(REPO_ROOT, dir)));
}

await runCommand(async () => {
  const [first, second] = [build(), build()];
  const changed = differing(first, second);
  if (changed.length === 0) console.log(`\nAll ${first.size} built files have the same bytes after a second build`);
  else console.error(`\n${changed.length} of ${first.size} built files differ after a second build:\n  ${changed.join('\n  ')}`);
  return changed.length === 0 ? 0 : 1;
});
