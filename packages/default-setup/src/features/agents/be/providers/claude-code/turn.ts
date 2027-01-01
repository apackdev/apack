// A turn of Claude Code: a process of its own, told one message, and read line by line until it is gone.
import { randomUUID } from 'node:crypto';
import { answerWhileWorking } from '@apackdev/sdk/progress';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { startAgent } from '../../agent-process.ts';
import { calledIn } from '../../own-command.ts';
import { promptText } from '../../prompts.ts';
import type { RunningTurn, SessionInput, TurnEnd, TurnImage, TurnInput, TurnSink } from '../../provider.ts';
import { assertNewEnough } from '../../versions.ts';
import { ASKING_OF_CHANGES, claude, claudeEnv, foldersFor, INITIALIZE, sourcesFor, STREAMING } from './program.ts';
import type { ControlAnswer, ControlRequestLine, ControlResponseLine, Inventory, ToolRequest } from './protocol.ts';
import { requestFor, resultOf, writesPlan } from './requests.ts';
import { rulesToRead } from './rules.ts';
import { idOf, resuming } from './session-ref.ts';
import { hasSession } from './sessions.ts';
import { BYPASS } from './settings.ts';
import { createToolReader } from './tools.ts';
import { readTurn } from './turn-lines.ts';

/** The mode in which it makes a plan and changes nothing. Which one comes after that, the session is set to */
const PLANNING = 'plan';

/**
 * Without it, a process goes into the mode that asks for the least only where it was started in it. That is all it does
 * here: by its documentation plan mode asks for less with it too, but in a terminal alone
 */
const MAY_BYPASS = '--allow-dangerously-skip-permissions';
/** What it says where it isn't started so, as it isn't for root */
const MAY_NOT_BYPASS = /dangerously-skip-permissions/;

/** Why it is not to go by what changed since it was started, for whoever reads down what it was told */
const IS_FOR_THE_NEXT = 'apack looks at what changed here before the next turn, and asks its user';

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
  /** What it is told first of that, which begins no turn by itself: its model is given it with the message, right before that */
  above?: Message;
}

export async function startTurn(turn: TurnInput, sink: TurnSink): Promise<RunningTurn> {
  const { ref, cwd } = turn;
  const { model, effort, worktree } = turn.settings();
  const advice = await promptText(turn.plan ? 'advice-planning' : 'advice-editing');
  const instructions = [turn.instructions, advice].filter(Boolean).join('\n\n');
  const permissions = await permissionsIn(turn);
  const args = [
    ...sourcesFor(turn),
    ...(model ? ['--model', String(model)] : []),
    ...(effort ? ['--effort', String(effort)] : []),
    ...(Object.keys(permissions).length > 0 ? ['--settings', JSON.stringify({ permissions })] : []),
    ...(instructions ? ['--append-system-prompt', instructions] : []),
    ...foldersFor(turn),
  ];
  const afresh: Opening = { args: [...args, ...(worktree ? ['--worktree'] : [])], ...tellingOf(turn, turn.history) };
  const goesOn = ref !== undefined && (await hasSession({ ref: idOf(ref), cwd }));
  const running = await converse(turn, sink, {
    opening: goesOn ? { args: [...args, ...resuming(ref)], ...tellingOf(turn, turn.unheard) } : afresh,
    ...(goesOn && { otherwise: afresh }),
  });
  if (ref !== undefined && !goesOn) sink.startsOver();
  return running;
}

/** What it may do there without asking, and the folders whose files alone it has. Nothing of either where there is none */
async function permissionsIn({
  allowedTools,
  files,
  filesAlone,
}: TurnInput): Promise<{ allow?: string[]; additionalDirectories?: string[] }> {
  const allow = [...allowedTools, ...(await Promise.all(files.map(rulesToRead))).flat()];
  return { ...(allow.length > 0 && { allow }), ...(filesAlone.length > 0 && { additionalDirectories: filesAlone }) };
}

/**
 * What it is told. The user's words are a message by themselves, for the CLI takes one for a command only where there is nothing
 * else in it, no picture either. What was said before and what is attached go above it. Without any words, they are the message
 */
function tellingOf({ text, attached, composed, images }: TurnInput, before: string | undefined): Omit<Opening, 'args'> {
  const above = [before, attached].filter(Boolean).join('\n\n');
  const rest: Message = { content: contentOf(above, images), verbatim: isTakenUp(above) };
  if (text.trim() === '') return rest;
  const words: Message = { content: text, verbatim: composed && isTakenUp(text) };
  return above || images.length > 0 ? { ...words, above: rest } : words;
}

