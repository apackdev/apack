// Runs steps in dependency order, each only when something it reads has changed. `scripts/chain.ts` is the command
// over it and `steps.ts` the steps; nothing here knows what they are.
//
// **A step's key is the content of what it reads**, with its command and the Node it runs on. Git already holds an id
// for the content of every file that has not changed, so an unchanged tree costs two git commands and reads no file.
// What another step built is read from disk once that step is done, so a rebuild that wrote the same bytes runs nothing
// after it.
//
// **A pass is recorded under its key, and only a pass**: a step that failed, was ended or read a file that changed
// while it ran leaves nothing. The records of checks are where every worktree of the repository finds them, so what
// passed in one does not run again in another. A build is of use only where its files are, so each checkout keeps its
// own record of those, and passes over one only while what it built is on disk, unchanged.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { runWatched } from './watched-spawn.ts';

export interface Step {
  readonly name: string;
  /** Its command line, run as npm runs a script: by a shell, with the repository's binaries on the path */
  readonly run: string;
  /** The directory it runs in, from the repository's root, which is where it runs without one */
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
  /**
   * The files and directories it reads, from the repository's root, which `.` is. A directory is every file in it that
   * git knows; what git ignores is read only where it is another step's output, named as such or by something inside
   * it, and the step then runs after the one that writes it.
   */
  readonly inputs: readonly string[];
  /** Which of the files in `inputs` it reads, where that is not every one */
  readonly reads?: (file: string) => boolean;
  /** Files it opens where a build of them is among `inputs`, so that a change there which matters moves that build */
  readonly sourcesOfInputs?: readonly string[];
  /** The directories it builds, which git ignores */
  readonly outputs?: readonly string[];
  /** The directories its tests make anew for what a failure is looked into with, such as a trace or the app's log */
  readonly leaves?: readonly string[];
  /** Steps it waits for though it reads nothing of theirs, such as one that writes in the same place */
  readonly after?: readonly string[];
  /** How many cores it can keep busy, one unless it says. It makes do with half of them */
  readonly cores?: number;
  /** The option that tells its command how many it got, for a tool that starts a process for each: `--maxWorkers` */
  readonly coresOption?: string;
  /** `false` for one that cannot be sealed, since it starts a program with a sandbox of its own */
  readonly sealed?: false;
}

/** What a run is over */
export interface Checkout {
  readonly root: string;
  /** Where every worktree of the repository records the checks that passed, by key */
  readonly passes: string;
  /** Where this checkout keeps what each step read, and built, when it last passed here */
  readonly here: string;
  /** What decides every result besides the files a step names */
  readonly environment?: string;
  /** What decides that of a check besides, and of no step that builds something (`outputs`) */
  readonly checkEnvironment?: string;
  /** What each step is told besides its own `env`, which decides nothing */
  readonly env?: Readonly<Record<string, string>>;
}

/** How a step ended, or that it did not have to run */
export interface Result {
  readonly step: Step;
  readonly state: 'cached' | 'passed' | 'failed' | 'changed while it ran';
  readonly seconds: number;
  readonly cpuSeconds: number;
  readonly log?: string;
  /** The files that changed while it ran */
  readonly changed?: readonly string[];
}

/** Each file read, by path, with the id of its content */
type Files = ReadonlyMap<string, string>;

/** What a step left here when it last passed */
interface LastPass {
  readonly key: string;
  readonly inputs: Readonly<Record<string, string>>;
  readonly outputs?: string;
}

export const isUnder = (file: string, dir: string): boolean => dir === '.' || file === dir || file.startsWith(`${dir}/`);

/** This process's environment, with the repository's installed commands on the path, as npm gives a script */
export const withBinariesOf = (root: string): NodeJS.ProcessEnv => ({
  ...process.env,
  PATH: `${path.join(root, 'node_modules', '.bin')}${path.delimiter}${process.env.PATH}`,
});

