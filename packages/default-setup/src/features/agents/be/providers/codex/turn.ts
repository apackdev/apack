// A turn of Codex, read from what the app server says of its thread. A plan is asked about once the server's turn that
// made it is over, and what the user answers is told in another: the app's turn is as many of the server's as that takes.
import { createLogger } from '@apackdev/sdk/events';
import type { RunningTurn, SessionAt, SessionInput, TurnEnd, TurnImage, TurnInput, TurnSink } from '../../provider.ts';
import { connect, type AppServer, type Asker } from './app-server.ts';
import { delayOf } from './delays.ts';
import { reasonIn } from './failures.ts';
import {
  UNANSWERED,
  type CodexItem,
  type CodexNotification,
  type CodexRequest,
  type TokenCounts,
  type TurnOptions,
  type UserInput,
} from './protocol.ts';
import { asksNothing, requestFor, resultOf } from './requests.ts';
import { sandboxPolicyOf, type CodexSettings } from './settings.ts';
import { openThread, reopenThread, type RunningThread } from './threads.ts';
import { createToolReader, isTool } from './tools.ts';

const logger = createLogger('codex');

/** What a plan is asked about as, beside what the server asks, which it numbers */
const PLAN = 'plan';

export async function startTurn(turn: TurnInput, sink: TurnSink): Promise<RunningTurn> {
  const server = await connect();
  const thread = await openThread(server, turn, sink);
  const conversation = converse(server, thread, turn, sink, turn.plan);
  const before = thread.isNew ? turn.history : turn.unheard;
  await conversation.say([textInput(before ? `${before}\n\n${turn.text}` : turn.text), ...turn.images.map(imageInput)]);
  return conversation;
}

/** Codex takes no words on what to keep, and does not say what it kept */
export async function compact(session: SessionAt, sink: TurnSink): Promise<RunningTurn> {
  const server = await connect();
  const thread = await reopenThread(server, session);
  const conversation = converse(server, thread, session, sink, false);
  await conversation.begin(() => server.request('thread/compact/start', { threadId: thread.id }));
  return conversation;
}

interface Conversation extends RunningTurn {
  /** Has the server start a turn. Rejects where it does not take it up */
  begin(start: () => Promise<unknown>): Promise<void>;
  say(input: UserInput[]): Promise<void>;
}

/** Hears the thread to the end of the app's turn, and tells it what the user answers */
function converse(
  server: AppServer,
  { id: threadId, ...runsOn }: RunningThread,
  session: SessionInput,
  sink: TurnSink,
  plan: boolean,
): Conversation {
  const settings = () => session.settings() as unknown as CodexSettings;
  const tools = createToolReader(sink);
  const count = createTokenCounter(sink);
  /** What the server calls its turns so far, by which this one is dropped from the thread again */
  const turns: string[] = [];
  /** The one that goes on, and what is over once one that was asked for has started */
  let current: string | undefined;
  let starting: PromiseWithResolvers<void> | undefined;
  /** Who it was last told decides on what the sandbox doesn't allow */
  let reviewer: string | undefined;
  let stopped = false;
  let over = false;
  let planning = plan;
  /** The plan it made in the turn that goes on */
  let made = '';
  /** What went wrong in it */
  let problem: string | undefined;
  /** What waits for the user */
  const asked = new Map<string, CodexRequest | typeof PLAN>();
  /** The messages whose text came as it was written */
  const streamed = new Set<string>();

  const end = (how: TurnEnd) => {
    if (over) return;
    over = true;
    forget();
    sink.ended(how);
  };
  const fail = (error: string) => end(stopped ? { outcome: 'stopped' } : { outcome: 'failed', error });

  const interrupt = async (turnId: string) => {
    try {
      await server.request('turn/interrupt', { threadId, turnId });
    } catch (error) {
      logger.warn('a turn could not be interrupted', { threadId, turnId, error: (error as Error).message });
      end({ outcome: 'stopped' });
    }
  };

  const startIsOver = () => {
    starting?.resolve();
    starting = undefined;
  };
  const begun = (turnId: string) => {
    startIsOver();
    current = turnId;
    turns.push(turnId);
    sink.turn(turns.join(','));
    if (stopped) void interrupt(turnId);
  };

  const completed = (status: 'completed' | 'interrupted' | 'failed', error = problem) => {
    current = undefined;
    if (status === 'interrupted') end({ outcome: 'stopped' });
    else if (status === 'failed') fail(error ? reasonIn(error) : "Codex didn't say what went wrong");
    else if (planning && made && !stopped) {
      asked.set(PLAN, PLAN);
      sink.request(PLAN, { kind: 'plan', plan: made });
    } else end({ outcome: 'done' });
  };

  const itemDone = (item: CodexItem) => {
    if (isTool(item)) tools.completed(item);
    else if (item.type === 'contextCompaction') sink.delayed();
    else if (item.type === 'plan') made = item.text.trim();
    // A model that does not stream says it here, and nowhere before
    else if (item.type === 'agentMessage' && !streamed.has(item.id) && item.text) sink.text(item.text, item.id);
  };

  const heard = ({ method, params }: CodexNotification) => {
    switch (method) {
      case 'turn/started':
        return begun(params.turn.id);
      case 'turn/completed':
        if (params.turn.id === current) completed(params.turn.status, params.turn.error?.message);
        return;
      case 'item/agentMessage/delta':
        streamed.add(params.itemId);
        return sink.text(params.delta, params.itemId);
      case 'item/reasoning/summaryTextDelta':
        return sink.thinking(params.delta, `${params.itemId}/${params.summaryIndex}`);
      case 'item/reasoning/textDelta':
        return sink.thinking(params.delta, params.itemId);
      case 'item/started':
        sink.delayed(params.item.type === 'contextCompaction' ? { kind: 'compacting' } : undefined);
        if (isTool(params.item)) tools.started(params.item);
        return;
      case 'item/completed':
        return itemDone(params.item);
      case 'thread/tokenUsage/updated':
        if (params.turnId === current) count(params.tokenUsage);
        return;
      case 'serverRequest/resolved':
        // One the user answered is not waited for any more by then
        if (asked.delete(String(params.requestId))) sink.withdrawn(String(params.requestId));
        return;
      case 'error': {
        const { message, codexErrorInfo } = params.error;
        if (!params.willRetry) return void (problem = message);
        logger.info('Codex tries again', { threadId, error: message });
        return sink.delayed(delayOf(codexErrorInfo));
      }
    }
  };

  const ask = (request: CodexRequest, by: Asker) => {
    // It was on its way when the user stopped the turn, and is over with it
    if (stopped) return;
    if (asksNothing(request)) return server.answer(request.id, UNANSWERED[request.method]);
    asked.set(String(request.id), request);
    sink.request(String(request.id), requestFor(request, by));
  };

  const forget = server.listen(threadId, { heard, asked: ask, gone: fail });
  sink.session({ ref: threadId, cwd: session.cwd, model: runsOn.model });

  const begin = async (start: () => Promise<unknown>) => {
    starting = Promise.withResolvers();
    made = '';
    problem = undefined;
    try {
      await start();
    } catch (error) {
      startIsOver();
      if (turns.length === 0) forget();
      throw error;
    }
  };
  const say = (input: UserInput[]) => {
    const now = settings();
    reviewer = now.approvals;
    return begin(() => server.request('turn/start', { threadId, input, ...optionsOf(session, now, runsOn, planning) }));
  };

  return {
    begin,
    say,
    answer(requestId, answer) {
      const request = asked.get(requestId);
      if (!request) return;
      asked.delete(requestId);
      if (request !== PLAN) return server.answer(request.id, resultOf(request, answer));
      planning = !(answer.kind === 'plan' && answer.decision === 'approve');
      const words = answer.kind === 'plan' && planning ? answer.words : undefined;
      say([textInput(words || 'Approved. Implement the plan now.')]).catch((error: Error) => fail(error.message));
    },
    async retune() {
      await starting?.promise;
      const { approvals } = settings();
      const turnId = current;
      // With none of the server's turns going on, the next one starts with it
      if (!turnId || approvals === reviewer) return;
      reviewer = approvals;
      const { status } = await server.request('turn/settings/update', { threadId, turnId, approvalsReviewer: approvals });
      if (status !== 'applied' && turnId === current) throw new Error(`Codex says of the turn: ${status}`);
    },
    stop() {
      stopped = true;
      if (current) void interrupt(current);
      else if (!starting) end({ outcome: 'stopped' });
    },
  };
}

