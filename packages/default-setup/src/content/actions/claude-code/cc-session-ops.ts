/**
 * CC: Session Ops — handles session-heavy cc- commands (resume, import).
 *
 * Separated from cc-command.ts because these handlers share transcript
 * parsing, message import, and session artifact setup plumbing.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { EntityId, Services } from '#generated/services.ts';
import type { SessionTranscriptEntry } from '#features/code/be/services/claude-code/sessions.ts';
import { getClaudeState, persistClaudeState, ensureSessionMarker, updateChatState } from './_helpers/thread-context.ts';
import { threadFolder } from '../_helpers/working-folder.ts';
import { commandArgs, type CommandParams, type CommandReply } from '../_helpers/slash-command.ts';
import { sessionMessages } from './_helpers/session-messages.ts';
import { messageOf } from '../_helpers/error-message.ts';

export const meta: ActionMeta = {
  label: 'CC: Session Ops',
  description: 'Dispatcher for session-heavy cc- commands (resume, import)',
  category: 'claude-code',
  input: {
    command: { type: 'string', description: 'Full command name (e.g. cc-resume)', required: true },
    text: { type: 'string', description: 'Arguments after the command', required: false },
    threadId: { type: 'string', description: 'Thread ID for response', required: false },
    references: { type: 'object', description: 'Attached references', required: false },
    cwdOverride: { type: 'string', description: 'Project directory override', required: false },
  },
};

type Handler = (
  args: string[],
  services: Services,
  threadId?: EntityId,
  cwdOverride?: string,
) => Promise<CommandReply>;

const handlers: Record<string, Handler> = {
  resume: handleResume,
  import: handleImport,
};

export async function action(
  params: CommandParams,
  services: Services,
) {
  const { command, text, threadId, cwdOverride } = params;
  const name = command.replace(/^cc-/, '');
  const args = commandArgs(text);

  const handler = handlers[name];
  let result: CommandReply;

  if (handler) {
    try {
      result = await handler(args, services, threadId, cwdOverride);
    } catch (error) {
      result = { text: `cc-${name} failed: ${messageOf(error)}` };
    }
  } else {
    result = { text: `Unknown session command: cc-${name}` };
  }

  if (threadId && !result.skipMessage) {
    services.chat.sendBlockMessage({
      threadId,
      text: result.text,
      blocks: result.blocks ?? [],
    });
  }

  return { success: !!handler, command: `cc-${name}`, text: result.text, data: result.data };
}

// ── Helpers ─────────────────────────────────────────────────────────

/** Adds a session's messages to a thread in one batch, and says how many there were */
function importSessionMessages(services: Services, threadId: EntityId, transcript: SessionTranscriptEntry[]): number {
  const messages = sessionMessages(transcript);
  if (messages.length > 0) services.chat.addMessagesToThread({ threadId, messages });
  return messages.length;
}

// ── Handlers ────────────────────────────────────────────────────────

