// The flow that carries out the slash commands no agent has: a person's own go the same way, by a flow that hears them
import { expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { mockService, startApp } from '@apackdev/testing/harness';
import { chatQueries, threadCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import { query } from '#generated/ears.ts';
import type { Services } from '../../src/replaced/services.ts';
import { answered } from '../_support/asks.ts';
import { actionLabel, writeDefaultFlows } from '../_support/flows.ts';

it('makes a thread of what is typed after /instructions, and says so where it was typed', async () => {
  writeDefaultFlows();
  const { id: threadId } = threadCommands.create({ topic: 'Where I am', instructions: '' });
  const app = await startApp({ systems: ['brain'] });
  await app.connect();

  await answered(app.ask('agents', 'slash', { threadId, name: 'instructions', text: 'Write the release notes' }));

  const made = await settles(() => {
    const [thread] = query('Thread').where('topic', 'Write the release notes').pickAll();
    expect(thread).toMatchObject({ instructions: 'Write the release notes', status: 'Open' });
    return thread!;
  });
  await settles(() =>
    expect(
      threadQueries
        .messages(threadId)
        .map(({ id }) => chatQueries.messageById(id))
        .map((one) => [one!.sender, one!.text]),
    ).toEqual([
      ['user', '/instructions Write the release notes'],
      ['system', `Thread created: ${made.shortCode} — Write the release notes`],
    ]),
  );
});

it.each([
  ['instructions', ['Set Instructions']],
  ['pr2md', ['PR to Markdown']],
  ['status', []],
])('runs what carries out /%s, and nothing for one that an agent has', async (command, actions) => {
  writeDefaultFlows();
  mockService<Services, 'cli'>('cli', {
    github: { findPRForBranch: async () => null },
    git: { readCurrentBranch: async () => 'main' },
  } as never);
  const app = await startApp({ systems: ['brain'] });
  const { steps } = await app.runFlow('Command Listener', { event: 'user.command', data: { command, text: '' } });
  expect(steps.map(actionLabel).filter(Boolean)).toEqual(actions);
});
