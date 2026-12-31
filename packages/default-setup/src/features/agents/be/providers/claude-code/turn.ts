// A turn of Claude Code: a process of its own, told one message, and read line by line until it is gone.
import { randomUUID } from 'node:crypto';
import { answerWhileWorking } from '@apackdev/sdk/progress';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { describeEnd, hearLines, startAgent, type AgentProcess } from '../../agent-process.ts';
import { calledIn } from '../../own-command.ts';
import { promptText } from '../../prompts.ts';
import type { RunningTurn, SessionAt, SessionInput, TurnEnd, TurnImage, TurnInput, TurnSink } from '../../provider.ts';
import { assertNewEnough } from '../../versions.ts';
import { delayOf } from './delays.ts';
import { speedOf } from './models.ts';
import { claude, claudeEnv, foldersFor, INITIALIZE, settingsGiven, sourcesFor, STREAMING, WHAT_HOLDS } from './program.ts';
import type {
  AssistantLine,
  ClaudeLine,
  ControlRequestLine,
  ControlResponseLine,
  Inventory,
  ModelUsage,
  PermissionResult,
  ResultLine,
  SettingsAnswer,
  SpeedSaid,
  SystemLine,
  ToolRequest,
  UserLine,
} from './protocol.ts';
import { requestFor, resultOf, writesPlan } from './requests.ts';
import { rulesToRead } from './rules.ts';
import { idOf, resuming } from './session-ref.ts';
import { hasSession } from './sessions.ts';
import { BYPASS, claudeModes, PLANNING, whyNotInto } from './settings.ts';
import { createToolReader, textOf, type ToolReader } from './tools.ts';

/**
 * Without it, a process goes into the mode that asks for the least only where it was started in it. That is all it does
 * here: by its documentation plan mode asks for less with it too, but in a terminal alone
 */
const MAY_BYPASS = '--allow-dangerously-skip-permissions';
/** What it says where it isn't started so, as it isn't for root */
const MAY_NOT_BYPASS = /dangerously-skip-permissions/;

/** What it says of a session it can't go on with, or not from where it is told to */
const CAN_NOT_GO_ON = /No conversation found with session ID|No message found with message\.uuid|Failed to resume session/i;

type Content =
  | string
  | Array<{ type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }>;

/** A line that a process is told as its user's */
interface Message {
  content: Content;
  /**
   * It is to be taken as it stands. The CLI takes a line for what its user typed: in the place of an `@` and a path it puts what
   * is in that file, and one that begins with the name of a command it runs, asking nobody. To say so also keeps it from naming
   * its skills to its model with the line, so that is done only where there is something of the kind in it
   */
  verbatim?: boolean;
}

/** What a process is started with, and told once it has said which version it is */
interface Opening extends Message {
  args: string[];
  /** Whether these have it be in its fast mode */
  isFast: boolean;
  /** What it is told first of that, which begins no turn by itself: its model is given it with the message, right before that */
  above?: Message;
}

export async function startTurn(turn: TurnInput, sink: TurnSink): Promise<RunningTurn> {
  const { ref, cwd } = turn;
  const { permissionMode, worktree } = turn.settings();
  const advice = await promptText(permissionMode === PLANNING ? 'advice-planning' : 'advice-editing');
  const instructions = [turn.instructions, advice].filter(Boolean).join('\n\n');
  const { filesAlone } = turn;
  const allow = [...turn.allowedTools, ...turn.files.flatMap(rulesToRead)];
  const permissions = { ...(allow.length > 0 && { allow }), ...(filesAlone.length > 0 && { additionalDirectories: filesAlone }) };
  const { args: chosen, isFast } = runningOn(turn, permissions);
  const args = [...chosen, ...(instructions ? ['--append-system-prompt', instructions] : []), ...foldersFor(turn)];
  const afresh: Opening = { args: [...args, ...(worktree ? ['--worktree'] : [])], isFast, ...tellingOf(turn, turn.history) };
  const goesOn = ref !== undefined && (await hasSession({ ref: idOf(ref), cwd }));
  const running = await converse(turn, sink, {
    opening: goesOn ? { args: [...args, ...resuming(ref)], isFast, ...tellingOf(turn, turn.unheard) } : afresh,
    ...(goesOn && { otherwise: afresh }),
  });
  if (ref !== undefined && !goesOn) sink.startsOver();
  return running;
}

