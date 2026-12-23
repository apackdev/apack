import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { loadedByThePool, spawnCallsIn, spawnSitesIn } from '../../../scripts/lib/process-spawns.ts';

/**
 * Which files in the pooled integration run start a subprocess, and how many times.
 *
 * The pool caps itself below one worker per core because half the cores is *faster* than all of them —
 * 48.2s against 52.4s, measured — and because subprocess compilers are what make a suite sensitive to a
 * machine that is already busy. The cap is a proxy: what needs bounding is concurrent processes and what
 * is bounded is test workers, so every spec pays for the ones that spawn. This is what keeps that count
 * from drifting up unnoticed.
 *
 * The question here is what a file *can do*: the names come from its own `child_process` import and a
 * spawn is a call of one of them (`scripts/lib/process-spawns.ts`). Nothing about what is being spawned is
 * read, because the cap is not about compilers specifically — a nested vitest costs more than a `tsc`.
 *
 * **A file is named for holding a call, not for reaching one**, so `_support/pack-builds.ts` appears once
 * rather than fanning out to its importers, most of which want the in-process `callCli` and never spawn.
 */

/**
 * Every spawn the pooled run makes, with why it is a subprocess rather than an in-process call.
 *
 * `calls` is recorded too, because "which files spawn" and "how much spawning" are different questions and
 * the cap is about the second: a sixth `spawnSync` in a file already listed here is exactly the creep this
 * exists to catch, and a file-level list would wave it through.
 */
const INVENTORY: Record<string, { calls: number; why: string }> = {
  'packages/internal-repo-checks/tests/bounded-spawn.integration.spec.ts': {
    calls: 1,
    why: 'a separate orchestrator process receives real signals so cancellation proves its whole child tree is reaped without signaling the test worker',
  },
  'packages/internal-repo-checks/tests/session.integration.spec.ts': {
    calls: 2,
    why: 'real Git worktrees verify separate files and indexes; the session command runs as a process to verify gate failures and exit codes',
  },
  'packages/apack-cli/tests/commands/bundled-cli.integration.spec.ts': {
    calls: 1,
    why: 'the bundle the packaged app carries is the subject, and only a process started on its bin loads it rather than the source',
  },
  'packages/apack-cli/tests/commands/scaffold.integration.spec.ts': {
    calls: 2,
    why: "the scaffolded pack's own toolchain as its author runs it: the build, whose process loads the pack's modules over the installed packages as the worker can't, and the pack's vitest",
  },
  'packages/apack-cli/tests/commands/add-extensions.integration.spec.ts': {
    calls: 1,
    why: 'vue-tsc, which needs the Vue language service that ts.createProgram is not; its two plain tsc spawns became the in-process typecheckPack',
  },
  'packages/apack-cli/tests/commands/app-install.integration.spec.ts': {
    calls: 1,
    why: 'macOS ditto creates real release-style ZIPs so installation verifies native extraction, executable permissions and bundle symlinks',
  },
  'packages/apack-cli/tests/default-pack/db.integration.spec.ts': {
    calls: 5,
    why:
      "the CLI's db command against a data dir: it opens LMDB and exits, and neither survives being run in the worker; "
      + "a process holding the database open to write, as a running app does, which one process can't be to itself; "
      + 'and one declaring a schema, and one resetting the data, after a repl opened, which a handle in this process would '
      + "not read as another's",
  },
  'packages/apack-cli/tests/build/pack-build.integration.spec.ts': {
    calls: 2,
    why: 'a build held midway while another starts, or killed there, which only a process can be; and one started with another NODE_ENV, which the modules read as they load',
  },
  'packages/apack-cli/tests/build/watch.integration.spec.ts': {
    calls: 1,
    why: 'the loop as `npm run dev` forks it: it answers over IPC, builds in children of its own and ends on a signal',
  },
  'packages/apack-cli/tests/commands/doctor.integration.spec.ts': {
    calls: 3,
    why: 'the command reads the home directory its process has, and following a log ends only with its process',
  },
  'packages/apack-cli/tests/_support/run-command.ts': {
    calls: 1,
    why: "the runner for process trees: the CLI and nested vitest, started off the worker's event loop with their process group stopped however they end",
  },
  'packages/apack-cli/tests/harness/harness-setup.integration.spec.ts': {
    calls: 1,
    why: 'a nested `vitest run`: the harness under test is what launches a run, so it cannot be the run that is launching it',
  },
  'packages/internal-repo-checks/tests/_support/repo-files.ts': {
    calls: 1,
    why:
      'git is the only thing that knows what is tracked, and tracked-ness is the subject: a walk of the '
      + 'tree cannot tell a committed file from a build output, which is the distinction every repo-wide '
      + 'guard reading this rests on. One call, shared by every spec that asks',
  },
  'packages/internal-repo-checks/tests/import-specifiers-script.integration.spec.ts': {
    calls: 2,
    why: 'check-import-specifiers run as a process, which is the thing the spec is about',
  },
};

