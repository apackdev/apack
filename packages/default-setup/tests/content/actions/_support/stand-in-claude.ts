// Claude Code's chat driven without the `claude` CLI: each query the chat makes is a turn the spec plays, line by line,
// over the app's own handle store, thread rows and messages. What a turn's end tells the brain is kept to be read.
import * as fs from 'node:fs';
import { vi } from 'vitest';
import { mockService } from '@apackdev/testing/harness';
import { services } from '../../../_support/script-services.ts';
import type { IdOf } from '@apackdev/sdk/define';
import type { Services } from '../../../../src/replaced/services.ts';
import { threadCommands, chatCommands, threadQueries, chatQueries } from '../../../../src/features/threads/be/repository/index.ts';
import { cliService } from '#features/code/be/services/cli.ts';
import type { QueryHandle } from '#features/code/be/services/claude-code/query.ts';
import { action as claudeChat } from '../../../../src/content/actions/claude-code/chat.ts';

type Line = Record<string, unknown> & { type: string };

/** One `claude` process the chat started */
export interface PlayedTurn {
  options: Record<string, any>;
  handle: QueryHandle;
  /** Prints a line of the CLI's output */
  say(line: Line): void;
  /** Exits as a turn that finished does: its result line, then the process */
  finish(text?: string): void;
  /** Ends its output with no result line, and goes on running */
  fallSilent(): void;
  /** Exits with no result line, as a process that died does */
  die(error: Error): void;
  killed: boolean;
  responses: { requestId: string; response: Record<string, unknown> }[];
}

function playTurn(options: Record<string, any>): PlayedTurn {
  const lines: Line[] = [];
  let ended = false;
  let wake = () => {};
  let settle!: { resolve: (value: any) => void; reject: (error: Error) => void };
  const result = new Promise<any>((resolve, reject) => {
    settle = { resolve, reject };
  });
  result.catch(() => {});
  const end = () => {
    ended = true;
    wake();
  };
  const turn: PlayedTurn = {
    options,
    killed: false,
    responses: [],
    say(line) {
      lines.push(line);
      wake();
    },
    finish(text = 'done') {
      turn.say({ type: 'result', subtype: 'success', session_id: 'session-1', result: text, total_cost_usd: 0, duration_ms: 1 });
      settle.resolve({ sessionId: 'session-1', text });
      end();
    },
    fallSilent: end,
    die(error) {
      settle.reject(error);
      end();
    },
    handle: {
      sessionId: Promise.resolve('session-1'),
      result,
      events: {
        async *[Symbol.asyncIterator]() {
          for (;;) {
            while (lines.length > 0) yield lines.shift() as never;
            if (ended) return;
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
          }
        },
      },
      send: () => {},
      respond: (requestId, response) => {
        turn.responses.push({ requestId, response });
      },
      interrupt: () => {},
      close: async () => {},
      kill: () => {
        turn.killed = true;
        settle.reject(new Error('claude exited with code -1 (signal SIGTERM)'));
        end();
      },
    },
  };
  return turn;
}

/** The agent of a turn writing a file with its own tool, as the CLI prints that; `refused` leaves the file alone */
export function writeWithTool(turn: PlayedTurn, at: string, text: string, { refused = false } = {}) {
  const id = `tool-${at}`;
  turn.say({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Write', input: { file_path: at, content: text } }] } });
  if (!refused) fs.writeFileSync(at, text);
  turn.say({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id, content: refused ? 'no' : 'ok', is_error: refused }] },
  });
}

/**
 * Stands `claude` in for the current test. `turns` is each chat turn's process in order; `held` makes the next ones
 * wait to start, as a slow launch does, until `launch()`. With `run`, a turn is whatever that starts instead, and
 * `context` is what the CLI says of its context window after one, asked with `contextReads`. `cli` is what else is asked
 * of the CLI, answered.
 */
export function standInClaude({
  run,
  context = '',
  cli,
}: {
  run?: (options: any) => Promise<QueryHandle>;
  context?: string;
  cli?: Partial<typeof cliService.claudeCode>;
} = {}) {
  const turns: PlayedTurn[] = [];
  const contextReads: Record<string, any>[] = [];
  const brainEvents: { eventType: string; payload: Record<string, any> }[] = [];
  let gate: Promise<void> | undefined;
  let open = () => {};

  mockService<Services, 'cli'>('cli', {
    ...cliService,
    claudeCode: {
      ...cliService.claudeCode,
      sessionExists: async () => true,
      ...cli,
      query: async (options: Record<string, any>) => {
        const turn = playTurn(options);
        // The reading of the context window after a turn, which is no turn of the thread's
        if (options.prompt === '/context') {
          contextReads.push(options);
          turn.finish(context);
          return turn.handle;
        }
        if (run) return run(options);
        turns.push(turn);
        await gate;
        return turn.handle;
      },
    } as never,
  });
  mockService<Services, 'emitter'>('emitter', {
    broadcast: vi.fn(),
    tell: vi.fn((_to: unknown, event: any) => {
      if (event.type === 'TRIGGER_BRAIN_EVENT') brainEvents.push({ eventType: event.eventType, payload: event.payload });
    }),
  } as never);
  mockService<Services, 'prompt'>('prompt', { usePrompt: vi.fn((label: string) => label) } as never);
  mockService<Services, 'action'>('action', {
    executeIfFound: vi.fn(async (label: string, params: Record<string, any>) =>
      label === 'Claude Code Chat' ? claudeChat(params, services) : undefined,
    ),
  } as never);

  return {
    turns,
    contextReads,
    brainEvents,
    completed: () => brainEvents.filter((event) => event.eventType === 'cc.stream.completed').map((event) => event.payload),
    hold() {
      gate = new Promise<void>((resolve) => {
        open = resolve;
      });
    },
    launch() {
      open();
      gate = undefined;
    },
  };
}

/** A thread whose chat works in `cwd` */
export function claudeThread(cwd: string, state: Record<string, unknown> = {}): IdOf {
  const { id } = threadCommands.create({ topic: 'Claude', instructions: '', tags: [] });
  threadCommands.update(id, { context: { claudeCode: { cwd, ...state } } });
  return id;
}

/** The user's message on a thread, sent to the chat as the flow sends it */
export async function sendToClaude(threadId: IdOf, text: string, params: Record<string, unknown> = {}) {
  const { id: messageId } = chatCommands.addMessage({ threadId, sender: 'user', text });
  return { messageId, result: (await claudeChat({ threadId, text, messageId, ...params }, services)) as Record<string, any> };
}

export const claudeState = (threadId: IdOf) => (threadQueries.byId(threadId) as any)?.context?.claudeCode as Record<string, any>;

export const messageOf = (threadId: IdOf, messageId: string) =>
  chatQueries.threadData(threadId)?.messages?.find((message: any) => message.id === messageId) as any;
