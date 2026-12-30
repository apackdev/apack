// apack db, offline, against temp data dirs: each command's output and changes, the refusals while an app runs on the
// data dir, and the dry runs of the commands that replace or delete data
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { boundEars, destroy, trash, untypedCreate, untypedLink, untypedUpdate, type EARS } from '@apackdev/sdk/ears';
import {
  findDatabaseWriter,
  holdDatabaseWriteLock,
  inspectDatabase,
  openAppDatabase,
  openDatabaseStore,
  readInstalledSchema,
} from '@apackdev/host/database';
import { runHistoryAt } from '../_support/run-history.ts';
import { databaseBackupStore, exportDatabase } from '@apackdev/host/backup';
import { DATABASE_FORMAT, openDatabase } from '@elmdb/ears/database';
import { createSecretsStore, memoryKeyVault } from '@apackdev/host/secrets';
import { _appDataPaths, _appDirOf, appDataDirFor, resolveAppEnvironment } from '@apackdev/sdk/utils';
import type { FeatureManifest } from '@apackdev/sdk/framework';
import { db } from '../../src/commands/db/index.ts';
import { parseDbArgs } from '../../src/commands/db/target.ts';
import { dbRepl } from '../../src/commands/db/repl.ts';
import { mintProfile, openProfile } from '../../src/app/profiles.ts';
import type { CliDirs } from '../../src/app/pack-host.ts';
import { writeBuild } from '@apackdev/host/testing/builds';
import { serveToolApp } from '@apackdev/host/testing/tool-app';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { settles } from '@apackdev/sdk/testing/waiting';

// `--profile` resolves a name through the CLI's own data dir, which is the real one on this machine.
// Pointing it at a temp tree is the only way to test the lookup without reading whatever profiles the
// author happens to have.
let cliTree: CliDirs;
vi.mock('../../src/app/pack-host', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/app/pack-host.ts')>()),
  cliDirs: () => cliTree,
}));

const DEFAULT_SETUP_DIST = path.resolve(import.meta.dirname, '..', '..', '..', 'default-setup', 'dist');

