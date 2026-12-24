// Whether a terminal's ground is light or dark, which the app tells each program as it starts: from the setting Appearance
// and, where that follows the computer, from the computer's own theme. The broker here is the case's own, so that what it is
// asked to start can be read.
import { createPackRegistry } from '../../src/packs/registry.ts';
import { HOST_ENTITY_TYPES } from '../../src/app-state/index.ts';
import { createHostRuntime } from '../../src/services/index.ts';
import { brokerKey, socketPath, type Theme } from '../../src/services/terminal.ts';
import { _createTestEngine, _openTestRunHistory, testRootEvents } from '@apackdev/sdk/testing';
import type { AppSettings } from '@apackdev/sdk';
import type { TerminalSessionOptions } from '@apackdev/sdk/services';
import type { EarsDatabase } from '@elmdb/ears';
import { expect, it } from 'vitest';
import { proven, scriptedBroker } from '../_support/scripted-broker.ts';
import { afterwards, holder, ownDataFolder } from '../_support/terminal-service.ts';

ownDataFolder();

/** The host's services on a computer whose theme is `machineTheme`, which nobody tells where there is none */
async function host(machineTheme?: () => Theme) {
  const started: Array<Readonly<Record<string, string>>> = [];
  const broker = await scriptedBroker(
    socketPath(),
    proven(brokerKey(), (msg) => {
      if (msg.kind === 'listSessions') return { kind: 'sessionsList', sessions: [] };
      if (msg.kind !== 'spawn') return { kind: 'error', code: 'noSuchSession', message: 'It is over already' };
      started.push(Object.fromEntries(msg.spec.env));
      return { kind: 'spawned', session: 1, pid: 42 };
    }),
  );
  afterwards(() => broker.close());
  const { ears, services, leaveTerminals } = createHostRuntime({
    database: { isOpen: true } as EarsDatabase,
    runHistory: _openTestRunHistory(),
    engine: _createTestEngine({ entityTypes: [...HOST_ENTITY_TYPES] }),
    transport: { rootEvents: testRootEvents },
    appVersion: '1.2.3',
    packs: createPackRegistry(),
    stopPack: async () => {},
    ...(machineTheme && { machineTheme }),
  });
  afterwards(leaveTerminals);
  return {
    isDrawnIn: (appearance: AppSettings['appearance']) =>
      ears.transact(() => services.settings.set({ kind: 'app' }, ['appearance'], appearance)),
    /** What a program is told in its environment that is started now */
    async starts(options?: Partial<TerminalSessionOptions>) {
      await services.terminal.open({ cols: 80, rows: 24, ...options }, holder().listeners);
      return started.at(-1);
    },
  };
}

const LIGHT = { COLORFGBG: '0;15' };
const DARK = { COLORFGBG: '15;0' };

it.each([
  ['dark', 'dark', DARK],
  ['dark', 'light', DARK],
  ['light', 'dark', LIGHT],
  ['light', 'light', LIGHT],
  ['system', 'dark', DARK],
  ['system', 'light', LIGHT],
] as const)('an app set to %s on a computer set to %s tells a program so', async (appearance, machine, told) => {
  const { isDrawnIn, starts } = await host(() => machine);
  isDrawnIn(appearance);
  expect(await starts()).toEqual(told);
});

it('a change counts for the next program that starts, whichever of the two changed', async () => {
  let machine: Theme = 'dark';
  const { isDrawnIn, starts } = await host(() => machine);
  isDrawnIn('system');
  expect(await starts()).toEqual(DARK);
  machine = 'light';
  expect(await starts()).toEqual(LIGHT);
  isDrawnIn('dark');
  expect(await starts()).toEqual(DARK);
});

it('a computer whose theme nobody tells is taken for dark', async () => {
  const { isDrawnIn, starts } = await host();
  isDrawnIn('system');
  expect(await starts()).toEqual(DARK);
});

it('whoever opens a session may say it otherwise, and what else it is told stays', async () => {
  const { starts } = await host();
  expect(await starts({ env: { GREETING: 'hello' } })).toEqual({ ...DARK, GREETING: 'hello' });
  expect(await starts({ env: LIGHT })).toEqual(LIGHT);
});