const git = (root: string, args: readonly string[], input?: string) =>
  execFileSync('git', ['--no-optional-locks', ...args], { cwd: root, input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

/** The path of every file of the working tree that git does not ignore, untracked ones too. No file is read */
export const treePaths = (root: string): string[] =>
  git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
    .split('\0')
    .filter((file) => file !== '' && fs.existsSync(path.join(root, file)));

/** Those files, each with the id of its content. Only a changed file is read */
export function treeFiles(root: string): Files {
  const files = new Map<string, string>();
  for (const entry of git(root, ['ls-files', '--stage', '-z']).split('\0')) {
    const [meta, file] = entry.split('\t');
    if (file !== undefined) files.set(file, meta!.split(' ')[1]!);
  }
  const changed: string[] = [];
  for (const entry of git(root, ['status', '--porcelain', '-z', '--untracked-files=all', '--no-renames']).split('\0')) {
    const file = entry.slice(3);
    if (file === '') continue;
    if (fs.statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile()) changed.push(file);
    else files.delete(file);
  }
  if (changed.length > 0) {
    const ids = git(root, ['hash-object', '--stdin-paths'], changed.join('\n')).trim().split('\n');
    changed.forEach((file, at) => files.set(file, ids[at]!));
  }
  return files;
}

/** The ids of files outside git, each with the state of the file it was read at */
const readIds = new Map<string, { readonly at: string; readonly id: string }>();

/** What a step built at `input`, a directory or one file, from disk. A file is read again only when it was written since */
export function builtFiles(root: string, input: string): [string, string][] {
  const from = path.join(root, input);
  if (!fs.existsSync(from)) return [];
  const files = fs.statSync(from).isFile()
    ? [from]
    : fs
        .readdirSync(from, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name));
  return files.map((file) => {
    const { mtimeMs, ctimeMs, size, ino } = fs.statSync(file);
    const at = [mtimeMs, ctimeMs, size, ino].join(' ');
    let known = readIds.get(file);
    if (known?.at !== at) {
      known = { at, id: createHash('sha1').update(fs.readFileSync(file)).digest('hex') };
      readIds.set(file, known);
    }
    return [path.relative(root, file).split(path.sep).join('/'), known.id];
  });
}

const digest = (parts: Iterable<string>) => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part).update('\0');
  return hash.digest('hex');
};

const inPathOrder = (files: Iterable<readonly [string, string]>) => [...files].sort(([a], [b]) => (a < b ? -1 : 1));

/** The paths two readings differ in */
export const differing = (before: Files, after: Files): string[] =>
  [...new Set([...before.keys(), ...after.keys()])].filter((file) => before.get(file) !== after.get(file)).sort();

/** Whether `step` says it reads a file that git knows */
export const readsFile = (step: Step, file: string): boolean =>
  step.inputs.some((input) => isUnder(file, input)) && (step.reads?.(file) ?? true);

/** The steps `step` runs after: those it names, and those that build what it reads */
export const needsOf = (step: Step, steps: readonly Step[]): Step[] =>
  steps.filter(
    (other) =>
      other !== step
      && (step.after?.includes(other.name) || other.outputs?.some((output) => step.inputs.some((input) => isUnder(input, output)))),
  );

/** `named` with every step they need, in an order that respects it. Throws on a circle */
export function withNeeds(named: readonly Step[], steps: readonly Step[]): Step[] {
  const ordered = new Set<Step>();
  const open = new Set<Step>();
  const visit = (step: Step) => {
    if (ordered.has(step)) return;
    if (open.has(step)) throw new Error(`${step.name} needs itself, through ${[...open].map((each) => each.name).join(', ')}`);
    open.add(step);
    needsOf(step, steps).forEach(visit);
    open.delete(step);
    ordered.add(step);
  };
  named.forEach(visit);
  return [...ordered];
}

export class Runner {
  readonly #steps: readonly Step[];
  readonly #at: Checkout;
  #tree: Files;

  constructor(steps: readonly Step[], at: Checkout) {
    this.#steps = steps;
    this.#at = at;
    this.#tree = treeFiles(at.root);
    for (const dir of [at.passes, at.here]) fs.mkdirSync(dir, { recursive: true });
  }

