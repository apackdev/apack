// A turn of Codex, read from what the app server says of its thread. A plan is asked about once the server's turn that
// made it is over, and what the user answers is told in another: the app's turn is as many of the server's as that takes.
import { createLogger } from '@apackdev/sdk/events';
import type { RunningTurn, SessionAt, SessionInput, TurnEnd, TurnImage, TurnInput, TurnSink } from '../../provider.ts';
import type { RequestAnswer } from '../../types.ts';
import { connect, type AppServer, type Asker } from './app-server.ts';
import { delayOf } from './delays.ts';
import { reasonIn } from './failures.ts';
import { readOffer, runOf, type Run } from './models.ts';
import {
  UNANSWERED,
  type CodexItem,
  type CodexNotification,
  type CodexRequest,
  type ModelMessage,
  type TurnOptions,
  type UserInput,
} from './protocol.ts';
import { asksNothing, requestFor, resultOf, wantedByServer } from './requests.ts';
import { sandboxPolicyOf, type CodexSettings } from './settings.ts';
import { saidTo } from './skills.ts';
import { openThread, reopenThread, type RunningThread } from './threads.ts';
import { createToolReader, isTool } from './tools.ts';
import { createTokenCounter } from './usage.ts';

const logger = createLogger('codex');

/** What a plan is asked about as, beside what the server asks, which it numbers */
const PLAN = 'plan';

/**
 * Has it take the turn up. A `$` and a name call the skill of that name anywhere in what a turn says, and nowhere in what was put
 * into its thread before that, so there goes all that its user did not type. Where they typed nothing, the turn says the last of
 * it, for Codex lists no thread in which nothing was said: but not where that has the sign
 */
export async function startTurn(turn: TurnInput, sink: TurnSink): Promise<RunningTurn> {
  const server = await connect();
  const thread = await openThread(server, turn, sink);
  const { text, skill } = await saidTo(server, turn);
  const above = [thread.isNew ? turn.history : turn.unheard, turn.attached, text].filter((each) => each !== undefined && each !== '');
  const isTyped = text !== '' && !turn.composed;
  const said = isTyped || !above.at(-1)?.includes('$') ? above.pop() : undefined;
  const conversation = converse(server, thread, turn, sink);
  const input = [...(skill ? [skill] : []), ...(said === undefined ? [] : [textInput(said)]), ...turn.images.map(imageInput)];
  await conversation.say(input, above.join('\n\n'));
  return conversation;
}

/** Codex takes no words on what to keep, and does not say what it kept */
export async function compact(session: SessionAt, sink: TurnSink): Promise<RunningTurn> {
  const server = await connect();
  const thread = await reopenThread(server, session);
  const conversation = converse(server, thread, session, sink);
  await conversation.begin(async (options) => {
    // It takes none of them with what asks for the summary
    await server.request('thread/settings/update', { threadId: thread.id, ...options });
    await server.request('thread/compact/start', { threadId: thread.id });
  });
  return conversation;
}

interface Conversation extends RunningTurn {
  /** Has the server start a turn, on what the session is set to by then. Rejects where it does not take it up */
  begin(start: (options: TurnOptions) => Promise<unknown>): Promise<void>;
  /** Has it start one that says this, once it has put what is to stand above that into the thread */
  say(input: UserInput[], above?: string): Promise<void>;
}

