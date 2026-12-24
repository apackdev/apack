#!/usr/bin/env node
// `npm run packages:ensure`: builds each published package that is not built from the source that is there now, and
// says nothing when every one is. With `--check` it builds none, and fails naming them.
//
// Whoever is about to load those builds asks first: a suite before its specs, `apack pack build` in a checkout.
import { PACKAGES_PREBUILT_ENV } from '@apackdev/host/build/packages-built';
import { allPassed, forgetCaller, holdCheckout, openRunner, Refusal, runCommand, runSteps } from './lib/run-steps.ts';
import { STEPS, stepsNamed } from './lib/steps.ts';

await runCommand(async () => {
  if (process.env[PACKAGES_PREBUILT_ENV] === '1') return 0;
  // A test says which app it is in, and a watcher which one it serves
  forgetCaller();
  const packages = stepsNamed('package:*');
  const runner = openRunner(STEPS);
  const stale = packages.flatMap((step) => {
    const why = runner.whyStale(step);
    return why ? [`  ${step.cwd}: ${why}`] : [];
  });
  if (stale.length === 0) return 0;
  const said = `These packages are not built from what is there now:\n${stale.join('\n')}`;
  if (process.argv.includes('--check')) throw new Refusal(`${said}\nTo build them: npm run packages:ensure`);
  console.log(said);
  using _lock = await holdCheckout('npm run packages:ensure');
  // Looked at again, since whoever held it may have built them
  return allPassed(await runSteps(openRunner(STEPS), packages, {})) ? 0 : 1;
});
