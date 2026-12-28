// `npm run spec`: runs the specs that could fail because of what you changed.
//
// Vitest finds them, by what each spec imports, directly or not. What a spec reads in another way it cannot see: a file
// it opens, a build made from a source, a program it starts. The steps of `npm run chain` say what each suite reads, so
// a run ends by naming the suites that read something it asked about and were not run for it. Which specs of a suite do
// that nothing says, so it says where they run.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PACKAGES_PREBUILT_ENV, packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { brokerNamedOrRefuse, openRunner, Refusal, runCommand } from './lib/run-steps.ts';
import { isUnder, readsFile, treePaths, withBinariesOf, withNeeds, type Step } from './lib/runner.ts';
import { STEPS, suiteOf, SUITES, type Suite } from './lib/steps.ts';
import { runWatched } from './lib/watched-spawn.ts';

/** How many specs a part of a name may stand for */
const FEW = 4;

const HELP = `npm run spec [-- targets] [vitest's options]

  npm run spec                        the specs that import what you changed and did not commit
  npm run spec -- <source file>       the specs that import it, in every workspace; a directory is every file in it
  npm run spec -- <spec>              that spec, and of a directory that holds specs every one
  npm run spec -- <part of a name>    the specs called that. More than ${FEW} are listed and not run
  npm run spec -- ... -t 'a case'     from the first option that is not one of these, everything goes to vitest

  --changed <commit>   what changed since that commit rather than since the last
  --full               also every suite that reads what changed in another way than by importing it (npm run spec:full)
  --dry                name the specs, and run nothing (npm run spec:dry)
  --no-bail            go on with the next suites after one has failed
  --passWithNoTests    no spec having run is no failure, for a run beside other checks (npm run check)

Exit codes: 1 a spec failed, 2 it could not tell what to run, 3 no spec ran, so nothing is known.`;

