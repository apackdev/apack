// PR 10 isolation & restart invariants of what two systems hold:
// 1. Terminal (`terminalSystem` — terminals, signalCount, openings, rewinds, sessions)
// 2. Threads (`threadsSystem` — explicit synchronous handle teardown without `thread-teardown.ts`)
import { afterEach, describe, expect, it, vi } from 'vitest';
import { system } from '@apackdev/state';
import { manualClock, resetTestData, startApp } from '@apackdev/testing/harness';
import { threadCommands, chatCommands } from '#features/threads/be/repository/index.ts';
import { settingsOf } from '#generated/settings.ts';
import { terminalSystem } from '#features/terminal/be/system.ts';
import { threadsSystem } from '#features/threads/be/system.ts';
import {
  claimTurn as claimClaudeTurn,
  endAllTurns as endAllClaudeTurns,
  storeHandle as storeClaudeHandle,
} from '#features/code/be/services/claude-code/handle-store.ts';
import {
  claimTurn as claimCodexTurn,
  forgetAllTurns as forgetAllCodexTurns,
  storeHandle as storeCodexHandle,
} from '#features/code/be/services/codex/handle-store.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';
import { recordingBroker } from './terminal/be/_support/recording-broker.ts';
import { answered } from '../_support/answered.ts';

function assertPlainJson(value: unknown, path = 'root'): void {
  if (value === null || value === undefined || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return;
  }
  if (typeof value === 'function' || typeof value === 'symbol') {
    throw new Error(`Non-plain value (${typeof value}) at ${path}`);
  }
  if (value instanceof Map || value instanceof Set || value instanceof Date || value instanceof RegExp) {
    throw new Error(`Disallowed collection/class (${value.constructor.name}) at ${path}`);
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertPlainJson(item, `${path}[${index}]`));
    return;
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new Error(`Class instance (${proto?.constructor?.name ?? 'unknown'}) at ${path}`);
    }
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      assertPlainJson(nested, `${path}.${key}`);
    }
  }
}

function createStandaloneSystem(options: { clock?: ReturnType<typeof manualClock> } = {}) {
  const downEvents: Array<{ to: string; event: Record<string, unknown> }> = [];
  const sys = system({
    side: 'backend',
    ...(options.clock ? { clock: options.clock } : {}),
  });
  sys.attach({
    tell: (to, event) => {
      downEvents.push({ to, event: event as Record<string, unknown> });
    },
    ask: (_to, _name, _args, _progress, done) => {
      done({ ok: false, failure: { kind: 'unavailable', message: 'unused' } });
      return () => {};
    },
    follow: (_f, _v, _a, _u, failed) => {
      failed({ kind: 'unavailable', message: 'unused' });
      return { stop: () => {} };
    },
  });
  return { sys, downEvents };
}

afterEach(() => {
  vi.restoreAllMocks();
  endAllClaudeTurns();
  forgetAllCodexTurns();
  resetTestData();
});

describe('PR 10 singleton isolation: terminal', () => {
  it('isolates state, signalCount, and rewinds across restart without killing live broker sessions', async () => {
    const broker = recordingBroker({ pidBase: 6100 });

    // App #1 creates a terminal, rings bell, and opens a rewind
    const app1 = await startApp({ systems: ['terminal'] });
    await app1.connect();
    const term1 = answered<TerminalInfo>(await app1.ask('terminal', { type: 'CREATE', title: 'first' }, { client: 'c-1' }));
    broker.happens(term1.session!, { kind: 'bell' });
    await app1.settle();
    const bells1 = app1
      .emitted('code')
      .filter((e) => e.type === 'terminal.BELL')
      .map((e) => (e as unknown as { data: { bellId: string } }).data.bellId);
    expect(bells1).toEqual([`${term1.id}#1`]);

    answered(await app1.ask('terminal', { type: 'REWIND', terminalId: term1.id, cols: 80, rows: 24 }, { client: 'c-1' }));
    expect(broker.rewound[0]!.closed).toBe(false);

    // Stopping App #1 closes view-only rewinds, but NEVER terminates live PTY broker sessions
    await app1.stop();
    expect(broker.rewound[0]!.closed).toBe(true);
    expect(broker.terminated).toEqual([]);

    // App #2 with restoreTerminals: false starts completely clean (zero leaked terminals, signalCount reset)
    settingsOf('code').set({ path: ['restoreTerminals'], value: false });
    const app2 = await startApp({ systems: ['terminal'] });
    await app2.connect();
    const listed2 = answered<TerminalInfo[]>(await app2.ask('terminal', { type: 'LIST' }, { client: 'c-2' }));
    expect(listed2).toEqual([]);

    const term2 = answered<TerminalInfo>(await app2.ask('terminal', { type: 'CREATE', title: 'second' }, { client: 'c-2' }));
    broker.happens(term2.session!, { kind: 'bell' });
    await app2.settle();
    const bells2 = app2
      .emitted('code')
      .filter((e) => e.type === 'terminal.BELL')
      .map((e) => (e as unknown as { data: { bellId: string } }).data.bellId);
    expect(bells2).toEqual([`${term2.id}#1`]);
    await app2.stop();
  });

  it('isolates two concurrent terminalSystem instances and preserves plain-JSON snapshots', async () => {
    const broker = recordingBroker({ pidBase: 6200 });
    settingsOf('code').set({ path: ['restoreTerminals'], value: false });

    const a = createStandaloneSystem();
    const b = createStandaloneSystem();
    const handleA = a.sys.start('default-setup/terminal', terminalSystem);
    const handleB = b.sys.start('default-setup/terminal', terminalSystem);
    try {
      const createdA = await a.sys.ask(handleA, 'CREATE', { title: 'A' });
      const createdB = await b.sys.ask(handleB, 'CREATE', { title: 'B' });
      expect(createdA.ok && createdB.ok).toBe(true);
      if (!createdA.ok || !createdB.ok) throw new Error('expected ok');

      // Populate fits, statuses, bells, and a rewind on instance A
      await a.sys.ask(handleA, 'RESIZE', { terminalId: createdA.value.id, cols: 110, rows: 35 });
      await a.sys.ask(handleA, 'RENAME', { terminalId: createdA.value.id, customTitle: 'A-custom' });
      broker.happens(createdA.value.session!, { kind: 'bell' });
      broker.happens(createdA.value.session!, {
        kind: 'programStatus',
        statuses: [
          {
            id: 's1',
            kind: null,
            app: 'codex',
            state: 'working',
            title: 'work',
            message: 'go',
            progress: null,
            sinceMs: 1,
            changed: 1,
            confirmed: 'matched',
          },
        ],
      });

      const listA = await a.sys.ask(handleA, 'LIST', {});
      const listB = await b.sys.ask(handleB, 'LIST', {});
      expect(listA.ok && listA.value.map((t) => t.id)).toEqual([createdA.value.id]);
      expect(listB.ok && listB.value.map((t) => t.id)).toEqual([createdB.value.id]);

      // Snapshot of populated instance A is 100% plain JSON
      const snapA = a.sys.read(handleA)!;
      assertPlainJson(snapA.data, 'terminalA.data');
      expect(() => JSON.stringify(snapA.data)).not.toThrow();
      expect(snapA.data.signalCount).toBe(1);
      expect(b.sys.read(handleB)!.data.signalCount).toBe(0);

      // Stopping instance A leaves instance B's terminal untouched
      a.sys.stop();
      const listBAfter = await b.sys.ask(handleB, 'LIST', {});
      expect(listBAfter.ok && listBAfter.value.map((t) => t.id)).toEqual([createdB.value.id]);
    } finally {
      a.sys.stop();
      b.sys.stop();
    }
  });
});

