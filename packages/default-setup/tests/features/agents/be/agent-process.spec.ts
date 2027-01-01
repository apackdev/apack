// The process an agent is, with Node standing in for the CLI: how each way it can end reaches whoever started it
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { describeEnd, runAgent, startAgent, type AgentProcess } from '#features/agents/be/agent-process.ts';
import type { AgentIdentity } from '#features/agents/be/programs.ts';
import { settingsOf } from '#generated/settings.ts';

const node: AgentIdentity = {
  id: 'node',
  name: 'Node',
  program: { command: 'node', places: { win32: [], unix: [] }, oldest: '24.0.0', install: 'brew install node', signIn: 'node --sign-in' },
};

beforeEach(() => {
  settingsOf('agents').set({ path: ['agents', 'node'], value: { program: process.execPath } });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

/** Says where it is, for in the folder that the app happens to run in it could find what a repository names */
const WHERE = ['-e', 'console.log(JSON.stringify(process.cwd()))'];

/** Every value it says, to its end */
async function allOf(lines: AsyncIterable<unknown>): Promise<unknown[]> {
  const values: unknown[] = [];
  for await (const value of lines) values.push(value);
  return values;
}

describe('an agent run once', () => {
  // Each that waits ends itself, so one that was not stopped is gone soon after its case
  const waits = ['-e', 'setTimeout(() => {}, 60_000)'];

  it('answers with what it printed', async () => {
    await expect(runAgent(node, ['-e', "console.log('1.2.3')"])).resolves.toBe('1.2.3');
  });

  it("works in its user's home folder where it is given none", async () => {
    await expect(runAgent(node, WHERE).then(JSON.parse)).resolves.toBe(await realpath(homedir()));
  });

  it("runs in the user's environment, without the app's own variables or its model key, which its tools would get", async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-placeholder');
    vi.stubEnv('APACK_USER_DATA_DIR', '/stand-in/user-data');
    vi.stubEnv('THE_USERS_OWN', 'kept');

    const env = JSON.parse(await runAgent(node, ['-p', 'JSON.stringify(process.env)'], { env: { FOR_IT_ALONE: 'given' } }));

    expect(env).toMatchObject({ THE_USERS_OWN: 'kept', FOR_IT_ALONE: 'given', PATH: process.env.PATH });
    for (const name of ['ANTHROPIC_API_KEY', 'APACK_USER_DATA_DIR', 'NODE_ENV']) expect(env, name).not.toHaveProperty(name);
    expect(process.env.ANTHROPIC_API_KEY).toBe('sk-ant-placeholder');
  });

  it('fails with how it ended and what it said of it', async () => {
    const failed = runAgent(node, ['-e', "console.error('not signed in'); process.exitCode = 2"]);
    await expect(failed).rejects.toThrow('Node ended with exit code 2: not signed in');
  });

  it('fails with why, wherever it says that: where it is known to, where an error belongs, or in all it printed', async () => {
    const says = (printed: string, complained: string) => [
      '-e',
      `console.log(${JSON.stringify(printed)}); console.error(${JSON.stringify(complained)}); process.exitCode = 1`,
    ];
    const whyIn = (printed: string) => printed.split('because ')[1];
    const failing = (args: string[], asking = {}) => runAgent(node, args, asking).catch((error: Error) => error.message);

    expect(await failing(says('no, because it is late', 'a warning'), { whyIn })).toBe('Node ended with exit code 1: it is late');
    expect(await failing(says('no', 'it is broken'), { whyIn })).toBe('Node ended with exit code 1: it is broken');
    expect(await failing(says('it is broken', ''))).toBe('Node ended with exit code 1: it is broken');
  });

  it('is only ever the one its settings name in a test run, where another would act as whoever runs it', async () => {
    settingsOf('agents').set({ path: ['agents', 'node'], value: {} });
    await expect(runAgent(node, [])).rejects.toThrow('A test run starts only the Node set as its path, and none is set');
    settingsOf('agents').set({ path: ['agents', 'node'], value: { program: '/no/such/node' } });
    await expect(runAgent(node, [])).rejects.toThrow('A test run starts only the Node set as its path, and nothing is at /no/such/node');
  });

  it('says how to install one that can not be run', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'no-agent-'));
    try {
      const file = join(folder, 'node');
      await writeFile(file, '', { mode: 0o600 });
      settingsOf('agents').set({ path: ['agents', 'node'], value: { program: file } });
      await expect(runAgent(node, [])).rejects.toThrow(
        `Node wasn't found at "${file}". Install it with \`brew install node\`, or set its program in Settings → Agents.`,
      );
    } finally {
      await rm(folder, { recursive: true });
    }
  });

  it('says that the folder is gone, and not that the agent is', async () => {
    await expect(runAgent(node, [], { cwd: '/no/such/folder' })).rejects.toThrow('The folder /no/such/folder no longer exists');
  });

  it('fails when no answer has come in the time it was given', async () => {
    await expect(runAgent(node, waits, { timeoutMs: 200 })).rejects.toThrow("Node didn't answer within 0 seconds");
  });

  it("fails with the caller's reason when the caller stops it", async () => {
    const stopping = new AbortController();
    const run = runAgent(node, waits, { signal: stopping.signal });
    const reason = new Error('the user closed the panel');
    stopping.abort(reason);
    await expect(run).rejects.toBe(reason);
  });
});

