/**
 * Claude Code Chat — the main conversational action.
 *
 * Starts a Claude Code CLI query, stores the handle, and kicks off a
 * fire-and-forget stream consumer that processes events in the background.
 * The action returns immediately so the brain's step actor is not blocked
 * for the duration of the CLI session.
 *
 * Everything the running turn does is `_helpers/stream-consumer.ts`'s.
 *
 * Triggered from the "Claude Code" flow when a user.message arrives with
 * `mode === 'Claude Code'`.
 */

import type { AppSettings } from '@apackdev/sdk/types';
import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '#generated/services.ts';
import { createStreamWriter } from './_helpers/stream-writer.ts';
import { createToolActivityWriter } from './_helpers/tool-activity-writer.ts';
import { createThinkingWriter } from './_helpers/thinking-writer.ts';
import {
  getClaudeState,
  persistClaudeState,
  enqueueMessage,
  stopTurn,
  ensureSessionMarker,
  updateChatState,
  extractStaleSessionId,
  markSessionBroken,
  type ClaudeCodeThreadState,
} from './_helpers/thread-context.ts';
import { consumeStream } from './_helpers/stream-consumer.ts';
import { finalizeSessionError } from './_helpers/session-error.ts';
import { giveThreadBack } from './_helpers/queued-message.ts';
import { buildSessionBootstrapPrompt } from '../_helpers/session-bootstrap.ts';
import { startOfTurn } from '../_helpers/turn-changes.ts';
import { threadFolder } from '../_helpers/working-folder.ts';
import type { MessageReferences } from '#features/threads/be/types.ts';
import type { UserInputMessage } from '#features/code/be/services/claude-code/types.ts';
import type { TurnClaim } from '#features/code/be/services/claude-code/turn-slots.ts';

export const meta: ActionMeta = {
  label: 'Claude Code Chat',
  description:
    'Drives Claude Code in streaming mode for the current thread, resuming prior sessions and prompting the user for tool permissions.',
  category: 'claude-code',
  input: {
    threadId: { type: 'string', description: 'Target thread', required: true },
    text: { type: 'string', description: 'User message text', required: true },
    mode: { type: 'string', description: 'Agent mode (passed through from user.message)', required: false },
    phase: { type: 'string', description: 'Phase within the mode, by its id (plan/edit)', required: false },
    model: { type: 'string', description: 'Override Claude model (alias or full id)', required: false },
    allowedTools: { type: 'array', description: 'Tools allowed without prompting', required: false },
    disallowedTools: { type: 'array', description: 'Tools always denied', required: false },
    systemPrompt: { type: 'string', description: 'Extra system prompt to append', required: false },
    messageId: { type: 'string', description: 'User message entity ID (for queued-state UI)', required: false },
    references: { type: 'object', description: 'Files, images and context attached to the message', required: false },
    cwdOverride: { type: 'string', description: "Folder the turn runs in, in place of the thread's", required: false },
    forceDirectoryPicker: { type: 'boolean', description: 'Ask for the folder even when the thread has one', required: false },
  },
};

/**
 * Tools auto-approved without prompting — matches the CLI's `isReadOnly()` set.
 * With `--permission-prompt-tool stdio`, the CLI delegates ALL permission
 * decisions to our wrapper. Without this list, every read-only tool would
 * trigger an approval block.
 *
 * Excludes AskUserQuestion/ExitPlanMode (handled via control_request flow)
 * and Brief/SyntheticOutput (internal coordinator signals).
 */
const DEFAULT_ALLOWED_TOOLS = [
  'Read',
  'Glob',
  'Grep',
  'WebSearch',
  'WebFetch',
  'Agent',
  'ToolSearch',
  'TaskList',
  'TaskGet',
  'TaskOutput',
  'CronList',
  'LSP',
  'ListMcpResources',
  'ReadMcpResource',
  // 'EnterPlanMode', // TODO: need control_request to sync plan mode state with app UI
  'SyntheticOutput',
  // NOT AskUserQuestion or ExitPlanMode — we need control_requests for those
  // to show question blocks and plan approval blocks.
];

const PHASE_TIP_PROMPTS: Record<string, string> = {
  plan: 'Plan Phase Tips System',
  edit: 'Edit Phase Tips System',
};

export const phaseTipPromptLabel = (phase: string | undefined) => (phase ? PHASE_TIP_PROMPTS[phase] : undefined);