describe('PR 10 singleton isolation: threads explicit handle teardown', () => {
  it('synchronously kills active Claude and aborts active Codex handles before DB mutations on REVERT/SUMMARIZE without duplicate invocations across restarts', async () => {
    const order: string[] = [];
    const origSoftDelete = chatCommands.softDeleteMessagesAfter.bind(chatCommands);

    vi.spyOn(chatCommands, 'softDeleteMessagesAfter').mockImplementation((args) => {
      order.push(`db:softDelete:${args.threadId}`);
      return origSoftDelete(args);
    });

    // Cycle threadsSystem start/stop twice to prove no duplicate teardown callbacks accumulate
    const warm1 = createStandaloneSystem();
    warm1.sys.start('default-setup/threads', threadsSystem);
    warm1.sys.stop();

    const warm2 = createStandaloneSystem();
    warm2.sys.start('default-setup/threads', threadsSystem);
    warm2.sys.stop();

    const live = createStandaloneSystem();
    const handle = live.sys.start('default-setup/threads', threadsSystem);
    try {
      // 1. REVERT_THREAD
      const { id: tRevert } = threadCommands.create({ topic: 'revert-me', instructions: '', tags: [], linkedThreads: [] });
      const { id: msgRevert } = chatCommands.addMessage({
        threadId: tRevert,
        sender: 'user',
        text: 'hello',
      });
      const killRevert = vi.fn(() => {
        order.push(`claude:kill:${tRevert}`);
      });
      const abortRevert = vi.fn(async () => {
        order.push(`codex:abort:${tRevert}`);
      });
      storeClaudeHandle(claimClaudeTurn(tRevert)!, { kill: killRevert } as never);
      storeCodexHandle(claimCodexTurn(tRevert)!, { codexThreadId: 'cx-2', turnId: 'turn-2', abort: abortRevert } as never);

      live.sys.send(handle, { type: 'REVERT_THREAD', threadId: tRevert, messageId: msgRevert });
      expect(killRevert).toHaveBeenCalledTimes(1);
      expect(abortRevert).toHaveBeenCalledTimes(1);
      expect(order).toEqual([`claude:kill:${tRevert}`, `codex:abort:${tRevert}`, `db:softDelete:${tRevert}`]);

      // 2. SUMMARIZE_THREAD
      order.length = 0;
      const { id: tSummarize } = threadCommands.create({ topic: 'summarize-me', instructions: '', tags: [], linkedThreads: [] });
      const { id: msgSummarize } = chatCommands.addMessage({
        threadId: tSummarize,
        sender: 'user',
        text: 'world',
      });
      const killSummarize = vi.fn(() => {
        order.push(`claude:kill:${tSummarize}`);
      });
      const abortSummarize = vi.fn(async () => {
        order.push(`codex:abort:${tSummarize}`);
      });
      storeClaudeHandle(claimClaudeTurn(tSummarize)!, { kill: killSummarize } as never);
      storeCodexHandle(claimCodexTurn(tSummarize)!, { codexThreadId: 'cx-3', turnId: 'turn-3', abort: abortSummarize } as never);

      live.sys.send(handle, { type: 'SUMMARIZE_THREAD', threadId: tSummarize, messageId: msgSummarize });
      expect(killSummarize).toHaveBeenCalledTimes(1);
      expect(abortSummarize).toHaveBeenCalledTimes(1);
      expect(order).toEqual([`claude:kill:${tSummarize}`, `codex:abort:${tSummarize}`, `db:softDelete:${tSummarize}`]);
    } finally {
      live.sys.stop();
    }
  });
});
