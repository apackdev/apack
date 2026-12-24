// What the specs about a terminal's program status share: a record as the host sends one, a terminal a window
// opened, and what was sent to windows and to systems.
import { afterEach } from 'vitest';
import type { StepLog } from '@apackdev/state';
import { resetTestData, startApp, type TestApp } from '@apackdev/tools/testing/harness';
import type { ProgramStatusRecord } from '@apackdev/sdk/services';
import { testRootEvents } from '@apackdev/sdk/testing';
import type { TerminalStatus } from '#features/terminal/be/types.ts';
import { recordingBroker } from './recording-broker.ts';
import { answered } from '../../../../_support/asks.ts';

export const WINDOW = 'c-main';

const stepListeners = new Set<(step: StepLog) => void>();

/** The app the current case started, stopped and its data reset after it */
export const running: { app: TestApp | undefined } = { app: undefined };
export function stopsAfterEach(): void {
  afterEach(async () => {
    stepListeners.clear();
    await running.app?.stop();
    running.app = undefined;
    resetTestData();
  });
}

/** A record as the host sends one, working as `codex` and confirmed, but for what a case says of it */
export const record = (over: Partial<ProgramStatusRecord> = {}): ProgramStatusRecord => ({
  id: '',
  state: 'working',
  kind: null,
  progress: null,
  app: 'codex',
  title: null,
  message: null,
  changed: 1,
  sinceMs: 1_700_000_000_000,
  confirmed: 'matched',
  ...over,
});

/** The terminal system with one terminal a window opened, and the session its shell runs in */
export async function aTerminal(systems: string[] = ['terminal']) {
  const broker = recordingBroker();
  const app = (running.app = await startApp({
    systems,
    onStep: (step) => {
      for (const listener of stepListeners) listener(step);
    },
  }));
  await app.connect();
  const opened = await answered<{ id: string }>(app.ask('terminal', 'CREATE', { title: 'one' }, { client: WINDOW }));
  await app.settle();
  return { app, broker, terminalId: opened.id, session: broker.opened[0]!.id };
}

/** What windows were last told of a terminal's statuses */
export const lastTold = (): { terminalId: string; statuses: TerminalStatus[] } | undefined =>
  running
    .app!.emitted('code')
    .filter((event) => event.type === 'terminal.STATUS')
    .at(-1)?.data as { terminalId: string; statuses: TerminalStatus[] } | undefined;

/** Every message sent to a system while `during` ran */
export async function sentToSystems(during: () => Promise<void>): Promise<Array<{ type: string } & Record<string, unknown>>> {
  const sent: Array<{ type: string } & Record<string, unknown>> = [];
  const onStep = (step: StepLog) => {
    for (const h of step.handled) {
      if (h.kind === 'event' && h.ref === 'default-setup/code' && h.name === 'CHECK_FOR_EXTERNAL_CHANGES') {
        sent.push({ type: h.name });
      }
    }
  };
  stepListeners.add(onStep);
  const stopHearing = testRootEvents.onSystemSend(({ event }) => event.type === 'FLOW_EVENT' && sent.push(event));
  try {
    await during();
    await running.app!.settle();
  } finally {
    stepListeners.delete(onStep);
    stopHearing();
  }
  return sent;
}