  /** What `step` reads as it is now: git's files, and from disk what other steps built */
  inputsOf(step: Step): Files {
    const outputs = this.#steps.filter((other) => other !== step).flatMap((other) => other.outputs ?? []);
    const built = step.inputs.filter((input) => outputs.some((output) => isUnder(input, output)));
    return new Map(
      inPathOrder([
        ...[...this.#tree].filter(([file]) => readsFile(step, file)),
        ...built.flatMap((input) => builtFiles(this.#at.root, input)).filter(([file]) => step.reads?.(file) ?? true),
      ]),
    );
  }

  #keyOf(step: Step, inputs: Files): string {
    const { run, cwd = '', env = {} } = step;
    const node = [process.version, process.platform, process.arch];
    const environment = [this.#at.environment, step.outputs ? undefined : this.#at.checkEnvironment].map((each) => each ?? '');
    return digest([run, cwd, JSON.stringify(env), ...node, ...environment, ...[...inputs].flat()]);
  }

  #outputsOf(step: Step): string | undefined {
    return step.outputs && digest(inPathOrder(step.outputs.flatMap((dir) => builtFiles(this.#at.root, dir))).flat());
  }

  #lastFile(step: Step): string {
    return path.join(this.#at.here, `${fileName(step)}.json`);
  }

  #lastPass(step: Step): LastPass | undefined {
    try {
      return JSON.parse(fs.readFileSync(this.#lastFile(step), 'utf8')) as LastPass;
    } catch {
      return undefined;
    }
  }

  /** Whether `step` passed on exactly what it reads now, and what it built is still here */
  #hasPassed(step: Step, key: string): boolean {
    if (step.outputs === undefined) return fs.existsSync(path.join(this.#at.passes, key));
    const last = this.#lastPass(step);
    return last?.key === key && last.outputs === this.#outputsOf(step);
  }

  #record(step: Step, key: string, inputs: Files): void {
    const last: LastPass = { key, inputs: Object.fromEntries(inputs), outputs: this.#outputsOf(step) };
    fs.writeFileSync(this.#lastFile(step), JSON.stringify(last));
    // Its name says everything; what is in it is for whoever wonders what a file here is
    if (step.outputs === undefined) fs.writeFileSync(path.join(this.#at.passes, key), `${step.name} ${new Date().toISOString()}\n`);
  }

  /**
   * A macOS sandbox in which `step` can read what it says it reads, what it builds and what is installed, and whatever
   * it starts is refused any other file of the repository
   */
  #sandboxFor(step: Step): string {
    const { root } = this.#at;
    const rule = (verdict: 'allow' | 'deny', kind: 'subpath' | 'literal', files: Iterable<string>) => {
      const paths = [...files].map((file) => `(${kind} ${JSON.stringify(path.join(root, file))})`);
      return paths.length === 0 ? '' : `(${verdict} file-read-data ${paths.join(' ')})`;
    };
    const opened = [...step.inputs, ...(step.sourcesOfInputs ?? [])];
    const outputs = this.#steps.flatMap((other) => other.outputs ?? []);
    const built = [...(step.outputs ?? []), ...step.inputs.filter((input) => outputs.some((output) => isUnder(input, output)))];
    // What a bundler or a glob lists on the way to a file it may read
    const above = new Set(
      [...opened, ...built].flatMap((file) => file.split('/').map((_, depth, parts) => parts.slice(0, depth).join('/'))),
    );
    const leftOut = [...this.#tree.keys()].filter((file) => step.inputs.some((input) => isUnder(file, input)) && !readsFile(step, file));
    // The last rule that matches decides
    return [
      '(version 1) (allow default)',
      rule('deny', 'subpath', ['.']),
      rule('allow', 'literal', above),
      // What is installed, and what a build and a test make for themselves
      '(allow file-read-data (regex #"/(node_modules|\\.git|\\.apack|\\.temp)(/|$)"))',
      rule('allow', 'subpath', opened),
      rule('deny', 'subpath', outputs),
      rule('allow', 'subpath', built),
      rule('deny', 'literal', leftOut),
      // None works inside a sandbox: what reads the processes is another user's program, no sandbox makes another, and git
      // looks into every directory to say what changed
      '(allow process-exec* (literal "/bin/ps") (literal "/usr/bin/sandbox-exec") (regex #"/bin/git$") (with no-sandbox))',
    ].join('\n');
  }

  /** Why `step` has to run, or nothing when it does not */
  whyStale(step: Step): string | undefined {
    const inputs = this.inputsOf(step);
    if (this.#hasPassed(step, this.#keyOf(step, inputs))) return undefined;
    const last = this.#lastPass(step);
    if (last === undefined) return 'it has not passed here yet';
    const changed = differing(new Map(Object.entries(last.inputs)), inputs);
    if (changed.length > 0)
      return `${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ` and ${changed.length - 3} more` : ''} changed`;
    return step.outputs && last.outputs !== this.#outputsOf(step)
      ? 'what it built is gone or changed'
      : 'its command, Node or the environment changed';
  }

  /** The steps that build what `named` read and have to run again before it is what their source says, each with why */
  staleNeedsOf(named: readonly Step[]): { readonly step: Step; readonly why: string }[] {
    const needed = withNeeds(named, this.#steps).filter((step) => !named.includes(step));
    return needed.flatMap((step) => {
      const why = this.whyStale(step);
      return why === undefined ? [] : [{ step, why }];
    });
  }

  /** Runs one step, unless it has passed on what it reads now */
  async #runStep(step: Step, options: { width: number; force: boolean; sealed: boolean; logs: string }): Promise<Result> {
    const inputs = this.inputsOf(step);
    const key = this.#keyOf(step, inputs);
    if (!options.force && this.#hasPassed(step, key)) {
      // Written again, so a pass that is still of use is never taken for an old one
      this.#record(step, key, inputs);
      return { step, state: 'cached', seconds: 0, cpuSeconds: 0 };
    }
    // Not before a step runs, so a run with nothing to do leaves no empty directory among those that are kept
    fs.mkdirSync(options.logs, { recursive: true });
    const log = path.join(options.logs, `${fileName(step)}.log`);
    const file = fs.openSync(log, 'w');
    // Said on its command line and not in its environment, which all that it starts would have too
    const run = step.coresOption ? `${step.run} ${step.coresOption}=${options.width}` : step.run;
    fs.writeSync(file, `$ ${run}${step.cwd ? `   (in ${step.cwd})` : ''}\n`);
    let command: string | [string, ...string[]] = run;
    if (options.sealed && step.sealed !== false) {
      const profile = path.join(options.logs, `${fileName(step)}.sb`);
      fs.writeFileSync(profile, this.#sandboxFor(step));
      command = ['sandbox-exec', '-f', profile, '/bin/sh', '-c', run];
    }
    const writtenAt = (dir: string) => fs.statSync(path.join(this.#at.root, dir), { throwIfNoEntry: false })?.mtimeMs;
    const leaves = (step.leaves ?? []).map((dir) => ({ dir, before: writtenAt(dir) }));
    const { code, ...took } = await runWatched(command, {
      cwd: path.join(this.#at.root, step.cwd ?? '.'),
      env: { ...withBinariesOf(this.#at.root), ...this.#at.env, ...step.env },
      output: (chunk) => fs.appendFileSync(file, chunk),
    });
    for (const { dir, before } of code === 0 ? [] : leaves) {
      // As old as before it ran, so it never came to making it anew, and what is in there is an earlier run's
      if (writtenAt(dir) === before) continue;
      const kept = path.join(options.logs, fileName(step), dir);
      fs.cpSync(path.join(this.#at.root, dir), kept, { recursive: true });
      fs.writeSync(file, `Kept: ${path.relative(this.#at.root, kept)}\n`);
    }
    fs.closeSync(file);
    if (code !== 0) return { step, state: 'failed', ...took, log };
    this.#tree = treeFiles(this.#at.root);
    const changed = differing(inputs, this.inputsOf(step));
    if (changed.length > 0) return { step, state: 'changed while it ran', ...took, log, changed };
    this.#record(step, key, inputs);
    return { step, state: 'passed', ...took, log };
  }

  /**
   * Runs `named` and what they need, beside each other as far as `cores` answers there is room. Once one has failed no
   * other starts, and those running are waited for; with `keepGoing` only what needs the failed one does not start.
   */
  async run(
    named: readonly Step[],
    {
      cores,
      force = false,
      keepGoing = false,
      sealed = false,
      logs,
      onEnd,
    }: {
      /** How many cores to keep busy. It is asked again each time a step has ended, not for each of those that wait */
      readonly cores: () => number;
      /** Runs every step, whether or not it has passed */
      readonly force?: boolean;
      /** Goes on after a failure with everything that does not need what failed */
      readonly keepGoing?: boolean;
      /** Lets a step read only what it says it reads, so one that says too little fails. On macOS alone */
      readonly sealed?: boolean;
      /** The directory each step's output is written to, in a file of its own */
      readonly logs: string;
      readonly onEnd: (result: Result) => void;
    },
  ): Promise<Result[]> {
    const waiting = new Set(withNeeds(named, this.#steps));
    const running = new Map<Step, { width: number; ended: Promise<void> }>();
    const done = new Map<Step, Result>();
    const hasFailed = (step: Step) => done.get(step)?.state === 'failed';
    const isReady = (step: Step) => needsOf(step, this.#steps).every((need) => done.has(need) && !hasFailed(need));

    for (;;) {
      const stop = !keepGoing && [...done.keys()].some(hasFailed);
      const all = cores();
      for (const step of stop ? [] : [...waiting].filter(isReady)) {
        const free = all - [...running.values()].reduce((sum, each) => sum + each.width, 0);
        const wanted = Math.min(step.cores ?? 1, all);
        // One that wants more than there is still runs, once nothing else does
        if (running.size > 0 && free < wanted / 2) continue;
        const width = Math.max(1, Math.min(wanted, free));
        waiting.delete(step);
        const ended = this.#runStep(step, { width, force, sealed, logs }).then((result) => {
          running.delete(step);
          done.set(step, result);
          onEnd(result);
        });
        running.set(step, { width, ended });
      }
      if (running.size === 0) return [...done.values()];
      await Promise.race([...running.values()].map((each) => each.ended));
    }
  }
}

const fileName = (step: Step) => step.name.replaceAll(':', '-');
