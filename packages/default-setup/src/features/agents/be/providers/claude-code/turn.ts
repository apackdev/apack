// A turn of Claude Code: a process of its own, told one message, and read line by line until it is gone.
import { describeEnd, startAgent, type AgentProcess } from '../../agent-process.ts';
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

/** What it is told beside the thread's instructions, as it plans and as it builds */
const PLANNING =
  "If the user's message is unrelated to the planning task, handle it directly. Take the user's request literally before reinterpreting "
  + "through prior context. Use the simplest tool for the job — don't launch agents when a single Read/Grep suffices.";
const BUILDING = 'Implement only what the plan specifies. If something unexpected comes up, flag it instead of working around it.';

/** What it says of a session it can't go on with, or not from where it is told to */
const SESSION_GONE = /No conversation found with session ID|No message found with message\.uuid|Failed to resume session/i;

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
  const args = [
    ...(model ? ['--model', String(model)] : []),
    ...(effort ? ['--effort', String(effort)] : []),
    '--permission-mode',
    turn.plan ? 'plan' : String(permissionMode),
    '--allowed-tools',
    ...READ_ONLY_TOOLS,
    '--append-system-prompt',
    [turn.instructions, turn.plan ? PLANNING : BUILDING].filter(Boolean).join('\n\n'),
    ...(turn.addDirs.length > 0 ? ['--add-dir', ...turn.addDirs] : []),
  ];
  const afresh: Opening = {
    args: [...args, ...(worktree ? ['--worktree'] : [])],
    content: contentOf(above(turn.history, text), images),
  };
  const goesOn = ref !== undefined && (await hasSession({ ref: idOf(ref), cwd }));
  return converse(turn, sink, {
    opening: goesOn ? { args: [...args, ...resuming(ref)], content: contentOf(above(turn.unheard, text), images) } : afresh,
    ...(goesOn && { otherwise: afresh }),
    env: { CLAUDE_CODE_COORDINATOR_MODE: '1' },
  });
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
  { opening, otherwise, env }: { opening: Opening; otherwise?: Opening; env?: NodeJS.ProcessEnv },
): Promise<RunningTurn> {
  const begin = async ({ args, content }: Opening) => {
    const started = await startAgent(claude, [...STREAMING, ...args], { cwd, env: { ...claudeEnv, ...env } });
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

  const ask = ({ request_id: id, request: { subtype, tool_name: tool, input = {} } }: ControlRequestLine) => {
    if (subtype !== 'can_use_tool' || !tool) {
      cli.write({ type: 'control_response', response: { subtype: 'error', request_id: id, error: `apack does not answer ${subtype}` } });
      return;
    }
    const { permissionMode } = settings();
    const request = isAllowed(tool, input, permissionMode, planning) ? undefined : requestFor(tool, input, permissionMode);
    if (!request) {
      respond(id, { behavior: 'allow', updatedInput: input });
      return;
    }
    asked.set(id, input);
    sink.request(id, request);
  };

  const takeTurn = async (): Promise<TurnEnd> => {
    const end = await read(cli, sink, { ask, withdraw: (id) => asked.delete(id) });
    if (stopped && end.outcome === 'failed') return { outcome: 'stopped' };
    if (!otherwise || end.outcome !== 'failed' || !SESSION_GONE.test(end.error)) return end;
    cli = await begin(otherwise);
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
  let result: ResultLine | undefined;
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

  for await (const line of cli.lines as AsyncIterable<ClaudeLine>) {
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
  }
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
