/**
 * CC: Fork — forks the current thread from the last assistant message.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { EntityId, Services } from '#generated/services.ts';
import type { CommandParams, CommandReply } from '../_helpers/slash-command.ts';
import { messageOf } from '../_helpers/error-message.ts';

export const meta: ActionMeta = {
  label: 'CC: Fork',
  description: 'Fork thread from last assistant message',
  category: 'claude-code',
  input: {
    command: { type: 'string', required: true },
    text: { type: 'string', required: false },
    threadId: { type: 'string', required: false },
    references: { type: 'object', required: false },
  },
};

export async function action(
  params: CommandParams,
  services: Services,
) {
  const { threadId } = params;

  let result: CommandReply;

  try {
    result = await handleFork(services, threadId);
  } catch (error) {
    result = { text: `cc-fork failed: ${messageOf(error)}` };
  }

  if (threadId && !result.skipMessage) {
    services.chat.sendBlockMessage({ threadId, text: result.text, blocks: [] });
  }

  return { success: true, command: 'cc-fork', text: result.text };
}

async function handleFork(
  services: Services,
  threadId?: EntityId,
): Promise<CommandReply> {
  if (!threadId) return { text: 'No active thread.' };

  const threadData = services.repository.chatQueries.threadData(threadId);
  const messages = threadData?.messages ?? [];
  const lastAssistant = messages.findLast(m =>
    m.sender === 'assistant' && m.forkable !== false && typeof m.context?.cliUuid === 'string'
  );
  if (!lastAssistant?.id) return { text: 'No Claude Code assistant message with a session checkpoint to fork from.' };

  const topic = threadData?.topic || 'Untitled';
  const forkCount = services.repository.threadCommands.forkCount(threadId);
  const forkTopic = `Fork ${forkCount + 1} - ${topic}`;

  const { id: newThreadId } = services.chat.createThread({ topic: forkTopic, instructions: '' });
  services.repository.threadCommands.linkFork(threadId, newThreadId);
  services.repository.chatCommands.copyMessagesUpTo({
    sourceThreadId: threadId,
    targetThreadId: newThreadId,
    upToMessageId: lastAssistant.id,
  });

  await services.action.executeIfFound('CC: Handle Fork', {
    sourceThreadId: threadId,
    sourceMessageId: lastAssistant.id,
    newThreadId,
  });

  return { text: `Forked to: ${forkTopic}`, skipMessage: true };
}
