import type { AppSettings } from '@apackdev/sdk/types';
import type { ActionMeta } from '@apackdev/sdk/build';
import type { EntityId, Services } from '../../../../replaced/services.ts';
import type { SessionInfo } from '#features/code/be/services/claude-code/sessions.ts';
import type { CodexSessionInfo } from '#features/code/be/services/codex/sessions.ts';
import {
  getOnboardingState,
  persistOnboardingState,
  showChooseModeOrFinish,
  flashState,
  getRecentImportedThreads,
} from '../onboarding-helpers.ts';

export const meta: ActionMeta = {
  label: 'Handle Import Threads Step',
  description: 'Imports sessions from Claude Code and Codex as threads',
  category: 'onboarding',
  input: {
    threadId: { type: 'string', required: true },
    response: { type: 'any', required: true },
  },
};

export async function action(params: { threadId: EntityId; response: unknown }, services: Services) {
  const { threadId } = params;
  const response = params.response;
  const state = getOnboardingState(services, threadId);
  if (!state) return { success: false, reason: 'no-state' };

  flashState(services, threadId);

  // Response is an array of provider IDs (['cc', 'codex']) or 'skip'
  const selected: unknown[] = Array.isArray(response) ? response : typeof response === 'string' && response !== 'skip' ? [response] : [];
  const importCc = selected.includes('cc');
  const importCodex = selected.includes('codex');

  if (importCc || importCodex) {
    services.threads.updateChatState(threadId, 'working');
    await importSelectedSessions(services, { cc: importCc, codex: importCodex });
  }

  const recentThreads = getRecentImportedThreads(services, threadId);

  if (recentThreads.length > 0) {
    const choices = recentThreads.map((t) => ({
      id: t.id,
      label: t.topic || 'Untitled',
    }));

    const { messageId } = services.chat.sendChoiceBlock({
      threadId,
      text: 'Here are your most recent threads. Want to continue where you left off?',
      prompt: 'Pick a thread to continue',
      choices,
      skipOption: { id: 'skip', label: 'Skip' },
      allowCustom: false,
      compact: true,
      forkable: false,
      autoHide: true,
      asUser: true,
    });

    state.step = 'pick-thread';
    state.pendingMessageId = messageId;
  } else {
    showChooseModeOrFinish(services, state, threadId);
  }

  persistOnboardingState(services, threadId, state);
  return { success: true, step: state.step };
}

// ─── Unified import from both providers ─────────────────────────────────────

async function importSelectedSessions(services: Services, providers: { cc: boolean; codex: boolean }) {
  try {
    const projects = services.settings.get<AppSettings>({ kind: 'app' }).projects ?? [];
    const selectedDirs = new Set(projects.flatMap((p) => p.directories ?? []));

    // Build dedup sets from existing threads
    const existingCcIds = new Set<string>();
    const existingCodexIds = new Set<string>();
    for (const thread of services.repository.threadQueries.all()) {
      const ccSid = thread.context?.claudeCode?.sessionId;
      if (ccSid) existingCcIds.add(ccSid);
      const cdxTid = (thread.context?.codex as { threadId?: string } | undefined)?.threadId;
      if (cdxTid) existingCodexIds.add(cdxTid);
    }

    // Fetch and import only the selected providers
    if (providers.cc) {
      const ccSessions = await services.cli.claudeCode.listAllSessions({ limit: 50 }).catch(() => []);
      const ccToImport = ccSessions
        .filter((s) => !selectedDirs.size || (s.cwd && selectedDirs.has(s.cwd)))
        .filter((s) => !existingCcIds.has(s.id));
      if (ccToImport.length) await importCcSessions(services, ccToImport);
    }

    if (providers.codex) {
      const codexSessions = await services.codex.listAllSessions({ limit: 50 }).catch(() => []);
      const codexToImport = codexSessions
        .filter((s) => !selectedDirs.size || (s.cwd && selectedDirs.has(s.cwd)))
        .filter((s) => !existingCodexIds.has(s.id));
      if (codexToImport.length) await importCodexSessions(services, codexToImport);
    }
  } catch {
    // Best-effort
  }
}

// ─── CC import ──────────────────────────────────────────────────────────────

/** What the import reads of a line of a Claude Code session file */
interface CcEntry {
  type?: string;
  uuid?: string;
  message?: { role?: string; content?: unknown };
}

