/**
 * Callback-based stream consumer for the Codex app-server.
 *
 * The app-server routes a thread's notifications to the consumer registered for it, so where Claude's consumer owns a
 * loop this one is handlers: what each notification means is its helpers' (`turn-message.ts`, `tool-tracking.ts`,
 * `user-requests.ts`), and how the turn ends is here, once, whichever of them ends it.
 */

import type {
  CodexApprovalRequest,
  CodexItem,
  CodexNotification,
  CodexQuestionsRequest,
  CodexTokenUsage,
  ConsumerHandlers,
} from '#features/code/be/services/codex/types.ts';
import type { MessageWriters, TurnContext } from './turn-types.ts';
import { changesOfTurn } from '../../_helpers/turn-changes.ts';
import { createTurnMessage } from './turn-message.ts';
import { createToolTracking } from './tool-tracking.ts';
import { askAboutPlan, askForApproval, askQuestions } from './user-requests.ts';
import { giveThreadBack } from './queued-message.ts';
import {
  getCodexState,
  goOnWithTurn,
  persistCodexState,
  refuseTool,
  requestTurnInterrupt,
  updateChatState,
  withdrawRequest,
  withdrawRequests,
} from './thread-context.ts';

/** The handlers to register with the app-server for a turn */
export function createStreamConsumer(ctx: TurnContext, writers: MessageWriters): { handlers: Required<ConsumerHandlers> } {
  const { services, threadId, claim, codexThreadId } = ctx;
  const log = services.logger;
  const message = createTurnMessage(ctx, writers);
  const tools = createToolTracking(message);

  let planText = '';
  /** What the thread has used since it began, and what it had before this turn */
  let usage: { input: number; output: number; reasoning?: number } | undefined;
  let tokensBefore: number | undefined;
  /** Something other than a tool went wrong */
  let failed = false;
  /** The app server says the turn was stopped */
  let interrupted = false;
  /** The app server says the turn did what it was for */
  let completed = false;
  let finished = false;

  // True while the thread is still this turn's — prevents stale consumers from corrupting state
  const stillCurrent = () => services.codex.holdsTurn(claim);
  /** The user stopped the turn, which is no error whatever had failed in it */
  const stopped = () => interrupted || (stillCurrent() && getCodexState(services, threadId)?.stopRequested === true);
  const hadErrors = () => !stopped() && (failed || tools.failed);

  /** The turn's id, from the app server saying it started or, where that is still to come, from its answer to starting it */
  let startedId: string | undefined;
  /**
   * Whether the app server ended this turn, and not one before it on the same thread. It says so of a turn that was
   * interrupted once it has stopped it, by when the thread may have gone on to this one
   */
  const isThisTurn = (turnId: string) =>
    turnId === (startedId ?? (stillCurrent() ? services.codex.getHandle(threadId)?.turnId : undefined));

  const onNotification = ({ method, params }: CodexNotification): void => {
    switch (method) {
      case 'item/agentMessage/delta':
        message.sayIn(params.itemId, params.delta);
        return;
      case 'item/plan/delta':
        message.sayIn(params.itemId, params.delta);
        return;
      case 'item/reasoning/summaryPartAdded':
        if (params.summaryIndex > 0) message.think(params.itemId, '\n\n');
        return;
      case 'item/reasoning/summaryTextDelta':
      case 'item/reasoning/textDelta':
        message.think(params.itemId, params.delta);
        return;
      case 'item/started':
        tools.started(params.item);
        return;
      case 'item/completed':
        onItemCompleted(params.item);
        return;
      case 'item/autoApprovalReview/completed':
        if (params.review.status !== 'approved') failed = true;
        return;
      case 'guardianWarning':
        log.info('[codex consumer] guardian warning', { message: params.message });
        return;
      case 'turn/started':
        onTurnStarted(params.turn.id);
        return;
      case 'turn/completed':
        if (!isThisTurn(params.turn.id)) {
          log.info('[codex consumer] another turn ended', { turnId: params.turn.id, status: params.turn.status });
          return;
        }
        onTurnCompleted(params.turn.status, params.turn.error?.message);
        return;
      case 'thread/tokenUsage/updated':
        onTokensUsed(params.tokenUsage);
        return;
      case 'serverRequest/resolved':
        onRequestResolved(params.requestId);
        return;
      case 'error':
        // The app server is trying again by itself, as it does when its connection to the model drops
        if (params.willRetry) {
          log.warn('[codex consumer] the turn goes on after an error', { message: params.error.message });
          return;
        }
        if (!isThisTurn(params.turnId)) {
          log.warn('[codex consumer] another turn went wrong', { turnId: params.turnId, message: params.error.message });
          return;
        }
        fail(params.error.message);
        finish();
        return;
    }
  };

  function onTokensUsed({ total, last }: { total: CodexTokenUsage; last: CodexTokenUsage }): void {
    tokensBefore ??= total.inputTokens + total.outputTokens - last.inputTokens - last.outputTokens;
    usage = { input: total.inputTokens, output: total.outputTokens, reasoning: total.reasoningOutputTokens };
  }

  /** The turn went wrong, which its message says */
  function fail(reason: string | undefined): void {
    failed = true;
    log.error('[codex consumer] the turn failed', { message: reason });
    if (reason) message.say(`${message.text.trim() ? '\n\n' : ''}⚠️ ${reason}`);
  }

  function onItemCompleted(item: CodexItem): void {
    switch (item.type) {
      case 'plan':
        planText = item.text;
        message.messageSaid(item.id, item.text);
        return;
      case 'agentMessage':
        message.messageSaid(item.id, item.text);
        return;
      default:
        tools.completed(item);
    }
  }

  function onTurnStarted(turnId: string): void {
    startedId = turnId;
    const abort = () => services.codex.interruptTurn(codexThreadId, turnId);
    if (!services.codex.storeHandle(claim, { codexThreadId, turnId, abort })) return;
    persistCodexState(services, threadId, { turnId });
    // The user stopped it before it had started
    if (getCodexState(services, threadId)?.stopRequested) requestTurnInterrupt(services, threadId);
    else updateChatState(services, threadId, 'working');
  }

  function onTurnCompleted(status: 'completed' | 'interrupted' | 'failed', reason: string | undefined): void {
    if (status === 'interrupted') interrupted = true;
    else if (status === 'failed') fail(reason);
    else completed = true;

    // A message already waiting for the turn is what the user wants next, plan and all, and there is nothing to ask
    const awaited = !!getCodexState(services, threadId)?.queuedMessage;
    const asksAboutPlan = ctx.phase === 'plan' && !!planText.trim() && !hadErrors() && !awaited && !stopped();
    finish(asksAboutPlan ? planText.trim() : undefined);
  }

  /** Nobody is to be asked for this turn any more: the user stopped it, or the thread went on without it */
  const isStopping = () => stopped() || !stillCurrent();

  const onApproval = (request: CodexApprovalRequest): void => {
    // One already on its way as the user stopped the turn is refused, however its thread's requests are reviewed
    if (isStopping()) {
      refuseTool(services, request.id);
      return;
    }
    log.info('[codex consumer] approval request', { method: request.method, requestId: request.id, threadId });
    message.pauseForUser();
    askForApproval(ctx, request, tools.filesOf(request.params.itemId));
  };

  const onQuestions = (request: CodexQuestionsRequest): void => {
    // The interrupt drops them with the turn, which an answer would have go on
    if (isStopping()) return;
    log.info('[codex consumer] questions', { requestId: request.id, threadId, count: request.params.questions.length });
    message.pauseForUser();
    askQuestions(ctx, request);
  };

  /** The app server waits for no answer to it any more. One the user answered is off the thread by then */
  function onRequestResolved(requestId: number): void {
    if (!stillCurrent()) return;
    const dropped = getCodexState(services, threadId)?.pendingRequests?.find(
      (request) => request.kind !== 'plan' && request.requestId === requestId,
    );
    if (!dropped) return;
    withdrawRequest(services, threadId, dropped);
    goOnWithTurn(services, threadId);
  }

  const onCrash = (error: string): void => {
    log.error('[codex consumer] app-server crashed', { threadId, error });
    failed = true;
    message.say(`\n\n--- App-server crashed: ${error} ---`);
    finish();
  };

  /**
   * Ends the turn, once: its message whoever ended it, and the thread's state only while the thread is still its own.
   * With `plan`, the turn ends by asking the user about it.
   */
  function finish(plan?: string): void {
    if (finished) return;
    finished = true;

    const said = message.text.trim();
    // The app server compacts a thread without saying what it kept of it
    if (ctx.isCompaction && !said) message.say(completed ? 'Codex compacted the conversation up to here.' : 'Nothing was compacted.');
    message.finalise(hadErrors() ? 'error' : 'done');
    if (!stillCurrent()) return;
    // A turn that ends while it asks for something, as its app server dying does, no longer waits for the answer
    withdrawRequests(services, threadId);

    // Compaction: create marker with summary text (hides all prior messages)
    if (ctx.isCompaction && said && !hadErrors() && !stopped()) services.chat.createMarkerMessage({ threadId, text: said });

    try {
      services.codex.unregisterConsumer(codexThreadId);
    } catch {
      /* ok */
    }

    if (plan === undefined) {
      void complete();
      return;
    }
    persistCodexState(services, threadId, { turnId: undefined });
    askAboutPlan(ctx, plan);
    // The planning turn is over: the approval starts another
    services.codex.releaseTurn(claim);
  }

  /** Gives the thread back, and tells the flow the turn is over */
  async function complete(): Promise<void> {
    // What the turn changed, read before the thread is given back: from then on another turn may be changing files
    const turn = await changesOfTurn(services, ctx.turnStart, tools.writtenPaths);
    if (!stillCurrent()) return;

    const outcome = { hadErrors: hadErrors(), ...(stopped() && { stopped: true }) };
    void giveThreadBack(services, claim);

    services.emitter.tell(
      { role: 'brain' },
      {
        type: 'TRIGGER_BRAIN_EVENT',
        eventType: 'cdx.stream.completed',
        payload: {
          threadId,
          text: ctx.text,
          usage,
          tokensBefore,
          ...outcome,
          mutatedPaths: tools.mutatedPaths,
          toolCallCount: tools.callCount,
          recentTools: tools.recentTools,
          turn,
        },
      },
    );
  }

  // **`onUnregistered` is the release, and it is why `finish` is idempotent.** `killTurn` interrupts the
  // turn and unregisters, so `turn/completed` never arrives and nothing else would finalise: the message
  // would be left with a stale tail and no `responseTimestamp`. A turn that ends through a notification
  // finishes there and this does nothing
  return { handlers: { onNotification, onApproval, onQuestions, onCrash, onUnregistered: () => finish() } };
}
