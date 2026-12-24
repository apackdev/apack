// A turn of Claude Code: a process of its own, told one message, and read line by line until it is gone.
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { describeEnd, hearLines, startAgent, type AgentProcess } from '../../agent-process.ts';
import { promptText } from '../../prompts.ts';
import type { RunningTurn, TurnEnd, TurnImage, TurnInput, TurnSink } from '../../provider.ts';
import { claude, claudeEnv } from './program.ts';
import type { AssistantLine, ClaudeLine, ControlRequestLine, PermissionResult, ResultLine, UserLine } from './protocol.ts';
import { isAllowed, requestFor, resultOf } from './requests.ts';
import { idOf, resuming } from './session-ref.ts';
import { hasSession } from './sessions.ts';
import { createToolReader, textOf } from './tools.ts';

/** The tools that change nothing and reach nothing of the user's, which it never asks about */
const READ_ONLY_TOOLS = [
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
  'SyntheticOutput',
];

/** What it says of a session it can't go on with, or not from where it is told to */
const CAN_NOT_GO_ON = /No conversation found with session ID|No message found with message\.uuid|Failed to resume session/i;

type Content =
  | string
  | Array<{ type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }>;

/** What a process is started with, and told */
interface Opening {
  args: string[];
  content: Content;
}

export async function startTurn(turn: TurnInput, sink: TurnSink): Promise<RunningTurn> {
  const { ref, cwd, images, text } = turn;
  const { model, effort, permissionMode, worktree } = turn.settings();
  const advice = await promptText(turn.plan ? 'advice-planning' : 'advice-editing');
  const instructions = [turn.instructions, advice].filter(Boolean).join('\n\n');
  const args = [
    ...(model ? ['--model', String(model)] : []),
    ...(effort ? ['--effort', String(effort)] : []),
    '--permission-mode',
    turn.plan ? 'plan' : String(permissionMode),
    '--allowed-tools',
    ...READ_ONLY_TOOLS,
    ...(instructions ? ['--append-system-prompt', instructions] : []),
    ...(turn.addDirs.length > 0 ? ['--add-dir', ...turn.addDirs] : []),
  ];
  const afresh: Opening = {
    args: [...args, ...(worktree ? ['--worktree'] : [])],
    content: contentOf(above(turn.history, text), images),
  };
  const goesOn = ref !== undefined && (await hasSession({ ref: idOf(ref), cwd }));
  const running = await converse(turn, sink, {
    opening: goesOn ? { args: [...args, ...resuming(ref)], content: contentOf(above(turn.unheard, text), images) } : afresh,
    ...(goesOn && { otherwise: afresh }),
  });
  if (ref !== undefined && !goesOn) sink.startsOver();
  return running;
}

const above = (before: string | undefined, text: string) => (before ? `${before}\n\n${text}` : text);

function contentOf(text: string, images: TurnImage[]): Content {
  if (images.length === 0) return text;
  return [
    { type: 'text', text },
    ...images.map(({ mimeType, data }) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: mimeType, data } })),
  ];
}

/**
 * Starts the CLI on `opening` and reads it to its end. Where the session that was to go on with is gone, it is started
 * once more, on `otherwise`.
 */