describe('a subprocess in the integration pool is one that has to be', () => {
  const loaded = loadedByThePool(REPO_ROOT);

  it('reads a real population, so the cases below are about something', () => {
    expect(loaded.length, 'nothing was loaded, so every case here is vacuous').toBeGreaterThan(10);
    expect(
      loaded.some((file) => file.includes(`_support${path.sep}`)),
      'no support module was reached, so the import walk found nothing and a spawn behind one would be invisible',
    ).toBe(true);
  });

  it('names every spawn the pool makes, and how many', () => {
    const found = Object.fromEntries(spawnSitesIn(loaded, REPO_ROOT).map((site) => [site.file, site.count]));
    const expected = Object.fromEntries(Object.entries(INVENTORY).map(([file, { calls }]) => [file, calls]));
    expect(
      found,
      'a new subprocess makes the pooled run slower and more sensitive to a busy machine, and the '
        + 'worker cap is already paying for the ones there are. Make it in-process (typecheckPack, callCli) or '
        + 'record it here with the reason it cannot be',
    ).toEqual(expected);
  });

  // An exception naming a file that no longer spawns is text that reads as coverage. Both directions, because
  // a stale entry and a missing one fail differently and only one of them is loud
  it('lists no exception that has stopped applying', () => {
    for (const [file, { why }] of Object.entries(INVENTORY)) {
      expect(fs.existsSync(path.join(REPO_ROOT, file)), file).toBe(true);
      expect(spawnCallsIn(path.join(REPO_ROOT, file)).length, `${file} no longer spawns — drop its entry`).toBeGreaterThan(0);
      expect(why.length, `${file} needs a reason, not a name`).toBeGreaterThan(20);
    }
  });

  /**
   * The mutation, on the **input**. Its predecessor doctored the *expectation* — comparing the real answer
   * against `Object.keys(INVENTORY).slice(1)`, three entries against two — which is arithmetic that holds
   * whatever the detector does: it passed with the detector stubbed to return nothing.
   */
  it('fails when a file that spawns is dropped from the population', () => {
    const dropped = 'packages/apack-cli/tests/_support/run-command.ts';
    const whole = spawnSitesIn(loaded, REPO_ROOT).map((site) => site.file);
    expect(whole, 'the file this drops is not in the answer to begin with, so nothing is being mutated').toContain(dropped);

    const short = loaded.filter((file) => path.relative(REPO_ROOT, file) !== dropped);
    expect(short.length, 'nothing was dropped from the population').toBe(loaded.length - 1);

    // Against its own unmutated answer, not against the inventory: this case is about the answer following the
    // population, and comparing it to the recorded list would make it fire whenever that list is wrong
    expect(spawnSitesIn(short, REPO_ROOT).map((site) => site.file)).toEqual(whole.filter((file) => file !== dropped));
  });

  /** The four shapes the text-matching predecessor could not see, and the two it must not read as spawns */
  it.each([
    ['a literal binary', "import { execFileSync } from 'node:child_process';\nexecFileSync(x, ['--noEmit']);", 1],
    [
      'the binary hoisted to a const',
      "import { execFileSync } from 'node:child_process';\nconst TSC = j(B, 'tsc');\nexecFileSync(TSC, []);",
      1,
    ],
    ['an aliased import', "import { execFileSync as sh } from 'node:child_process';\nsh(a, b);", 1],
    ['the async execFile', "import { execFile } from 'node:child_process';\nawait execFile(a, b);", 1],
    [
      'a promisified execFile bound to a const',
      "import { execFile } from 'node:child_process';\nimport { promisify } from 'node:util';\nconst run = promisify(execFile);\nawait run(a, b);\nawait run(c, d);",
      2,
    ],
    [
      'a promisified execFile called inline',
      "import { execFile } from 'node:child_process';\nimport { promisify } from 'node:util';\nawait promisify(execFile)(a, b);",
      1,
    ],
    ['the process-tree runner', "import { runCommand } from '../_support/run-command.ts';\nawait runCommand(a, b, c);", 1],
    ['a namespace import', "import * as cp from 'node:child_process';\ncp.spawn(a, b);", 1],
    // The honest version of "a mention is not a spawn": this file has the import, which is the only way to
    // have the capability, and never calls it. Asserting it of a file with no import proves nothing, since
    // nothing past `boundFrom` would run
    ['an import with no call', "import { spawnSync } from 'node:child_process';\nexport const unused = 1;", 0],
    ['a same-named call from elsewhere', "import { spawnSync } from './local.ts';\nspawnSync(a, b);", 0],
  ])('reads %s', (_shape, source, expected) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spawn-shape-'));
    try {
      const file = path.join(dir, 'probe.ts');
      fs.writeFileSync(file, source);
      expect(spawnCallsIn(file)).toHaveLength(expected);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
