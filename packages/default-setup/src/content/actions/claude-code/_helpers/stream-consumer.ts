/**
 * Stream consumer — owns the `for await` loop over a Claude Code CLI handle's
 * event stream, and how the turn ends.
 *
 * The chat action starts it without awaiting it and returns, so it runs
 * detached from the action's lifecycle. What each line means is its helpers':
 * the reply's text (`reply-text.ts`), its tools (`tool-tracking.ts`), the
 * session (`session-events.ts`), permission (`control-requests.ts`) and the
 * result (`turn-result.ts`), all writing to one message (`turn-message.ts`).
 *
 * Side effects are split between this consumer (ordering-critical state) and
 * flow actions (async-safe UI/artifact updates):
 * - Consumer: persistClaudeState, writer/toolActivity, what the turn changed,
 *   giving the thread back and starting the message that waited for it
 * - Flow actions: updateClaudeState, diff artifact
 *   (triggered via cc.stream.* brain events → on() listeners in the flow)
 *
 * Error boundary: the entire body is wrapped in try/catch. Errors never
 * escape — the catch block logs, finalises writers, gives the thread back, and
 * emits cc.stream.completed so the flow's Turn Completed action can clean up.
 */

import type { KnownStreamLine } from '#features/code/be/services/claude-code/types.ts';
import type { QueryHandle } from '#features/code/be/services/claude-code/query.ts';
import type { MessageWriters, TurnContext } from './turn-types.ts';
import { changesOfTurn } from '../../_helpers/turn-changes.ts';
import { createTurnMessage, type TurnMessage } from './turn-message.ts';
import { readStreamedText, readWholeText } from './reply-text.ts';
import { createToolTracking, type ToolTracking, type ToolUse } from './tool-tracking.ts';
import { createSessionEvents, type SessionEvents } from './session-events.ts';
import { createControlRequests, type ControlRequests } from './control-requests.ts';
import { readTurnResult, type TurnResult } from './turn-result.ts';
import { finalizeSessionError } from './session-error.ts';
import { giveThreadBack } from './queued-message.ts';
import { refreshContextUsage } from './context-usage.ts';
import { getClaudeState, persistClaudeState, withdrawControlRequest } from './thread-context.ts';

interface TurnReaders {
  message: TurnMessage;
  tools: ToolTracking;
  session: SessionEvents;
  requests: ControlRequests;
}

const NO_RESULT: TurnResult = { sessionId: '', text: '', totalCostUsd: 0, durationMs: 0 };

/** Consumes the CLI event stream to its end, and ends the turn. Never rejects for a turn that failed */
export async function consumeStream(handle: QueryHandle, ctx: TurnContext, writers: MessageWriters): Promise<void> {
  const { services, threadId, claim } = ctx;
  const log = services.logger;
  const message = createTurnMessage(services, threadId, writers);
  const tools = createToolTracking(services, threadId, message);
  const session = createSessionEvents(ctx);
  const requests = createControlRequests(ctx, handle, message);

  // True while the thread is still this turn's. False once killTurn() ended it,
  // whether or not another turn has started since. When false, we must not write
  // thread state or emit cc.stream.completed — those belong to whoever ended it.
  const stillCurrent = () => services.cli.claudeCode.holdsTurn(claim);
  // The user stopped the turn (stopTurn), which ended its process and left it the
  // thread. It is no failure, whatever its process and its tools said on the way out.
  persistClaudeState(services, threadId, { turnStage: 'running' });
  const stopped = () => stillCurrent() && getClaudeState(services, threadId)?.turnStage === 'stopping';

  /** Gives the thread back and tells the flow the turn is over, with what it changed. The thread of a turn someone else ended is theirs */
  async function end(outcome: Record<string, unknown>): Promise<void> {
    if (!stillCurrent()) return;
    // Read before the thread is given back: from then on another turn may be changing files
    const turn = await changesOfTurn(services, ctx.turnStart, tools.writtenPaths);
    if (!stillCurrent()) {
      log.debug('the turn was ended by someone else — skipping thread cleanup & emit');
      return;
    }
    const wasStopped = stopped();
    // It may have asked for something as it was being stopped
    if (wasStopped) withdrawControlRequest(services, threadId);
    await giveThreadBack(services, claim);
    emitCompleted(ctx, {
      toolCallCount: message.toolActivity.entries.length,
      mutatedFileCount: tools.mutatedPaths.length,
      mutatedPaths: tools.mutatedPaths,
      userText: ctx.text,
      turn,
      ...outcome,
      ...(wasStopped && { stopped: true, hadErrors: false }),
    });
  }

  try {
    const reported = await drain(handle, ctx, { message, tools, session, requests });

    // The result line is how a turn says it is over. Without one the process
    // died, before its first event (wrong binary, auth error) or in the middle
    // of its work (out of memory, killed): handle.result rejects with its exit
    // code or signal and its stderr, which ends the turn as one that failed.
    // A turn someone ended or the user stopped did not fail.
    if (!reported && stillCurrent() && !stopped()) await handle.result;
    const result = reported ?? NO_RESULT;

    const hadErrors = message.hasToolErrors() || result.error !== undefined;
    if (result.error !== undefined) closeFailedReply(ctx, message, result.error);
    else closeReply(ctx, message, result);

    // Close stdin so the CLI subprocess exits cleanly (prevents child leak).
    try {
      await handle.close();
    } catch (closeErr) {
      log.debug('handle.close failed', { message: (closeErr as Error)?.message });
    }

    await end({
      sessionId: result.sessionId,
      costUsd: result.totalCostUsd,
      durationMs: result.durationMs,
      hadErrors,
    });

    // Asked for after everything else, so that a turn started meanwhile does not
    // race with it for the same session JSONL.
    if (result.error === undefined && result.sessionId) {
      refreshContextUsage(services, threadId, result.sessionId, ctx.sessionCwd);
    }
  } catch (err) {
    const error = (err as Error)?.message || 'Claude Code request failed';

    // Ended by another operation (revert, summarize), which has seen to the thread,
    // or stopped by the user. Its message keeps what it had said, if it is still there.
    if (!stillCurrent() || stopped()) {
      log.debug('the turn was ended before its stream was — finalizing message', { message: error });
      closeReply(ctx, message, NO_RESULT);
      await end({});
      return;
    }

    // Real error — nobody ended the turn.
    log.error('stream consumer failed', { message: error, stack: (err as Error)?.stack });
    message.finaliseThinking();
    message.toolActivity.finalise('error');
    withdrawControlRequest(services, threadId);
    finalizeSessionError(services, threadId, message.writer, error, message.writer.text, {
      isRevert: !!ctx.revertCliUuid,
      sessionReached: session.reached,
    });
    message.markForkable();

    // Kill the CLI subprocess on error (it may be in a bad state), and wait for it
    // to be gone, so that what it changed is all there to be read.
    try {
      handle.kill();
      await handle.close();
    } catch {
      /* already gone */
    }

    await end({ hadErrors: true, error });
  } finally {
    // Every way out of this stream passes here: the drain returning, the catch, and the early returns
    // inside both. What a path finalised itself this does not do again
    message.release();
  }
}

