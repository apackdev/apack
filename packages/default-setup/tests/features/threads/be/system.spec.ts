// What the threads do about what they hear of beside their commands
import { expect, it } from 'vitest';
import { startApp } from '@apackdev/tools/testing/harness';
import { chatQueries, threadCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import { sendChoiceBlock } from '#features/threads/be/services/chat.ts';
import { transact } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import { toldToFlows } from '../../agents/be/_support/chats.ts';

it("keeps the user's answer with the message that asked for it, in a line, and tells the flows", async () => {
  const app = await startApp({ systems: ['threads'] });
  const { id: threadId } = threadCommands.create({ topic: 'A chat', instructions: '' });
  const choices = ['red', 'blue'].map((id) => ({ id, label: id }));
  const { messageId } = sendChoiceBlock({ threadId, text: '', prompt: 'Which colour?', choices, autoHide: true, asUser: true });

  const told = await toldToFlows(async () => {
    await app.send('threads', { type: 'INTERACTIVE_MSG_RESPONSE', threadId, messageId, response: 'blue' });
    await app.settle();
  });
  expect(chatQueries.messageById(messageId)).toMatchObject({ blockResponse: 'blue', asideText: 'Selected: blue — Which colour?' });
  expect(told).toMatchObject([{ name: 'interactive.message.response', payload: { threadId, messageId, response: 'blue' } }]);
});

it('has every thread, archived or not, keep to the statuses and tags there are', async () => {
  const app = await startApp({ systems: ['threads'] });
  const thread = (status: string, tags: string[], archived = false) =>
    transact(() => {
      const { id } = threadCommands.create({ topic: 'A chat', instructions: '', status, tags });
      threadCommands.update(id, { archived });
      return id;
    });
  const threads = [thread('Open', ['Bug', 'Feature', 'typed']), thread('Done', ['Feature'], true), thread('In Review', ['Enhancement'])];

  const { set, get } = settingsOf('threads');
  const { statuses, tags } = get();
  set({
    path: ['statuses'],
    value: statuses.flatMap((each) => (each.label === 'Done' ? [] : { ...each, label: each.label === 'Open' ? 'To do' : each.label })),
  });
  set({
    path: ['tags'],
    value: tags.flatMap((each) => (each.name === 'Feature' ? [] : { ...each, name: each.name === 'Bug' ? 'Defect' : each.name })),
  });
  await app.settle();
  expect(threads.map((id) => threadQueries.byId(id)!).map((each) => [each.status, each.tags])).toEqual([
    ['To do', ['Defect', 'typed']],
    ['Backlog', []],
    ['In Review', ['Enhancement']],
  ]);
});
