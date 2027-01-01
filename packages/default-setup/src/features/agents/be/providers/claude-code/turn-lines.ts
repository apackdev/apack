// What Claude Code says while it works on a turn, line by line, and how that turn ended.
import { describeEnd, hearLines, type AgentProcess } from '../../agent-process.ts';
import type { TurnEnd, TurnSink } from '../../provider.ts';
import { delayOf } from './delays.ts';
import { claude } from './program.ts';
import type {
  AssistantLine,
  ClaudeLine,
  ControlRequestLine,
  ControlResponseLine,
  ModelUsage,
  ResultLine,
  SpeedSaid,
  SystemLine,
  UserLine,
} from './protocol.ts';
import { textOf, type ToolReader } from './tools.ts';

/** What it says beside what the turn does */
export interface Exchange {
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
export async function readTurn(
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
  /** Whether it has left the session for one that knows nothing of what was said */
  let hasForgotten = false;
  let callOffEnd = () => {};

  const say = (text: string) => {
    said = true;
    sink.text(text, String(part));
  };

  const readSystem = (line: SystemLine) => {
    if (line.permissionMode) isIn(line.permissionMode);
    switch (line.subtype) {
      case 'init':
        if (line.session_id && !hasForgotten) sink.session({ ref: line.session_id, cwd: line.cwd });
        if (line.model) sink.runsOn({ model: line.model });
        runsAt(line);
        break;
      case 'api_retry':
        sink.delayed(delayOf(line));
        break;
      case 'status':
        if (line.status === 'compacting') sink.delayed({ kind: 'compacting' });
        // It says so too as its mode is changed, which ends no wait
        else if (line.status === null && line.permissionMode === undefined) sink.delayed();
        break;
      case 'background_tasks_changed':
        hasTasks = line.tasks.some(({ ambient }) => !ambient);
        break;
      case 'task_started':
        // A workflow always is, which it doesn't say
        if (line.is_backgrounded || line.task_type === 'local_workflow') tools.goesOn(line.tool_use_id);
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
      case 'conversation_reset':
        hasForgotten = true;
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
  // The chat goes on showing all of it, so it goes on in the session it was in, which it keeps
  if (hasForgotten) return { outcome: 'failed', error: 'This would have it forget what was said here. `/new` starts another chat.' };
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