const dirs: string[] = [];
const toolApps: Array<{ close(): Promise<void> }> = [];
afterEach(async () => {
  for (const app of toolApps.splice(0)) await app.close();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const id = (name: string) => name as EARS.EntityId;

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function schemaContext(userDataDir: string) {
  return {
    userDataDir,
    packsDir: path.join(_appDirOf(userDataDir), 'packs'),
    installedPacksFile: path.join(_appDirOf(userDataDir), 'installed-packs.json'),
  };
}

/** Has the data dir's database hold what its installed packs declare, as the app does when it starts, and writes to it */
async function write(userDataDir: string, change: () => void): Promise<void> {
  openDatabaseStore({
    path: _appDataPaths(userDataDir).database,
    schema: readInstalledSchema(schemaContext(userDataDir)),
  }).close();
  using _opened = await openAppDatabase({ env: 'test', userDataDir });
  change();
}

/** Installs a pack of one feature beside the shipped one. What it declares is read here, and its code never runs */
function installBeside(userDataDir: string, id: string, entities: FeatureManifest['entities']): void {
  const features = { [id]: { description: 'What it stores', entities } };
  writeBuild(path.join(_appDirOf(userDataDir), 'packs', id), { id, name: id, version: '1.0.0', features });
}

/** A data dir the app ran on: default-setup installed, its state, settings, and two pages, one under the other */
async function appDataDir(): Promise<string> {
  const dir = tempDir('apack-db-');
  // Install the actual verified build, as the app does; settings discovery reads its sealed declarations.
  const packDir = path.join(_appDirOf(dir), 'packs', 'default-setup');
  fs.mkdirSync(path.dirname(packDir), { recursive: true });
  fs.cpSync(DEFAULT_SETUP_DIST, packDir, { recursive: true });
  await write(dir, () => {
    untypedCreate('AppState', { id: id('AppState-app'), hasOnboarded: true });
    untypedCreate('Settings', { id: id('Settings-app'), data: { app: { personal: { name: 'Developer' } } } });
    untypedCreate('Document', { id: id('Document-a'), title: 'Alpha' });
    untypedCreate('Document', { id: id('Document-b'), title: 'Beta, "quoted"' });
    untypedLink(id('Document-a'), 'has_page', id('Document-b'));
  });
  // A run the app recorded, in the run history's own store: the flow and the step it took, as a run on 2026-10-01 left them
  const store = runHistoryAt(_appDataPaths(dir).runHistory);
  store.put({
    id: 'RunNode-1',
    rootId: 'RunNode-1',
    kind: 'flow',
    label: 'Root',
    status: 'completed',
    startedAt: Date.UTC(2026, 9, 1),
    flowId: 'Flow-root',
  });
  store.put({
    id: 'RunNode-2',
    rootId: 'RunNode-1',
    kind: 'step',
    label: 'go',
    stepId: 'go',
    status: 'completed',
    startedAt: Date.UTC(2026, 9, 1, 0, 1),
    parentId: 'RunNode-1',
  });
  store.close();
  return dir;
}

/** A backup of a data dir, as the app exports it */
async function backupOf(
  userDataDir: string,
  { withMedia = false, withRunHistory = false }: { withMedia?: boolean; withRunHistory?: boolean } = {},
): Promise<string> {
  const paths = _appDataPaths(userDataDir);
  if (withMedia) {
    fs.mkdirSync(paths.media, { recursive: true });
    fs.writeFileSync(path.join(paths.media, 'image.png'), 'png');
  }
  const log = { info: () => {}, warn: () => {} };
  // Through an open store, as the app backs up: elmdb copies each database itself
  const store = openDatabaseStore({
    path: paths.database,
    schema: readInstalledSchema(schemaContext(userDataDir)),
    // Read-only: elmdb copies a database whose files this user can't write just as well
    readOnly: true,
  });
  const runHistory = withRunHistory ? runHistoryAt(paths.runHistory, { readOnly: true }) : undefined;
  try {
    return await exportDatabase(
      { database: databaseBackupStore(store.engine), ...(runHistory && { runHistory: databaseBackupStore(runHistory.engine) }) },
      tempDir('backup-'),
      { name: 'backup', mediaPath: paths.media, appVersion: '0.3.14', log },
    );
  } finally {
    store.close();
    runHistory?.close();
  }
}

/** Replaces a database's files with bytes no database holds, as files of a format this version can't read are to it */
function writeUnreadableFiles(databaseDir: string): void {
  fs.writeFileSync(path.join(databaseDir, 'data'), Buffer.alloc(16384, 7));
}

/** Runs `use` while neither the files of a database nor its folder can be written, as on a volume mounted to be read */
async function whileUnwritable(databaseDir: string, use: () => Promise<void>): Promise<void> {
  const files = fs.readdirSync(databaseDir).map((name) => path.join(databaseDir, name));
  for (const file of files) fs.chmodSync(file, 0o444);
  fs.chmodSync(databaseDir, 0o555);
  try {
    await use();
  } finally {
    fs.chmodSync(databaseDir, 0o755);
    for (const file of files) fs.chmodSync(file, 0o644);
  }
}

/** What Node is given to run `body` in a process of its own, with an `engine` open on the data dir's database as the app has one */
function besideIt(dir: string, ...body: string[]): string[] {
  const { resolve } = createRequire(import.meta.url);
  const from = (specifier: string) => JSON.stringify(pathToFileURL(resolve(specifier)).href);
  const code = [
    "import * as fs from 'node:fs';",
    `import { createEarsEngine } from ${from('@elmdb/ears')};`,
    `import { openDatabase } from ${from('@elmdb/ears/database')};`,
    'const engine = createEarsEngine({ database: openDatabase({ path: process.argv[1] }) });',
    ...body,
    'engine.admin.close();',
  ];
  return ['--input-type=module', '-e', code.join('\n'), _appDataPaths(dir).database];
}

/** Runs `apack db <args>` and returns its stdout and stderr lines, and its error */
async function run(args: string[]): Promise<{ out: string; err: string; error?: Error; exitCode?: number | string | null }> {
  const out: string[] = [];
  const err: string[] = [];
  let error: Error | undefined;
  try {
    await db(args, { out: (line) => out.push(line), err: (line) => err.push(line) });
  } catch (caught) {
    error = caught as Error;
  }
  const { exitCode } = process;
  process.exitCode = undefined;
  return { out: out.join('\n'), err: err.join('\n'), error, exitCode };
}

async function ok(args: string[]) {
  const result = await run(args);
  if (result.error) throw result.error;
  return result;
}

/** What a running app publishes in its data dir, which `apack db` finds */
const holdLock = (dir: string) =>
  fs.writeFileSync(
    path.join(_appDirOf(dir), 'app.lock'),
    JSON.stringify({ pid: process.pid, machine: os.hostname(), since: new Date().toISOString() }),
  );

/** What a running API publishes: its runtime record with its process id */
function publishApi(dir: string): void {
  fs.writeFileSync(path.join(_appDirOf(dir), 'api-runtime.json'), JSON.stringify({ pid: process.pid }));
}

describe('apack db query', () => {
  it('prints the result, after the data dir it targets', async () => {
    const dir = await appDataDir();
    const { out, err } = await ok([
      'query',
      "return query.of(EARS.Entity.Document).all(['title']).map((n) => n.title).sort()",
      '--data-dir',
      dir,
      '-o',
      'json',
    ]);
    expect(JSON.parse(out)).toEqual(['Alpha', 'Beta, "quoted"']);
    expect(err).toContain(`Database: ${dir} (offline)`);
    // The engine is closed and uninstalled
    expect(() => boundEars()).toThrow();
  });

  it('reads code from a file, and writes CSV to a file', async () => {
    const dir = await appDataDir();
    const code = path.join(dir, 'query.js');
    fs.writeFileSync(
      code,
      'return query.of(EARS.Entity.Document).all().map(({ id, title }) => ({ id, title })).sort((a, b) => a.id.localeCompare(b.id))',
    );
    const csv = path.join(dir, 'out', 'pages.csv');
    const { out, err } = await ok(['query', '--file', code, '--data-dir', dir, '--output', 'csv', '--out', csv]);
    expect(out).toBe('');
    expect(err).toContain(`Wrote ${csv}`);
    expect(fs.readFileSync(csv, 'utf-8')).toBe('id,title\nDocument-a,Alpha\nDocument-b,"Beta, ""quoted"""\n');
  });

  it("can't write, and changes nothing", async () => {
    const dir = await appDataDir();
    const { error } = await run(['query', "update('Document-a', { title: 'changed' })", '--data-dir', dir]);
    expect(error?.message).toBe('update is not defined');
    const { out } = await ok(['query', "return get('Document-a')?.title", '--data-dir', dir]);
    expect(out).toBe('Alpha');
  });

  it("reads a database whose files and folder it can't write", async () => {
    const dir = await appDataDir();
    await whileUnwritable(_appDataPaths(dir).database, async () => {
      const { out } = await ok(['query', "return get('Document-a')?.title", '--data-dir', dir]);
      expect(out).toBe('Alpha');
    });
  });

  it("says that it may not read a database's file", async () => {
    const dir = await appDataDir();
    const data = path.join(_appDataPaths(dir).database, 'data');
    fs.chmodSync(data, 0o000);
    try {
      let readable = true;
      try {
        fs.accessSync(data, fs.constants.R_OK);
      } catch {
        readable = false;
      }
      const result = await run(['query', "return get('Document-a')?.title", '--data-dir', dir]);
      if (readable) {
        // An elevated process may retain actual access despite the permission bits.
        expect(result.error).toBeUndefined();
        expect(result.out).toBe('Alpha');
      } else {
        expect(result.error?.message).toMatch(/permission denied/i);
        expect(result.out).toBe('');
      }
    } finally {
      fs.chmodSync(data, 0o644);
    }
  });

  it('warns while an app runs on the data dir, and still reads', async () => {
    const dir = await appDataDir();
    holdLock(dir);
    const { out, err } = await ok(['query', 'return catalog().types.find(({ name }) => name === "Document").count', '--data-dir', dir]);
    expect(out).toBe('2');
    expect(err).toMatch(/Warning: apack is running on it/);
  });

  it('reads a database another process holds open in a unit it is writing, as a running app does', async () => {
    const dir = await appDataDir();
    // The unit has written and waits for its input to end, so that it holds the database's one writer meanwhile
    const holder = spawn(
      process.execPath,
      besideIt(
        dir,
        'try {',
        '  engine.transact(() => {',
        "    engine.batch((batch) => batch.patch('Document-a', { title: 'Unfinished' }));",
        "    fs.writeSync(1, 'held\\n');",
        '    fs.readSync(0, Buffer.alloc(1));',
        "    throw new Error('undone');",
        '  });',
        "} catch (error) { if (error.message !== 'undone') throw error; }",
      ),
      { stdio: ['pipe', 'pipe', 'inherit'] },
    );
    const closed = new Promise((resolve) => holder.once('close', resolve));
    try {
      await new Promise<void>((resolve, reject) => {
        holder.once('error', reject);
        holder.stdout.setEncoding('utf-8').on('data', (chunk: string) => {
          if (chunk.includes('held')) resolve();
        });
        holder.once('close', () => reject(new Error('It ended before it held a unit')));
      });
      const { out } = await ok(['query', "return get('Document-a')?.title", '--data-dir', dir]);
      expect(out).toBe('Alpha');
    } finally {
      holder.stdin.end();
      await closed;
    }
  });

  it('refuses bad arguments with its usage', async () => {
    const dir = await appDataDir();
    expect((await run(['query', '--data-dir', dir])).error?.message).toMatch(/^No code to run\n\nUsage: apack db query/);
    expect((await run(['query', 'return 1', '--nope'])).error?.message).toMatch(/Unknown option '--nope'[\s\S]*Usage: apack db query/);
    expect((await run(['query', 'return 1', '-o', 'xml', '--data-dir', dir])).error?.message).toBe(
      '--output must be one of pretty, json, csv',
    );
    expect((await run(['query', 'return 1', '--profile', 'development', '--profile', 'beta'])).error?.message).toMatch(
      /Specify --profile once/,
    );
    expect((await run(['query', 'return 1', '--data-dir', tempDir('empty-')])).error?.message).toMatch(/^No apack database in /);
  });
});

describe('naming the data dir', () => {
  it('refuses an empty --data-dir rather than falling back to the default data dir', async () => {
    const dir = await appDataDir();
    process.env.APACK_USER_DATA_DIR = dir;
    try {
      for (const args of [
        ['query', 'return 1', '--data-dir='],
        ['query', 'return 1', '--data-dir', ''],
      ]) {
        const { error, err } = await run(args);
        expect(error?.message).toMatch(/^--data-dir needs a path/);
        expect(err).toBe('');
      }
    } finally {
      delete process.env.APACK_USER_DATA_DIR;
    }
  });

  // Which app's data each flag means, without opening it: the flag that picks the data dir a change deletes is
  // worth pinning by itself. parseDbArgs resolves it, so no test has to touch a real data dir to check
  it("resolves each flag to that app's data dir, and --data-dir to the path given", () => {
    const wasSet = process.env.APACK_USER_DATA_DIR;
    delete process.env.APACK_USER_DATA_DIR;
    try {
      const targetOf = (args: string[]) => parseDbArgs(args, {}, 'usage').target;
      for (const [args, env] of [
        [[], 'production'],
        [['--profile', 'production'], 'production'],
        [['--profile', 'development'], 'development'],
        [['--profile', 'beta'], 'beta'],
      ] as const) {
        const target = targetOf([...args]);
        expect(target.env, args.join(' ') || '(no flag)').toBe(env);
        expect(target.userDataDir, args.join(' ') || '(no flag)').toBe(resolveAppEnvironment({ env }).userDataDir);
      }
      // Each names a different app's data, so a swap between them can't pass
      const dirs = [[], ['--profile', 'development'], ['--profile', 'beta']].map((args) => targetOf(args).userDataDir);
      expect(new Set(dirs).size).toBe(3);

      const given = path.join(os.tmpdir(), 'apack-db-target');
      expect(targetOf(['--data-dir', given])).toMatchObject({ userDataDir: given, named: true });
      expect(targetOf([]).named).toBe(false);
    } finally {
      if (wasSet !== undefined) process.env.APACK_USER_DATA_DIR = wasSet;
    }
  });

  // The variable is how the repo's db:* scripts and these tests point at a temp data dir, so it still applies when
  // nothing names an app; a flag that does name one means that app's data, not whatever the shell points at
  it('takes a named data dir over APACK_USER_DATA_DIR, and takes the variable when nothing is named', () => {
    const dir = tempDir('apack-db-env-');
    const fromEnv = path.join(os.tmpdir(), 'apack-db-from-env');
    process.env.APACK_USER_DATA_DIR = fromEnv;
    try {
      expect(parseDbArgs(['--data-dir', dir], {}, 'usage').target.userDataDir).toBe(dir);
      // The app's own data dir, which is what resolveAppEnvironment gives when the variable isn't set
      for (const [args, env] of [
        [['--profile', 'development'], 'development'],
        [['--profile', 'beta'], 'beta'],
        [['--profile', 'production'], 'production'],
      ] as const) {
        expect(parseDbArgs([...args], {}, 'usage').target.userDataDir, args.join(' ')).toBe(appDataDirFor(env));
      }
      expect(parseDbArgs([], {}, 'usage').target.userDataDir).toBe(fromEnv);
    } finally {
      delete process.env.APACK_USER_DATA_DIR;
    }
  });

  // A profile is a data dir `apack pack dev` made, so `apack db` reaches one the same way the user names it
  // everywhere else. Resolved through listProfiles rather than by joining the name to the profiles root,
  // which is what makes an ephemeral one — a level down, under .ephemeral/ — reachable by its printed name.
  it("resolves --profile to that profile's data dir, ephemeral ones included", () => {
    cliTree = { data: tempDir('apack-db-data-') };
    const named = openProfile(cliTree, 'probe');
    const ephemeral = mintProfile(cliTree, true);

    const targetOf = (args: string[]) => parseDbArgs(args, {}, 'usage').target;
    expect(targetOf(['--profile', 'probe'])).toMatchObject({ userDataDir: named.dir, named: true });
    expect(targetOf(['--profile', ephemeral.name]).userDataDir, 'the name run prints').toBe(ephemeral.dir);
  });

  // A name that matches nothing lists what there is: resolving it to a path and letting the open fail would
  // report a directory the user never typed
  it('names the profiles there are when --profile matches none', () => {
    cliTree = { data: tempDir('apack-db-data-') };
    openProfile(cliTree, 'probe');
    expect(() => parseDbArgs(['--profile', 'nope'], {}, 'usage')).toThrow(/No profile named "nope"\. There is: probe\./);

    cliTree = { ...cliTree, data: tempDir('apack-db-empty-') };
    expect(() => parseDbArgs(['--profile', 'nope'], {}, 'usage')).toThrow(/There are none/);
    expect(() => parseDbArgs(['--profile', ''], {}, 'usage')).toThrow(/--profile needs a name/);
  });

  it('refuses two data dirs', async () => {
    const dir = await appDataDir();
    expect((await run(['query', 'return 1', '--profile', 'development', '--data-dir', dir])).error?.message).toMatch(
      /^Name one data dir, not 2: --profile, --data-dir/,
    );
    expect((await run(['query', 'return 1', '--profile', 'production', '--data-dir', dir])).error?.message).toMatch(
      /^Name one data dir, not 2: --profile, --data-dir/,
    );
    expect((await run(['reset', '--profile', 'beta', '--profile', 'production'])).error?.message).toMatch(/Specify --profile once/);
    expect((await run(['query', 'return 1', '--profile', 'development', '--profile', 'probe'])).error?.message).toMatch(
      /Specify --profile once/,
    );
  });

  it('makes a command that changes the database name its data dir, and opens none until it does', async () => {
    const dir = await appDataDir();
    const changes = [
      ['exec', 'return 1'],
      ['reset', '--force'],
      ['clear-settings', '--force'],
      ['import', dir, '--force'],
      ['repl', '--write'],
    ];
    for (const args of changes) {
      const { error, err, out } = await run(args);
      expect(error?.message, args.join(' ')).toMatch(/--profile <name> or --data-dir <path>/);
      expect(`${err}${out}`).toBe('');
    }
  });

  it("lets a command that only reads take the production app's data without being told, dry runs included", async () => {
    const dir = await appDataDir();
    process.env.APACK_USER_DATA_DIR = dir;
    try {
      expect((await ok(['query', 'return 1'])).err).toContain(`Database: ${dir} (offline)`);
      // A dry run reads: it lists what --force would delete
      expect((await ok(['reset'])).out).toContain('Would delete the database');
      expect((await ok(['clear-settings'])).out).toContain('Would destroy 1 Settings row(s)');
    } finally {
      delete process.env.APACK_USER_DATA_DIR;
    }
  });

  // --production names the real production app's data, which no test may open, so the write goes to a named dir
  it('names a data dir for a change, and writes what the code returns to it', async () => {
    const dir = await appDataDir();
    process.env.APACK_USER_DATA_DIR = dir;
    try {
      expect(parseDbArgs(['--profile', 'production'], {}, 'usage').target.userDataDir).toBe(appDataDirFor('production'));

      const { out, err } = await ok(['exec', "update('Document-a', { title: 'Named' })", '--data-dir', dir]);
      expect(err).toContain(`Database: ${dir} (offline)`);
      expect(out).toBe('undefined');
      expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('Named');
    } finally {
      delete process.env.APACK_USER_DATA_DIR;
    }
  });
});

describe('the lock a change holds', () => {
  /** The code of a command that goes on until `writerDuring` has looked */
  const UNTIL_SEEN = 'globalThis.untilSeen()';

  /** What holds the data dir's database while a command runs `UNTIL_SEEN`, and what holds it after */
  async function writerDuring(args: string[], dir: string) {
    const started = Promise.withResolvers<void>();
    const seen = Promise.withResolvers<void>();
    vi.stubGlobal('untilSeen', () => {
      started.resolve();
      return seen.promise;
    });
    const running = ok(args);
    await Promise.race([started.promise, running]);
    const during = findDatabaseWriter(dir);
    seen.resolve();
    await running;
    vi.unstubAllGlobals();
    return { during, after: findDatabaseWriter(dir) };
  }

  it('is held by a script with --admin and released after, so an app that starts meanwhile refuses to open the database', async () => {
    const dir = await appDataDir();
    const script = path.join(dir, 'held.mjs');
    fs.writeFileSync(script, `export default () => ${UNTIL_SEEN};`);
    expect(await writerDuring(['script', script, '--admin', '--data-dir', dir], dir)).toEqual({
      during: `apack db script (pid ${process.pid})`,
      after: null,
    });
  });

  it('is held by an offline row writer and released after, while --allow-running-app skips the lock', async () => {
    const dir = await appDataDir();
    const script = path.join(dir, 'held.mjs');
    fs.writeFileSync(script, `export default () => ${UNTIL_SEEN};`);
    expect(await writerDuring(['script', script, '--data-dir', dir], dir)).toEqual({
      during: `apack db script (pid ${process.pid})`,
      after: null,
    });
    expect(await writerDuring(['script', script, '--allow-running-app', '--data-dir', dir], dir)).toEqual({ during: null, after: null });
  });

  it('refuses a command changing rows while another tool is replacing the database', async () => {
    const dir = await appDataDir();
    const held = holdDatabaseWriteLock(dir, 'apack db import');
    try {
      const { error } = await run(['exec', "update('Document-a', { title: 'Changed' })", '--data-dir', dir]);
      expect(error?.message).toContain(`apack db import (pid ${process.pid})`);
      expect(error?.message).toContain('try again');
    } finally {
      held.release();
    }
    expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('Alpha');
  });

  it('is not taken by a command that only reads', async () => {
    const dir = await appDataDir();
    expect(await writerDuring(['query', `return ${UNTIL_SEEN}`, '--data-dir', dir], dir)).toEqual({ during: null, after: null });
  });

  it('refuses a second command, and is released when one fails', async () => {
    const dir = await appDataDir();
    const held = holdDatabaseWriteLock(dir, 'apack db import');
    try {
      const { error } = await run(['reset', '--force', '--data-dir', dir]);
      expect(error?.message).toBe(
        `Another tool is changing the database in ${dir}: apack db import (pid ${process.pid}). `
          + `If no tool is running, delete ${path.join(_appDirOf(dir), 'db-write.lock')} and try again.`,
      );
    } finally {
      held.release();
    }
    // A command whose code throws still releases it
    expect((await run(['exec', 'throw new Error("boom")', '--data-dir', dir])).error?.message).toMatch(/boom/);
    expect(findDatabaseWriter(dir)).toBeNull();
    // So does one refused because an app is running
    holdLock(dir);
    expect((await run(['clear-settings', '--force', '--data-dir', dir])).error?.message).toMatch(/quit it first/);
    expect(findDatabaseWriter(dir)).toBeNull();
  });
});

describe('apack db runs', () => {
  it("lists the runs, newest first, and prints one run's tree", async () => {
    const dir = await appDataDir();
    const { out, err } = await ok(['runs', '--data-dir', dir]);
    expect(err).toContain(`Run history: ${_appDataPaths(dir).runHistory}`);
    expect(out).toBe('RunNode-1  completed  2026-10-01T00:00:00.000Z  Root  (Flow-root)');
    expect(JSON.parse((await ok(['runs', '--data-dir', dir, '--json'])).out)).toEqual([
      expect.objectContaining({ id: 'RunNode-1', label: 'Root' }),
    ]);
    expect((await ok(['runs', '--flow', 'Flow-other', '--data-dir', dir])).out).toBe('No runs');

    const tree = JSON.parse((await ok(['runs', '--run', 'RunNode-1', '--data-dir', dir])).out);
    expect(tree).toMatchObject({ id: 'RunNode-1', children: [{ id: 'RunNode-2', label: 'go', children: [] }] });
    expect((await run(['runs', '--run', 'RunNode-missing', '--data-dir', dir])).error?.message).toBe(
      'No run node RunNode-missing in the run history',
    );
  });

  it('says when a data dir has no run history, and leaves it without one', async () => {
    const dir = await appDataDir();
    fs.rmSync(_appDataPaths(dir).runHistory, { recursive: true });
    expect((await run(['runs', '--data-dir', dir])).error?.message).toMatch(/No run history in .*: apack hasn't run a flow on it/);
    expect(fs.existsSync(_appDataPaths(dir).runHistory)).toBe(false);
  });
});

describe('apack db exec', () => {
  it('writes with the transaction helpers', async () => {
    const dir = await appDataDir();
    const { out } = await ok([
      'exec',
      "update('Document-a', { title: 'Changed' }); return create(EARS.Entity.Document, { title: 'New' })",
      '--data-dir',
      dir,
    ]);
    expect(out).toMatch(/^Document-/);
    const titles = await ok([
      'query',
      "return query.of(EARS.Entity.Document).all(['title']).map((n) => n.title).sort()",
      '--data-dir',
      dir,
      '-o',
      'json',
    ]);
    expect(JSON.parse(titles.out)).toEqual(['Beta, "quoted"', 'Changed', 'New']);
  });

  describe('beside a running app', () => {
    const titleIn = async (dir: string) => (await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out;

    /** An app on the data dir, as a tool finds one: what its API publishes */
    const runningApp = (dir: string) => {
      fs.writeFileSync(path.join(_appDirOf(dir), 'api-runtime.json'), JSON.stringify({ pid: process.pid }));
    };

    it('refuses an invalid settings row as it commits, keeping what was there', async () => {
      const dir = await appDataDir();
      const row = async () => (await ok(['query', "return typeof get('Settings-app')?.data", '--data-dir', dir])).out;
      const before = await row();
      const bad = "upsert(EARS.Entity.Settings, { id: 'Settings-app', data: 'not settings' })";
      for (const code of [bad, `${bad}; ${bad}`]) {
        const { error } = await run(['exec', code, '--data-dir', dir]);
        expect(error?.message).toMatch(/Nothing it wrote was kept/);
      }
      expect(await row()).toBe(before);

      const script = path.join(dir, 'settings.mjs');
      fs.writeFileSync(script, `export default ({ db }) => db.ears.upsert('Settings', { id: 'Settings-app', data: 'not settings' });`);
      expect((await run(['script', script, '--data-dir', dir])).error?.message).toMatch(/JSON object|must be/);
      expect(await row()).toBe(before);

      await ok(['exec', "upsert(EARS.Entity.Settings, { id: 'Settings-app', data: {} })", '--data-dir', dir]);
      expect(await row()).toBe('object');
    });

    it('checks a settings write against the packs installed now, not those it first read', async () => {
      const dir = await appDataDir();
      const invalid =
        "upsert(EARS.Entity.Settings, { id: 'Settings-app', data: { features: { 'default-setup/threads': { clickToChat: 5 } } } })";
      const packDir = path.join(_appDirOf(dir), 'packs', 'default-setup');
      const err: string[] = [];
      const refused = () => err.filter((line) => line.startsWith('Error:'));
      async function* lines() {
        yield `${invalid}\n`;
        // A stream reads ahead, so the first line's answer is what says it ran
        await settles(() => expect(refused()).toHaveLength(1));
        // Uninstalled while the session is open: the threads feature's settings are no longer declared
        fs.rmSync(packDir, { recursive: true });
        yield `${invalid}\n`;
        yield '.exit\n';
      }
      await dbRepl(['--write', '--data-dir', dir], { out: () => {}, err: (line) => err.push(line) }, Readable.from(lines()));
      expect(refused(), 'the first refused, as must be a boolean; the second taken').toHaveLength(1);
      expect(refused()[0]).toMatch(/must be boolean/);
    });

    /** A running app whose console runs code as `run` says */
    async function runningToolApp(dir: string, run: (code: string) => unknown): Promise<{ asked: unknown[] }> {
      const asked: unknown[] = [];
      const app = await serveToolApp({
        appDir: _appDirOf(dir),
        answer: (to, name, args) => {
          asked.push({ to, name, args });
          return { result: run((args as { code: string }).code), ms: 1 };
        },
      });
      toolApps.push(app);
      return { asked };
    }

    it('routes apack db exec through the running app tool socket when one is exposed', async () => {
      const dir = await appDataDir();
      const api = await runningToolApp(dir, (code) => ({ routed: code }));
      const { out, err } = await ok(['exec', "return 'hi'", '--data-dir', dir, '-o', 'json']);
      expect(JSON.parse(out)).toEqual({ routed: "return 'hi'" });
      expect(err).toContain('(via running app)');
      expect(api.asked).toEqual([{ to: 'host/developer', name: 'runCode', args: { kind: 'transaction', code: "return 'hi'" } }]);
      // Did not open or modify the files directly
      expect(await titleIn(dir)).toBe('Alpha');
    });

    it('refuses apack db exec while an app runs without a tool socket unless --allow-running-app is passed', async () => {
      const dir = await appDataDir();
      runningApp(dir);
      const refused = await run(['exec', "update('Document-a', { title: 'Direct' })", '--data-dir', dir]);
      expect(refused.error?.message).toMatch(/exposes no local tool socket/);
      expect(refused.error?.message).toMatch(/--allow-running-app/);
      expect(await titleIn(dir)).toBe('Alpha');

      const direct = await ok(['exec', "update('Document-a', { title: 'Direct' })", '--allow-running-app', '--data-dir', dir]);
      expect(direct.err).toMatch(/--allow-running-app/);
      expect(await titleIn(dir)).toBe('Direct');
    });

    it('routes apack db repl --write through the running app tool socket, and refuses without one unless --allow-running-app', async () => {
      const dir = await appDataDir();
      const api = await runningToolApp(dir, (code) => {
        if (code.includes('fail')) throw new Error('tx boom');
        return `ok:${code}`;
      });
      const out: string[] = [];
      const err: string[] = [];
      await dbRepl(
        ['--write', '--data-dir', dir],
        { out: (l) => out.push(l), err: (l) => err.push(l) },
        Readable.from(['return 1\n', 'fail()\n', 'return 2\n', '.exit\n']),
      );
      expect(out).toEqual(['ok:return 1', 'ok:return 2']);
      expect(err.join('\n')).toContain('(via running app)');
      expect(err).toContain('Error: tx boom');
      expect(api.asked).toHaveLength(3);

      const noSocket = await appDataDir();
      runningApp(noSocket);
      await expect(
        dbRepl(['--write', '--data-dir', noSocket], { out: () => {}, err: () => {} }, Readable.from(['return 1\n'])),
      ).rejects.toThrow(/--allow-running-app/);
    });

    it('refuses a writable script while an app runs, unless --read-only or --allow-running-app (still without admin)', async () => {
      const closed = await appDataDir();
      const open = await appDataDir();
      runningApp(open);

      const reads = path.join(open, 'reads.mjs');
      fs.writeFileSync(reads, "export default ({ db }) => db.ears.get('Document-a')?.title;");
      const refused = await run(['script', reads, '--data-dir', open]);
      expect(refused.error?.message).toMatch(/apack is running/);
      expect(refused.error?.message).toMatch(/--read-only/);
      expect(refused.error?.message).toMatch(/--allow-running-app/);

      // Read-only script still runs beside a running app
      expect((await ok(['script', reads, '--read-only', '--data-dir', open])).out).toBe('Alpha');

      // With --allow-running-app (or offline), script gets rows and never admin
      for (const [dir, extra] of [
        [closed, []],
        [open, ['--allow-running-app']],
      ] as const) {
        const reach = path.join(dir, 'reach-engine.mjs');
        fs.writeFileSync(reach, 'export default ({ db }) => db.engine;');
        const { error } = await run(['script', reach, ...extra, '--data-dir', dir]);
        expect(error?.message).toContain('uses db.engine only with --admin');
        const check = path.join(dir, 'reads-direct.mjs');
        fs.writeFileSync(check, "export default ({ db }) => db.ears.get('Document-a')?.title;");
        expect((await ok(['script', check, ...extra, '--data-dir', dir])).out).toBe('Alpha');
      }

      // --admin cannot be combined with --allow-running-app
      const combo = await run(['script', reads, '--admin', '--allow-running-app', '--data-dir', open]);
      expect(combo.error?.message).toMatch(/cannot be combined with --admin/);
    });

    it('gives a script the admin with --admin, which an app running there refuses', async () => {
      const closed = await appDataDir();
      const script = path.join(closed, 'admin.mjs');
      fs.writeFileSync(script, 'export default ({ db }) => typeof db.engine.admin.setSchema;');
      expect((await ok(['script', script, '--admin', '--data-dir', closed])).out).toBe('function');

      const open = await appDataDir();
      runningApp(open);
      const { error } = await run(['script', script, '--admin', '--data-dir', open]);
      expect(error?.message).toMatch(/quit it first/);
    });

    /** What a repl says when another process runs `change` on the database between two of its lines */
    async function replAround(
      dir: string,
      change: string[],
      [first, second]: [string, string],
      options: string[] = ['--write'],
    ): Promise<{ out: string[]; err: string[] }> {
      const out: string[] = [];
      const err: string[] = [];
      async function* lines() {
        yield `${first}\n`;
        // A stream reads ahead, so the first line's answer is what says it ran
        await settles(() => expect(out).toHaveLength(1));
        await execFileWhileWorking(process.execPath, besideIt(dir, ...change));
        yield `${second}\n`;
        yield '.exit\n';
      }
      await dbRepl(
        [...options, '--data-dir', dir],
        { out: (line) => out.push(line), err: (line) => err.push(line) },
        Readable.from(lines()),
      );
      return { out, err };
    }

    it.each([
      ['wrote', () => "engine.batch((batch) => batch.patch('Document-a', { title: 'Elsewhere' }));", 'Elsewhere of 2'],
      ['emptied the database', () => 'engine.admin.clear();', 'nothing of 0'],
      ['replaced the database', (copy: string) => `engine.admin.replaceWith(${JSON.stringify(copy)});`, 'Replaced of 2'],
    ])('reads what another process %s since the line before', async (_what, change, after) => {
      const [dir, other] = [await appDataDir(), await appDataDir()];
      await ok(['exec', "update('Document-a', { title: 'Replaced' })", '--data-dir', other]);
      const said = "return `${get('Document-a')?.title ?? 'nothing'} of ${query.of('Document').count()}`";
      const { out, err } = await replAround(dir, [change(path.join(await backupOf(other), 'database'))], [said, said], []);
      expect(err.filter((line) => line.startsWith('Error:'))).toEqual([]);
      expect(out).toEqual(['Alpha of 2', after]);
    });

    it('goes on in a write repl when an app has declared a schema since it opened', async () => {
      const dir = await appDataDir();
      const { err } = await replAround(
        dir,
        [
          'const { types, relations } = engine.admin.getSchema();',
          'engine.admin.setSchema({ types: { ...types, DeclaredSince: { fields: {} } }, relations });',
        ],
        ["update('Document-a', { title: 'Before' })", "update('Document-a', { title: 'After' })"],
      );
      expect(err.filter((line) => line.startsWith('Error:'))).toEqual([]);
      expect(await titleIn(dir)).toBe('After');
    });

    it('reopens a write repl when another process has replaced the data since it opened', async () => {
      const dir = await appDataDir();
      const { err } = await replAround(
        dir,
        ['engine.admin.clear();'],
        ["update('Document-a', { title: 'Before' })", "create(EARS.Entity.Document, { title: 'After' })"],
      );
      expect(err.filter((line) => line.startsWith('Error:'))).toEqual([]);
      expect(
        err.filter((line) => line.startsWith('Database:')),
        'said as it opens, and again as it reopens',
      ).toHaveLength(2);
      const titles = await ok([
        'query',
        "return query.of('Document').all(['title']).map(({ title }) => title)",
        '--data-dir',
        dir,
        '-o',
        'json',
      ]);
      expect(JSON.parse(titles.out)).toEqual(['After']);
    });

    it('still refuses to clear the settings under it, changing nothing', async () => {
      const dir = await appDataDir();
      runningApp(dir);
      const clearing = await run(['clear-settings', '--force', '--data-dir', dir]);
      expect(clearing.error?.message).toMatch(/quit it first/);
      expect(await titleIn(dir)).toBe('Alpha');
    });
  });

  it('keeps none of what the code wrote when it throws part way', async () => {
    const dir = await appDataDir();
    const { error } = await run(['exec', "update('Document-a', { title: 'Written' }); throw new Error('boom')", '--data-dir', dir]);
    expect(error?.message).toMatch(/^Transaction failed: boom[\s\S]*Nothing it wrote was kept/);
    const { out } = await ok(['query', "return get('Document-a')?.title", '--data-dir', dir]);
    expect(out).toBe('Alpha');
  });
});

describe('apack db repl', () => {
  it('runs each line, reporting errors without stopping', async () => {
    const dir = await appDataDir();
    const out: string[] = [];
    const err: string[] = [];
    const input = Readable.from([
      "return get('Document-a')?.title\n",
      "update('Document-a', { title: 'changed' })\n",
      '\n',
      'return 2\n',
      '.exit\n',
      'return 3\n',
    ]);
    await dbRepl(['--data-dir', dir], { out: (l) => out.push(l), err: (l) => err.push(l) }, input);
    expect(out).toEqual(['Alpha', '2']);
    expect(err).toContain('Error: update is not defined');
  });

  it('reads while an app runs, warning as the other commands do', async () => {
    const dir = await appDataDir();
    holdLock(dir);
    const out: string[] = [];
    const err: string[] = [];
    const input = Readable.from(["return get('Document-a')?.title\n"]);
    await dbRepl(['--data-dir', dir], { out: (l) => out.push(l), err: (l) => err.push(l) }, input);
    expect(out).toEqual(['Alpha']);
    expect(err.join('\n')).toMatch(/Warning: apack is running on it/);
  });

  it('saves the writes of a --write session', async () => {
    const dir = await appDataDir();
    const io = { out: () => {}, err: () => {} };
    await dbRepl(['--data-dir', dir, '--write'], io, Readable.from(["update('Document-a', { title: 'From the repl' })\n"]));
    const { out } = await ok(['query', "return get('Document-a')?.title", '--data-dir', dir]);
    expect(out).toBe('From the repl');
  });
});

describe('apack db script', () => {
  /** A script file in the data dir, so it is cleaned up with it */
  function writeScript(dir: string, name: string, source: string): string {
    const file = path.join(dir, name);
    fs.writeFileSync(file, source);
    return file;
  }

  // A script that awaits anything must finish before the command reports success: an early exit would say it
  // worked over a truncated file or an unanswered prompt. Driven through the binary on purpose — in-process the
  // command is just awaited, and a premature `process.exit` is exactly what an in-process call cannot catch.
  it('waits for a script that awaits, before the process exits', async () => {
    const dir = await appDataDir();
    const marker = path.join(dir, 'finished.txt');
    const file = writeScript(
      dir,
      'slow.ts',
      [
        "import * as fs from 'node:fs';",
        'export default async ({ log }: any) => {',
        "  log('started');",
        '  await new Promise((resolve) => setTimeout(resolve, 400));',
        `  fs.writeFileSync(${JSON.stringify(marker)}, 'finished');`,
        "  return 'done';",
        '};',
      ].join('\n'),
    );

    const run = await runCli([file, '--data-dir', dir]);
    expect(run.status, run.stderr).toBe(0);
    expect(fs.existsSync(marker), 'the script finished before the process exited').toBe(true);
    expect(run.stdout.trim().split('\n')).toEqual(['started', 'done']);
  });

  it('runs a file with the open database, its arguments and a printer, and prints what it returns', async () => {
    const dir = await appDataDir();
    const file = writeScript(
      dir,
      'rename.ts',
      [
        "import * as os from 'node:os';",
        'export default async ({ db, EARS, args, log }: any) => {',
        '  log(`renaming on ${typeof os.hostname()}`);',
        "  db.ears.update('Document-a', { title: args[0] });",
        '  return db.ears.query.of(EARS.Entity.Document).count();',
        '};',
      ].join('\n'),
    );

    const { out } = await ok(['script', file, '--data-dir', dir, '--', 'From a script']);
    expect(out.split('\n')).toEqual(['renaming on string', '2']);
    expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('From a script');
  });

  it('runs a plain module too, and writes what it returns to a file', async () => {
    const dir = await appDataDir();
    const file = writeScript(
      dir,
      'titles.mjs',
      ['export default ({ db }) => db.ears.query.of("Document").ids().map((id) => ({ id, title: db.ears.get(id)?.title }));'].join('\n'),
    );
    const out = path.join(dir, 'titles.json');
    await ok(['script', file, '--data-dir', dir, '-o', 'json', '--out', out]);
    expect(
      JSON.parse(fs.readFileSync(out, 'utf-8'))
        .map((row: { title: string }) => row.title)
        .sort(),
    ).toEqual(['Alpha', 'Beta, "quoted"']);
  });

  it('runs a TypeScript script through the real CLI, with its own imports, as a user does', async () => {
    const dir = await appDataDir();
    writeScript(dir, 'helper.ts', 'export const titleOf = (db: any, id: string): string => db.ears.get(id)?.title;');
    const file = writeScript(
      dir,
      'report.ts',
      [
        "import { titleOf } from './helper';",
        'export default ({ db, args }: any) => ({ title: titleOf(db, args[0]), pages: db.ears.query.of("Document").count() });',
      ].join('\n'),
    );

    // In this process vitest compiles the script; the CLI has to do it itself, so drive the binary
    const compiledDirs = () => fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('apack-db-script-'));
    const before = compiledDirs();
    const run = await runCli([file, '--data-dir', dir, '-o', 'json', '--', 'Document-a']);
    expect(run.stderr).toContain(`Database: ${dir} (offline)`);
    expect(run.status, run.stderr).toBe(0);
    expect(JSON.parse(run.stdout)).toEqual({ title: 'Alpha', pages: 2 });
    // Nothing is left behind: not beside the script, not in the temp dir it compiled to
    expect(fs.readdirSync(dir).filter((name) => name.endsWith('.mjs'))).toEqual([]);
    expect(compiledDirs()).toEqual(before);
  });

  it("runs a script in a directory it can't write, importing a package from beside it", async () => {
    const dir = await appDataDir();
    const scripts = path.join(dir, 'read-only-scripts');
    fs.mkdirSync(path.join(scripts, 'node_modules', 'greet'), { recursive: true });
    fs.writeFileSync(
      path.join(scripts, 'node_modules', 'greet', 'package.json'),
      JSON.stringify({ name: 'greet', version: '1.0.0', type: 'module', main: 'index.js' }),
    );
    fs.writeFileSync(path.join(scripts, 'node_modules', 'greet', 'index.js'), 'export const greet = (name) => `hello ${name}`;');
    const file = path.join(scripts, 'report.ts');
    fs.writeFileSync(
      file,
      [
        "import { greet } from 'greet';",
        "import * as path from 'node:path';",
        'export default ({ db }: any) => ({ greeting: greet(db.ears.get("Document-a")?.title), here: path.basename(import.meta.dirname) });',
      ].join('\n'),
    );
    fs.chmodSync(scripts, 0o555);

    try {
      const run = await runCli([file, '--data-dir', dir, '-o', 'json']);
      expect(run.status, run.stderr).toBe(0);
      // The package next to the script loaded, and import.meta still points at the script's own directory
      expect(JSON.parse(run.stdout)).toEqual({ greeting: 'hello Alpha', here: 'read-only-scripts' });
    } finally {
      fs.chmodSync(scripts, 0o755);
    }
  });

  const cliBin = () => path.resolve(import.meta.dirname, '..', '..', 'bin', 'apack.mjs');

  /**
   * The CLI as a user runs it: its own process, so a script's pending work and the exit code are the real ones.
   * Asynchronous, so the worker's event loop keeps turning while it runs.
   */
  function runCli(args: string[], input = ''): Promise<{ status: number | null; stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [cliBin(), 'db', 'script', ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf-8').on('data', (chunk: string) => {
        stdout += chunk;
      });
      child.stderr.setEncoding('utf-8').on('data', (chunk: string) => {
        stderr += chunk;
      });
      child.once('error', reject);
      child.once('close', (status) => resolve({ status, stdout, stderr }));
      child.stdin.end(input);
    });
  }

  /**
   * The same, with nothing read from it until it exits (or a moment passes, since a run that waits for its output to
   * be taken can't exit first): a slow reader, where output the CLI hasn't flushed is lost.
   */
  function runCliSlowReader(args: string[]): Promise<{ status: number | null; stdout: string; stderr: string }> {
    return new Promise((resolve) => {
      const child = spawn(process.execPath, [cliBin(), 'db', 'script', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      let reading = false;
      const read = () => {
        if (reading) return;
        reading = true;
        child.stdout.setEncoding('utf-8');
        child.stderr.setEncoding('utf-8');
        child.stdout.on('data', (chunk: string) => {
          stdout += chunk;
        });
        child.stderr.on('data', (chunk: string) => {
          stderr += chunk;
        });
      };
      const waited = setTimeout(read, 1500);
      child.on('exit', read);
      child.on('close', (status) => {
        clearTimeout(waited);
        resolve({ status, stdout, stderr });
      });
    });
  }

  it('waits for an async script, printing everything it logged and saving what it wrote', async () => {
    const dir = await appDataDir();
    const file = writeScript(
      dir,
      'held.mjs',
      [
        'export default async ({ db, log }) => {',
        "  log('first');",
        '  await new Promise((resolve) => setTimeout(resolve, 250));',
        "  db.ears.update('Document-a', { title: 'Written late' });",
        "  log('second');",
        '  await new Promise((resolve) => setTimeout(resolve, 250));',
        "  return 'finished';",
        '};',
      ].join('\n'),
    );

    const run = await runCli([file, '--data-dir', dir]);
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout.trim().split('\n')).toEqual(['first', 'second', 'finished']);
    expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('Written late');
  });

  it('waits for a script that asks the user something', async () => {
    const dir = await appDataDir();
    const file = writeScript(
      dir,
      'ask.mjs',
      [
        "import * as readline from 'node:readline/promises';",
        'export default async ({ db, log }) => {',
        '  const lines = readline.createInterface({ input: process.stdin, output: process.stdout });',
        "  const answer = await lines.question('Rename Document-a? (y/N) ');",
        '  lines.close();',
        "  if (answer.trim().toLowerCase() !== 'y') return 'cancelled';",
        "  db.ears.update('Document-a', { title: 'Renamed' });",
        "  log('renamed');",
        "  return 'done';",
        '};',
      ].join('\n'),
    );

    const run = await runCli([file, '--data-dir', dir], 'y\n');
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toContain('renamed');
    expect(run.stdout.trim().endsWith('done')).toBe(true);
    expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('Renamed');
  });

  it('fails, naming the script, when it throws or rejects, keeping what it printed first', async () => {
    const dir = await appDataDir();
    const rejects = writeScript(
      dir,
      'rejects.mjs',
      [
        'export default async ({ log }) => {',
        '  for (let i = 0; i < 20000; i++) log(`line ${i} ${"x".repeat(100)}`);',
        '  await new Promise((resolve) => setTimeout(resolve, 100));',
        "  throw new Error('boom from the script');",
        '};',
      ].join('\n'),
    );

    const rejected = await runCliSlowReader([rejects, '--data-dir', dir]);
    expect(rejected.status).not.toBe(0);
    expect(rejected.stderr).toContain(`${rejects} failed: boom from the script`);
    // Everything it printed before it failed is there, rather than dropped by the exit
    expect(rejected.stdout.trim().split('\n').at(-1)).toBe(`line 19999 ${'x'.repeat(100)}`);

    const throws = writeScript(dir, 'throws.mjs', "export default () => { throw new Error('thrown at once'); };");
    const thrown = await run(['script', throws, '--data-dir', dir]);
    expect(thrown.error?.message).toBe(`${throws} failed: thrown at once`);
    // The database was closed whichever way it failed, so nothing holds the write lock
    expect(findDatabaseWriter(dir)).toBeNull();
  });

  it('refuses a file that is missing, or exports no function, changing nothing', async () => {
    const dir = await appDataDir();
    expect((await run(['script', path.join(dir, 'nope.ts'), '--data-dir', dir])).error?.message).toBe(
      `No script at ${path.join(dir, 'nope.ts')}`,
    );
    expect((await run(['script', '--data-dir', dir])).error?.message).toMatch(/^Name the script to run/);

    const noExport = writeScript(dir, 'no-export.ts', 'export const notDefault = () => 1;');
    expect((await run(['script', noExport, '--data-dir', dir])).error?.message).toBe(
      `${noExport} exports no function to run: export default ({ db, EARS, args, log }) => { ... }`,
    );
    expect(findDatabaseWriter(dir)).toBeNull();
  });

  it('writes by default, and only reads with --read-only, which works while an app runs', async () => {
    const dir = await appDataDir();
    const write = writeScript(dir, 'write.ts', "export default ({ db }: any) => db.ears.update('Document-a', { title: 'Changed' });");
    publishApi(dir);

    const read = writeScript(dir, 'read.ts', "export default ({ db }: any) => db.ears.get('Document-a')?.title;");
    const { out, err } = await ok(['script', read, '--data-dir', dir, '--read-only']);
    expect(out).toBe('Alpha');
    expect(err).toMatch(/Warning: apack is running on it/);
    // A read-only run can't write, and takes no lock
    const refused = await run(['script', write, '--data-dir', dir, '--read-only']);
    expect(refused.error?.message).toMatch(/opened read-only/);
  });
});

describe('apack db inspect', () => {
  it("shows an entity's relations, in the directions asked", async () => {
    const dir = await appDataDir();
    const both = await ok(['inspect', 'Document-b', '--data-dir', dir, '--depth', '2']);
    expect(both.out.split('\n')).toEqual([
      '[Document] Document-b "Beta, "quoted""',
      '  <- has_page (1)',
      '    [Document] Document-a "Alpha"',
      '      -> has_page (1)',
      '          [Document] Document-b',
    ]);
    const deeper = await ok(['inspect', 'Document-b', '--data-dir', dir, '--depth', '3']);
    expect(deeper.out.split('\n').at(-1)).toBe('        [Document] Document-b (shown above)');
    const outgoing = await ok(['inspect', 'Document-b', '--data-dir', dir, '--outgoing']);
    expect(outgoing.out).toBe('[Document] Document-b "Beta, "quoted""');
    expect((await ok(['inspect', 'Document-x', '--data-dir', dir])).out).toBe('Not found: Document-x');
  });

  it('shows only incoming relations with --incoming, and only the first five of a crowded type', async () => {
    const dir = await appDataDir();
    const incoming = await ok(['inspect', 'Document-a', '--data-dir', dir, '--incoming']);
    // Document-a has one outgoing relation (has_page Document-b) and no incoming one, so only its own line is left
    expect(incoming.out).toBe('[Document] Document-a "Alpha"');

    await write(dir, () => {
      for (const n of [1, 2, 3, 4, 5, 6]) untypedCreate('Document', { id: id(`Document-many-${n}`), title: `Many ${n}` });
    });
    const many = await ok(['inspect', '--type', 'Document', '--data-dir', dir]);
    const lines = many.out.split('\n');
    expect(lines[0]).toBe('8 Document entities, the first 5:');
    expect(lines.filter((line) => line.startsWith('[Document] '))).toHaveLength(5);
  });

  it('counts relations per entity type, or shows the first entities of one', async () => {
    const dir = await appDataDir();
    const stats = await ok(['inspect', '--data-dir', dir]);
    expect(stats.out.split('\n')).toContainEqual(expect.stringMatching(/^Document\s+2\s+1\s+0\.5$/));
    const byType = await ok(['inspect', '--type', 'Settings', '--data-dir', dir]);
    expect(byType.out.split('\n').slice(0, 2)).toEqual(['1 Settings entities', '[Settings] Settings-app']);
    expect((await run(['inspect', 'Document-a', '--type', 'Document', '--data-dir', dir])).error?.message).toMatch(/not both/);
    // A type no installed pack declares is a typo, not an empty result, as in export
    expect((await run(['inspect', '--type', 'Nope', '--data-dir', dir])).error?.message).toBe(
      'Not an entity type of the installed packs: Nope',
    );
    expect((await run(['inspect', '--depth', '0', '--data-dir', dir])).error?.message).toMatch(/--depth/);
  });

  it('lists nothing of a database that holds no schema, since no app has opened it', async () => {
    const dir = await appDataDir();
    const paths = _appDataPaths(dir);
    fs.rmSync(paths.database, { recursive: true });
    openDatabase({ path: paths.database }).close();
    expect((await ok(['inspect', '--data-dir', dir])).out).toBe('Entity type  Entities  Relations  Per entity');
    expect((await ok(['inspect', '--type', 'Document', '--data-dir', dir])).out).toBe('0 Document entities');
    expect((await ok(['inspect', 'Document-a', '--data-dir', dir])).out).toBe('Not found: Document-a');
  });
});

describe('apack db export', () => {
  it('writes a file per entity type with entities, the relations, and a summary', async () => {
    const dir = await appDataDir();
    const out = path.join(dir, 'export');
    await ok(['export', '--out', out, '--data-dir', dir]);
    const pages = JSON.parse(fs.readFileSync(path.join(out, 'Document.json'), 'utf-8'));
    expect(pages.map((n: { id: string }) => n.id).sort()).toEqual(['Document-a', 'Document-b']);
    expect(pages.find((n: { id: string }) => n.id === 'Document-a')).toMatchObject({ title: 'Alpha' });
    expect(JSON.parse(fs.readFileSync(path.join(out, 'all-relations.json'), 'utf-8'))).toEqual([
      { relKind: 'has_page', sourceId: 'Document-a', targetId: 'Document-b', weight: 1, info: null },
    ]);
    expect(fs.existsSync(path.join(out, 'Flow.json'))).toBe(false);
    const summary = JSON.parse(fs.readFileSync(path.join(out, 'export.json'), 'utf-8'));
    expect(summary).toMatchObject({ userDataDir: dir, format: 'json', counts: { Document: 2, Settings: 1, AppState: 1 }, relations: 1 });
    expect(summary.counts).not.toHaveProperty('relations');
  });

  it('exports the types asked, as CSV, and refuses a type no pack declares', async () => {
    const dir = await appDataDir();
    const out = path.join(dir, 'export');
    await ok(['export', '--out', out, '--type', 'Settings', '-t', 'Flow', '--format', 'csv', '--data-dir', dir]);
    expect(fs.readdirSync(out).sort()).toEqual(['Flow.csv', 'Settings.csv', 'export.json']);
    const [header, row] = fs.readFileSync(path.join(out, 'Settings.csv'), 'utf-8').split('\n');
    expect(header.split(',')).toEqual(expect.arrayContaining(['id', 'entityType', 'data']));
    expect(row).toContain('"{""app"":{""personal"":{""name"":""Developer""}}}"');
    expect((await run(['export', '--out', out, '--type', 'Nope', '--data-dir', dir])).error?.message).toBe(
      'Not an entity type of the installed packs: Nope',
    );
    expect((await run(['export', '--data-dir', dir])).error?.message).toMatch(/^--out is required/);
  });
});

describe('apack db clear-settings', () => {
  it('lists the Settings rows, and destroys them only with --force', async () => {
    const dir = await appDataDir();
    const dry = await ok(['clear-settings', '--data-dir', dir]);
    expect(dry.out).toMatch(/Would destroy 1 Settings row\(s\)/);
    expect(dry.out).toContain('Dry run: nothing was changed');
    expect(
      (await ok(['query', 'return query.of("Settings", { includeTrashed: true }).ids()', '--data-dir', dir, '-o', 'json'])).out,
    ).toContain('Settings-app');

    const forced = await ok(['clear-settings', '--force', '--data-dir', dir]);
    expect(forced.out).toContain('Destroyed 1 Settings row(s)');
    expect(
      JSON.parse((await ok(['query', 'return query.of("Settings", { includeTrashed: true }).ids()', '--data-dir', dir, '-o', 'json'])).out),
    ).toEqual([]);
    expect((await ok(['clear-settings', '--force', '--data-dir', dir])).out).toBe('No Settings rows: nothing to destroy.');
  });

  // Only the Settings rows: the command is for settings a user can't get past, not for their data
  it('leaves every other entity and its relations where they were', async () => {
    const dir = await appDataDir();
    const rows = () => ok(['query', 'return query.allEntities({ includeTrashed: true }).ids().sort()', '--data-dir', dir, '-o', 'json']);
    const before = JSON.parse((await rows()).out) as string[];

    await ok(['clear-settings', '--force', '--data-dir', dir]);

    expect(JSON.parse((await rows()).out)).toEqual(before.filter((entity) => entity !== 'Settings-app'));
    expect(
      JSON.parse((await ok(['query', 'return query.ids("Document-a").out("has_page").ids()', '--data-dir', dir, '-o', 'json'])).out),
    ).toEqual(['Document-b']);
    expect((await ok(['query', 'return get("Document-a")?.title', '--data-dir', dir])).out).toBe('Alpha');
  });

  it('refuses while an app runs on the data dir', async () => {
    const dir = await appDataDir();
    holdLock(dir);
    expect((await run(['clear-settings', '--force', '--data-dir', dir])).error?.message).toMatch(/quit it first/);
  });
});

describe('a dry run of a command that changes data', () => {
  it('reads, so it works while an app runs on the data dir and on a database that can only be read', async () => {
    const running = await appDataDir();
    publishApi(running);
    const listed = await ok(['reset', '--data-dir', running]);
    expect(listed.out).toContain('Would delete the database');
    expect(listed.err).toMatch(/Warning: apack is running on it/);
    // Only the change itself is refused
    expect((await run(['clear-settings', '--force', '--data-dir', running])).error?.message).toMatch(/quit it first/);

    const copy = await appDataDir();
    await whileUnwritable(_appDataPaths(copy).database, async () => {
      expect((await ok(['clear-settings', '--data-dir', copy])).out).toContain('Would destroy 1 Settings row(s)');
      const backup = await backupOf(copy);
      expect((await ok(['import', backup, '--data-dir', copy])).out).toContain('Would replace the current database');
    });
  });

  it('takes no lock, so two dry runs can run at once', async () => {
    const dir = await appDataDir();
    const held = holdDatabaseWriteLock(dir, 'apack db import');
    try {
      expect((await ok(['reset', '--data-dir', dir])).out).toContain('Would delete the database');
    } finally {
      held.release();
    }
  });
});

describe('a data dir a restore was cut short in', () => {
  /** Where a restore ended after it had replaced the database, and before the run history: its pages are the backup's */
  async function halfRestored(): Promise<string> {
    const dir = await appDataDir();
    const restore = path.join(_appDirOf(dir), 'restore');
    const { database, runHistory } = _appDataPaths(dir);
    fs.cpSync(database, path.join(restore, 'previous', 'database'), { recursive: true });
    fs.cpSync(runHistory, path.join(restore, 'previous', 'runHistory'), { recursive: true });
    await write(dir, () => untypedUpdate(id('Document-a'), { title: 'From the backup' }));
    fs.writeFileSync(
      path.join(restore, 'record.json'),
      JSON.stringify({ backup: '/backups/weekly', databases: ['database', 'runHistory'], media: 'kept' }),
    );
    return dir;
  }
  const title = async (dir: string) => (await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out;
  const isLeft = (dir: string) => fs.existsSync(path.join(_appDirOf(dir), 'restore'));
  const CUT_SHORT = 'Restoring a backup was cut short';

  it('is read as it is, with a warning, as long as no app runs on it and no tool changes it', async () => {
    const dir = await halfRestored();
    for (const command of [['query', "return get('Document-a')?.title"], ['runs']]) {
      const { err } = await ok([...command, '--data-dir', dir]);
      expect(err).toContain(`Warning: ${CUT_SHORT}, so some of what this reads is the backup's and some isn't`);
    }
    expect(await title(dir)).toBe('From the backup');

    const held = holdDatabaseWriteLock(dir, 'apack db import');
    expect((await ok(['runs', '--data-dir', dir])).err, 'it is being restored').not.toContain(CUT_SHORT);
    held.release();
    publishApi(dir);
    expect((await ok(['runs', '--data-dir', dir])).err).not.toContain(CUT_SHORT);
    expect(isLeft(dir)).toBe(true);
  });

  it('is put back before a command changes it', async () => {
    const dir = await halfRestored();
    const { err } = await ok(['exec', "update('Document-b', { title: 'Changed' })", '--data-dir', dir]);
    expect(err).toContain('Restoring the backup /backups/weekly was cut short: the data from before it was put back');
    expect(await title(dir)).toBe('Alpha');
    expect((await ok(['query', "return get('Document-b')?.title", '--data-dir', dir])).out).toBe('Changed');
    expect(isLeft(dir)).toBe(false);
  });

  it('is emptied by a reset, which leaves nothing to put back', async () => {
    const dir = await halfRestored();
    expect((await ok(['reset', '--data-dir', dir])).err).toContain(`Warning: ${CUT_SHORT}`);
    expect(isLeft(dir), 'a dry run changes nothing').toBe(true);

    await ok(['reset', '--force', '--data-dir', dir]);
    expect((await ok(['query', 'return query.of("Document", { includeTrashed: true }).count()', '--data-dir', dir])).out).toBe('0');
    expect(isLeft(dir)).toBe(false);
  });

  it('is changed by no command that can’t put it back, and backed up by none', async () => {
    const dir = await halfRestored();
    const refused = `${CUT_SHORT} in ${dir}. Start apack on it once, which puts the data from before back.`;
    const beside = ['exec', "update('Document-a', { title: 'Changed' })", '--allow-running-app', '--data-dir', dir];
    expect((await run(beside)).error?.message).toBe(refused);
    const out = path.join(tempDir('half-a-backup-'), 'backup');
    expect((await run(['backup', '--out', out, '--data-dir', dir])).error?.message).toBe(refused);
    expect(fs.existsSync(out)).toBe(false);

    // The app that runs on it is restoring the backup, or puts the data back only as it starts
    publishApi(dir);
    expect((await run(['reset', '--force', '--data-dir', dir])).error?.message).toContain('quit it first, since it is restoring a backup');
    expect(await title(dir)).toBe('From the backup');
    expect(isLeft(dir)).toBe(true);
  });
});

describe('apack db reset', () => {
  async function withKey(dir: string): Promise<string> {
    const file = _appDataPaths(dir).secretsFile;
    const vault = memoryKeyVault('unprotected');
    createSecretsStore({ filePath: file, osVault: () => vault, fileVault: () => vault, useFileVault: true }).add(
      'anthropic',
      'Work',
      'sk-ant-api03-test',
    );
    return file;
  }

  it('lists what it would delete, and deletes the data and stored keys only with --force', async () => {
    const dir = await appDataDir();
    const secretsFile = await withKey(dir);
    const { media, drafts } = _appDataPaths(dir);
    fs.mkdirSync(path.join(media, 'Document-a'), { recursive: true });
    fs.writeFileSync(path.join(media, 'Document-a', 'picture.png'), 'png');
    fs.mkdirSync(drafts);
    const dry = await ok(['reset', '--data-dir', dir]);
    expect(dry.out).toContain('Would delete the database');
    expect(dry.out).toContain('  Document: 2');
    expect(dry.out).toMatch(/Would delete 1 stored API key\(s\)[\s\S]*Anthropic — Work/);
    expect(dry.out).toContain(`Would delete the run history (${_appDataPaths(dir).runHistory})`);
    expect(dry.out).toContain(`Would delete the pictures and files (${media})`);
    expect(dry.out).toContain(`Would delete what was typed and isn't saved (${drafts})`);
    expect([path.join(media, 'Document-a', 'picture.png'), drafts].filter((path) => fs.existsSync(path))).toHaveLength(2);
    expect(dry.out).toContain('Dry run: nothing was changed');
    expect(JSON.parse(fs.readFileSync(secretsFile, 'utf-8')).secrets).toHaveLength(1);

    const forced = await ok(['reset', '--force', '--data-dir', dir]);
    expect(forced.out).toContain('Reset.');
    expect([media, drafts].filter((folder) => fs.existsSync(folder))).toEqual([]);
    expect(JSON.parse(fs.readFileSync(secretsFile, 'utf-8')).secrets).toEqual([]);
    expect((await ok(['runs', '--data-dir', dir])).out, 'emptied in place, since a running app holds it open').not.toContain('flow');
    const after = await ok(['query', 'return query.allEntities({ includeTrashed: true }).ids()', '--data-dir', dir, '-o', 'json']);
    expect(JSON.parse(after.out)).toEqual([]);
    expect((await ok(['reset', '--data-dir', dir])).out).toContain('Would delete 0 stored API key(s)');
  });

  // The keys are the half no backup holds, so wiping the data doesn't have to take them
  it('keeps the stored keys with --keep-keys, and says so', async () => {
    const dir = await appDataDir();
    const secretsFile = await withKey(dir);

    const dry = await ok(['reset', '--keep-keys', '--data-dir', dir]);
    expect(dry.out).toContain('Keeping 1 stored API key(s) (--keep-keys)');
    expect(dry.out).not.toContain('Would delete 1 stored API key');

    await ok(['reset', '--keep-keys', '--force', '--data-dir', dir]);
    expect(JSON.parse(fs.readFileSync(secretsFile, 'utf-8')).secrets).toHaveLength(1);
    expect(
      JSON.parse((await ok(['query', 'return query.allEntities({ includeTrashed: true }).ids()', '--data-dir', dir, '-o', 'json'])).out),
    ).toEqual([]);
  });

  it('goes ahead beside a running app, saying that it starts over', async () => {
    const dir = await appDataDir();
    publishApi(dir);
    expect((await ok(['reset', '--force', '--data-dir', dir])).out).toContain('running apack starts over');
    expect((await ok(['query', 'return query.of("Document", { includeTrashed: true }).count()', '--data-dir', dir])).out).toBe('0');
  });

  /** How many rows of each entity a data dir's database has, read without its packs */
  const rowsIn = (dir: string) =>
    inspectDatabase(_appDataPaths(dir).database, (ears) =>
      Object.fromEntries(
        ears.catalog().types.flatMap(({ name, count, trashed }) => (count + trashed > 0 ? [[name, count + trashed]] : [])),
      ),
    );

  // As an apack whose packs were built another way leaves it, which is when a developer is told to reset
  it('needs none of the installed packs, and lists the rows of one that is gone', async () => {
    const dir = await appDataDir();
    const packs = path.join(_appDirOf(dir), 'packs');
    installBeside(dir, 'scribbles', { Scribble: {} });
    await write(dir, () => {
      untypedCreate('Scribble', { id: id('Scribble-a') });
      // One in the trash goes as well, so it counts
      trash(untypedCreate('Scribble', { id: id('Scribble-b') }));
    });
    fs.rmSync(path.join(packs, 'scribbles'), { recursive: true });
    fs.rmSync(path.join(packs, 'default-setup', 'snapshot.json'));
    fs.writeFileSync(path.join(_appDirOf(dir), 'installed-packs.json'), 'not a record');
    expect((await run(['query', 'return 1', '--data-dir', dir])).error, 'no other command opens it').toBeDefined();

    const dry = await ok(['reset', '--data-dir', dir]);
    expect(dry.out).toContain('  Document: 2');
    expect(dry.out).toContain('  Scribble: 2');
    expect(rowsIn(dir)).toEqual({ found: expect.objectContaining({ Document: 2, Scribble: 2 }) });

    expect((await ok(['reset', '--force', '--data-dir', dir])).out).toContain('Reset.');
    expect(rowsIn(dir)).toEqual({ found: {} });
    expect(findDatabaseWriter(dir), 'the lock is released').toBeNull();
    expect(fs.readdirSync(packs).sort(), 'the packs stay').toEqual(['default-setup']);
  });

  it("deletes files it can't read, for the next start to make new ones", async () => {
    const dir = await appDataDir();
    const { database, runHistory, secretsFile } = _appDataPaths(dir);
    writeUnreadableFiles(database);
    writeUnreadableFiles(runHistory);
    fs.writeFileSync(secretsFile, 'not keys');

    const dry = await ok(['reset', '--data-dir', dir]);
    expect(dry.out).toMatch(/Would delete the database \(.*\):\n {2}\(can't be read: not a valid database: /);
    expect(dry.out).toMatch(/Would delete the run history \(.*\)\n {2}\(can't be read: /);
    expect(dry.out).toMatch(/Would delete the stored API keys, which no backup holds:\n {2}\(can't be read: /);
    expect([database, runHistory, secretsFile].filter((file) => fs.existsSync(file))).toHaveLength(3);

    expect((await ok(['reset', '--force', '--data-dir', dir])).out).toContain('Reset.');
    expect([database, runHistory, secretsFile].filter((file) => fs.existsSync(file))).toEqual([]);
    // As the app's next start opens it
    await write(dir, () => untypedCreate('Document', { id: id('Document-new'), title: 'New' }));
    expect(rowsIn(dir)).toEqual({ found: { Document: 1 } });
  });

  it("keeps stored keys it can't read with --keep-keys", async () => {
    const dir = await appDataDir();
    const { secretsFile } = _appDataPaths(dir);
    fs.writeFileSync(secretsFile, 'not keys');
    expect((await ok(['reset', '--keep-keys', '--force', '--data-dir', dir])).out).toMatch(
      /Keeping the stored API keys \(--keep-keys\)\n {2}\(can't be read: /,
    );
    expect(fs.readFileSync(secretsFile, 'utf-8')).toBe('not keys');
  });

  it.each(['database', 'runHistory'] as const)("deletes nothing beside a running app when its %s can't be read", async (store) => {
    const dir = await appDataDir();
    const paths = _appDataPaths(dir);
    fs.mkdirSync(paths.media, { recursive: true });
    writeUnreadableFiles(paths[store]);
    holdLock(dir);

    const { error, out } = await run(['reset', '--force', '--data-dir', dir]);
    expect(error?.message).toMatch(/quit it first, since .* can't be read and has to be deleted/);
    expect(out, 'nothing is said to be deleted').toBe('');
    expect([paths.database, paths.runHistory, paths.media].filter((file) => fs.existsSync(file))).toHaveLength(3);
    expect(findDatabaseWriter(dir), 'the lock is released').toBeNull();
    expect((await ok(['reset', '--data-dir', dir])).out, 'a dry run still lists it').toContain("can't be read");
  });
});

describe('apack db import', () => {
  const backupWith = async (title: string, options: { withRunHistory?: boolean } = {}) => {
    const source = await appDataDir();
    await write(source, () => {
      untypedUpdate(id('Document-a'), { title });
      destroy(id('Document-b'));
    });
    return backupOf(source, { withMedia: true, ...options });
  };

  it('lists the backup and what it replaces, and replaces the database and media only with --force', async () => {
    const dir = await appDataDir();
    const backup = await backupWith('From the backup');
    const dry = await ok(['import', backup, '--data-dir', dir]);
    expect(dry.out).toContain(`Backup: ${backup}`);
    expect(dry.out).toContain('  holds: database, media');
    expect(dry.out).toMatch(/Would replace the current database, which holds:\n(.*\n)*  Document: 2/);
    expect(dry.out).toContain('Dry run: nothing was changed');
    expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('Alpha');

    await ok(['import', backup, '--force', '--data-dir', dir]);
    expect(
      (
        await ok([
          'query',
          "return [get('Document-a')?.title, query.of('Document', { includeTrashed: true }).count()]",
          '--data-dir',
          dir,
          '-o',
          'json',
        ])
      ).out,
    ).toBe(JSON.stringify(['From the backup', 1], null, 2));
    expect(fs.readFileSync(path.join(_appDataPaths(dir).media, 'image.png'), 'utf-8')).toBe('png');
  });

  it('says what made the backup, and names it when the files are in a format it cannot read', async () => {
    const dir = await appDataDir();
    const backup = await backupWith('From the backup');
    const metadata = JSON.parse(fs.readFileSync(path.join(backup, 'metadata.json'), 'utf-8'));
    expect(metadata).toMatchObject({ appVersion: '0.3.14', storageFormats: { database: DATABASE_FORMAT } });
    expect(Object.keys(metadata).sort()).toEqual([
      'appVersion',
      'databases',
      'entityTypes',
      'includesMedia',
      'storageFormats',
      'timestamp',
    ]);

    const listed = await ok(['import', backup, '--data-dir', dir]);
    expect(listed.out).toMatch(/made .* by apack 0\.3\.14/);

    // The database's files are ones this version can't read
    writeUnreadableFiles(path.join(backup, 'database'));
    const refused = await run(['import', backup, '--force', '--data-dir', dir]);
    expect(refused.error?.message).toMatch(/not a valid database/);
    expect(refused.error?.message).toContain("The database in this backup, which apack 0.3.14 made, can't be read");
    expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('Alpha');
  });

  // Every database the import would put in place, not only the main one: finding it afterwards would leave the
  // rollback to put the user's data back
  it('refuses a backup whose run history this version cannot read, before replacing anything', async () => {
    const dir = await appDataDir();
    const backup = await backupWith('From the backup', { withRunHistory: true });
    expect(fs.existsSync(path.join(backup, 'runHistory'))).toBe(true);
    // Files that aren't a run history at all: the app's database where the run history's should be
    fs.rmSync(path.join(backup, 'runHistory'), { recursive: true });
    fs.cpSync(path.join(backup, 'database'), path.join(backup, 'runHistory'), { recursive: true });

    const refused = await run(['import', backup, '--force', '--data-dir', dir]);

    expect(refused.error?.message).toMatch(/is a database, but not a flow run history/);
    // Nothing was put in place: the import says so for each database it replaces
    expect(refused.err).not.toContain('Imported ');
    expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('Alpha');
  });

  it('brings back the run history the backup holds', async () => {
    const dir = await appDataDir();
    const backup = await backupWith('From the backup', { withRunHistory: true });
    const history = () => runHistoryAt(_appDataPaths(dir).runHistory);
    const before = history();
    before.delete('RunNode-1');
    before.close();

    await ok(['import', backup, '--force', '--data-dir', dir]);

    const after = history();
    try {
      expect(after.get('RunNode-1')).toMatchObject({ status: 'completed' });
    } finally {
      after.close();
    }
  });

  it("restores a backup whose metadata claims a format its databases aren't in", async () => {
    const dir = await appDataDir();
    const backup = await backupWith('From the backup');
    const metadataFile = path.join(backup, 'metadata.json');
    const metadata = JSON.parse(fs.readFileSync(metadataFile, 'utf-8'));
    // The files are what says whether a backup restores: a metadata.json claiming otherwise doesn't cost the
    // user a backup that opens and reads
    fs.writeFileSync(metadataFile, JSON.stringify({ ...metadata, storageFormats: { database: 99 } }));

    await ok(['import', backup, '--force', '--data-dir', dir]);
    expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('From the backup');
  });

  it('restores a backup made before what wrote it was recorded', async () => {
    const dir = await appDataDir();
    const backup = await backupWith('From the old backup');
    const metadataFile = path.join(backup, 'metadata.json');
    const { appVersion: _appVersion, storageFormats: _storageFormats, ...older } = JSON.parse(fs.readFileSync(metadataFile, 'utf-8'));
    fs.writeFileSync(metadataFile, JSON.stringify(older));

    const listed = await ok(['import', backup, '--data-dir', dir]);
    expect(listed.out).not.toContain('by apack');
    // The files' own stamp still answers for it
    await ok(['import', backup, '--force', '--data-dir', dir]);
    expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('From the old backup');
  });

  it("keeps the backup's own progress lines off stdout, so only the command's output is there", async () => {
    const dir = await appDataDir();
    const backup = await backupWith('From the backup');
    const { out, err } = await ok(['import', backup, '--force', '--data-dir', dir]);
    expect(err).toContain('Imported database');
    expect(err).toContain('Import completed');
    expect(out).not.toMatch(/Imported database|Restored media|Import completed/);
    expect(out.trim().split('\n').at(-1)).toBe('Imported.');
  });

  it('refuses a backup that is not one or lacks a database, changing nothing', async () => {
    const dir = await appDataDir();
    const notBackup = tempDir('not-backup-');
    expect((await run(['import', notBackup, '--force', '--data-dir', dir])).error?.message).toMatch(/^No backup found in this folder: /);

    const missing = await backupWith('x');
    fs.rmSync(path.join(missing, 'database'), { recursive: true });
    expect((await run(['import', missing, '--force', '--data-dir', dir])).error?.message).toMatch(/database folder is missing/);

    expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('Alpha');
  });

  it('says when the backup lists a store it holds nothing for, rather than dropping it quietly', async () => {
    const dir = await appDataDir();
    const backup = await backupWith('From the backup');
    const metadata = JSON.parse(fs.readFileSync(path.join(backup, 'metadata.json'), 'utf-8'));
    // Listed, but the folder isn't there: empty when the backup was made, or lost since
    fs.writeFileSync(path.join(backup, 'metadata.json'), JSON.stringify({ ...metadata, databases: ['database', 'runHistory'] }));

    const listed = await ok(['import', backup, '--data-dir', dir]);
    expect(listed.out).toContain('was made with runHistory, which it has no more, so what is here of that stays');

    await ok(['import', backup, '--force', '--data-dir', dir]);
    expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('From the backup');
    const history = runHistoryAt(_appDataPaths(dir).runHistory);
    expect(history.get('RunNode-1')).toMatchObject({ status: 'completed' });
    history.close();
  });

  it('says when the backup holds rows of a type no installed pack declares, and keeps them', async () => {
    const dir = await appDataDir();
    const source = await appDataDir();
    // A pack was installed when the backup was made and declared Bookmark, which the target dir's packs don't
    installBeside(source, 'bookmarks', { Bookmark: {} });
    await write(source, () => {
      untypedCreate('Bookmark', { id: id('Bookmark-1'), url: 'https://example.com' });
      untypedCreate('Bookmark', { id: id('Bookmark-2'), url: 'https://example.org' });
    });
    const backup = path.join(tempDir('backup-'), 'with the bookmarks');
    await ok(['backup', '--data-dir', source, '--out', backup]);

    const dry = await ok(['import', backup, '--data-dir', dir]);
    expect(dry.out).toContain('holds 2 Bookmark (of "bookmarks") that no installed pack declares');

    await ok(['import', backup, '--force', '--data-dir', dir]);
    // Kept, not dropped: installing that pack again brings them back into use
    const kept = await ok(['query', "return get('Bookmark-1')?.url", '--data-dir', dir]);
    expect(kept.out).toBe('https://example.com');
  });

  it("refuses a backup from a newer apack, saying how to import it without what this one can't hold", async () => {
    const dir = await appDataDir();
    const backup = await backupWith('From the backup');
    const metadata = JSON.parse(fs.readFileSync(path.join(backup, 'metadata.json'), 'utf-8'));
    fs.writeFileSync(
      path.join(backup, 'metadata.json'),
      JSON.stringify({ ...metadata, databases: [...metadata.databases, 'searchIndex'] }),
    );

    const refused = await run(['import', backup, '--force', '--data-dir', dir]);
    expect(refused.error?.message).toBe(
      "The backup also holds searchIndex, which this apack doesn't have: it was made by a newer one, and importing it "
        + 'would replace your data with an incomplete copy. Run again with --skip-unknown to import it without those.',
    );
    expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('Alpha');

    // The dry run says what it would leave out
    expect((await ok(['import', backup, '--skip-unknown', '--data-dir', dir])).out).toContain(
      "leaving out searchIndex, which this apack doesn't have",
    );

    await ok(['import', backup, '--force', '--skip-unknown', '--data-dir', dir]);
    expect((await ok(['query', "return get('Document-a')?.title", '--data-dir', dir])).out).toBe('From the backup');
  });

  it('refuses while an app runs on the data dir', async () => {
    const dir = await appDataDir();
    const backup = await backupWith('x');
    holdLock(dir);
    expect((await run(['import', backup, '--force', '--data-dir', dir])).error?.message).toMatch(/quit it first/);
  });
});

describe('apack db', () => {
  it('prints its usage, and each command its own', async () => {
    expect((await ok([])).out).toMatch(/^Usage: apack db <command>/);
    expect((await ok(['reset', '--help'])).out).toMatch(/^Usage: apack db reset \[--force\]/);
    expect((await run(['nope'])).error?.message).toMatch(/^Unknown db command: nope/);
  });
});

// A data dir whose rows outlived the pack that declared their types: the rows are there and nothing accounts for
// the names. This is the measured case — a query naming an entity type answered with the whole database.
describe('a data dir whose packs are gone', () => {
  /** An app's data dir with the pack uninstalled, which is what deleting a pack's directory leaves behind */
  async function withoutItsPack(): Promise<{ dir: string; packDir: string }> {
    const dir = await appDataDir();
    const packDir = path.join(_appDirOf(dir), 'packs', 'default-setup');
    const kept = tempDir('apack-pack-');
    fs.cpSync(packDir, kept, { recursive: true });
    fs.rmSync(packDir, { recursive: true });
    return { dir, packDir: kept };
  }

  it('answers a query that names an undeclared type with that type, not with everything', async () => {
    const { dir } = await withoutItsPack();
    const everything = await ok(['query', 'return query.allEntities().ids().length', '--data-dir', dir]);
    const pages = await ok(['query', 'return query.of(EARS.Entity.Document).ids().sort()', '--data-dir', dir, '-o', 'json']);

    expect(JSON.parse(pages.out)).toEqual(['Document-a', 'Document-b']);
    // The assertion only means something while the two differ: the bug answered a query for pages with this
    expect(Number(everything.out)).toBeGreaterThan(2);
  });

  it('says which types nothing declares, and how many rows each has', async () => {
    const { dir } = await withoutItsPack();
    const { err } = await ok(['query', 'return 1', '--data-dir', dir]);

    expect(err).toContain('Document (2)');
    expect(err).toContain('no installed pack declares these entity types, which the data holds anyway');
    expect(err).toContain('name their pack with --schema-from before changing them');
  });

  it('names the relation kinds that the data knows, and no other', async () => {
    const { dir } = await withoutItsPack();
    // A kind default-setup declares rather than the SDK, so no manifest here has it
    expect((await ok(['query', 'return EARS.RelKind.HAS_PAGE', '--data-dir', dir])).out).toBe('has_page');

    const { error } = await run(['query', 'return EARS.RelKind.CITES', '--data-dir', dir]);
    expect(error?.message).toMatch(/^"CITES" is not a relation kind this database can account for\.[\s\S]*--schema-from/);
  });

  it('declares them again when --schema-from names the pack, and stops warning', async () => {
    const { dir, packDir } = await withoutItsPack();
    const { out, err } = await ok([
      'query',
      'return query.of(EARS.Entity.Document).ids().length',
      '--data-dir',
      dir,
      '--schema-from',
      packDir,
    ]);

    expect(out).toBe('2');
    expect(err).not.toContain('no installed pack declares');
    expect(err).not.toContain('has no packs installed');
  });

  // Declared wins, so a pack's name keeps the value it declared rather than the type it happens to be stored as
  it('lets a declared name keep its declared value', async () => {
    const { dir, packDir } = await withoutItsPack();
    const { out } = await ok(['query', 'return EARS.Entity.Document', '--data-dir', dir, '--schema-from', packDir]);
    expect(out).toBe('Document');
  });
});
