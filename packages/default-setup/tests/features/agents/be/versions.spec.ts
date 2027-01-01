// An agent that is too old for the app: it is told nothing, and whoever wants something of it is told how it is updated.
import { symlinkSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { startApp } from '@apackdev/tools/testing/harness';
import type { CheckedAgent } from '#features/agents/be/setup.ts';
import { settingsOf } from '#generated/settings.ts';
import type { AgentId } from '../../../_support/agent-programs.ts';
import { answered, refused } from '../../../_support/asks.ts';
import { installFakeAgents } from '../../../_support/fake-agents/install.ts';
import { agentsAtWork, toldTo } from './_support/agents-at-work.ts';
import { AGENTS, chatWith } from './_support/chats.ts';

const work = agentsAtWork();

/** A version of each from before the app works with it, and something that the app starts it with, which that may not know yet */
const BEFORE: Record<AgentId, { version: string; option: string }> = {
  'claude-code': { version: '2.1.79', option: '--replay-user-messages' },
  'codex': { version: '0.150.0', option: '--listen' },
};

describe.each(AGENTS)('$provider.name', ({ provider }) => {
  const { name } = provider;
  const { command, oldest, install } = provider.program;
  const { version, option } = BEFORE[provider.id as AgentId];
  const what = `${name} ${version} is too old for apack, which needs ${oldest} or newer`;
  const tooOld = () => {
    const program = work.agents.paths[provider.id as AgentId];
    const error = `${what}. Update "${program}" with \`${command} update\`, or set another in Settings → Agents.`;
    return { state: 'failed', error };
  };

  it('is told nothing where it is too old, and takes what it is told once it is updated', async () => {
    const fakes = work.needsFakes();
    fakes.be(version);
    const chat = chatWith(work, provider);
    chat.say('say one');
    expect(await chat.quiet()).toMatchObject(tooOld());
    expect(toldTo(fakes)).not.toContain('say one');
    fakes.be(oldest);
    chat.say('say two');
    expect(await chat.quiet()).toMatchObject({ state: 'done' });
    expect(chat.shown().at(-1)).toBe('assistant: two');
    // It said both times which one it is, so nothing is started to ask for that
    expect(fakes.journal().filter(({ args }) => args?.includes('--version'))).toEqual([]);
  });

  it('is asked for its version where it ends over what it is started with, which may be too new for it', async () => {
    const fakes = work.needsFakes();
    fakes.be(version);
    fakes.forget(option);
    const chat = chatWith(work, provider);
    chat.say('say one');
    expect(await chat.quiet()).toMatchObject(tooOld());
    fakes.be(oldest);
    chat.say('say two');
    expect(await chat.quiet()).toMatchObject({ state: 'failed', error: expect.stringContaining(option) });
  });

  it.each(['0.0.0', 'from the source'])('is taken for what it is where its version tells nothing of that: %s', async (unclear) => {
    work.needsFakes().be(unclear);
    const chat = chatWith(work, provider);
    chat.say('say one');
    expect(await chat.quiet()).toMatchObject({ state: 'done' });
  });

  it('has nothing to offer in a chat where it is too old, which is said there', async () => {
    work.needsFakes().be(version);
    const app = await startApp({ systems: ['threads'] });
    const why = await refused(app.ask('agents', 'findSkills', { agent: provider.id, folder: work.folder }));
    expect(why).toMatchObject({ kind: 'not-there', message: tooOld().error });
  });

  it.each([
    ['by itself', 'versions/1', `${command} update`],
    ['by npm', 'lib/node_modules/the-agent/bin', `${install}@latest`],
    ['by npm, as that has it on Windows', 'Roaming/npm', `${install}@latest`],
    ['by Homebrew, as an app', 'Caskroom/the-agent@latest/1', 'brew upgrade the-agent@latest'],
    ['by Homebrew, as a program', 'Cellar/the-agent/1/bin', 'brew upgrade the-agent'],
  ])('is found to be too old, with what updates it, where it was installed %s', async (_, folder, update) => {
    const { paths } = work.needsFakes();
    const stage = dirname(work.folder);
    const place = join(stage, folder);
    await mkdir(place, { recursive: true });
    const installed = installFakeAgents(place);
    installed.be(version);
    // Homebrew and npm each have a link to it where programs are looked for
    const program = join(stage, 'linked');
    symlinkSync(installed.paths[provider.id as AgentId], program);
    const app = await startApp({ systems: ['threads'] });
    const check = (): Promise<CheckedAgent> => answered(app.ask('agents', 'check', { agent: provider.id }));
    settingsOf('agents').set({ path: ['agents', provider.id, 'program'], value: program });
    expect(await check()).toEqual({ program, outdated: { what, update } });
    settingsOf('agents').set({ path: ['agents', provider.id, 'program'], value: paths[provider.id as AgentId] });
    expect(await check()).toMatchObject({ account: 'user@example.com' });
  });
});

describe('Claude Code', () => {
  const [{ provider }] = AGENTS;

  it('is asked for its version where it says nothing of that by itself, as one does that is older', async () => {
    const fakes = work.needsFakes();
    fakes.forget('claude_code_version');
    const chat = chatWith(work, provider);
    chat.say('say one');
    expect(await chat.quiet()).toMatchObject({ state: 'done' });
    fakes.be('2.0.9');
    chat.say('say two');
    expect(await chat.quiet()).toMatchObject({ state: 'failed', error: expect.stringContaining('Claude Code 2.0.9 is too old') });
    expect(toldTo(fakes)).not.toContain('say two');
  });
});