const isSpec = (file: string) => file.endsWith('.spec.ts');
const isImported = (file: string) => /\.([cm]?[jt]sx?|vue|css|json)$/.test(file);
const listed = (files: Iterable<string>) => [...files].map((file) => `  ${file}`).join('\n');
const quoted = (args: readonly string[]) =>
  args.map((arg) => (/^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`)).join(' ');

function readArguments() {
  const own = { '--full': false, '--dry': false, '--help': false, '--no-bail': false, '--passWithNoTests': false };
  const targets: string[] = [];
  const args = process.argv.slice(2);
  let since: string | undefined;
  for (;;) {
    if (args.length === 0 || (args[0]!.startsWith('-') && !(args[0]! in own) && args[0] !== '--changed')) break;
    const arg = args.shift()!;
    if (arg in own) own[arg as keyof typeof own] = true;
    else if (arg !== '--changed') targets.push(arg);
    else if (!(since = args.shift())) throw new Refusal(`--changed takes a commit\n\n${HELP}`);
  }
  return {
    full: own['--full'],
    dry: own['--dry'],
    help: own['--help'],
    bail: !own['--no-bail'],
    noneIsFine: own['--passWithNoTests'],
    since,
    targets,
    options: args,
  };
}

/** The files that differ from a commit, and those git does not know yet. One that is gone is imported by nothing */
function changedSince(commit: string): string[] {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
  const files = [...git('diff', '--name-only', '-z', commit), ...git('ls-files', '--others', '--exclude-standard', '-z')];
  return files.filter((file) => fs.existsSync(path.join(REPO_ROOT, file)));
}

/** The files a target names: a file, those in a directory, or the specs that are called so */
function resolveTarget(target: string, all: readonly string[]): string[] {
  const file = path.relative(REPO_ROOT, path.resolve(target));
  if (fs.existsSync(path.join(REPO_ROOT, file))) {
    const inside = all.filter((each) => isUnder(each, file));
    return inside.some(isSpec) ? inside.filter(isSpec) : inside;
  }
  const nameOf = (spec: string) => path.basename(spec, '.spec.ts');
  const called = [
    (spec: string) => nameOf(spec) === target,
    (spec: string) => nameOf(spec).includes(target),
    (spec: string) => spec.includes(target),
  ]
    .map((reading) => all.filter(isSpec).filter(reading))
    .find((found) => found.length > 0);
  if (!called) throw new Refusal(`There is no file ${target}, and no spec has it in its name`);
  if (called.length > FEW) throw new Refusal(`${called.length} specs are called ${target}. Name one of them:\n${listed(called)}`);
  return called;
}

/** Whether a suite's specs could import a file, so that vitest finds the ones that do */
const imports = (suite: Suite, file: string) =>
  isImported(file) && readsFile(suite.step, file) && !suite.besides.some((input) => isUnder(file, input));

/** One vitest: suites that resolve the packages alike share it. With `related` it looks for the specs that import `files` */
interface Run {
  readonly suites: readonly Suite[];
  readonly related: boolean;
  readonly files: readonly string[];
}

/** The runs that answer for `files`, specs and others */
function planRuns(files: readonly string[]): Run[] {
  const specs = Map.groupBy(files.filter(isSpec), suiteOf);
  const ofHost = SUITES.filter(({ ofPack }) => !ofPack);
  const pools = [SUITES.filter(({ ofPack }) => ofPack), ofHost.filter(({ half }) => half === 'unit')].map((suites): Run => {
    const imported = files.filter((file) => !isSpec(file) && suites.some((suite) => imports(suite, file)));
    const asked = [...suites.flatMap((suite) => specs.get(suite) ?? []), ...imported];
    return { suites: suites.filter((suite) => asked.some((file) => imports(suite, file))), related: imported.length > 0, files: asked };
  });
  const others = ofHost
    .filter(({ half }) => half !== 'unit')
    .map((suite) => ({
      suites: [suite],
      related: false,
      files: specs.get(suite) ?? [],
    }));
  return [...pools, ...others].filter((run) => run.files.length > 0);
}

/** Where a run's vitest starts, and the arguments that choose its configuration and projects */
function vitestOf({ suites }: Run): { cwd: string; choice: string[]; withSource: boolean } {
  const { half, ofPack, cwd, config } = suites[0]!;
  const projects = suites.flatMap(({ project }) => ['--project', project]);
  if (ofPack) return { cwd, choice: ['--config', config, ...projects], withSource: false };
  if (half !== 'unit') return { cwd, choice: ['--config', config], withSource: true };
  // The root's configuration has the unit specs of every workspace that resolves source, each a project of its name
  return { cwd: '.', choice: projects, withSource: true };
}

/** How a run ended: whether it passed, how many specs it had, and how many of their cases ran */
interface Ended {
  readonly passed: boolean;
  readonly specs: number;
  readonly cases: number;
}

async function runVitest(run: Run, options: readonly string[]): Promise<Ended> {
  const { cwd, choice, withSource } = vitestOf(run);
  using temporary = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'apack-spec-'));
  const report = path.join(temporary.path, 'report.json');
  const { code } = await runWatched(
    [
      ...(withSource ? (['node', path.join(REPO_ROOT, 'scripts/with-source.mjs'), 'vitest'] as const) : (['vitest'] as const)),
      ...(run.related ? ['related', '--run'] : ['run']),
      ...choice,
      ...(options.some((option) => option.startsWith('--reporter')) ? [] : ['--reporter=default']),
      '--reporter=json',
      `--outputFile.json=${report}`,
      ...run.files.map((file) => path.join(REPO_ROOT, file)),
      ...options,
    ],
    { cwd: path.join(REPO_ROOT, cwd), env: { ...withBinariesOf(REPO_ROOT), [PACKAGES_PREBUILT_ENV]: '1' } },
  );
  if (!fs.existsSync(report)) return { passed: false, specs: 0, cases: 0 };
  const { testResults, numPassedTests, numFailedTests } = JSON.parse(fs.readFileSync(report, 'utf8')) as {
    testResults: unknown[];
    numPassedTests: number;
    numFailedTests: number;
  };
  return { passed: code === 0, specs: testResults.length, cases: numPassedTests + numFailedTests };
}

/** The specs a run would run */
async function specsOf(run: Run): Promise<string[]> {
  if (!run.related) return [...run.files];
  const { cwd, choice } = vitestOf(run);
  const { createVitest, parseCLI } = await import('vitest/node');
  const files = run.files.map((file) => path.join(REPO_ROOT, file));
  const { options } = parseCLI(['vitest', 'related', '--run', ...choice, ...files]);
  const vitest = await createVitest('test', { ...options, root: path.join(REPO_ROOT, cwd), watch: false });
  try {
    return (await vitest.getRelevantTestSpecifications()).map((spec) => path.relative(REPO_ROOT, spec.moduleId)).sort();
  } finally {
    await vitest.close();
  }
}

/** The suites that read one of `files` in a way the runs did not cover: through a build, from disk, or by starting it */
const notCovered = (files: readonly string[], runs: readonly Run[]): Step[] =>
  STEPS.filter((step) => {
    if (!step.name.startsWith('test:')) return false;
    const run = runs.find(({ suites }) => suites.some((suite) => suite.step === step));
    const suite = SUITES.find((each) => each.step === step);
    const reads = withNeeds([step], STEPS);
    return files.some((file) => !(run && imports(suite!, file)) && reads.some((each) => readsFile(each, file)));
  });

/** Runs a command that is not vitest's own, of which only its end is known: one that passed ran something */
async function runCommandLine(line: string, specs = 1): Promise<Ended> {
  const { code } = await runWatched(line, { cwd: REPO_ROOT, env: withBinariesOf(REPO_ROOT) });
  return { passed: code === 0, specs, cases: specs };
}

await runCommand(async () => {
  const { full, dry, help, bail, noneIsFine, since, targets, options } = readArguments();
  if (help) {
    console.log(HELP);
    return 0;
  }
  const all = treePaths(REPO_ROOT);
  const files = targets.length > 0 ? [...new Set(targets.flatMap((target) => resolveTarget(target, all)))] : changedSince(since ?? 'HEAD');
  const runs = planRuns(files);
  // One of the app's own specs runs when it is named, not when it was only changed: it starts the app
  const ofApp = files.filter((file) => targets.length > 0 && isSpec(file) && isUnder(file, 'tests/e2e'));
  const run = new Set([...runs.flatMap((each) => each.files.filter(isSpec)), ...ofApp]);
  const others = notCovered(
    files.filter((file) => !run.has(file)),
    runs,
  ).map((step) => step.name);
  const suites = full ? others.filter((name) => SUITES.some(({ step }) => step.name === name)) : [];

  const ended: Ended[] = [];
  if (dry) {
    // What a spec of the pack imports is told by the packages as they are built
    if (runs.some(({ suites: [suite] }) => suite!.ofPack)) {
      await packagesBuiltOrRefuse().catch((error: Error) => {
        throw new Refusal(error.message);
      });
    }
    const planned = await Promise.all(
      runs.map(async (each) => ({ of: [...new Set(each.suites.map(({ cwd }) => cwd))].join(', '), specs: await specsOf(each) })),
    );
    for (const { of, specs } of [...planned, { of: 'the app', specs: ofApp }].filter((each) => each.specs.length > 0)) {
      console.log(`${specs.length} of ${of}\n${listed(specs)}`);
      ended.push({ passed: true, specs: specs.length, cases: specs.length });
    }
  } else {
    const steps = [
      ...runs.map((each) => () => runVitest(each, options)),
      ...(ofApp.length > 0 ? [() => runCommandLine(`npm run test:e2e -- ${quoted([...ofApp, ...options])}`, ofApp.length)] : []),
      ...(suites.length > 0 ? [() => runCommandLine(`node scripts/chain.ts --only ${quoted([suites.join(',')])}`)] : []),
    ];
    brokerNamedOrRefuse();
    const runner = openRunner(STEPS);
    // A spec that resolves the published packages, or starts the built command, would otherwise test an older build
    if (runs.length > 0 && !(await runCommandLine('npm run --silent packages:ensure')).passed) return 1;
    for (const step of steps) {
      ended.push(await step());
      if (bail && !ended.at(-1)!.passed) break;
    }
    const failed = runs.filter((_, at) => ended[at]?.passed === false).flatMap(({ suites: those }) => those.map((suite) => suite.step));
    for (const { step, why } of runner.staleNeedsOf(failed).filter((stale) => !stale.step.name.startsWith('package:')))
      console.log(`They read what ${step.name} built, maybe before this: ${why}. To build it: npm run chain -- --only ${step.name}`);
  }

  const total = (count: 'specs' | 'cases') => ended.reduce((sum, each) => sum + each[count], 0);
  if (files.length === 0) console.log('Nothing changed');
  else if (total('specs') === 0) console.log(`No spec imports ${files.length === 1 ? files[0] : 'any of it'}`);
  else if (total('cases') === 0) console.log('None of their cases ran');
  if (runs.some(({ related }) => related))
    console.log('Of a suite, only the specs that import it run here. One that opens or starts it runs in `npm run chain`');
  const left = others.filter((name) => !suites.includes(name));
  if (left.length > 0) console.log(`Not run, though they read it in another way:\n  npm run chain -- --only ${quoted([left.join(',')])}`);
  if (ended.some((each) => !each.passed)) return 1;
  // That nothing ran is an answer only where no spec could have said anything
  return noneIsFine || total('cases') > 0 || (targets.length === 0 && others.length === 0) ? 0 : 3;
});