interface ChatParams {
  threadId: EntityId;
  text: string;
  mode?: string;
  phase?: string;
  model?: string;
  allowedTools?: string[];
  disallowedTools?: string[];
  systemPrompt?: string;
  messageId?: string;
  references?: MessageReferences;
  cwdOverride?: string;
  forceDirectoryPicker?: boolean;
}

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, text, phase, messageId: userMessageId, references, mode } = params as unknown as ChatParams;

  const log = services.logger;
  log.debug('chat action invoked', { threadId, mode, phase, textLen: text?.length });

  if (!threadId || !text?.trim()) {
    return { success: false, error: 'threadId and text are required' };
  }

  // Resume any prior conversation parked on this thread.
  const prior = getClaudeState(services, threadId);
  let resumeSessionId = prior?.sessionId || undefined;
  let forkFrom = prior?.forkFrom;
  let revertTo = prior?.revertTo;

  // Guard: fork/revert requires a valid sessionId to resume from.
  // If sessionId is missing (race with stream-consumer), drop the
  // fork/revert intent and start a fresh session instead.
  if ((forkFrom || revertTo) && !resumeSessionId) {
    log.warn('[revert-guard] fork/revert requested but no sessionId — starting fresh', {
      threadId,
      hadForkFrom: !!forkFrom,
      hadRevertTo: !!revertTo,
      revertCliUuid: revertTo?.cliUuid ?? null,
      forkCliUuid: forkFrom?.cliUuid ?? null,
      fullPriorState: JSON.stringify(prior ?? {}),
    });
    persistClaudeState(services, threadId, {
      revertTo: undefined,
      forkFrom: undefined,
    });
    // Notify the user — their revert/fork intent was silently dropped.
    services.chat.sendBlockMessage({
      threadId,
      text: '⚠️ Could not revert — session data is unavailable. Starting a fresh session.',
      blocks: [
        {
          type: 'note',
          props: {
            content: 'The revert point could not be found because the session was lost. Your next message will start a new conversation.',
            variant: 'warning',
            label: 'Revert Skipped',
          },
        },
      ],
      forkable: false,
    });
    forkFrom = undefined;
    revertTo = undefined;
  }

  log.debug('resume state resolved', {
    resumeSessionId: resumeSessionId ?? null,
    fork: !!forkFrom,
    revert: revertTo?.cliUuid ?? null,
  });

  /** Keeps the message until the thread is free, and says so on it */
  const queue = () => {
    enqueueMessage(services, threadId, { text, mode, phase, messageId: userMessageId, references });
    if (userMessageId) {
      services.chat.updateMessageState(userMessageId as EntityId, { status: 'queued' });
    }
    return { success: true, queued: true };
  };

  // ─── Fork-pending guard ────────────────────────────────────────────
  // The backend forkThread action sets forkPending before navigation.
  // Queue the message until CC: Handle Fork finishes persisting state.
  if (prior?.forkPending) {
    log.debug('fork in progress — queuing message', { threadId });
    return queue();
  }

  // ─── One turn at a time ─────────────────────────────────────────────
  // A turn parked on a permission prompt gives way to a new message: it is
  // stopped, and this message is the turn that follows once it is over.
  if (prior?.pendingControlRequest) {
    log.info('stopping the turn parked on a prompt', {
      threadId,
      toolName: prior.pendingControlRequest.toolName,
      approvalMessageId: prior.pendingControlRequest.approvalMessageId,
    });
    stopTurn(services, threadId);
  }

  // The thread is this turn's from here, before anything of it is started, to
  // the end of its stream. A message sent while another turn has it waits.
  const claim = services.cli.claudeCode.claimTurn(threadId);
  if (!claim) {
    log.debug('the thread has a turn — queuing message', { threadId });
    return queue();
  }

  let streaming = false;
  try {
    const result = await startTurn(params as unknown as ChatParams, services, claim, { resumeSessionId, forkFrom, revertTo });
    streaming = 'streaming' in result;
    return result;
  } finally {
    // The stream consumer gives the thread back once the turn is over. One that
    // did not start is over here, and a message may have been waiting for it.
    if (!streaming) await giveThreadBack(services, claim);
  }
}

