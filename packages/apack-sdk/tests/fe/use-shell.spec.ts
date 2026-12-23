// useShell() reads host/application on the window's `@apackdev/state` system for as long as the scope calling it
// lives: its refs follow the shell, stop when the scope is disposed, and it refuses to start outside a scope.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { effectScope } from 'vue';
import { ask, confirm, notify } from '../../src/fe/prompts.ts';
import { useShell, type HostShellState } from '../../src/fe/shell.ts';
import { bindFeHost, unbindFeHost } from '../../src/runtime/fe-host.ts';
import { fakePrompts, type FakePrompts } from '../../src/testing/prompts.ts';

let observers: Array<(changed: readonly string[]) => void>;
let snapshot: { at: string; data: HostShellState };
let prompts: FakePrompts;

const withSizes = (canvasHeight: number, at = 'running.connected'): { at: string; data: HostShellState } => ({
  at,
  data: {
    surfaceIds: ['memo-pack/memos'],
    activeSurfaceId: 'memo-pack/memos',
    surfaceVisibility: {},
    commands: [],
    windowCommands: [],
    panelSizes: { canvasHeight, inspectionWidth: 400 },
  },
});

beforeEach(() => {
  observers = [];
  snapshot = withSizes(50);
  prompts = fakePrompts({ confirm: true, ask: 'Groceries' });
  const memoSurface = { id: 'memo-pack/memos', label: 'Memos' };
  const stateSystem = {
    read: ({ ref }: { ref: string }) => (ref === 'host/application' ? snapshot : undefined),
    subscribe: (observer: (changed: readonly string[]) => void) => {
      observers.push(observer);
      return () => {
        observers = observers.filter((o) => o !== observer);
      };
    },
    send: () => {},
  };
  bindFeHost({
    catalog: {} as never,
    stateSystem: stateSystem as never,
    settings: {} as never,
    prompts,
    client: { tell() {}, ask: () => () => {}, watchView: () => () => {} },
    packs: { surfaces: () => [memoSurface] } as never,
  });
});

afterEach(() => unbindFeHost());

it('follows the shell while its scope lives, and stops when the scope is disposed', () => {
  const scope = effectScope();
  const shell = scope.run(() => useShell())!;
  expect(shell.isOnboarding.value).toBe(false);

  snapshot = withSizes(80, 'onboarding.letter');
  for (const observer of observers) observer(['host/application']);
  expect(shell.panelSizes.value.canvasHeight).toBe(80);
  expect(shell.isOnboarding.value).toBe(true);

  scope.stop();
  expect(observers).toEqual([]);
});

it('refuses to start outside a scope, naming where it runs', () => {
  expect(() => useShell()).toThrow("useShell() runs in a component's setup or an effect scope");
  expect(observers).toEqual([]);
});

it('tells and asks through the window, from a component as from code outside one', async () => {
  const scope = effectScope();
  const shell = scope.run(() => useShell())!;
  const notice = { kind: 'success', title: 'Exported' } as const;
  shell.notify(notice);
  await expect(shell.confirm({ title: 'Delete the note?', action: 'Delete' })).resolves.toBe(true);
  await expect(shell.ask({ title: 'Rename the note', action: 'Rename' })).resolves.toBe('Groceries');
  scope.stop();

  notify(notice);
  await expect(confirm({ title: 'Delete the folder?', action: 'Delete' })).resolves.toBe(true);
  await expect(ask({ title: 'Rename the folder', action: 'Rename' })).resolves.toBe('Groceries');
  expect(prompts.notices).toEqual([notice, notice]);
  expect(prompts.confirmations.map(({ title }) => title)).toEqual(['Delete the note?', 'Delete the folder?']);
  expect(prompts.questions.map(({ title }) => title)).toEqual(['Rename the note', 'Rename the folder']);
});
