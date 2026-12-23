/**
 * Codex Chat — starts/resumes a thread on the app-server and begins a turn.
 *
 * Registers a callback-based stream consumer, then calls startTurn.
 * The action returns immediately; notifications stream via callbacks.
 */

import type { AppSettings } from '@apackdev/sdk/types';
import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '#generated/services.ts';
import { createStreamWriter } from '../claude-code/_helpers/stream-writer.ts';
import { createToolActivityWriter } from '../claude-code/_helpers/tool-activity-writer.ts';
import { createThinkingWriter } from '../claude-code/_helpers/thinking-writer.ts';
import {
  getCodexState,
  persistCodexState,
  enqueueMessage,
  killTurn,
  requestTurnInterrupt,
  ensureSessionMarker,
  updateChatState,
} from './_helpers/thread-context.ts';
import { createStreamConsumer } from './_helpers/stream-consumer.ts';
import { giveThreadBack } from './_helpers/queued-message.ts';
import { buildSessionBootstrapPrompt } from '../_helpers/session-bootstrap.ts';
import { startOfTurn } from '../_helpers/turn-changes.ts';
import { threadFolder } from '../_helpers/working-folder.ts';
import type { MessageReferences } from '#features/threads/be/types.ts';
import type { TurnClaim } from '#features/code/be/services/claude-code/turn-slots.ts';
import { renderContinuationPrompt, renderBudgetLimitPrompt, renderObjectiveUpdatedPrompt } from './_helpers/goal-prompts.ts';

export const meta: ActionMeta = {
  label: 'Codex Chat',
  description: 'Drives Codex via app-server for the current thread.',
  category: 'codex',
  input: {
    threadId: { type: 'string', description: 'Target thread', required: true },
    text: { type: 'string', description: 'User message text', required: true },
    mode: { type: 'string', required: false },
    phase: { type: 'string', description: 'Phase within the mode, by its id (plan/default)', required: false },
    model: { type: 'string', required: false },
    messageId: { type: 'string', required: false },
    references: { type: 'object', description: 'Files, images and context attached to the message', required: false },
    cwdOverride: { type: 'string', description: "Folder the turn runs in, in place of the thread's", required: false },
    forceDirectoryPicker: { type: 'boolean', description: 'Ask for the folder even when the thread has one', required: false },
  },
};

interface ChatParams {
  threadId: EntityId;
  text: string;
  mode?: string;
  phase?: string;
  model?: string;
  messageId?: string;
  references?: MessageReferences;
  cwdOverride?: string;
  forceDirectoryPicker?: boolean;
}

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, text, phase, messageId: userMessageId, references, mode } = params as unknown as ChatParams;
  if (!threadId || !text?.trim()) return { success: false, error: 'threadId and text are required' };

  const prior = getCodexState(services, threadId);

  /** Keeps the message until the thread is free, and says so on it */
  const queue = () => {
    enqueueMessage(services, threadId, { text, mode, phase, messageId: userMessageId, references });
    if (userMessageId) services.chat.updateMessageState(userMessageId as EntityId, { status: 'queued' });
    return { success: true, queued: true };
  };

  // ─── Fork-pending guard ────────────────────────────────────────────
  if (prior?.forkPending) return queue();

  // ─── One turn at a time ─────────────────────────────────────────────
  // A turn waiting for an answer gives way to a new message, which is the turn
  // that follows once it is over. A plan waiting for its approval has no turn
  if (prior?.pendingRequests?.length && !requestTurnInterrupt(services, threadId)) killTurn(services, threadId);

  // The thread is this turn's from here, before anything of it is started, to
  // its end. A message sent while another turn has it waits.
  const claim = services.codex.claimTurn(threadId);
  if (!claim) return queue();

  let streaming = false;
  try {
    const result = await startTurn(params as unknown as ChatParams, services, claim);
    streaming = 'streaming' in result;
    return result;
  } finally {
    // The stream consumer gives the thread back once the turn is over. One that
    // did not start is over here, and a message may have been waiting for it.
    if (!streaming) await giveThreadBack(services, claim);
  }
}