/** Whether a text has something that the CLI takes up in what its user typed, and so in all that isn't said to be `verbatim` */
const isTakenUp = (text: string): boolean => text.includes('@') || calledIn(text) !== undefined;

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
  {
    cwd,
    trustsRepository,
    trustsChanges,
    plan,
    settings,
  }: Pick<SessionInput, 'cwd' | 'trustsRepository' | 'trustsChanges' | 'settings'> & {
    plan: boolean;
  },
  sink: TurnSink,
  { opening, otherwise }: { opening: Opening; otherwise?: Opening },
): Promise<RunningTurn> {
  const setTo = () => String(settings().permissionMode);
  /** The mode it was last told to go into, and the one it is in as far as it said */
  let told = plan ? PLANNING : setTo();
  let mode = told;
  let mayBypass = true;
  /** Whether it did not go into the one that asks for the least when it was told to: its settings may forbid that, or a company's */
  let isForbidden = false;
  /** Whether the session is set to that one all the same */
  const isKept = () => isForbidden && setTo() === BYPASS;

  /** Which version it says that it is, and whether it was told what it was started for. One that is too old for that never is */
  let version: string | undefined;
  let isTold = false;

  const begin = async () => {
    if (!plan) told = mode = setTo();
    const mayDo = ['--permission-mode', mode, ...(mayBypass ? [MAY_BYPASS] : [])];
    const started = await startAgent(claude, [...STREAMING, ...mayDo, ...opening.args], { cwd, env: claudeEnv });
    started.write(trustsRepository && !trustsChanges ? ASKING_OF_CHANGES : INITIALIZE);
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
    if (opening.above) say(opening.above, { uuid: aboveId, shouldQuery: false });
    say(opening);
  };
  let stopped = false;
  const tools = createToolReader(sink);
  /** What it asked to use its tools for, and was not answered on */
  const asked = new Map<string, ToolRequest>();
  /** What it was asked and has not answered */
  const waiting = new Map<string, PromiseWithResolvers<Record<string, unknown>>>();

  const respond = (requestId: string, response: ControlAnswer) =>
    cli.write({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response } });
  const refuse = (requestId: string, error: string) =>
    cli.write({ type: 'control_response', response: { subtype: 'error', request_id: requestId, error } });

  /** Asks something of it. One that is gone, or goes before it answers, has nothing to say */
  const request = (what: { subtype: string; [field: string]: unknown }): Promise<Record<string, unknown>> => {
    const id = randomUUID();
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
    const asker = waiting.get(response.request_id);
    waiting.delete(response.request_id);
    if (response.subtype === 'error') asker?.reject(new Error(response.error));
    else asker?.resolve(response.response ?? {});
  };

  const askUser = ({ request_id: id, request: asking }: ControlRequestLine) => {
    const { subtype, tool_name: tool, input = {}, mcp_server_name: server, message = '', ...why } = asking;
    if (subtype === 'hook_callback') return void respond(id, { decision: 'block', reason: IS_FOR_THE_NEXT });
    if (subtype === 'elicitation' && server) {
      sink.unasked({ server, message });
      return void respond(id, { action: 'decline' });
    }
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

  const takeTurn = async (): Promise<TurnEnd> => {
    const isIn = (now: string) => {
      // Its model may have it plan without being told to
      if (told === BYPASS && now !== BYPASS && now !== PLANNING) isForbidden = true;
      mode = now;
    };
    const end = await readTurn(cli, sink, tools, { aboveId, ask, answered, withdrawn: (id) => asked.delete(id), isIn });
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
      const isPlanned = answer.kind === 'plan' && answer.decision === 'approve';
      const next = (mode === PLANNING && !isPlanned) || isKept() ? mode : setTo();
      const response = resultOf(answer, request, next === mode ? undefined : next);
      if (response.behavior === 'deny') tools.denied(request.tool_use_id);
      respond(requestId, response);
      told = mode = next;
    },
    async retune() {
      const wanted = setTo();
      // It plans until its plan is approved, and is told with that what it goes on in
      if (mode === PLANNING || wanted === told) return;
      const before = told;
      told = wanted;
      // One that is being started once more is told as soon as it can be
      await beginning;
      try {
        await request({ subtype: 'set_permission_mode', mode: wanted });
      } catch (error) {
        // That one is not asked for again: it is forbidden in the next moment too
        if (wanted === BYPASS) isForbidden = true;
        else if (told === wanted) told = before;
        throw error;
      }
      mode = wanted;
      isForbidden = false;
    },
    stop() {
      stopped = true;
      cli.kill();
    },
  };
}
