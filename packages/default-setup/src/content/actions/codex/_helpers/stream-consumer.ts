/**
 * Callback-based stream consumer for the Codex app-server.
 *
 * The app-server routes a thread's notifications to the consumer registered for it, so where Claude's consumer owns a
 * loop this one is handlers: what each notification means is its helpers' (`turn-message.ts`, `tool-tracking.ts`,
 * `approval-requests.ts`), and how the turn ends is here, once, whichever of them ends it.
 */

import type { MessageWriters, TurnContext } from './turn-types.ts';
import { changesOfTurn } from '../../_helpers/turn-changes.ts';
import { createTurnMessage } from './turn-message.ts';
import { createToolTracking } from './tool-tracking.ts';
import { askAboutPlan, askForApproval } from './approval-requests.ts';
import { giveThreadBack } from './queued-message.ts';
import { persistCodexState, getCodexState, requestTurnInterrupt, updateChatState, withdrawApproval } from './thread-context.ts';

interface ConsumerHandlers {
  onNotification(method: string, params: any): void;
  onApproval(method: string, requestId: number, params: any): void;
  onCrash(error: string): void;
  onUnregistered(): void;
}

/** The handlers to register with the app-server for a turn */
export function createStreamConsumer(ctx: TurnContext, writers: MessageWriters): { handlers: ConsumerHandlers } {
  const { services, threadId, claim, codexThreadId } = ctx;
  const log = services.logger;
  const message = createTurnMessage(ctx, writers);
  const tools = createToolTracking(message);

  let planText = '';
  let usage: { input: number; output: number; reasoning?: number } | undefined;
  /** Something other than a tool went wrong */
  let failed = false;
  /** The app server says the turn was stopped */
  let interrupted = false;
  let finished = false;

  // True while the thread is still this turn's — prevents stale consumers from corrupting state
  const stillCurrent = () => services.codex.holdsTurn(claim);
  /** The user stopped the turn, which is no error whatever had failed in it */
  const stopped = () => interrupted || (stillCurrent() && getCodexState(services, threadId as string)?.stopRequested === true);
  const hadErrors = () => !stopped() && (failed || tools.failed);

  const onNotification = (method: string, params: any): void => {
    switch (method) {
      case 'item/agentMessage/delta':
        if (!params.delta) return;
        if (params.phase === 'reasoning') message.think(params.delta);
        else message.sayIn(params.itemId, params.delta);
        return;
      case 'item/agentMessage/completed':
        message.messageSaid();
        return;
      case 'item/plan/delta':
        if (!params.delta) return;
        planText += params.delta;
        message.say(params.delta);
        return;
      case 'item/commandExecution/delta':
        if (params.delta && params.itemId) tools.printed(params.itemId, params.delta);
        return;
      case 'item/started':
        if (params.item) tools.started(params.item);
        return;
      case 'item/completed':
        if (params.item) tools.completed(params.item);
        return;
      case 'item/autoApprovalReview/completed':
        if (params.review?.status !== 'approved') failed = true;
        return;
      case 'guardianWarning':
        log.info('[codex consumer] guardian warning', { message: params.message });
        return;
      case 'turn/started':
        onTurnStarted(params.turn?.id);
        return;
      case 'turn/completed':
        onTurnCompleted(params.turn?.status);
        return;
      case 'thread/tokenUsage/updated':
        if (!params.tokenUsage) return;
        usage = {
          input: params.tokenUsage.inputTokens || 0,
          output: params.tokenUsage.outputTokens || 0,
          reasoning: params.tokenUsage.reasoningTokens || 0,
        };
        return;
      case 'error':
        failed = true;
        log.error('[codex consumer] error notification', { message: params.message || params.error?.message });
        finish();
        return;
    }
  };

  function onTurnStarted(turnId: string | undefined): void {
    if (turnId) {
      const abort = () => services.codex.interruptTurn(codexThreadId, turnId);
      if (!services.codex.storeHandle(claim, { codexThreadId, turnId, abort })) return;
      persistCodexState(services, threadId as string, { turnId });
      // The user stopped it before it had started
      if (getCodexState(services, threadId as string)?.stopRequested) {
        requestTurnInterrupt(services, threadId as string);
        return;
      }
    }
    updateChatState(services, threadId, 'working');
  }

  function onTurnCompleted(status: string | undefined): void {
    if (status === 'interrupted') interrupted = true;
    else if (status === 'failed') failed = true;

    // A message already waiting for the turn is what the user wants next, plan and all, and there is nothing to ask
    const awaited = !!getCodexState(services, threadId as string)?.queuedMessage;
    const asksAboutPlan = ctx.phase === 'plan' && !!planText.trim() && !hadErrors() && !awaited && !stopped();
    finish(asksAboutPlan ? planText.trim() : undefined);
  }

  const onApproval = (method: string, requestId: number, params: any): void => {
    log.info('[codex consumer] approval request', { method, requestId, threadId });
    message.pauseForUser();
    askForApproval(ctx, method, requestId, params);
  };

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

    message.finalise(hadErrors() ? 'error' : 'done');
    if (!stillCurrent()) return;
    // A turn that ends while it asks for something, as its app server dying does, no longer waits for the answer
    withdrawApproval(services, threadId as string);

    // Compaction: create marker with summary text (hides all prior messages)
    if (ctx.isCompaction && message.text.trim() && !hadErrors() && !stopped()) {
      services.chat.createMarkerMessage({ threadId, text: message.text.trim() });
    }

    try { services.codex.unregisterConsumer(codexThreadId); } catch { /* ok */ }

    if (plan === undefined) {
      void complete();
      return;
    }
    persistCodexState(services, threadId as string, { turnId: undefined });
    askAboutPlan(ctx, plan);
    // The planning turn is over: the approval starts another
    services.codex.releaseTurn(claim);
  }

  /** Gives the thread back, and tells the flow the turn is over */
  async function complete(): Promise<void> {
    // What the turn changed, read before the thread is given back: from then on another turn may be changing files
    const turn = await changesOfTurn(services, ctx.turnStart);
    if (!stillCurrent()) return;

    const outcome = { hadErrors: hadErrors(), ...(stopped() && { stopped: true }) };
    void giveThreadBack(services, claim);

    services.emitter.tell({ role: 'brain' }, { type: 'TRIGGER_BRAIN_EVENT',
      eventType: 'cdx.stream.completed',
      payload: {
        threadId, text: ctx.text, usage, ...outcome,
        mutatedPaths: tools.mutatedPaths, toolCallCount: tools.callCount,
        recentTools: tools.recentTools,
        turn,
      },
    });
  }

  // **`onUnregistered` is the release, and it is why `finish` is idempotent.** `killTurn` interrupts the
  // turn and unregisters, so `turn/completed` never arrives and nothing else would finalise: the message
  // would be left with a stale tail and no `responseTimestamp`. A turn that ends through a notification
  // finishes there and this does nothing
  return { handlers: { onNotification, onApproval, onCrash, onUnregistered: () => finish() } };
}