async function importCcSessions(services: Services, toImport: SessionInfo[]) {
  const CONCURRENCY = 8;
  const loaded: Array<{ session: SessionInfo; transcript: CcEntry[] }> = [];
  for (let i = 0; i < toImport.length; i += CONCURRENCY) {
    const batch = toImport.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (session) => {
        try {
          const transcript = session.file
            ? await services.cli.claudeCode.viewSessionByFile(session.file)
            : await services.cli.claudeCode.viewSession(session.id, { cwd: session.cwd });
          return { session, transcript: transcript as CcEntry[] };
        } catch {
          return null;
        }
      }),
    );
    for (const r of results) {
      if (r) loaded.push(r);
    }
  }

  for (const { session, transcript } of loaded) {
    try {
      const cwd = session.cwd || '';
      const dirName = cwd.split('/').filter(Boolean).pop();
      const prefix = dirName ? `[${dirName}] ` : '';
      let sessionTitle = session.title;
      if (!sessionTitle) {
        for (const e of transcript) {
          if (e.type === 'user' && e.message?.role === 'user') {
            const text = extractCcText(e.message.content);
            if (text) {
              sessionTitle = text.slice(0, 60);
              break;
            }
          }
        }
        if (!sessionTitle) sessionTitle = `Session ${session.id.slice(0, 8)}`;
      }

      const { id: newThreadId } = services.repository.threadCommands.create({
        topic: `${prefix}${sessionTitle}`,
        instructions: '',
        tags: ['imported'],
      });

      const messages: Array<{ text: string; sender: 'user' | 'assistant'; forkable?: boolean; context?: Record<string, unknown> }> = [];
      for (const entry of transcript) {
        const { message: msg, uuid } = entry;
        if (entry.type === 'user' && msg?.role === 'user') {
          const text = extractCcText(msg.content);
          if (!text) continue;
          messages.push({ text, sender: 'user', forkable: false, ...(uuid && { context: { cliUuid: uuid } }) });
        } else if (entry.type === 'assistant') {
          const text = extractCcText(msg?.content) || '(tool use only)';
          messages.push({ text, sender: 'assistant', forkable: !!uuid, ...(uuid && { context: { cliUuid: uuid } }) });
        }
      }

      if (messages.length > 0) {
        services.chat.addMessagesToThread({ threadId: newThreadId, messages });
      }

      const thread = services.repository.threadQueries.byId(newThreadId);
      services.repository.threadCommands.update(newThreadId, {
        context: { ...thread?.context, claudeCode: { sessionId: session.id, cwd: cwd || undefined } },
        tags: [...(thread?.tags || ['imported']), 'claude-code'],
      });

      services.repository.chatCommands.createArtifact({
        artifactType: 'claude-session',
        title: 'Claude Code session',
        content: {
          sessionId: session.id,
          model: '',
          cwd,
          startedAt: Date.now(),
          lastTurnAt: Date.now(),
          turns: 0,
          totalCostUsd: 0,
          chatState: 'idle',
          toolCallCount: 0,
          permissionMode: 'default',
        },
        threadId: newThreadId,
      });
    } catch {
      /* skip individual failures */
    }
  }
}

// ─── Codex import ───────────────────────────────────────────────────────────

/** What the import reads of a line of a Codex session file */
interface CodexEntry {
  type?: string;
  payload?: { role?: string; content?: unknown };
}

async function importCodexSessions(services: Services, toImport: CodexSessionInfo[]) {
  const CONCURRENCY = 8;
  const loaded: Array<{ session: CodexSessionInfo; transcript: CodexEntry[] }> = [];
  for (let i = 0; i < toImport.length; i += CONCURRENCY) {
    const batch = toImport.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (session) => {
        try {
          const transcript = await services.codex.viewSessionByFile(session.file);
          return { session, transcript };
        } catch {
          return null;
        }
      }),
    );
    for (const r of results) {
      if (r) loaded.push(r);
    }
  }

  for (const { session, transcript } of loaded) {
    try {
      const cwd = session.cwd || '';
      const dirName = cwd.split('/').filter(Boolean).pop();
      const prefix = dirName ? `[${dirName}] ` : '';
      const sessionTitle = session.title || `Session ${session.id.slice(0, 8)}`;

      const { id: newThreadId } = services.repository.threadCommands.create({
        topic: `${prefix}${sessionTitle}`,
        instructions: '',
        tags: ['imported'],
      });

      const messages: Array<{ text: string; sender: 'user' | 'assistant'; forkable?: boolean }> = [];
      for (const entry of transcript) {
        const { payload } = entry;
        if (entry.type !== 'response_item' || !payload) continue;

        if (payload.role === 'user') {
          const text = extractCodexText(payload.content);
          if (!text) continue;
          messages.push({ text, sender: 'user', forkable: false });
        } else if (payload.role === 'assistant') {
          const text = extractCodexText(payload.content);
          if (!text) continue;
          messages.push({ text, sender: 'assistant', forkable: true });
        }
      }

      if (messages.length > 0) {
        services.chat.addMessagesToThread({ threadId: newThreadId, messages });
      }

      const thread = services.repository.threadQueries.byId(newThreadId);
      services.repository.threadCommands.update(newThreadId, {
        context: {
          ...thread?.context,
          codex: {
            threadId: session.id,
            cwd: cwd || undefined,
            approvalMode: 'user',
            sandbox: 'workspace-write',
            chatState: 'idle',
          },
        },
        tags: [...(thread?.tags || ['imported']), 'codex'],
      });

      services.repository.chatCommands.createArtifact({
        artifactType: 'codex-session',
        title: 'Codex session',
        content: {},
        threadId: newThreadId,
      });
    } catch {
      /* skip individual failures */
    }
  }
}

// ─── Text extraction helpers ────────────────────────────────────────────────

interface ContentBlock {
  type?: string;
  text?: string;
}

/** Extract text from Claude Code message content (string or text blocks). */
function extractCcText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return (content as ContentBlock[]).flatMap((b) => (b.type === 'text' && b.text ? [b.text] : [])).join('\n');
}

/** Extract text from Codex response_item content (input_text/output_text blocks). */
function extractCodexText(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return (content as ContentBlock[])
    .flatMap((b) => ((b.type === 'input_text' || b.type === 'output_text') && b.text ? [b.text] : []))
    .filter((text) => !text.startsWith('<environment_context>'))
    .join('\n');
}
