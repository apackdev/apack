/**
 * CDX: Session Ops - handles session-heavy cdx- commands.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { EntityId, Services } from '../../../replaced/services.ts';
import type { CodexThread, CodexTurnItem } from '#features/code/be/services/codex/types.ts';
import { ensureSessionMarker, getCodexState, persistCodexState, updateChatState } from './_helpers/thread-context.ts';
import { threadFolder } from '../_helpers/working-folder.ts';
import { commandArgs, type CommandParams, type CommandReply } from '../_helpers/slash-command.ts';
import { messageOf } from '../_helpers/error-message.ts';

export const meta: ActionMeta = {
  label: 'CDX: Session Ops',
  description: 'Dispatcher for session-heavy cdx- commands.',
  category: 'codex',
  input: {
    command: { type: 'string', description: 'Full command name (e.g. cdx-resume)', required: true },
    text: { type: 'string', description: 'Arguments after the command', required: false },
    threadId: { type: 'string', description: 'Thread ID for response', required: false },
    references: { type: 'object', description: 'Attached references', required: false },
    cwdOverride: { type: 'string', description: 'Optional project directory override', required: false },
  },
};

type Handler = (args: string[], services: Services, threadId?: EntityId, cwdOverride?: string) => Promise<CommandReply>;

const SESSION_SOURCE_KINDS = ['cli', 'vscode', 'appServer'];
const TITLE_MAX = 80;

const handlers: Record<string, Handler> = {
  sessions: handleSessions,
  resume: handleResume,
};

export async function action(params: CommandParams, services: Services) {
  const { command, text, threadId, cwdOverride } = params;
  const name = command.replace(/^cdx-/, '');
  const args = commandArgs(text);
  const handler = handlers[name];

  let result: CommandReply;
  if (handler) {
    try {
      result = await handler(args, services, threadId, cwdOverride);
    } catch (error) {
      result = { text: `cdx-${name} failed: ${messageOf(error)}` };
    }
  } else {
    result = { text: `Unknown session command: cdx-${name}` };
  }

  if (threadId && !result.skipMessage) {
    services.chat.sendBlockMessage({
      threadId,
      text: result.text,
      blocks: result.blocks ?? [],
    });
  }

  return { success: !!handler, command: `cdx-${name}`, text: result.text, data: result.data };
}

async function ensureServer({ codex }: Services): Promise<Services['codex']> {
  if (codex.status !== 'ready') await codex.start();
  return codex;
}

function effectiveCwd(services: Services, threadId?: string, cwdOverride?: string): string | undefined {
  return threadFolder(services, threadId ? getCodexState(services, threadId) : undefined, cwdOverride);
}

function titleFor(thread: CodexThread, fallbackPrefix = 'Session'): string {
  const fallback = `${fallbackPrefix} ${thread.id.slice(0, 8)}`;
  const text = (thread.name || thread.preview || fallback).replace(/\s+/g, ' ').trim();
  return text.length > TITLE_MAX ? `${text.slice(0, TITLE_MAX - 3).trimEnd()}...` : text;
}

function formatSessionItem(thread: CodexThread) {
  return {
    id: thread.id,
    title: titleFor(thread),
    modifiedAt: thread.updatedAt ? new Date(thread.updatedAt * 1000).toISOString() : '',
    size: thread.turns?.length ?? 0,
    cwd: thread.cwd,
  };
}

async function listThreads(services: Services, cwd?: string, limit = 50): Promise<CodexThread[]> {
  const codex = await ensureServer(services);
  const response = await codex.listThreads({
    limit,
    sortKey: 'updated_at',
    sortDirection: 'desc',
    sourceKinds: SESSION_SOURCE_KINDS,
    archived: false,
    ...(cwd && { cwd }),
  });
  return response.data;
}

function sessionListResult(threads: CodexThread[], text: string): CommandReply {
  return {
    text,
    blocks: [{ type: 'session-list', props: { sessions: threads.map(formatSessionItem) } }],
    data: threads,
  };
}

function findThread(threads: CodexThread[], identifier: string): CodexThread | undefined {
  const lower = identifier.toLowerCase();
  return (
    threads.find((t) => t.id === identifier || t.sessionId === identifier)
    || threads.find((t) => t.name?.toLowerCase() === lower)
    || threads.find((t) => t.preview?.toLowerCase().startsWith(lower))
  );
}

function hasRealUserMessages(services: Services, threadId: EntityId): boolean {
  return services.repository.threadQueries.messages(threadId).some((m) => m.sender === 'user' && !m.isCommand);
}

function textFromUserContent(content: CodexTurnItem['content']): string {
  return (content ?? []).flatMap((item) => (item.type === 'text' && item.text ? [item.text] : [])).join('\n');
}

function importThreadMessages(services: Services, threadId: EntityId, thread: CodexThread | undefined): number {
  const messages: {
    text: string;
    sender: 'user' | 'assistant';
    forkable?: boolean;
    context?: Record<string, unknown>;
  }[] = [];

  for (const turn of thread?.turns ?? []) {
    for (const item of turn.items ?? []) {
      const context = { codexItemId: item.id, codexTurnId: turn.id };
      if (item.type === 'userMessage') {
        const text = textFromUserContent(item.content);
        if (!text) continue;
        messages.push({ text, sender: 'user', forkable: false, context });
      } else if (item.type === 'agentMessage' || item.type === 'plan') {
        const text = item.text || '';
        if (!text) continue;
        messages.push({ text, sender: 'assistant', forkable: true, context });
      }
    }
  }

  if (messages.length > 0) {
    services.chat.addMessagesToThread({ threadId, messages });
  }

  return messages.length;
}

async function handleSessions(args: string[], services: Services, threadId?: EntityId, cwdOverride?: string): Promise<CommandReply> {
  const limit = Number.isFinite(Number(args[0])) ? Math.max(1, Math.min(100, Number(args[0]))) : 50;
  const cwd = effectiveCwd(services, threadId, cwdOverride);
  const threads = await listThreads(services, cwd, limit);

  if (!threads.length) return { text: 'No Codex sessions found.' };
  return sessionListResult(threads, `${threads.length} Codex sessions`);
}

async function handleResume(args: string[], services: Services, threadId?: EntityId, cwdOverride?: string): Promise<CommandReply> {
  const identifier = args
    .join(' ')
    .replace(/^["']|["']$/g, '')
    .trim();
  const cwd = effectiveCwd(services, threadId, cwdOverride);

  if (!identifier) {
    const threads = await listThreads(services, cwd, 50);
    if (!threads.length) return { text: 'No Codex sessions found.' };
    return sessionListResult(threads, 'Pick a Codex session to resume (use `/cdx-resume <thread-id>`):');
  }

  if (!threadId) return { text: 'No active thread.' };

  const threads = await listThreads(services, cwd, 100);
  const match = findThread(threads, identifier);
  if (!match) return { text: `Codex session not found: ${identifier}` };

  const codex = await ensureServer(services);
  const resumed = await codex.resumeThread(match.id);
  const codexThreadId = resumed.threadId || match.id;
  const title = titleFor({ ...match, id: codexThreadId }, 'Codex');
  const read = await codex.readThread(codexThreadId, { includeTurns: true });

  const hasRealMessages = hasRealUserMessages(services, threadId);
  let targetThreadId = threadId;

  if (hasRealMessages) {
    const created = services.chat.createThread({ topic: title, instructions: '' });
    targetThreadId = created.id;
  } else {
    services.repository.threadCommands.update(threadId, { topic: title });
  }

  const importedCount = importThreadMessages(services, targetThreadId, read.thread);

  ensureSessionMarker(services, targetThreadId);
  persistCodexState(services, targetThreadId, {
    threadId: codexThreadId,
    cwd: read.thread?.cwd || match.cwd || cwd,
    approvalMode: 'user',
    sandbox: 'workspace-write',
    startedAt: Date.now(),
    chatState: 'idle',
    pendingRequests: undefined,
    queuedMessage: undefined,
    turnId: undefined,
  });
  updateChatState(services, targetThreadId, 'idle');

  const confirmText = `Codex session resumed: **${title}** (${importedCount} messages imported)\nSend a message to continue.`;

  if (hasRealMessages) {
    services.chat.sendBlockMessage({
      threadId: targetThreadId,
      text: confirmText,
      blocks: [],
    });
    services.chat.showThread(targetThreadId);
    return { text: confirmText, skipMessage: true };
  }

  // Same thread: the chat showing it lists the imported messages through its view
  return { text: confirmText };
}