/** Hears the thread to the end of the app's turn, and tells it what the user answers */
function converse(server: AppServer, { id: threadId, model: opened }: RunningThread, session: SessionInput, sink: TurnSink): Conversation {
  const settings = () => session.settings() as unknown as CodexSettings;
  const tools = createToolReader(sink);
  /** What the server calls its turns so far, by which this one is dropped from the thread again */
  const turns: string[] = [];
  /** The one that goes on, and what is over once one that was asked for has started */
  let current: string | undefined;
  let starting: PromiseWithResolvers<void> | undefined;
  /** Who it was last told decides on what the sandbox doesn't allow */
  let reviewer: string | undefined;
  let stopped = false;
  let over = false;
  /** Whether it was to plan in the server's turn that goes on, and the plan it made in that */
  let isPlanning = false;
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
    else if (isPlanning && made && !stopped) {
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
    const wanted = wantedByServer(request);
    if (wanted) sink.unasked(wanted);
    if (wanted || asksNothing(request)) return server.answer(request.id, UNANSWERED[request.method]);
    asked.set(String(request.id), request);
    sink.request(String(request.id), requestFor(request, by, tools.itemOf));
  };

  const forget = server.listen(threadId, { heard, used: createTokenCounter(sink), asked: ask, gone: fail });
  sink.session({ ref: threadId, cwd: session.cwd });

  const begin = async (start: (options: TurnOptions) => Promise<unknown>) => {
    starting = Promise.withResolvers();
    made = '';
    problem = undefined;
    const now = settings();
    sink.begins();
    reviewer = now.approvals;
    isPlanning = now.planning;
    try {
      const { run, runsOn } = runOf(await readOffer(server, session), { ...now, model: now.model || opened });
      sink.runsOn(runsOn);
      await start(optionsOf(session, now, run));
      const open = server.open.get(threadId);
      if (open) open.model = run.model;
    } catch (error) {
      startIsOver();
      if (turns.length === 0) forget();
      throw error;
    }
  };
  const say = (input: UserInput[], above?: string) =>
    begin(async (options) => {
      if (above) await server.request('thread/inject_items', { threadId, items: [messageOf(above)] });
      await server.request('turn/start', { threadId, input, ...options });
    });

  return {
    begin,
    say,
    answer(requestId, answer) {
      const request = asked.get(requestId);
      if (!request) return;
      asked.delete(requestId);
      if (request !== PLAN) return server.answer(request.id, resultOf(request, answer));
      const { decision, words } = answer as Extract<RequestAnswer, { kind: 'plan' }>;
      const said = decision === 'approve' ? 'Approved. Implement the plan now.' : words || 'Change the plan.';
      say([textInput(said)]).catch((error: Error) => fail(error.message));
    },
    async retune() {
      await starting?.promise;
      const { approvals } = settings();
      const turnId = current;
      // With none of the server's turns going on, the next one starts with it
      if (!turnId || approvals === reviewer) return;
      const before = reviewer;
      reviewer = approvals;
      try {
        const { status } = await server.request('turn/settings/update', { threadId, turnId, approvalsReviewer: approvals });
        if (status !== 'applied' && turnId === current) throw new Error(`Codex says of the turn: ${status}`);
      } catch (error) {
        // Unless it was told of another since
        if (reviewer === approvals) reviewer = before;
        throw error;
      }
    },
    stop() {
      stopped = true;
      if (current) void interrupt(current);
      else if (!starting) end({ outcome: 'stopped' });
    },
  };
}

const messageOf = (text: string): ModelMessage => ({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
const textInput = (text: string): UserInput => ({ type: 'text', text });
const imageInput = ({ mimeType, data }: TurnImage): UserInput => ({ type: 'image', url: `data:${mimeType};base64,${data}` });

/** What a turn is told. A thread stays in the mode it was last in, so each says which: planning, or not */
function optionsOf({ cwd, addDirs }: SessionInput, settings: CodexSettings, { model, effort, serviceTier }: Run): TurnOptions {
  if (!model && settings.planning) {
    throw new Error("Codex didn't say which model it uses, and it can't plan without one. Choose a model under the message.");
  }
  return {
    cwd,
    ...(model && { model }),
    ...(effort && { effort }),
    serviceTier,
    approvalsReviewer: settings.approvals,
    sandboxPolicy: sandboxPolicyOf(settings, addDirs),
    ...(model && {
      collaborationMode: {
        mode: settings.planning ? 'plan' : 'default',
        settings: { model, reasoning_effort: effort ?? null, developer_instructions: null },
      },
    }),
  };
}