const textInput = (text: string): UserInput => ({ type: 'text', text });
const imageInput = ({ mimeType, data }: TurnImage): UserInput => ({ type: 'image', url: `data:${mimeType};base64,${data}` });

/** What a turn runs on. A thread stays in the mode it was last in, so each turn says which: planning, or not */
function optionsOf(
  { cwd, addDirs }: SessionInput,
  settings: CodexSettings,
  runsOn: Pick<RunningThread, 'model' | 'effort'>,
  planning: boolean,
): TurnOptions {
  const model = settings.model || runsOn.model;
  const effort = settings.effort || runsOn.effort;
  if (!model && planning)
    throw new Error(
      "Codex didn't say which model it uses, and it can't plan without one. Choose a model in the thread's session settings.",
    );
  return {
    cwd,
    ...(model && { model }),
    ...(effort && { effort }),
    approvalsReviewer: settings.approvals,
    sandboxPolicy: sandboxPolicyOf(settings, addDirs),
    ...(model && {
      collaborationMode: {
        mode: planning ? 'plan' : 'default',
        settings: { model, reasoning_effort: effort || null, developer_instructions: null },
      },
    }),
  };
}

/** Counts what the turn used, from counts that run from the start of the thread */
function createTokenCounter(sink: Pick<TurnSink, 'usage'>) {
  let before: Required<TokenCounts> | undefined;
  return ({ total, last, modelContextWindow: max }: { total: TokenCounts; last: TokenCounts; modelContextWindow?: number | null }) => {
    before ??= {
      inputTokens: total.inputTokens - last.inputTokens,
      cachedInputTokens: (total.cachedInputTokens ?? 0) - (last.cachedInputTokens ?? 0),
      outputTokens: total.outputTokens - last.outputTokens,
      reasoningOutputTokens: (total.reasoningOutputTokens ?? 0) - (last.reasoningOutputTokens ?? 0),
    };
    const cacheRead = (total.cachedInputTokens ?? 0) - before.cachedInputTokens;
    const reasoning = (total.reasoningOutputTokens ?? 0) - before.reasoningOutputTokens;
    const tokens = last.inputTokens + last.outputTokens;
    sink.usage({
      tokens: {
        input: total.inputTokens - before.inputTokens - cacheRead,
        output: total.outputTokens - before.outputTokens,
        cacheRead,
        ...(reasoning > 0 && { reasoning }),
      },
      ...(max && { window: { tokens, max, percentage: Math.round((tokens / max) * 100) } }),
    });
  };
}
