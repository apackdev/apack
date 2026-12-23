// Codex's chat driven without its app server: each turn the chat starts is one the spec plays, notification by
// notification, over the app's own handle store, thread rows and messages
import { vi } from 'vitest';
import { mockService } from '@apackdev/testing/harness';
import { services, type EntityId, type Services } from '#generated/services.ts';
import { repository } from '#generated/repository.ts';
import * as turns from '#features/code/be/services/codex/handle-store.ts';
import { action as codexChat } from '../../../../src/content/actions/codex/chat.ts';

interface Consumer {
  onNotification(method: string, params: Record<string, unknown>): void;
  onApproval(method: string, requestId: number, params: Record<string, unknown>): void;
  onCrash(error: string): void;
  onUnregistered(): void;
}

/**
 * Stands the Codex app server in for the current test: `started` is each turn asked of it, and `say`, `ask` and `crash`
 * are what it then says of the thread. `hold` makes it slow to open a thread and
 * `holdTurn` to start a turn, until `launch()`; `refuseTurn` has it refuse the next one; `compact` is what asking it to compact a thread does, and `rollback`
 * what asking it to take turns off one does
 */
export function standInCodex({ compact = async () => {}, rollback = async () => {} }: { compact?: () => Promise<void>; rollback?: () => Promise<void> } = {}) {
  const started: { text: string }[] = [];
  const interrupted: string[] = [];
  const approvals: { requestId: number; decision: string }[] = [];
  const brainEvents: { eventType: string; payload: Record<string, any> }[] = [];
  let consumer: Consumer | undefined;
  let gate: Promise<void> | undefined;
  let turnGate: Promise<void> | undefined;
  let open = () => {};
  let refusal: Error | undefined;
  mockService<Services, 'codex'>('codex', {
    ...turns,
    status: 'ready',
    registerConsumer: (_: string, handlers: Consumer) => { consumer = handlers; },
    unregisterConsumer: () => { const released = consumer; consumer = undefined; released?.onUnregistered(); },
    startThread: async () => { await gate; return { threadId: 'codex-1', cwd: '/work', model: 'a-model' }; },
    resumeThread: async () => { await gate; return { threadId: 'codex-1', model: 'a-model' }; },
    startTurn: async ({ input }: { input: { text: string }[] }) => {
      const refused = refusal;
      refusal = undefined;
      if (refused) throw refused;
      const turnId = `turn-${started.push({ text: input[0]!.text })}`;
      await turnGate;
      return { turnId };
    },
    compactThread: compact,
    rollbackThread: async ({ threadId }: { threadId: string }) => { await rollback(); return { thread: { id: threadId } }; },
    respondToApproval: (requestId: number, decision: string) => { approvals.push({ requestId, decision }); },
    interruptTurn: async (_: string, turnId: string) => { interrupted.push(turnId); },
  } as never);
  mockService<Services, 'action'>('action', {
    executeIfFound: async (label: string, params: Record<string, unknown>) => label === 'Codex Chat' ? codexChat(params, services) : undefined,
  } as never);
  mockService<Services, 'emitter'>('emitter', {
    broadcast: vi.fn(),
    tell: (_to: unknown, event: any) => {
      if (event.type === 'TRIGGER_BRAIN_EVENT') brainEvents.push({ eventType: event.eventType, payload: event.payload });
    },
  } as never);
  return {
    started,
    interrupted,
    approvals,
    brainEvents,
    completed: () => brainEvents.filter(event => event.eventType === 'cdx.stream.completed').map(event => event.payload),
    hold() { gate = new Promise<void>((resolve) => { open = resolve; }); },
    holdTurn() { turnGate = new Promise<void>((resolve) => { open = resolve; }); },
    refuseTurn(error: Error) { refusal = error; },
    launch() { open(); gate = undefined; turnGate = undefined; },
    say: (method: string, params: Record<string, unknown>) => consumer!.onNotification(method, params),
    ask: (method: string, requestId: number, params: Record<string, unknown>) => consumer!.onApproval(method, requestId, params),
    crash: (error: string) => { const crashed = consumer; consumer = undefined; crashed!.onCrash(error); },
    begin: (id: string) => consumer!.onNotification('turn/started', { threadId: 'codex-1', turn: { id } }),
    complete: (id: string, status = 'completed') => consumer!.onNotification('turn/completed', { threadId: 'codex-1', turn: { id, status } }),
  };
}

/** A thread whose chat works in `/work` */
export function codexThread(state: Record<string, unknown> = {}): EntityId {
  const { id } = repository.threadCommands.create({ topic: 'Codex', instructions: '', tags: [] });
  repository.threadCommands.update(id, { context: { codex: { cwd: '/work', ...state } } });
  return id;
}

/** The user's message on a thread, sent to the chat as the flow sends it */
export function sendToCodex(threadId: EntityId, text: string, params: Record<string, unknown> = {}) {
  const { id: messageId } = repository.chatCommands.addMessage({ threadId, sender: 'user', text });
  return codexChat({ threadId, text, messageId, ...params }, services);
}

export const codexState = (threadId: EntityId) =>
  (repository.threadQueries.byId(threadId) as any)?.context?.codex as Record<string, any>;