export async function converse(
  { cwd, plan, settings }: Pick<TurnInput, 'cwd' | 'settings'> & { plan: boolean },
  sink: TurnSink,
  { opening, otherwise }: { opening: Opening; otherwise?: Opening },
): Promise<RunningTurn> {
  const begin = async ({ args, content }: Opening) => {
    const started = await startAgent(claude, [...STREAMING, ...args], { cwd, env: claudeEnv });
    started.write({ type: 'control_request', request_id: 'initialize', request: { subtype: 'initialize', hooks: {} } });
    started.write({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null });
    return started;
  };

  let cli = await begin(opening);
  let stopped = false;
  let planning = plan;
  /** What each tool it asked about, and was not answered on, would be called with */
  const asked = new Map<string, Record<string, unknown>>();

  const respond = (requestId: string, response: PermissionResult) =>
    cli.write({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response } });
  const refuse = (requestId: string, error: string) =>
    cli.write({ type: 'control_response', response: { subtype: 'error', request_id: requestId, error } });

  const askUser = ({ request_id: id, request: { subtype, tool_name: tool, input = {} } }: ControlRequestLine) => {
    if (subtype !== 'can_use_tool' || !tool) return void refuse(id, `apack does not answer ${subtype}`);
    const { permissionMode } = settings();
    const request = isAllowed(tool, input, permissionMode, planning) ? undefined : requestFor(tool, input, permissionMode);
    if (!request) {
      respond(id, { behavior: 'allow', updatedInput: input });
      return;
    }
    asked.set(id, input);
    sink.request(id, request);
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
    const end = await read(cli, sink, { ask, withdraw: (id) => asked.delete(id) });
    if (stopped && end.outcome === 'failed') return { outcome: 'stopped' };
    if (!otherwise || end.outcome !== 'failed' || !CAN_NOT_GO_ON.test(end.error)) return end;
    cli = await begin(otherwise);
    sink.startsOver(end.error);
    otherwise = undefined;
    if (stopped) cli.kill();
    return takeTurn();
  };
  void takeTurn()
    .catch((error: Error): TurnEnd => ({ outcome: 'failed', error: error.message }))
    .then((end) => sink.ended(end));

  return {
    answer(requestId, answer) {
      const input = asked.get(requestId);
      if (!input) return;
      asked.delete(requestId);
      if (answer.kind === 'plan' && answer.decision === 'approve') planning = false;
      respond(requestId, resultOf(answer, input));
    },
    stop() {
      stopped = true;
      cli.kill();
    },
  };
}

/** What every conversation is started with: lines of JSON both ways, the reply as it is written, and each tool asked about */
const STREAMING = [
  '--print',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--include-partial-messages',
  '--replay-user-messages',
  // Without it the CLI refuses what it would ask about, and says nothing of it
  '--permission-prompt-tool',
  'stdio',
];

/** Reads what the CLI says to the turn's result, and on until it is gone */
async function read(
  cli: AgentProcess,
  sink: TurnSink,
  { ask, withdraw }: { ask: (line: ControlRequestLine) => void; withdraw: (requestId: string) => void },
): Promise<TurnEnd> {
  const tools = createToolReader(sink);
  let result = undefined as ResultLine | undefined;
  /** What the session calls the user's message, and the last of the reply so far */
  let message = '';
  let reply = '';
  /** The piece of the reply being written, of which each is a paragraph of its own */
  let part = 0;
  let said = false;
  /** Whether text was streamed that has not come whole, as it does once it is written */
  let streamed = false;

  const say = (text: string) => {
    said = true;
    sink.text(text, String(part));
  };

  const readAssistant = (line: AssistantLine) => {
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
    if (message || !line.uuid || !textOf(line.message?.content)) return;
    message = line.uuid;
    sink.turn(`${message}/${reply}`);
  };

  await hearLines(claude, cli, (line: ClaudeLine) => {
    switch (line.type) {
      case 'system':
        if (line.subtype === 'init' && line.session_id) sink.session({ ref: line.session_id, cwd: line.cwd, model: line.model });
        break;
      case 'stream_event':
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
      case 'control_cancel_request':
        withdraw(line.request_id);
        sink.withdrawn(line.request_id);
        break;
      case 'result':
        result = line;
        // It waits for more to do until it is told that nothing comes
        void cli.close();
        break;
    }
  });
  await cli.close();
  if (!result) {
    const end = await cli.gone;
    return {
      outcome: 'failed',
      error: end.exitCode === 0 ? 'Claude Code ended without saying how the turn went' : describeEnd(claude, end),
    };
  }

  sink.usage(usageOf(result));
  if (result.subtype !== 'success' || result.is_error) return { outcome: 'failed', error: errorOf(result) };
  // The name it goes on by, which compacting a session changes
  if (result.session_id) sink.session({ ref: result.session_id });
  if (!said && result.result) say(result.result);
  return { outcome: 'done' };
}

function errorOf({ errors, result, subtype }: ResultLine): string {
  return errors?.join('; ') || result || `Claude Code ended the turn with ${subtype}`;
}

function usageOf({ usage, total_cost_usd: total, modelUsage = {} }: ResultLine) {
  const cost = total || Object.values(modelUsage).reduce((sum, model) => sum + (model?.costUSD ?? 0), 0);
  return {
    ...(usage && {
      tokens: {
        input: usage.input_tokens ?? 0,
        output: usage.output_tokens ?? 0,
        cacheRead: usage.cache_read_input_tokens ?? 0,
        cacheWrite: usage.cache_creation_input_tokens ?? 0,
      },
    }),
    ...(cost > 0 && { cost }),
  };
}
