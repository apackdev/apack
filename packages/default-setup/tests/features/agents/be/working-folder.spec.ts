// The folder the user names to an agent is the one the app works in from then on: it opens in Code, and a thread that is
// started without a folder works there, whichever folder was open before.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { startApp } from '@apackdev/tools/testing/harness';
import { send } from '#features/agents/be/agents.ts';
import { findSession } from '#features/agents/be/repository.ts';
import { slash } from '#features/agents/be/slash.ts';
import { settingsOf } from '#generated/settings.ts';
import { answered } from '../../../_support/asks.ts';
import { agentsAtWork } from './_support/agents-at-work.ts';
import { AGENTS, askedIn, chatWith, quietIn, reply, scope } from './_support/chats.ts';

const work = agentsAtWork();
const [{ provider }] = AGENTS;

const say = (text: string, over: { pickFolder?: boolean } = {}) => send({ agent: provider.id, plan: false, text, ...over }, scope).threadId;

it.each([
  [
    'with /set-dir',
    async (folder: string) => {
      const { thread } = chatWith(work, provider);
      slash({ threadId: thread, name: 'set-dir', text: folder }, scope);
    },
  ],
  [
    'as an agent asks for one',
    async (folder: string) => {
      const thread = say('say hello', { pickFolder: true });
      reply(await askedIn(thread), { kind: 'folder', path: folder });
      await quietIn(thread);
    },
  ],
])('is named %s', async (_how, name) => {
  const [openBefore, startsIn, named] = ['open before', 'starts in', 'named'].map((each) => join(work.folder, each));
  for (const folder of [openBefore, startsIn, named]) mkdirSync(folder);
  settingsOf('code').set({ path: ['defaultBaseDirectory'], value: startsIn });
  const app = await startApp({ systems: ['code'] });
  const openInCode = async () => (await answered<{ baseDirectory: string }>(app.ask('code', 'GET_CODE_START'))).baseDirectory;
  await app.send('code', { type: 'SET_BASE_DIRECTORY', path: openBefore });
  expect(await openInCode()).toBe(openBefore);

  await name(named);

  await settles(async () => expect(await openInCode()).toBe(named));
  const thread = say('say hello');
  await quietIn(thread);
  expect(findSession(thread, provider.id)!.cwd).toBe(named);
  // Where Code starts is the user's own setting
  expect(settingsOf('code').get().defaultBaseDirectory).toBe(startsIn);
});