describe('an agent that npm installed on Windows', () => {
  const START = ['@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0'];
  /** What npm puts there for a program, and for a file of JavaScript */
  const FOR_A_PROGRAM = [...START, '"%dp0%\\node_modules\\tool\\bin\\tool.exe"   %*', ''];
  const FOR_JAVASCRIPT = [
    ...START,
    '',
    'IF EXIST "%dp0%\\node.exe" (',
    '  SET "_prog=%dp0%\\node.exe"',
    ') ELSE (',
    '  SET "_prog=node"',
    '  SET PATHEXT=%PATHEXT:;.JS;=;%',
    ')',
    '',
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\tool\\bin\\tool.js" %*',
    '',
  ];

  /** Puts that there as the agent, and answers the folder of what it starts */
  async function install(script: string[], mode = 0o600): Promise<string> {
    const folder = await mkdtemp(join(tmpdir(), 'npm-'));
    onTestFinished(() => rm(folder, { recursive: true }));
    const bin = join(folder, 'node_modules', 'tool', 'bin');
    await mkdir(bin, { recursive: true });
    await writeFile(join(folder, 'tool.cmd'), script.join('\r\n'), { mode });
    settingsOf('agents').set({ path: ['agents', 'node'], value: { program: join(folder, 'tool.cmd') } });
    return bin;
  }

  it('is the program that is named there, and is told what it is to be, whatever a shell would make of that', async () => {
    await symlink(process.execPath, join(await install(FOR_A_PROGRAM), 'tool.exe'));
    await expect(runAgent(node, ['-p', '"a & b > c"'])).resolves.toBe('a & b > c');
  });

  it('is the JavaScript that is named there, by the Node beside it where there is one', async () => {
    const bin = await install(FOR_JAVASCRIPT);
    await writeFile(join(bin, 'tool.js'), 'console.log(JSON.stringify([process.argv0, ...process.argv.slice(2)]))');
    const told = ['--say', 'a & b "c" %PATH%'];
    await expect(runAgent(node, told).then(JSON.parse)).resolves.toEqual(['node', ...told]);
    const talkedTo = await startAgent(node, told, {});
    expect(await allOf(talkedTo.lines)).toEqual([['node', ...told]]);

    const beside = join(dirname(dirname(dirname(bin))), 'node.exe');
    await symlink(process.execPath, beside);
    await expect(runAgent(node, told).then(JSON.parse)).resolves.toEqual([beside, ...told]);
  });

  it('is none where a script of somebody else names nothing that can be started', async () => {
    await install(['@ECHO off', 'wsl tool %*']);
    await expect(runAgent(node, [])).rejects.toThrow(
      /tool\.cmd" doesn't say which program it starts\. Set that one in Settings → Agents\./,
    );
  });

  it.skipIf(process.getuid?.() === 0)('is told of as one that is not there, where it may not be read', async () => {
    await install(FOR_A_PROGRAM, 0o000);
    await expect(runAgent(node, [])).rejects.toThrow("Node wasn't found at");
  });
});