/** It changes nothing for that, so it is in the mode in which it can't */
export const compact = ({ words, ...session }: SessionAt & { words?: string }, sink: TurnSink): Promise<RunningTurn> => {
  const { args, isFast } = runningOn(session);
  return converse({ ...session, settings: () => ({ ...session.settings(), permissionMode: PLANNING }) }, sink, {
    opening: { args: [...args, ...resuming(session.ref)], isFast, content: `/compact ${words ?? ''}`.trim() },
  });
};

/** What has it run on what is chosen, beside the `permissions` that it has there. A session that it goes on with keeps its model alone */
function runningOn(session: SessionInput, permissions = {}): Pick<Opening, 'args' | 'isFast'> {
  const { model, effort, fast } = session.settings();
  const isFast = fast === true;
  const given = { ...(Object.keys(permissions).length > 0 && { permissions }), ...(isFast && { fastMode: true as const }) };
  return {
    isFast,
    args: [
      ...sourcesFor(session),
      ...(model ? ['--model', String(model)] : []),
      ...(effort ? ['--effort', String(effort)] : []),
      ...(Object.keys(given).length > 0 ? settingsGiven(given) : []),
    ],
  };
}

/**
 * What it is told. The user's words are a message by themselves, for the CLI takes one for a command only where there is nothing
 * else in it, no picture either. What was said before and what is attached go above it. Without any words, they are the message
 */
function tellingOf({ text, attached, composed, images }: TurnInput, before: string | undefined): Omit<Opening, 'args' | 'isFast'> {
  const above = [before, attached].filter(Boolean).join('\n\n');
  const rest: Message = { content: contentOf(above, images), verbatim: above.includes('@') };
  if (text.trim() === '') return rest;
  const words: Message = { content: text, verbatim: composed && (text.includes('@') || calledIn(text) !== undefined) };
  return above || images.length > 0 ? { ...words, above: rest } : words;
}

function contentOf(text: string, images: TurnImage[]): Content {
  if (images.length === 0) return text;
  return [
    ...(text ? [{ type: 'text' as const, text }] : []),
    ...images.map(({ mimeType, data }) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: mimeType, data } })),
  ];
}

/**
 * Starts the CLI on `opening` and reads it to its end. It is started once more where the session it was to go on with is
 * gone, on `otherwise`; and without `MAY_BYPASS` where it ended over that.
 */
