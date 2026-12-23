#!/usr/bin/env node
// `npm run build:runtime`: builds the app's four programs, whether or not they have changed, into the stage of a
// packaged build (`APACK_BUILD_ROOT`) when there is one. `npm run build:app` builds what has changed.
import { parseArgs } from 'node:util';
import { sealBuildSession } from '../build/build-metadata.ts';
import { allPassed, openRunner, runCommand, runSteps } from './lib/run-steps.ts';
import { PROGRAMS, STEPS } from './lib/steps.ts';

await runCommand(async () => {
  const { cores } = parseArgs({ options: { cores: { type: 'string' } } }).values;
  const results = await runSteps(openRunner(STEPS), PROGRAMS, { force: true, cores: cores === undefined ? undefined : Number(cores) });
  if (!allPassed(results)) return 1;
  if (process.env.APACK_BUILD_ROOT) sealBuildSession(process.env.APACK_BUILD_ROOT);
  return 0;
});
