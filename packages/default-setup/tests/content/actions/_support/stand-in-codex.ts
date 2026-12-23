// Codex's chat driven without its app server: each turn the chat starts is one the spec plays, notification by
// notification, over the app's own handle store, thread rows and messages
import * as fs from 'node:fs';
import { vi } from 'vitest';
import { mockService } from '@apackdev/testing/harness';
import { services } from '../../../_support/script-services.ts';
import { servicesForAction, type Services } from '../../../../src/replaced/services.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadCommands, chatCommands, threadQueries } from '../../../../src/features/threads/be/repository/index.ts';
import * as turns from '#features/code/be/services/codex/handle-store.ts';
import type {
  CodexAnswers,
  CodexApprovalRequest,
  CodexNotification,
  CodexQuestion,
  ConsumerHandlers,
} from '#features/code/be/services/codex/types.ts';
import { action as codexChat } from '../../../../src/content/actions/codex/chat.ts';

/** What a notification or a request of the app server's carries, by its method */
type ParamsOf<Message extends { method: string; params: unknown }, Method extends Message['method']> = Extract<
  Message,
  { method: Method }
>['params'];

/** How the app server says a turn ended */
export type TurnStatus = ParamsOf<CodexNotification, 'turn/completed'>['turn']['status'];

/**
 * Stands the Codex app server in for the current test: `started` is each turn asked of it, and `say`, `ask`,
 * `askQuestions` and `crash` are what it then says of the thread, and `write` is Codex writing a file. `hold` makes it
 * slow to open a thread and `holdTurn` to start a turn, until `launch()`; `refuseTurn` has it refuse the next one;
 * `compact` is what asking it to compact a thread does, `rollback` what asking it to take turns off one does, and
 * `respondToApproval` and `answerQuestions` what answering one of its requests does
 */