describe('an agent talked to', () => {
  /** One that says it is up, then does `onTerm` when told to end, and otherwise lives on */
  async function running(onTerm: string, limits: { killGraceMs?: number; idleMs?: number } = {}): Promise<AgentProcess> {
    const code = `process.on('SIGTERM', () => { ${onTerm} }); setInterval(() => {}, 1000); console.log('{"type":"up"}')`;
    const agent = await startAgent(node, ['-e', code], limits);
    for await (const _line of agent.lines) break;
    return agent;
  }

  it('is told what is written to it, and is over once told that nothing more comes', async () => {
    const echo = `process.stdin.on('data', (chunk) => process.stdout.write(chunk))`;
    const agent = await startAgent(node, ['-e', echo], {});
    expect(agent.write({ say: 'one' })).toBe(true);
    expect(agent.write({ say: 'two' })).toBe(true);
    const said = allOf(agent.lines);
    await agent.close();

    expect(await said).toEqual([{ say: 'one' }, { say: 'two' }]);
    expect(await agent.gone).toMatchObject({ exitCode: 0 });
    expect(agent.write({ say: 'three' })).toBe(false);
  });

  it("works in its user's home folder where it is given none", async () => {
    expect(await allOf((await startAgent(node, WHERE, {})).lines)).toEqual([await realpath(homedir())]);
  });

  it('passes over a line that is no JSON', async () => {
    const agent = await startAgent(node, ['-e', `console.log('{"n":1}\\nwarning: something\\n{"n":2}')`], {});
    expect(await allOf(agent.lines)).toEqual([{ n: 1 }, { n: 2 }]);
  });

  it('ends in its own way when it is told to end', async () => {
    const agent = await running('process.exit(3)');
    agent.kill();
    expect(await agent.gone).toMatchObject({ exitCode: 3, signal: null });
  });

  it('is killed when it takes no notice of being told to, so its turn gives the thread back', async () => {
    const agent = await running('', { killGraceMs: 50 });
    agent.kill();
    const end = await agent.gone;
    expect(end).toMatchObject({ signal: 'SIGKILL' });
    expect(describeEnd(node, end)).toBe('Node was stopped by SIGKILL');
  });

  it('is ended once it does no work, where it is to be, unless that is called off', async () => {
    const [one, other] = [await running('process.exit(3)', { idleMs: 400 }), await running('process.exit(4)', { idleMs: 400 })];
    try {
      one.endUnlessWorking()();
      other.endUnlessWorking();
      expect(await other.gone).toMatchObject({ exitCode: 4 });
      expect(one.write({ say: 'still there?' })).toBe(true);
    } finally {
      one.kill();
    }
    expect(await one.gone).toMatchObject({ exitCode: 3 });
  });

  /** A program that does nothing, past where a test left waiting on it fails, and then ends by itself */
  const LIVES_ON = 'setTimeout(() => {}, 150_000)';

  it.each([
    ['ends', 'process.exitCode = 0', { exitCode: 0, signal: null }],
    ['is told to end', 'setInterval(() => {}, 1000)', { signal: 'SIGTERM' }],
  ])('is over when it %s, with all it wrote, though a program it started still holds its output', async (_ends, then, ended) => {
    const lines = 2000;
    const agent = await startAgent(
      node,
      [
        '-e',
        `
      const started = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(LIVES_ON)}], { stdio: 'inherit' })
      started.unref()
      console.log(JSON.stringify({ started: started.pid }))
      for (let n = 1; n <= ${lines}; n++) console.log(JSON.stringify({ n, text: 'x'.repeat(100) }))
      ${then}`,
      ],
      {},
    );
    let started = 0;
    let last = 0;
    try {
      for await (const { started: pid, n } of agent.lines as AsyncIterable<{ started?: number; n?: number }>) {
        if (pid) started = pid;
        if (n) last = n;
        if (n === lines && 'signal' in ended && ended.signal) agent.kill();
      }

      expect(await agent.gone).toMatchObject(ended);
      expect(last).toBe(lines);
      expect(() => process.kill(started, 0), 'the program it started still runs').not.toThrow();
    } finally {
      if (started) process.kill(started, 'SIGKILL');
    }
  });

  it('is over when it ends, though a program it started never stops writing to its output', async () => {
    // It ends as its output is closed, or by itself, past where a test left waiting on it fails
    const writes = `
      const line = Buffer.from('x'.repeat(1000) + String.fromCharCode(10))
      const end = Date.now() + 150_000
      process.send('writing')
      while (Date.now() < end) {
        try { require('node:fs').writeSync(1, line) } catch (error) { if (error.code !== 'EAGAIN') process.exit() }
      }`;
    const agent = await startAgent(
      node,
      [
        '-e',
        `
      const stdio = ['ignore', 'inherit', 'ignore', 'ipc']
      require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(writes)}], { stdio })
        .once('message', () => process.exit())`,
      ],
      {},
    );

    await allOf(agent.lines);

    expect(await agent.gone).toMatchObject({ exitCode: 0 });
  });

  it('waits for a reader that is at something else, and leaves it nothing it did not get', async () => {
    const pidAnd300Lines = `
      console.log(JSON.stringify({ pid: process.pid }))
      for (let n = 1; n <= 300; n++) console.log(JSON.stringify({ n, text: 'x'.repeat(100) }))`;
    const agent = await startAgent(node, ['-e', pidAnd300Lines], {});
    const read: number[] = [];
    for await (const { pid, n } of agent.lines as AsyncIterable<{ pid?: number; n?: number }>) {
      if (n) read.push(n);
      if (!pid) continue;
      await vi.waitUntil(() => !isAlive(pid));
      // Far more turns of the event loop than reading what a process left takes, where nothing holds that up
      for (let turn = 0; turn < 100; turn++) await new Promise((resolve) => setImmediate(resolve));
    }
    expect(read).toEqual(Array.from({ length: 300 }, (_, index) => index + 1));
    expect(await agent.gone).toMatchObject({ exitCode: 0 });
  });
});

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
