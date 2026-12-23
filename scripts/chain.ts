#!/usr/bin/env node
// `npm run chain`: runs the builds and checks in `lib/steps.ts`, each only when something it reads has changed. How a
// step is known to have passed is in `lib/runner.ts`.
import * as path from 'node:path';
import { parseArgs } from 'node:util';
import { holdExclusiveLockWaiting } from '@apackdev/host/exclusive-lock';
import { allPassed, HERE, openRunner, Refusal, runCommand, runSteps } from './lib/run-steps.ts';
import { needsOf, withNeeds, type Runner, type Step } from './lib/runner.ts';
import { STEPS } from './lib/steps.ts';

const HELP = `npm run chain [-- options]

Runs the repository's builds and checks in dependency order, each only when something it reads has changed since it
last passed, here or in another worktree. What each step printed is in a file of its own, which a failure names.

  --only <steps>  only these and what they need: names with commas between, * for any part of one, and ! in front
                  of what to leave out: --only 'typecheck:*,lint:check' or --only '!test:e2e'
  --all           run them whether or not they have passed
  --dry           say what would run and why, and run nothing
  --keep-going    after a failure, run everything that does not need what failed
  --cores <n>     keep at most n cores busy: without it all of them, shared with the runs of other worktrees
  --sealed        on a Mac, refuse each step any file of the repository that \`lib/steps.ts\` does not say it reads:
                  what proves an input was not forgotten there. Not the steps that start the app

Steps: ${STEPS.map((step) => step.name).join(', ')}`;

function readOptions() {
  try {
    const { cores, ...options } = parseArgs({
      options: {
        only: { type: 'string', default: '*' },
        all: { type: 'boolean', default: false },
        dry: { type: 'boolean', default: false },
        'keep-going': { type: 'boolean', default: false },
        cores: { type: 'string' },
        sealed: { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
    }).values;
    if (cores !== undefined && !/^[1-9]\d*$/.test(cores)) throw new Error(`--cores takes a number of cores, not ${cores}`);
    return { ...options, cores: cores === undefined ? undefined : Number(cores) };
  } catch (error) {
    throw new Refusal(`${(error as Error).message}\n\n${HELP}`);
  }
}

/** The steps `--only` names, each rule applied to what those before it chose */
function named(only: string): Step[] {
  const rules = only.split(',').map((rule) => rule.trim());
  const chosen = new Set<Step>(rules[0]!.startsWith('!') ? STEPS : []);
  for (const rule of rules) {
    const name = new RegExp(`^${rule.replace(/^!/, '').replaceAll('*', '.*')}$`);
    const matched = STEPS.filter((step) => name.test(step.name));
    if (matched.length === 0) throw new Refusal(`No step is called ${rule}. Steps: ${STEPS.map((step) => step.name).join(', ')}`);
    for (const step of matched) {
      if (rule.startsWith('!')) chosen.delete(step);
      else chosen.add(step);
    }
  }
  return STEPS.filter((step) => chosen.has(step));
}

/** What `--dry` prints: each step with why it would run */
function plan(runner: Runner, steps: readonly Step[], all: boolean): string {
  const runs = new Set<Step>();
  const lines = steps.map((step) => {
    const why = all ? 'asked for with --all' : runner.whyStale(step);
    const after = needsOf(step, STEPS).filter((need) => runs.has(need));
    if (why === undefined && after.length === 0) return `  passed  ${step.name}`;
    runs.add(step);
    return why
      ? `  runs    ${step.name}: ${why}`
      : `  may run ${step.name}: if ${after.map((need) => need.name).join(' or ')} builds something else`;
  });
  return `${lines.join('\n')}\n${runs.size} of ${steps.length} steps would run`;
}

await runCommand(async () => {
  const { help, only, dry, all, cores, sealed, 'keep-going': keepGoing } = readOptions();
  if (help) {
    console.log(HELP);
    return 0;
  }
  const steps = named(only);
  if (dry) {
    console.log(plan(openRunner(STEPS), withNeeds(steps, STEPS), all));
    return 0;
  }
  // One at a time in a checkout: two would build into the same directories
  using _lock = await holdExclusiveLockWaiting({
    file: path.join(HERE, 'lock'),
    what: ['npm run chain', ...process.argv.slice(2)].join(' '),
    wait: true,
    onWait: (holder) => console.log(`Waiting for ${holder}, which is at work in this checkout`),
    refuse: (holder) => new Refusal(`${holder} holds this checkout and has stopped working`),
  });
  const results = await runSteps(openRunner(STEPS), steps, { cores, force: all, keepGoing, sealed });
  const notRun = withNeeds(steps, STEPS).filter((step) => !results.some((result) => result.step === step));
  if (notRun.length > 0) console.log(`Not run after that: ${notRun.map((step) => step.name).join(', ')}`);
  return allPassed(results) ? 0 : 1;
});