export function standInCodex({
  compact = async () => {},
  rollback = async () => {},
  respondToApproval,
  answerQuestions,
}: {
  compact?: () => Promise<void>;
  rollback?: () => Promise<void>;
  respondToApproval?: (requestId: number, decision: string) => void;
  answerQuestions?: (requestId: number, answers: CodexAnswers) => void;
} = {}) {
  const started: { text: string }[] = [];
  const interrupted: string[] = [];
  const approvals: { requestId: number; decision: string }[] = [];
  const answered: { requestId: number; answers: CodexAnswers }[] = [];
  const brainEvents: { eventType: string; payload: Record<string, any> }[] = [];
  let consumer: Required<ConsumerHandlers> | undefined;
  let gate: Promise<void> | undefined;
  let turnGate: Promise<void> | undefined;
  let open = () => {};
  let refusal: Error | undefined;
  mockService<Services, 'codex'>('codex', {
    ...turns,
    status: 'ready',
    registerConsumer: (_: string, handlers: Required<ConsumerHandlers>) => {
      consumer = handlers;
    },
    unregisterConsumer: () => {
      const released = consumer;
      consumer = undefined;
      released?.onUnregistered();
    },
    startThread: async ({ cwd }: { cwd?: string }) => {
      await gate;
      return { threadId: 'codex-1', cwd, model: 'a-model' };
    },
    resumeThread: async () => {
      await gate;
      return { threadId: 'codex-1', model: 'a-model' };
    },
    startTurn: async ({ input }: { input: { text: string }[] }) => {
      const refused = refusal;
      refusal = undefined;
      if (refused) throw refused;
      const turnId = `turn-${started.push({ text: input[0]!.text })}`;
      await turnGate;
      return { turnId };
    },
    compactThread: compact,
    rollbackThread: async ({ threadId }: { threadId: string }) => {
      await rollback();
      return { thread: { id: threadId } };
    },
    respondToApproval:
      respondToApproval
      ?? ((requestId: number, decision: string) => {
        approvals.push({ requestId, decision });
      }),
    answerQuestions:
      answerQuestions
      ?? ((requestId: number, answers: CodexAnswers) => {
        answered.push({ requestId, answers });
      }),
    interruptTurn: async (_: string, turnId: string) => {
      interrupted.push(turnId);
    },
  } as never);
  mockService<Services, 'action'>('action', {
    executeIfFound: async (label: string, params: Record<string, unknown>) =>
      label === 'Codex Chat' ? codexChat(params, servicesForAction(label) as unknown as Services) : undefined,
  } as never);
  mockService<Services, 'emitter'>('emitter', {
    broadcast: vi.fn(),
    tell: (_to: unknown, event: any) => {
      if (event.type === 'TRIGGER_BRAIN_EVENT') brainEvents.push({ eventType: event.eventType, payload: event.payload });
    },
  } as never);
  const say = <Method extends CodexNotification['method']>(method: Method, params: ParamsOf<CodexNotification, Method>) =>
    consumer!.onNotification({ method, params } as CodexNotification);
  return {
    started,
    interrupted,
    approvals,
    answered,
    brainEvents,
    completed: () => brainEvents.filter((event) => event.eventType === 'cdx.stream.completed').map((event) => event.payload),
    hold() {
      gate = new Promise<void>((resolve) => {
        open = resolve;
      });
    },
    holdTurn() {
      turnGate = new Promise<void>((resolve) => {
        open = resolve;
      });
    },
    refuseTurn(error: Error) {
      refusal = error;
    },
    launch() {
      open();
      gate = undefined;
      turnGate = undefined;
    },
    say,
    /** Codex writing a file that is there with its own tool */
    write(at: string, text: string) {
      const item = { type: 'fileChange' as const, id: `tool-${at}`, changes: [{ path: at, kind: { type: 'update' as const } }] };
      say('item/started', { item: { ...item, status: 'inProgress' } });
      fs.writeFileSync(at, text);
      say('item/completed', { item: { ...item, status: 'completed' } });
    },
    ask: <Method extends CodexApprovalRequest['method']>(method: Method, id: number, params: ParamsOf<CodexApprovalRequest, Method>) =>
      consumer!.onApproval({ method, id, params } as CodexApprovalRequest),
    askQuestions: (id: number, questions: CodexQuestion[]) =>
      consumer!.onQuestions({ method: 'item/tool/requestUserInput', id, params: { itemId: 'tool-1', questions } }),
    crash: (error: string) => {
      const crashed = consumer;
      consumer = undefined;
      crashed!.onCrash(error);
    },
    begin: (id: string) => consumer!.onNotification({ method: 'turn/started', params: { turn: { id } } }),
    complete: (id: string, status: TurnStatus = 'completed', error?: { message: string }) =>
      consumer!.onNotification({ method: 'turn/completed', params: { turn: { id, status, error } } }),
  };
}

/** A question of Codex's with the options it names, or answered in the user's own words */
export const codexQuestion = (id: string, options: string[] = [], given: Partial<CodexQuestion> = {}): CodexQuestion => ({
  id,
  header: `The ${id}`,
  question: `Which ${id}?`,
  isOther: true,
  isSecret: false,
  options: options.length > 0 ? options.map((label) => ({ label, description: `Take ${label}` })) : null,
  ...given,
});

/** A thread whose chat works in `/work` */
export function codexThread(state: Record<string, unknown> = {}): IdOf {
  const { id } = threadCommands.create({ topic: 'Codex', instructions: '', tags: [] });
  threadCommands.update(id, { context: { codex: { cwd: '/work', ...state } } });
  return id;
}

/** The user's message on a thread, sent to the chat as the flow sends it */
export function sendToCodex(threadId: IdOf, text: string, params: Record<string, unknown> = {}) {
  const { id: messageId } = chatCommands.addMessage({ threadId, sender: 'user', text });
  return codexChat({ threadId, text, messageId, ...params }, services);
}

export const codexState = (threadId: IdOf) => (threadQueries.byId(threadId) as any)?.context?.codex as Record<string, any>;