async function handleResume(
  args: string[],
  services: Services,
  threadId?: EntityId,
  cwdOverride?: string,
): Promise<CommandReply> {
  // Join args back and strip outer quotes to support titles with spaces
  // e.g. `/cc-resume "Branched conversation (Branch 14)"`
  const identifier = args.join(' ').replace(/^["']|["']$/g, '').trim();

  // Resolve the thread's effective cwd so listSessions scopes to the right
  // project directory (e.g. when the thread was created via "+ new thread"
  // on a specific project in the sidebar).
  const prior = threadId ? getClaudeState(services, threadId) : undefined;
  const effectiveCwd = threadFolder(services, prior, cwdOverride);
  const cwdOpts = effectiveCwd ? { cwd: effectiveCwd } : undefined;

  // No args: show session picker
  if (!identifier) {
    const sessions = await services.cli.claudeCode.listSessions(cwdOpts);
    if (!sessions.length) return { text: 'No sessions found.' };

    const items = sessions.map(s => ({
      id: s.id,
      title: s.title || '(untitled)',
      modifiedAt: s.modifiedAt.toISOString(),
      size: s.size,
    }));

    return {
      text: 'Pick a session to resume (use `/cc-resume <session-id>`):',
      blocks: [{ type: 'session-list', props: { sessions: items } }],
      data: sessions,
    };
  }

  // Validate session exists — match by UUID first, then by title
  const sessions = await services.cli.claudeCode.listSessions(cwdOpts);
  const session = sessions.find(s => s.id === identifier)
    || sessions.find(s => s.title?.toLowerCase() === identifier.toLowerCase());
  if (!session) return { text: `Session not found: ${identifier}` };

  if (!threadId) return { text: 'No active thread.' };

  const sessionId = session.id;

  // Fetch transcript for message import — use the session's own cwd bucket
  const transcript = await services.cli.claudeCode.viewSession(sessionId, { cwd: session.cwd });

  // Determine target thread — only spawn a new one if the current thread
  // has real conversation (not just command/system messages).
  const existingMessages = services.repository.threadQueries.messages(threadId);
  const hasRealMessages = existingMessages.some(m => m.sender === 'user' && !m.isCommand);
  let targetThreadId = threadId;

  if (hasRealMessages) {
    const title = session.title || 'Resumed session';
    const { id: newThreadId } = services.chat.createThread({
      topic: title,
      instructions: '',
    });
    targetThreadId = newThreadId;
  } else {
    // Empty thread — reuse it and rename to match the session
    const title = session.title || 'Resumed session';
    services.repository.threadCommands.update(threadId, { topic: title });
  }

  // Import messages from transcript (batch — no per-message events)
  const importedCount = importSessionMessages(services, targetThreadId, transcript);

  // Set up session state — persistClaudeState adds 'claude-code' tag
  persistClaudeState(services, targetThreadId, {
    sessionId,
    cwd: session.cwd || '',
    sessionWorktree: false,
  });
  ensureSessionMarker(services, targetThreadId);
  updateChatState(services, targetThreadId, 'idle');

  // Build confirmation text
  const sessionTitle = session.title || '(untitled)';
  const confirmText = `Session resumed: **${sessionTitle}** (${importedCount} messages imported)\nSend a message to continue.`;

  if (hasRealMessages) {
    // New thread: send confirmation there and navigate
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

// ── Import ──────────────────────────────────────────────────────────

const DEFAULT_IMPORT_LIMIT = 50;

/** Extract the last path segment from a cwd for use as a thread title prefix. */
function dirPrefix(cwd?: string): string {
  if (!cwd) return '';
  const segments = cwd.split('/').filter(Boolean);
  const last = segments[segments.length - 1];
  return last ? `[${last}] ` : '';
}

async function handleImport(
  args: string[],
  services: Services,
  threadId?: EntityId,
): Promise<CommandReply> {
  const allDirs = args.includes('all');
  const noLimit = args.includes('no-limit');
  const limit = noLimit ? undefined : DEFAULT_IMPORT_LIMIT;

  // List sessions — either current directory or all project directories
  const sessions = allDirs
    ? await services.cli.claudeCode.listAllSessions(limit ? { limit } : undefined)
    : await services.cli.claudeCode.listSessions(limit ? { limit } : undefined);

  if (!sessions.length) return { text: 'No sessions found to import.' };

  // Build set of already-imported sessionIds to avoid duplicates
  const existingSessionIds = new Set<string>();
  for (const thread of services.repository.threadQueries.all()) {
    const sid = thread.context?.claudeCode?.sessionId;
    if (sid) existingSessionIds.add(sid);
  }

  const toImport = sessions.filter(s => !existingSessionIds.has(s.id));
  const alreadyImported = sessions.length - toImport.length;

  if (!toImport.length) {
    return { text: `All ${sessions.length} sessions are already imported.` };
  }

  if (!threadId) return { text: 'No active thread.' };

  // Send progress message
  const scope = allDirs ? 'across all directories' : 'from current directory';
  const { messageId: progressMsgId } = services.chat.sendBlockMessage({
    threadId,
    text: `Importing ${toImport.length} sessions ${scope}…`,
    blocks: [],
  });

  let imported = 0;
  let failed = 0;

  for (const session of toImport) {
    try {
      // Use viewSessionByFile when we have a file path (works for cross-directory imports)
      const transcript = session.file
        ? await services.cli.claudeCode.viewSessionByFile(session.file)
        : await services.cli.claudeCode.viewSession(session.id, { cwd: session.cwd });

      const prefix = dirPrefix(session.cwd);
      const sessionTitle = session.title || `Session ${session.id.slice(0, 8)}`;
      const title = `${prefix}${sessionTitle}`;

      // Create thread directly (no per-thread frontend events)
      const { id: newThreadId } = services.repository.threadCommands.create({
        topic: title,
        instructions: '',
        tags: ['imported'],
      });

      // Import messages
      importSessionMessages(services, newThreadId, transcript);

      // The session state with an import's defaults, written in one update
      const thread = services.repository.threadQueries.byId(newThreadId);
      const now = Date.now();
      const ccState = {
        sessionId: session.id,
        sessionWorktree: false,
        cwd: session.cwd || undefined,
        chatState: 'idle',
        model: '',
        startedAt: now,
        lastTurnAt: now,
        turns: 0,
        totalCostUsd: 0,
        toolCallCount: 0,
        permissionMode: 'default',
      };

      // Write full session state to thread context (source of truth).
      services.repository.threadCommands.update(newThreadId, {
        context: { ...thread?.context, claudeCode: ccState },
        tags: [...(thread?.tags || ['imported']), 'claude-code'],
      });

      // Create artifact as a type marker (content lives on thread context).
      services.repository.chatCommands.createArtifact({
        artifactType: 'claude-session',
        title: 'Claude Code session',
        content: {},
        threadId: newThreadId,
      });

      imported++;
    } catch {
      failed++;
    }
  }

  // Update progress message with final summary
  const parts = [`Imported ${imported} sessions.`];
  if (alreadyImported > 0) parts.push(`${alreadyImported} already imported.`);
  if (failed > 0) parts.push(`${failed} failed.`);
  const summary = parts.join(' ');

  services.chat.updateMessageState(progressMsgId, { text: summary });

  return { text: summary, skipMessage: true };
}
