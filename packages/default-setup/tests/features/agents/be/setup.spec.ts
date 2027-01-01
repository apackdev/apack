// The first time the app is opened: what it finds of the agents, and what it takes in of it.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { AppSettings } from '@apackdev/sdk';
import { services } from '@apackdev/sdk/services';
import { startApp } from '@apackdev/tools/testing/harness';
import type { AgentProvider } from '#features/agents/be/provider.ts';
import { findSession } from '#features/agents/be/repository.ts';
import type { CheckedAgent, FoundFolder, SetUp, SetUpArgs } from '#features/agents/be/setup.ts';
import { cliService } from '#features/code/be/services/cli.ts';
import { query } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import { answered, refused } from '../../../_support/asks.ts';
import { agentsAtWork, takeTurn } from './_support/agents-at-work.ts';
import { AGENTS } from './_support/chats.ts';
import { put } from './_support/named-programs.ts';

const work = agentsAtWork();
const [claude, codex] = AGENTS.map(({ provider }) => provider);

/** A folder of the user's that is gone when the test is over */
function anotherFolder(): string {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'another-')));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** Has a session made in a terminal */
async function elsewhere(agent: AgentProvider, folder: string, text = 'say hello'): Promise<void> {
  const heard = await takeTurn(agent, folder, text);
  await heard.ended;
}

const setProgram = (agent: AgentProvider, program: string) =>
  settingsOf('agents').set({ path: ['agents', agent.id, 'program'], value: program });

describe.each([claude, codex].map((agent) => ({ name: agent.name, agent })))('looking for $name', ({ agent }) => {
  it('says what it is started by and who is signed in to it', async () => {
    const app = await startApp({ systems: ['threads'] });
    const program = work.agents.paths[agent.id as keyof typeof work.agents.paths];
    const check = (): Promise<CheckedAgent> => answered(app.ask('agents', 'check', { agent: agent.id }));
    expect(await check()).toEqual({ program, account: 'user@example.com' });
    work.agents.signOut();
    expect(await check()).toEqual({ program });
  });

  it('says what is wrong where it can not be started, and finds it once its path is right', async () => {
    const app = await startApp({ systems: ['threads'] });
    const program = work.agents.paths[agent.id as keyof typeof work.agents.paths];
    const file = path.join(work.folder, 'notes.txt');
    await put({ [file]: 'No program' });
    setProgram(agent, file);
    const why = await refused(app.ask('agents', 'check', { agent: agent.id }));
    expect(why).toMatchObject({ kind: 'not-there', message: `${agent.name} wasn't found at "${file}"` });
    setProgram(agent, program);
    expect(await answered(app.ask('agents', 'check', { agent: agent.id }))).toMatchObject({ program });
  });
});

it('knows no agent but its own', async () => {
  const app = await startApp({ systems: ['threads'] });
  expect(await refused(app.ask('agents', 'check', { agent: 'nobody' }))).toMatchObject({ kind: 'no-agent' });
});

describe('the folders the user worked in', () => {
  const find = async (): Promise<FoundFolder[]> => {
    const app = await startApp({ systems: ['threads'] });
    return answered(app.ask('agents', 'findFolders'));
  };

  it('are those of the sessions of every agent, the last one first, without those that are gone', async () => {
    const [gone, other] = [anotherFolder(), anotherFolder()];
    await elsewhere(claude, gone);
    await elsewhere(claude, other);
    await elsewhere(claude, work.folder);
    await elsewhere(codex, work.folder);
    await elsewhere(codex, work.folder);
    rmSync(gone, { recursive: true });
    expect(await find()).toEqual([
      { path: work.folder, sessions: { [claude.id]: 1, [codex.id]: 2 } },
      { path: other, sessions: { [claude.id]: 1 } },
    ]);
  });

  it('are those of the agents that are there', async () => {
    await elsewhere(claude, work.folder);
    setProgram(codex, '/no/such/program');
    expect(await find()).toEqual([{ path: work.folder, sessions: { [claude.id]: 1 } }]);
  });
});

describe('setting the app up', () => {
  const projects = () => services.settings.get<AppSettings>({ kind: 'app' }).projects;
  /** What each thread there is goes on with: the agent and the folder of its session */
  const threads = () =>
    query
      .of('Thread')
      .all(['agent'])
      .map(({ id, agent }) => [agent, findSession(id, agent!)!.cwd]);

  /** The folder that is open in Code, which new threads work in */
  const workingFolder = () => cliService.workingFolder();

  async function open() {
    const app = await startApp({ systems: ['threads', 'code'] });
    return { ...app, setUp: (args: Partial<SetUpArgs>) => app.ask('agents', 'setUp', { folders: [], importFrom: [], ...args }) };
  }

  it('takes in what was chosen, and is asked for no more', async () => {
    const other = anotherFolder();
    await elsewhere(claude, other);
    await elsewhere(claude, work.folder);
    await elsewhere(codex, work.folder);
    const known = { name: 'Known', directories: [other], color: '#123456' };
    services.settings.set({ kind: 'app' }, ['projects'], [known]);

    const app = await open();
    await app.connect();
    expect(services.onboarding.isComplete()).toBe(false);
    const outcome: SetUp = await answered(app.setUp({ folders: [work.folder, other], importFrom: [claude.id], agent: codex.id }));

    expect(outcome).toEqual({ threads: 2, failed: 0 });
    expect(threads().toSorted()).toEqual(
      [
        [claude.id, other],
        [claude.id, work.folder],
      ].toSorted(),
    );
    expect(projects()).toEqual([known, { name: path.basename(work.folder), directories: [work.folder], color: expect.any(String) }]);
    expect(workingFolder()).toBe(work.folder);
    expect(settingsOf('agents').get().defaultAgent).toBe(codex.id);
    expect(services.onboarding.isComplete()).toBe(true);
    expect(app.emitted('host/application')).toContainEqual(expect.objectContaining({ type: 'ONBOARDING_COMPLETE' }));
  });

  it('imports what is in the folders that were chosen alone', async () => {
    await elsewhere(claude, anotherFolder());
    await elsewhere(claude, work.folder);
    const app = await open();
    expect(await answered(app.setUp({ folders: [work.folder], importFrom: [claude.id, codex.id] }))).toEqual({ threads: 1, failed: 0 });
    expect(threads()).toEqual([[claude.id, work.folder]]);
  });

  it('leaves all as it is where nothing was chosen', async () => {
    await elsewhere(claude, work.folder);
    const app = await open();
    const before = workingFolder();
    expect(await answered(app.setUp({}))).toEqual({ threads: 0, failed: 0 });
    expect([threads(), projects(), workingFolder()]).toEqual([[], [], before]);
    expect(settingsOf('agents').get().defaultAgent).toBeUndefined();
    expect(services.onboarding.isComplete()).toBe(true);
  });
});