/** Starts the turn on a thread it holds: the CLI, and the consumer its output is handed to */
async function startTurn(
  params: ChatParams,
  services: Services,
  claim: TurnClaim,
  resume: {
    resumeSessionId?: string;
    forkFrom?: ClaudeCodeThreadState['forkFrom'];
    revertTo?: ClaudeCodeThreadState['revertTo'];
  },
) {
  const {
    threadId,
    text,
    phase,
    model,
    allowedTools,
    disallowedTools,
    systemPrompt,
    messageId: userMessageId,
    references,
    mode,
    cwdOverride,
    forceDirectoryPicker,
  } = params;
  const log = services.logger;
  const prior = getClaudeState(services, threadId);
  const { forkFrom, revertTo } = resume;
  let { resumeSessionId } = resume;

  // Disable fork on user messages in Claude Code threads. Forking from a
  // user message creates a mismatch: the app shows the message but the CLI
  // session truncates to the preceding assistant message, so the LLM has
  // no knowledge of what the user said. Only assistant messages (which
  // carry cliUuid) are safe fork points.
  if (userMessageId) {
    services.chat.updateMessageState(userMessageId as EntityId, { forkable: false });
  }

  // ─── CWD check — prompt for directory if none configured ────────────
  // Runs before the placeholder message so the empty bubble never appears.
  if (forceDirectoryPicker || !threadFolder(services, prior, cwdOverride)) {
    const projects = services.settings.get<AppSettings>({ kind: 'app' }).projects;
    const picker = services.chat.sendBlockMessage({
      threadId,
      text: 'Which project directory should I work in?',
      blocks: [
        { type: 'prompt', props: { content: 'Select a project directory' } },
        { type: 'project-select', props: { projects } },
        { type: 'file-picker', props: { fileType: 'directory' } },
        {
          type: 'toggles',
          props: { toggles: [{ id: 'worktree', label: 'Worktree', description: 'Isolated file mutations', default: false }] },
        },
      ],
      forkable: false,
      autoHide: true,
      asUser: true,
      asideContext: 'Project',
    });
    persistClaudeState(services, threadId, {
      pendingDirectorySelect: {
        pickerMessageId: picker.messageId as string,
        text,
        mode,
        phase,
        model,
        allowedTools,
        disallowedTools,
        systemPrompt,
        messageId: userMessageId,
        references,
      },
    });
    return { success: true, awaitingDirectory: true };
  }

  // Create the placeholder assistant message we'll stream into.
  // Shows "Thinking…" until the first text delta arrives and the stream
  // writer overwrites it. Non-forkable while streaming.
  const currentMessageId = services.chat.sendBlockMessage({
    threadId,
    text: 'Thinking…',
    blocks: [],
    forkable: false,
  }).messageId;
  log.debug('placeholder message created', { messageId: currentMessageId });

  const writer = createStreamWriter(services, currentMessageId);
  const thinking = createThinkingWriter(services, currentMessageId);
  const toolActivity = createToolActivityWriter(services, currentMessageId, { phase });

  // Upsert the thread's claude-session artifact (type marker only).
  ensureSessionMarker(services, threadId);
  persistClaudeState(services, threadId, { startedAt: prior?.startedAt ?? Date.now(), sessionError: undefined });
  updateChatState(services, threadId, 'working');

  // Read the user's current permission-mode and worktree choices.
  const activePermissionMode = prior?.permissionMode ?? 'acceptEdits';
  const effectivePermissionMode = phase === 'plan' ? 'plan' : activePermissionMode;
  const useWorktree = prior?.useWorktree ?? false;
  log.debug('active settings', { permissionMode: effectivePermissionMode, worktree: useWorktree });

  // Worktree mismatch: the CLI can't resume a session across CWD changes
  // because --worktree shifts the project bucket the JSONL is looked up from.
  // Treat undefined sessionWorktree as non-worktree (pre-tracking sessions).
  if (resumeSessionId && (prior?.sessionWorktree ?? false) !== useWorktree) {
    log.info('[worktree] session/toggle mismatch — clearing session', {
      threadId,
      resumeSessionId,
      sessionWorktree: prior?.sessionWorktree,
      useWorktree,
    });
    persistClaudeState(services, threadId, { sessionId: undefined, sessionWorktree: undefined });
    resumeSessionId = undefined;
  }

  // Phase-aware system-prompt nudging (plan/edit).
  const tipLabel = phaseTipPromptLabel(phase);
  const phaseTip = tipLabel ? services.prompt.usePrompt(tipLabel, {}) : undefined;
  const composedSystemPrompt = [phaseTip, systemPrompt].filter(Boolean).join('\n\n') || undefined;

  /**
   * Takes the fork or revert point off the thread, once a process has it or the turn has failed with it. A turn stopped
   * before then leaves it for the next one, which would otherwise resume the whole session, or a fork's source
   */
  const spendResumePoint = () => {
    if (!forkFrom && !revertTo) return;
    persistClaudeState(services, threadId, {
      ...(forkFrom && { forkFrom: undefined }),
      ...(revertTo && { revertTo: undefined }),
    });
  };

  /** The turn's message, closed with nothing said: whoever ended the turn has seen to the thread */
  const endedWhileStarting = () => {
    log.debug('the turn was ended while it was starting', { threadId });
    toolActivity.finalise('done');
    services.chat.updateMessageState(currentMessageId, { responseTimestamp: Date.now(), forkable: false });
    return { success: false, error: 'the turn was ended while it was starting', messageId: currentMessageId };
  };

  // ─── Fire the query ─────────────────────────────────────────────────
  let sessionCwd: string | undefined; // TODO: remove — hoisted for debug logging in catch block
  try {
    const resolved = await services.chat.resolveReferences(references);
    const fullText = resolved.textPrefix ? `${resolved.textPrefix}\n\n${text}` : text;
    const promptText =
      !resumeSessionId && !forkFrom && !revertTo
        ? buildSessionBootstrapPrompt(services, {
            threadId,
            currentMessageId: userMessageId,
            currentText: fullText,
            providerName: 'Claude Code',
          })
        : fullText;
    const prompt: string | UserInputMessage =
      resolved.imageBlocks.length > 0
        ? {
            type: 'user',
            message: { role: 'user', content: [{ type: 'text', text: promptText }, ...resolved.imageBlocks] },
            parent_tool_use_id: null,
          }
        : promptText;

    const addDirs = [...new Set([...(prior?.additionalDirs ?? []), ...(resolved.addDirs ?? [])])];

    log.debug('invoking claudeCode.query', {
      model,
      resumeSessionId: resumeSessionId ?? null,
      revertTo: revertTo?.cliUuid ?? null,
      forkFrom: forkFrom?.cliUuid ?? null,
      forkSession: !!(forkFrom || revertTo),
      permissionMode: effectivePermissionMode,
      hasSystemPrompt: !!composedSystemPrompt,
      imageCount: resolved.imageBlocks.filter((b) => b.type === 'image').length,
      fileCount: references?.files?.length ?? 0,
      contextCount: references?.context?.length ?? 0,
    });
    // When resuming, use the CWD where the session was originally created so
    // the CLI can locate the session JSONL in the correct project bucket.
    // A new session runs in the thread's folder.
    sessionCwd = resumeSessionId ? prior?.cwd : threadFolder(services, prior, cwdOverride);

    // Fallback: if resuming but prior.cwd is missing, try the folder a thread
    // with none works in — but only if the session file actually exists under
    // it: a session looked for in another project's bucket is "not found".
    if (resumeSessionId && !sessionCwd) {
      const fallbackCwd = services.cli.workingFolder();
      if (fallbackCwd) {
        const exists = await services.cli.claudeCode.sessionExists(resumeSessionId, { cwd: fallbackCwd });
        if (exists) {
          sessionCwd = fallbackCwd;
          persistClaudeState(services, threadId, { cwd: fallbackCwd });
          log.info('[resume] recovered sessionCwd via fallback check', { threadId, fallbackCwd });
        } else {
          log.warn('[resume] session not found under fallback CWD either', {
            threadId,
            resumeSessionId,
            fallbackCwd,
          });
        }
      }
      if (!sessionCwd) {
        log.warn('[resume] cannot determine session CWD — aborting resume', {
          threadId,
          resumeSessionId,
          revertTo: revertTo?.cliUuid ?? null,
        });
        const isRevert = !!revertTo;
        spendResumePoint();
        toolActivity.finalise('error');
        updateChatState(services, threadId, 'idle');
        writer.finalize(
          isRevert
            ? '⚠️ Could not revert — the project directory for this session is unknown. The session may predate directory tracking.'
            : '⚠️ Could not resume — the project directory for this session is unknown.',
        );
        return { success: false, error: 'session CWD unknown', messageId: currentMessageId };
      }
    }

    // Eager persist: store CWD before the query fires so it survives if
    // the turn is killed before the CLI's system/init event arrives.
    if (sessionCwd && !prior?.cwd) {
      persistClaudeState(services, threadId, { cwd: sessionCwd });
    }

    // Pre-flight: verify the session JSONL exists before spawning the CLI.
    // Catches externally-deleted sessions (CLI cleanup, manual removal)
    // with a clear error instead of the generic "session not found" from
    // the CLI's stderr.
    if (resumeSessionId && sessionCwd) {
      const sessionValid = await services.cli.claudeCode.sessionExists(resumeSessionId, { cwd: sessionCwd });
      if (!sessionValid) {
        log.warn('[pre-flight] session file missing on disk', {
          threadId,
          resumeSessionId,
          sessionCwd,
          isRevert: !!revertTo,
        });
        const isRevert = !!revertTo;
        spendResumePoint();
        toolActivity.finalise('error');
        writer.finalize(
          isRevert
            ? '⚠️ Could not revert — the CLI session file no longer exists on disk. It may have been cleaned up by the Claude CLI.'
            : '⚠️ Could not resume — the CLI session file no longer exists on disk.',
        );
        markSessionBroken(services, threadId, `Session ${resumeSessionId} file missing`);
        return { success: false, error: 'session file missing', messageId: currentMessageId };
      }
    }

    // The working tree as the turn starts, which what it changed is read against when it ends
    const turnStart = await startOfTurn(services, sessionCwd);

    // Stopped while it was being started: nothing is launched for it
    if (!services.cli.claudeCode.holdsTurn(claim)) return endedWhileStarting();

    const handle = await services.cli.claudeCode.query({
      ...(sessionCwd && { cwd: sessionCwd }),
      prompt,
      resume: resumeSessionId,
      model,
      includePartialMessages: true,
      permissionMode: effectivePermissionMode,
      allowedTools: allowedTools ?? DEFAULT_ALLOWED_TOOLS,
      disallowedTools,
      appendSystemPrompt: composedSystemPrompt,
      surfaceControlRequests: true,
      env: { CLAUDE_CODE_COORDINATOR_MODE: '1' },
      ...(useWorktree && { worktree: true }),
      ...(addDirs.length > 0 && { addDir: addDirs }),
      // Fork/revert: create a new CLI session JSONL file, truncated to the
      // fork/revert point via --resume-session-at.
      ...((forkFrom || revertTo) && { forkSession: true }),
      ...(revertTo && { resumeSessionAt: revertTo.cliUuid }),
      ...(forkFrom?.cliUuid && { resumeSessionAt: forkFrom.cliUuid }),
    });

    // Store the handle so "CC: Route Response" and the stream consumer
    // can write control_responses back to the CLI's stdin. A turn stopped
    // since has no thread to keep it for, and its process is ended with it.
    if (!services.cli.claudeCode.storeHandle(claim, handle)) return endedWhileStarting();
    spendResumePoint();

    log.debug('query handle received, kicking off stream consumer');

    // Fire-and-forget: the stream consumer runs in the background,
    // processing events until the CLI stream ends. The action returns
    // immediately so the brain's step actor is freed.
    consumeStream(
      handle,
      {
        services,
        threadId,
        claim,
        turnStart,
        text,
        phase,
        userMessageId,
        resumeSessionId: resumeSessionId ?? undefined,
        sessionCwd: sessionCwd ?? undefined,
        isFork: !!(forkFrom || revertTo),
        revertCliUuid: revertTo?.cliUuid,
        forkCliUuid: forkFrom?.cliUuid,
        useWorktree,
      },
      {
        writer,
        toolActivity,
        thinking,
        messageId: currentMessageId,
      },
    ).catch((err) => {
      // Safety net — consumeStream has its own try/catch, but guard
      // against truly unexpected escapes. Mirror its cleanup path.
      log.error('consumeStream escaped error boundary', { err: err?.message });
      services.cli.claudeCode.releaseTurn(claim);
      updateChatState(services, threadId, 'idle');
      services.emitter.broadcast('default-setup/threads', {
        type: 'FLASH_CHAT_STATE',
        threadId,
        stateId: 'error',
        durationMs: 3000,
      });
    });

    return { success: true, streaming: true };
  } catch (err) {
    if (!services.cli.claudeCode.holdsTurn(claim)) return endedWhileStarting();
    spendResumePoint();
    const message = (err as Error)?.message || 'Claude Code query failed to start';
    log.error('chat action failed to start query', { message, stack: (err as Error)?.stack });
    toolActivity.finalise('error');

    // ─── Session-not-found: clear stale sessionId, mark session broken ──
    if (extractStaleSessionId(message)) {
      finalizeSessionError(services, threadId, writer, message, undefined, { isRevert: !!revertTo });
      // Emit cc.stream.completed so CC: Turn Completed can run bookkeeping
      // (turn counts, cost tracking). Without this, the turn is "lost" from
      // the flow's perspective.
      services.emitter.tell(
        { role: 'brain' },
        { type: 'TRIGGER_BRAIN_EVENT', eventType: 'cc.stream.completed', payload: { threadId, hadErrors: true, error: message } },
      );
      return { success: false, error: message, messageId: currentMessageId };
    }

    // ─── Generic error ───────────────────────────────────────────────────
    updateChatState(services, threadId, 'idle');
    services.emitter.broadcast('default-setup/threads', {
      type: 'FLASH_CHAT_STATE',
      threadId,
      stateId: 'error',
      durationMs: 3000,
    });
    writer.finalize(`⚠️ ${message}`);
    return { success: false, error: message, messageId: currentMessageId };
  }
}