/** Starts the turn on a thread it holds: the app server's, and the consumer its notifications are handed to */
async function startTurn(params: ChatParams, services: Services, claim: TurnClaim) {
  const { threadId, text, phase, model, messageId: userMessageId, references, mode, cwdOverride, forceDirectoryPicker } = params;
  const log = services.logger;
  const prior = getCodexState(services, threadId);
  const codexThreadId = prior?.threadId;
  const effectiveModel = model || prior?.model;
  const approvalMode = prior?.approvalMode ?? 'user';
  const sandbox = prior?.sandbox ?? 'workspace-write';

  if (userMessageId) services.chat.updateMessageState(userMessageId as EntityId, { forkable: false });

  // ─── CWD check ──────────────────────────────────────────────────────
  if (forceDirectoryPicker || !threadFolder(services, prior, cwdOverride)) {
    const projects = services.settings.get<AppSettings>({ kind: 'app' }).projects;
    const picker = services.chat.sendBlockMessage({
      threadId,
      text: 'Which project directory should I work in?',
      blocks: [
        { type: 'prompt', props: { content: 'Select a project directory' } },
        { type: 'project-select', props: { projects } },
        { type: 'file-picker', props: { fileType: 'directory' } },
      ],
      forkable: false,
      autoHide: true,
      asUser: true,
      asideContext: 'Project',
    });
    persistCodexState(services, threadId, {
      pendingDirectorySelect: {
        pickerMessageId: picker.messageId as string,
        text,
        mode,
        phase,
        model: effectiveModel,
        messageId: userMessageId,
        references,
      },
    });
    return { success: true, awaitingDirectory: true };
  }

  // ─── Placeholder message + writers ──────────────────────────────────
  const currentMessageId = services.chat.sendBlockMessage({ threadId, text: 'Thinking…', blocks: [], forkable: false }).messageId;
  services.chat.updateMessageState(currentMessageId, { context: { agent: 'Codex' } });
  const thinking = createThinkingWriter(services, currentMessageId);
  const writer = createStreamWriter(services, currentMessageId);
  const toolActivity = createToolActivityWriter(services, currentMessageId, {});

  ensureSessionMarker(services, threadId);
  persistCodexState(services, threadId, {
    startedAt: prior?.startedAt ?? Date.now(),
    sessionError: undefined,
    turnId: undefined,
    stopRequested: undefined,
    ...(effectiveModel && { model: effectiveModel }),
  });
  updateChatState(services, threadId, 'working');

  const { codex } = services;
  let activeThreadId: string | undefined;
  /** What the app server runs the thread on, which a collaboration mode has to name */
  let running: { model?: string; reasoningEffort?: string | null } = {};
  /** What the thread keeps of an app server thread opened for this turn, which knows nothing of the conversation yet */
  let opened: { threadId: string; cwd?: string } | undefined;

  /** The turn's message, closed with nothing said: whoever ended the turn has seen to the thread */
  const endedWhileStarting = () => {
    log.debug('[codex] the turn was ended while it was starting', { threadId });
    toolActivity.finalise('done');
    services.chat.updateMessageState(currentMessageId, { responseTimestamp: Date.now(), forkable: false });
    return { success: false, error: 'the turn was ended while it was starting', messageId: currentMessageId };
  };

  try {
    // Ensure app-server is running
    if (codex.status !== 'ready') {
      await codex.start();
    }

    const sessionCwd = codexThreadId ? prior?.cwd : threadFolder(services, prior, cwdOverride);

    if (sessionCwd && !prior?.cwd) persistCodexState(services, threadId, { cwd: sessionCwd });
    if (codexThreadId) {
      try {
        const result = await codex.resumeThread(codexThreadId, {
          ...(effectiveModel && { model: effectiveModel }),
          approvalsReviewer: approvalMode,
          sandbox,
        });
        activeThreadId = result.threadId;
        running = result;
      } catch (resumeErr) {
        // Session expired/deleted/corrupted — fall back to a fresh thread
        log.warn('[codex] resume failed, starting fresh thread', { codexThreadId, error: (resumeErr as Error)?.message });
        const result = await codex.startThread({
          cwd: sessionCwd || prior?.cwd,
          model: effectiveModel,
          sandbox,
          approvalsReviewer: approvalMode,
        });
        activeThreadId = result.threadId;
        running = result;
        opened = { threadId: result.threadId, cwd: result.cwd || sessionCwd };
      }
    } else {
      const result = await codex.startThread({
        cwd: sessionCwd,
        model: effectiveModel,
        sandbox,
        approvalsReviewer: approvalMode,
      });
      activeThreadId = result.threadId;
      running = result;
      opened = { threadId: result.threadId, cwd: result.cwd || sessionCwd };
    }

    const startedOn = activeThreadId;
    if (!startedOn) {
      throw new Error('Codex did not return a thread id from startThread/resumeThread');
    }

    // The plan phase is the app server's plan mode. A mode names its model and effort, which override the turn's, so
    // it is sent only where it changes something: to plan, and to build again on a thread last put in plan mode
    const turnMode = phase === 'plan' ? ('plan' as const) : ('default' as const);
    const turnModel = effectiveModel || running.model;
    if (turnMode === 'plan' && !turnModel) throw new Error('Codex did not say which model the thread runs on, which planning needs');
    const collaborationMode =
      turnModel && (turnMode === 'plan' || prior?.collaborationMode === 'plan')
        ? {
            mode: turnMode,
            settings: { model: turnModel, reasoning_effort: running.reasoningEffort ?? null, developer_instructions: null },
          }
        : undefined;

    // Attached notes, documents, threads and files go before the text, as Claude Code's chat does
    const resolved = await services.chat.resolveReferences(references);
    const fullText = resolved.textPrefix ? `${resolved.textPrefix}\n\n${text}` : text;
    let turnText = opened
      ? buildSessionBootstrapPrompt(services, {
          threadId,
          currentMessageId: userMessageId,
          currentText: fullText,
          providerName: 'Codex',
        })
      : fullText;

    // ─── Goal prompt injection ───────────────────────────────────────
    const goalState = prior?.goal;
    if (goalState && goalState.status === 'active') {
      const goalPrompt = goalState.objectiveEdited ? renderObjectiveUpdatedPrompt(goalState) : renderContinuationPrompt(goalState);
      turnText = turnText + '\n\n' + goalPrompt;
    } else if (goalState?.status === 'budget_limited') {
      turnText = turnText + '\n\n' + renderBudgetLimitPrompt(goalState);
    }

    // The working tree as the turn starts, which what it changed is read against when it ends
    const turnStart = await startOfTurn(services, sessionCwd);

    // Stopped while it was being started: nothing is started for it
    if (!services.codex.holdsTurn(claim) || getCodexState(services, threadId)?.stopRequested) return endedWhileStarting();

    // Kept from here on, as this turn tells it of the conversation. One kept for a turn that was then stopped would
    // have the next message sent to it alone
    if (opened) persistCodexState(services, threadId, { ...opened, approvalMode, sandbox });

    // Create stream consumer + register, before the turn whose notifications it is for
    const { handlers } = createStreamConsumer(
      { services, threadId, claim, turnStart, codexThreadId: startedOn, text, phase },
      { writer, toolActivity, thinking, messageId: currentMessageId },
    );
    codex.registerConsumer(startedOn, handlers);

    // Start turn. Its message says so, for as many turns to be taken off the app server's thread as messages of theirs
    // are taken off this one
    services.chat.updateMessageState(currentMessageId, { context: { agent: 'Codex', startedTurn: true } });
    const turnResult = await codex.startTurn({
      threadId: startedOn,
      input: [{ type: 'text', text: turnText }],
      ...(sessionCwd && { cwd: sessionCwd }),
      ...(effectiveModel && { model: effectiveModel }),
      ...(collaborationMode && { collaborationMode }),
      approvalsReviewer: approvalMode,
    });

    // Store handle for pause/abort. A turn that was ended since has no thread to keep it for, and is interrupted
    // instead; its message is the consumer's from its registration on
    const turnId = turnResult.turnId;
    if (collaborationMode) persistCodexState(services, threadId, { collaborationMode: collaborationMode.mode });
    const abort = () => codex.interruptTurn(startedOn, turnId);
    if (!services.codex.storeHandle(claim, { codexThreadId: startedOn, turnId, abort })) return { success: true, streaming: true };
    persistCodexState(services, threadId, { turnId });

    return { success: true, streaming: true };
  } catch (err) {
    const message = (err as Error)?.message || 'Codex query failed to start';
    if (!services.codex.holdsTurn(claim)) return endedWhileStarting();
    log.error('[codex] chat failed', { message, stack: (err as Error)?.stack });
    // The writers first: unregistering releases the consumer, whose own finalise would otherwise claim the
    // stream writer's last word with its empty buffer and leave this message with no error on it
    toolActivity.finalise('error');
    writer.finalize(`⚠️ ${message}`);
    // Clean up consumer if it was registered
    if (activeThreadId) {
      try {
        codex.unregisterConsumer(activeThreadId);
      } catch {
        /* may not exist */
      }
    }
    // No turn told the new thread of the conversation, nor is there one to take off it
    if (opened) persistCodexState(services, threadId, { threadId: undefined });
    services.chat.updateMessageState(currentMessageId, { context: { agent: 'Codex' } });
    updateChatState(services, threadId, 'idle');
    return { success: false, error: message, messageId: currentMessageId };
  }
}
