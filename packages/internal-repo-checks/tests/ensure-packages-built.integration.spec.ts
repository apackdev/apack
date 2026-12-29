// What `npm run packages:ensure` knows of the packages of this checkout, asked with `--check`, which builds none, and what
// a pack's own vitest does with the answer. A suite of this workspace runs once they are built.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it, onTestFinished } from 'vitest';
import { CHECKOUT_MARKER, PACKAGES_PREBUILT_ENV, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { execFileWhileWorking, pollWhileWorking, processWork } from '@apackdev/sdk/progress';
import { runWatched } from '../../../scripts/lib/watched-spawn.ts';

const made: string[] = [];
afterEach(() => made.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function temporary(name: string): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`)));
  made.push(dir);
  return dir;
}

/** Told nothing of whether the packages are built, which a step of the chain is, and to say what it says without colours */
const asked = (env: NodeJS.ProcessEnv) => ({
  ...process.env,
  [PACKAGES_PREBUILT_ENV]: undefined,
  FORCE_COLOR: undefined,
  NO_COLOR: '1',
  ...env,
});

async function run(cwd: string, [script, ...args]: readonly [string, ...string[]], env: NodeJS.ProcessEnv = {}) {
  let said = '';
  const { code } = await runWatched([process.execPath, path.join(REPO_ROOT, script), ...args], {
    cwd,
    env: asked(env),
    output: (chunk) => (said += chunk.toString()),
  });
  return { code, said };
}

/** Starts one that goes on until the test ends, and answers what waits for `text` and gives all it said since the last */
function start(cwd: string, [script, ...args]: readonly [string, ...string[]], env: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, [path.join(REPO_ROOT, script), ...args], {
    cwd,
    env: asked(env),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  onTestFinished(async () => {
    const ended = once(child, 'exit');
    if (child.exitCode === null && child.kill()) await ended;
  });
  let said = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => (said += chunk.toString()));
  return async (text: string): Promise<string> => {
    const heard = () => (said.includes(text) ? said : undefined);
    try {
      const all = await pollWhileWorking(heard, { work: processWork(child.pid!), what: `What was to say "${text}"` });
      said = '';
      return all;
    } catch (error) {
      throw new Error(`${(error as Error).message}. It said:\n${said}`);
    }
  };
}

const check = (env?: NodeJS.ProcessEnv) => run(REPO_ROOT, [CHECKOUT_MARKER, '--check'], env);

const EDITED = 'packages/host/src/bus/index.ts';

/** An environment in which git reads one line more in a file of the host once `edit` says so: no spec changes what is here */
async function editable() {
  const dir = temporary('edited');
  const [index, attributes] = [path.join(dir, 'index'), path.join(dir, 'attributes')];
  const git = async (...args: string[]) =>
    (await execFileWhileWorking('git', args, { cwd: REPO_ROOT, env: { ...process.env, GIT_INDEX_FILE: index } })).stdout.trim();
  fs.copyFileSync(path.resolve(REPO_ROOT, await git('rev-parse', '--git-dir'), 'index'), index);
  // An index that does not say when it last read the file, so that git reads it each time, through the filter
  await git('update-index', '--cacheinfo', `100644,${await git('rev-parse', `:${EDITED}`)},${EDITED}`);
  const settings = Object.entries({ 'core.attributesFile': attributes, 'filter.longer.clean': 'cat; echo' });
  const env: NodeJS.ProcessEnv = {
    GIT_INDEX_FILE: index,
    GIT_CONFIG_COUNT: String(settings.length),
    ...Object.fromEntries(
      settings.flatMap(([key, value], at) => [
        [`GIT_CONFIG_KEY_${at}`, key],
        [`GIT_CONFIG_VALUE_${at}`, value],
      ]),
    ),
  };
  const edit = (is: boolean) => fs.writeFileSync(attributes, is ? `${EDITED} filter=longer\n` : '');
  edit(true);
  return { env, edit };
}

it('says nothing where each is built from what is there, whatever app its caller is for', async () => {
  expect(await check()).toEqual({ code: 0, said: '' });
  expect(await check({ NODE_ENV: 'development', APACK_ENV: 'test', APACK_USER_DATA_DIR: os.tmpdir() })).toEqual({ code: 0, said: '' });
});

// `npm run test:e2e` builds with the chain, and each test then asks this command whether the packages are built
it('looks for the same build as the chain makes with a terminal broker of your own named', async () => {
  const ofThisRun = Object.keys(process.env).filter((name) => /^(APACK_|NODE_ENV$|NODE_OPTIONS$)/.test(name));
  const { said } = await run(REPO_ROOT, ['scripts/chain.ts', '--dry', '--only', 'package:*'], {
    ...Object.fromEntries(ofThisRun.map((name) => [name, undefined])),
    APACK_TERMINAL_BINARY: process.execPath,
  });
  expect(said).toMatch(/^0 of [1-9]\d* steps would run$/m);
});

it('names each that a change to what it is made of has left behind', async () => {
  const { code, said } = await check((await editable()).env);
  expect(said).toContain(`packages/tools: ${EDITED} changed`);
  expect(said, 'neither is made of the host').not.toMatch(/packages\/(sdk|ui):/);
  expect(said).toContain('npm run packages:ensure');
  expect(code).toBe(2);
});

it("keeps a pack's own vitest from testing with a harness that is behind, for as long as it is", async () => {
  const pack = temporary('pack');
  fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(pack, 'node_modules'), 'dir');
  fs.mkdirSync(path.join(pack, 'tests'));
  const write = (file: string, text: string) => fs.writeFileSync(path.join(pack, file), text);
  const save = () => write('tests/any.spec.ts', `import { it } from 'vitest';\nit('runs', () => {}); // ${performance.now()}\n`);
  save();
  write('package.json', JSON.stringify({ name: 'pack', version: '1.0.0', type: 'module' }));
  write(
    'vitest.config.ts',
    `import { definePackTestConfig } from '@apackdev/tools/testing/vitest';
export default definePackTestConfig();
`,
  );
  write(
    'tests/setup.ts',
    `import { definePack } from '@apackdev/sdk/define';
import { setupPackTests } from '@apackdev/tools/testing/harness';
await setupPackTests({ packDir: '.', pack: definePack({ id: 'watched', name: 'Watched', features: {} }) });
`,
  );
  const [passed, refused] = [/Tests\s+1 passed/, /npm run packages:ensure/];
  const { env, edit } = await editable();
  const vitest = 'node_modules/vitest/vitest.mjs';
  expect(await run(pack, [vitest, 'run'], env)).toMatchObject({ code: 1, said: expect.stringMatching(refused) as string });

  const said = start(pack, [vitest, '--watch'], env);
  expect(await said('for file changes'), 'behind as it starts').toMatch(refused);
  edit(false);
  save();
  expect(await said('for file changes'), 'built').toMatch(passed);
  edit(true);
  save();
  expect(await said('for file changes'), 'behind again').toMatch(refused);
});