export async function converse(
  { cwd, settings }: Pick<TurnInput, 'cwd' | 'settings'>,
  sink: TurnSink,
  { opening, otherwise }: { opening: Opening; otherwise?: Opening },
): Promise<RunningTurn> {
  const setTo = () => String(settings().permissionMode);
  /** The mode it was last told to go into, and the one it is in as far as it said */
  let told = setTo();
  let mode = told;
  /** Those it was told to go into and has not said to be in, in that order. Of a request to do so it says first that it takes it */
  const expected: string[] = [];
  const untaken = new Map<string, string>();
  let mayBypass = true;
  /** Whether it did not go into the one that asks for the least when it was told to: its settings may forbid that, or a company's */
  let isForbidden = false;
  /** Whether the session is set to that one all the same */
  const isKept = () => isForbidden && setTo() === BYPASS;

  /** Which version it says that it is, and whether it was told what it was started for. One that is too old for that never is */
  let version: string | undefined;
  let isTold = false;

  const begin = async () => {
    told = mode = setTo();
    expected.length = 0;
    untaken.clear();
    const mayDo = ['--permission-mode', mode, ...(mayBypass ? [MAY_BYPASS] : [])];
    const started = await startAgent(claude, [...STREAMING, ...mayDo, ...opening.args], { cwd, env: claudeEnv });
    started.write(INITIALIZE);
    return started;
  };

  let beginning = begin();
  let cli = await beginning;
  const beginAgain = async () => {
    beginning = begin();
    cli = await beginning;
  };

  /** What the session is to call the line above the message, by which what is said of it is known */
  const aboveId = randomUUID();
  const tell = () => {
    isTold = true;
    const say = ({ content, verbatim }: Message, more: object = {}) =>
      cli.write({
        type: 'user',
        message: { role: 'user', content },
        parent_tool_use_id: null,
        ...(verbatim && { client_composed: true }),
        ...more,
      });
    // It is settled by then. How much its model is to think stands in no line of the turn
    void request(WHAT_HOLDS).then(
      ({ applied }: Partial<SettingsAnswer>) => applied && sink.runsOn({ model: applied.model, effort: applied.effort ?? undefined }),
      () => {},
    );
    if (opening.above) say(opening.above, { uuid: aboveId, shouldQuery: false });
    say(opening);
  };
  let stopped = false;
  const tools = createToolReader(sink);
  /** What it asked to use its tools for, and was not answered on */
  const asked = new Map<string, ToolRequest>();
  /** What it was asked and has not answered */
  const waiting = new Map<string, PromiseWithResolvers<Record<string, unknown>>>();

  const respond = (requestId: string, response: PermissionResult) =>
    cli.write({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response } });
  const refuse = (requestId: string, error: string) =>
    cli.write({ type: 'control_response', response: { subtype: 'error', request_id: requestId, error } });

  /** Asks something of it. One that is gone, or goes before it answers, has nothing to say */
  const request = (what: { subtype: string; [field: string]: unknown }, id: string = randomUUID()): Promise<Record<string, unknown>> => {
    const answer = Promise.withResolvers<Record<string, unknown>>();
    waiting.set(id, answer);
    if (!cli.write({ type: 'control_request', request_id: id, request: what })) answer.resolve({});
    return answerWhileWorking(answer.promise, { work: cli.work, what: claude.name });
  };
  const answered = ({ response }: ControlResponseLine) => {
    if (response.request_id === INITIALIZE.request_id) {
      if (response.subtype === 'success') version = (response.response as Partial<Inventory>).claude_code_version;
      void assertNewEnough(claude, version).then(tell, () => cli.kill());
      return;
    }
    const wanted = untaken.get(response.request_id);
    untaken.delete(response.request_id);
    // It says nothing more of one that it is in by then, or can't go into
    if (wanted !== undefined && (response.subtype === 'error' || mode === wanted)) wasExpected(wanted);
    const asker = waiting.get(response.request_id);
    waiting.delete(response.request_id);
    if (response.subtype === 'error') asker?.reject(new Error(response.error));
    else asker?.resolve(response.response ?? {});
  };

  const askUser = ({ request_id: id, request: { subtype, tool_name: tool, input = {}, ...why } }: ControlRequestLine) => {
    if (subtype !== 'can_use_tool' || !tool) return void refuse(id, `apack does not answer ${subtype}`);
    const request: ToolRequest = { ...why, tool_name: tool, input };
    const planning = mode === PLANNING;
    const asks = planning && writesPlan(request) ? undefined : requestFor(request, { permissionMode: setTo(), planning, isKept: isKept() });
    if (!asks) {
      respond(id, { behavior: 'allow', updatedInput: input });
      return;
    }
    asked.set(id, request);
    sink.request(id, asks);
  };
  const ask = (line: ControlRequestLine) => {
    try {
      askUser(line);
    } catch (error) {
      // It waits until it is told something
      refuse(line.request_id, `apack could not ask the user: ${errorMessage(error)}`);
      throw error;
    }
  };

  /** It is in a mode that it was not told to go into: by itself, or as it was `refused` the one that it was told of */
  const isInstead = (now: string, refused?: { why?: string }) => {
    if (refused && told === BYPASS) isForbidden = true;
    told = mode = now;
    const known = claudeModes.find((each) => each.settings.permissionMode === now);
    if (known) sink.mode(known.id, refused);
  };
  /** Whether it was still to say of a mode that it is in it. It is done with those before that one by then */
  const wasExpected = (which: string): boolean => {
    const place = expected.lastIndexOf(which);
    expected.splice(0, place + 1);
    return place >= 0;
  };
  /** It says which mode it is in, as it does whenever that changes */
  const isIn = (now: string) => {
    mode = now;
    // Until it takes the last that it was told, this is of the time before that. Its model may have it plan without being told to
    if (wasExpected(now) || untaken.size > 0 || now === told) return;
    isInstead(now, now === PLANNING ? undefined : {});
  };

  const takeTurn = async (): Promise<TurnEnd> => {
    const end = await read(cli, sink, tools, {
      aboveId,
      ask,
      answered,
      withdrawn: (id) => asked.delete(id),
      isIn,
      runsAt: (speed) => sink.runsOn(speedOf(speed, opening.isFast)),
    });
    for (const { resolve } of waiting.values()) resolve({});
    waiting.clear();
    if (stopped) return { outcome: 'stopped' };
    if (end.outcome !== 'failed') return end;
    if (mayBypass && mode !== BYPASS && MAY_NOT_BYPASS.test(end.error)) {
      mayBypass = false;
      await beginAgain();
    } else if (otherwise && CAN_NOT_GO_ON.test(end.error)) {
      opening = otherwise;
      otherwise = undefined;
      await beginAgain();
      sink.startsOver(end.error);
    } else {
      if (!isTold) await assertNewEnough(claude, version);
      return end;
    }
    if (stopped) cli.kill();
    return takeTurn();
  };
  void takeTurn()
    .catch((error: Error): TurnEnd => ({ outcome: 'failed', error: error.message }))
    .then((end) => sink.ended(end));

  return {
    answer(requestId, answer) {
      const request = asked.get(requestId);
      if (!request) return;
      asked.delete(requestId);
      const isApproved = answer.kind === 'plan' && answer.decision === 'approve';
      // Its goal may need it to be in the mode that it can't be in, or its model have it plan first
      const stays = isKept() || (mode === PLANNING && !isApproved);
      const next = stays ? undefined : setTo();
      // Which one a plan is carried out in it is always told: with none named it may go into another than it was told of before
      const response = resultOf(answer, request, isApproved || next !== mode ? next : undefined);
      if (response.behavior === 'deny') tools.denied(request.tool_use_id);
      respond(requestId, response);
      if (next === undefined || next === mode) return;
      told = next;
      expected.push(next);
    },
    async retune() {
      // One that is being started once more is told as soon as it can be, where it isn't started so
      await beginning;
      const wanted = setTo();
      if (wanted === told) return;
      told = wanted;
      const id = randomUUID();
      expected.push(wanted);
      untaken.set(id, wanted);
      const why = await request({ subtype: 'set_permission_mode', mode: wanted }, id).then(
        () => undefined,
        (error: unknown) => whyNotInto(errorMessage(error)),
      );
      // It was told to go into another since
      if (told !== wanted) return;
      if (why === undefined) isForbidden = false;
      else isInstead(mode, { why });
    },
    stop() {
      stopped = true;
      cli.kill();
    },
  };
}