/** Reads the stream to the turn's result, or to its end where the process gave none */
async function drain(handle: QueryHandle, ctx: TurnContext, readers: TurnReaders): Promise<TurnResult | undefined> {
  const log = ctx.services.logger;
  let eventCount = 0;
  // A type of line the CLI has since added is one of none of these, and nothing here is about it
  for await (const line of handle.events as AsyncIterable<KnownStreamLine>) {
    eventCount++;
    if (eventCount <= 5 || eventCount % 20 === 0) {
      log.debug('stream event', { n: eventCount, type: line.type, line });
    }

    if (line.type === 'result') {
      log.debug('result line received', {
        eventCount,
        subtype: line.subtype,
        total_cost_usd: line.total_cost_usd,
        modelUsage: line.modelUsage ? Object.keys(line.modelUsage) : undefined,
        duration_ms: line.duration_ms,
        num_turns: line.num_turns,
        result: (line.result || '').slice(0, 200),
        errors: line.errors,
      });
      return readTurnResult(line);
    }
    await readLine(line, readers);
  }
  log.debug('stream ended with no result line', { eventCount });
  return undefined;
}

/** One piece of what the model wrote, of the kinds read here */
type AssistantBlock = ({ type: 'tool_use' } & ToolUse) | { type: 'text'; text?: string } | { type: 'thinking' };

/** Hands one line of the CLI's output to what it is about */
async function readLine(line: KnownStreamLine, { message, tools, session, requests }: TurnReaders): Promise<void> {
  message.startNextIfDue(line);

  switch (line.type) {
    case 'system':
      if (line.subtype === 'init') await session.started(line);
      return;
    case 'stream_event':
      readStreamedText(message, line.event);
      return;
    case 'assistant':
      if (line.uuid) message.keepCliUuid(line.uuid);
      for (const block of (line.message?.content ?? []) as (AssistantBlock | null)[]) {
        if (block?.type === 'tool_use') tools.started(block);
        else if (block?.type === 'text') readWholeText(message, block);
      }
      return;
    case 'user':
      session.promptSaid(line);
      tools.answered(line.message?.content);
      return;
    case 'tool_progress':
      tools.progressed(line);
      return;
    case 'tool_use_summary':
      tools.summarised(line);
      return;
    case 'control_request':
      await requests.asked(line);
      return;
    case 'control_cancel_request':
      requests.withdrawn();
      return;
  }
}

/** Completes the message of a turn that succeeded, and keeps its session for the next one to resume */
function closeReply({ services, threadId }: TurnContext, message: TurnMessage, result: TurnResult): void {
  if (result.sessionId) {
    persistClaudeState(services, threadId, { sessionId: result.sessionId, lastTurnAt: Date.now() });
  }
  message.finaliseThinking();
  message.finaliseTools();
  // A turn that only used tools said nothing, and its message keeps the text it has
  const text = message.writer.text || result.text;
  if (text) {
    message.writer.finalize(text);
    message.markForkable();
  } else {
    message.complete();
  }
}

/**
 * Completes the message of a turn the CLI ended as an error, which it also does for a session it could not load. The
 * session is not kept: the thread would be locked to one that can't be resumed.
 */
function closeFailedReply(ctx: TurnContext, message: TurnMessage, error: string): void {
  ctx.services.logger.error('CLI returned error result', {
    error,
    resumeSessionId: ctx.resumeSessionId ?? null,
    sessionCwd: ctx.sessionCwd ?? null,
    isFork: ctx.isFork ?? false,
    revertCliUuid: ctx.revertCliUuid ?? null,
    forkCliUuid: ctx.forkCliUuid ?? null,
  });
  finalizeSessionError(ctx.services, ctx.threadId, message.writer, error, undefined, { isRevert: !!ctx.revertCliUuid });
  message.finaliseThinking();
  message.toolActivity.finalise('error');
  message.markForkable();
}

/** Tells the flow the turn is over → CC: Turn Completed updates the chat state and the diff artifact */
function emitCompleted({ services, threadId }: TurnContext, outcome: Record<string, unknown>): void {
  services.emitter.tell(
    { role: 'brain' },
    { type: 'TRIGGER_BRAIN_EVENT', eventType: 'cc.stream.completed', payload: { threadId, ...outcome } },
  );
}
