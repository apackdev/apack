// What the terminals hold is their system's own: two of them share nothing, and one that is started again starts afresh.
import { afterEach, describe, expect, it } from 'vitest';
import { system } from '@apackdev/state';
import { resetTestData, startApp } from '@apackdev/tools/testing/harness';
import { settingsOf } from '#generated/settings.ts';
import { terminalSystem } from '#features/terminal/be/system.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';
import { recordingBroker } from './terminal/be/_support/recording-broker.ts';
import { answered } from '../_support/asks.ts';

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

function createStandaloneSystem() {
  const sys = system({ side: 'backend' });
  sys.attach({
    tell: () => {},
    ask: (_to, _name, _args, _progress, done) => {
      done({ ok: false, failure: { kind: 'unavailable', message: 'unused' } });
      return () => {};
    },
    follow: (_f, _v, _a, _u, failed) => {
      failed({ kind: 'unavailable', message: 'unused' });
      return { stop: () => {} };
    },
  });
  return { sys };
}

afterEach(resetTestData);

describe('the terminals', () => {
  it('isolates state, signalCount, and rewinds across restart without killing live broker sessions', async () => {
    const broker = recordingBroker({ pidBase: 6100 });

    // App #1 creates a terminal, rings bell, and opens a rewind
    const app1 = await startApp({ systems: ['terminal'] });
    await app1.connect();
    const term1 = await answered<TerminalInfo>(app1.ask('terminal', 'CREATE', { title: 'first' }, { client: 'c-1' }));
    broker.happens(term1.session!, { kind: 'bell' });
    await app1.settle();
    const bells1 = app1
      .emitted('code')
      .filter((e) => e.type === 'terminal.BELL')
      .map((e) => (e as unknown as { data: { bellId: string } }).data.bellId);
    expect(bells1).toEqual([`${term1.id}#1`]);

    await answered(app1.ask('terminal', 'REWIND', { terminalId: term1.id, cols: 80, rows: 24 }, { client: 'c-1' }));
    expect(broker.rewound[0]!.closed).toBe(false);

    // Stopping App #1 closes view-only rewinds, but NEVER terminates live PTY broker sessions
    await app1.stop();
    expect(broker.rewound[0]!.closed).toBe(true);
    expect(broker.terminated).toEqual([]);

    // App #2 with restoreTerminals: false starts completely clean (zero leaked terminals, signalCount reset)
    settingsOf('code').set({ path: ['restoreTerminals'], value: false });
    const app2 = await startApp({ systems: ['terminal'] });
    await app2.connect();
    const listed2 = await answered<TerminalInfo[]>(app2.ask('terminal', 'LIST', {}, { client: 'c-2' }));
    expect(listed2).toEqual([]);

    const term2 = await answered<TerminalInfo>(app2.ask('terminal', 'CREATE', { title: 'second' }, { client: 'c-2' }));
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