/** What it says beside what the turn does */
interface Exchange {
  /** What the session calls the line above the message. That line has a result of its own, for the turn it doesn't begin */
  aboveId: string;
  /** It asks something, and waits */
  ask(line: ControlRequestLine): void;
  /** It waits for that no more */
  withdrawn(requestId: string): void;
  /** It answers what it was asked */
  answered(line: ControlResponseLine): void;
  /** The mode it is in from here on */
  isIn(mode: string): void;
  /** Whether it is in its fast mode */
  runsAt(speed: SpeedSaid): void;
}

/**
 * Reads what the CLI says until it is gone, which it goes once it was told that nothing comes and has nothing left to do. It is
 * told so once it is idle, and not before: an agent that it started works on when its model is done, and then its model has
 * more to say. Neither could ask for anything any more
 */
async function read(
  cli: AgentProcess,
  sink: TurnSink,
  tools: ToolReader,
  { aboveId, ask, withdrawn, answered, isIn, runsAt }: Exchange,
): Promise<TurnEnd> {
  const results: ResultLine[] = [];
  /** What the session calls the user's message, and the last of the reply so far */
  let message = '';
  let reply = '';
  /** The piece of the reply being written, of which each is a paragraph of its own */
  let part = 0;
  let said = false;
  /** Whether text was streamed that has not come whole, as it does once it is written */
  let streamed = false;
  /** Whether it says what it does. A person's own settings can have it not */
  let saysState = false;
  /** Whether something of its own is under way in the background */
  let hasTasks = false;
  let callOffEnd = () => {};

  const say = (text: string) => {
    said = true;
    sink.text(text, String(part));
  };

  const readSystem = (line: SystemLine) => {
    if (line.permissionMode) isIn(line.permissionMode);
    switch (line.subtype) {
      case 'init':
        if (line.session_id) sink.session({ ref: line.session_id, cwd: line.cwd });
        if (line.model) sink.runsOn({ model: line.model });
        runsAt(line);
        break;
      case 'api_retry':
        sink.delayed(delayOf(line));
        break;
      case 'status':
        if (line.status === 'compacting') sink.delayed({ kind: 'compacting' });
        else if (line.status === null) sink.delayed();
        break;
      case 'background_tasks_changed':
        hasTasks = line.tasks.some(({ ambient }) => !ambient);
        break;
      case 'task_started':
        if (line.is_backgrounded) tools.goesOn(line.tool_use_id);
        break;
      case 'task_notification':
        tools.finished(line);
        break;
      case 'session_state_changed':
        saysState = true;
        callOffEnd();
        // The line above the message may have been all that it had been told by then
        if (line.state !== 'idle' || results.length === 0) break;
        // A command that it left running is waited for while that works, for its model is told what came of it. A server does
        // nothing until somebody asks it something, and is not
        if (hasTasks) callOffEnd = cli.endUnlessWorking();
        else void cli.close();
        break;
      case 'permission_denied':
        tools.denied(line.tool_use_id, line.decision_reason);
        break;
      case 'informational':
        if (line.level === 'warning') sink.warns(line.content);
    }
  };

  const readAssistant = (line: AssistantLine) => {
    sink.delayed();
    for (const block of line.message?.content ?? []) if (block?.type === 'tool_use') tools.called(block);
    // What an agent it started says is for itself. What the CLI says in the model's place is on the result as well
    if (line.parent_tool_use_id || line.message?.model === '<synthetic>') return;
    if (line.uuid) {
      reply = line.uuid;
      sink.turn(`${message}/${reply}`);
    }
    const text = textOf(line.message?.content);
    if (text && !streamed) {
      part++;
      say(text);
    }
    streamed = false;
  };

  const readUser = (line: UserLine) => {
    tools.answered(line);
    // The message is said back twice, and named only once the session has it
    if (message || !line.uuid || line.uuid === aboveId || !textOf(line.message?.content)) return;
    message = line.uuid;
    sink.turn(`${message}/${reply}`);
  };

  await hearLines(claude, cli, (line: ClaudeLine) => {
    switch (line.type) {
      case 'system':
        readSystem(line);
        break;
      case 'stream_event':
        if (line.event.type === 'message_start') sink.delayed();
        if (line.parent_tool_use_id) break;
        if (line.event.type === 'content_block_start') part++;
        if (line.event.delta?.thinking) sink.thinking(line.event.delta.thinking, String(part));
        if (line.event.delta?.text) {
          streamed = true;
          say(line.event.delta.text);
        }
        break;
      case 'assistant':
        readAssistant(line);
        break;
      case 'user':
        readUser(line);
        break;
      case 'tool_progress':
        tools.progressed(line);
        break;
      case 'tool_use_summary':
        tools.summarised(line);
        break;
      case 'control_request':
        ask(line);
        break;
      case 'control_response':
        answered(line);
        break;
      case 'control_cancel_request':
        withdrawn(line.request_id);
        sink.withdrawn(line.request_id);
        break;
      case 'result':
        if (line.user_message_uuid === aboveId) break;
        results.push(line);
        runsAt(line);
        if (!saysState) void cli.close();
        break;
    }
  });
  callOffEnd();
  tools.gone();
  await cli.close();
  const result = results.at(-1);
  if (!result) {
    const end = await cli.gone;
    return {
      outcome: 'failed',
      error: end.exitCode === 0 ? 'Claude Code ended without a result' : describeEnd(claude, end),
    };
  }

  sink.usage(usageOf(results));
  if (result.subtype !== 'success' || result.is_error) return { outcome: 'failed', error: errorOf(result) };
  // The name it goes on by, which compacting a session changes
  if (result.session_id) sink.session({ ref: result.session_id });
  if (!said && result.result) say(result.result);
  return { outcome: 'done' };
}

function errorOf({ errors, result, subtype }: ResultLine): string {
  return errors?.join('; ') || result || `Claude Code ended the turn with ${subtype}`;
}

/** What the turn used, its agents too, and what that cost. Nothing where its model was asked nothing */
function usageOf(results: ResultLine[]): Parameters<TurnSink['usage']>[0] {
  const used = results.flatMap(({ model_usage_since_last_result: models = {} }) => Object.values(models));
  if (used.length === 0) return {};
  const sumOf = (name: keyof ModelUsage) => used.reduce((sum, each) => sum + (each[name] ?? 0), 0);
  const [reasoning, cost] = [sumOf('thinkingTokens'), sumOf('costUSD')];
  return {
    tokens: {
      input: sumOf('inputTokens'),
      output: sumOf('outputTokens'),
      cacheRead: sumOf('cacheReadInputTokens'),
      cacheWrite: sumOf('cacheCreationInputTokens'),
      ...(reasoning > 0 && { reasoning }),
    },
    ...(cost > 0 && { cost }),
  };
}
