// The Settings surface over this window's acts: starting the app over once it was reset, and telling what went wrong
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { system } from '@apackdev/state';
import { HOST } from '@apackdev/host/fe';
import { fakePrompts, startFeTestRuntime } from '@apackdev/sdk/testing/fe';

const { resetApp } = vi.hoisted(() => ({ resetApp: vi.fn<() => Promise<void>>() }));
vi.mock('@/runtime/settings', () => ({ resetApp }));
vi.mock('@/views/settings/canvas/index.vue', () => ({ default: { render: () => null } }));
const { settingsSurface } = await import('@/views/settings/surface');

const originalElectron = Object.getOwnPropertyDescriptor(window, 'electronAPI');
let sys: ReturnType<typeof system>;
let prompts: ReturnType<typeof fakePrompts>;
let stopHost: () => void;
beforeEach(() => {
  prompts = fakePrompts();
  stopHost = startFeTestRuntime({ prompts });
  sys = system({ side: 'window' });
  sys.attach({ tell: () => {}, ask: () => () => {}, follow: () => ({ stop: () => {} }) });
  sys.start(HOST.settings, settingsSurface.state as never);
});
afterEach(() => {
  sys.stop();
  stopHost();
  if (originalElectron) Object.defineProperty(window, 'electronAPI', originalElectron);
  else Reflect.deleteProperty(window, 'electronAPI');
});
const send = (event: object) => sys.send({ ref: HOST.settings } as never, event as never);

it('says that the app could not be reset, and why', async () => {
  resetApp.mockRejectedValue(new Error('The disk is full'));
  send({ type: 'APP.RESET' });
  await vi.waitFor(() => expect(prompts.notices).toHaveLength(1));
  expect(prompts.notices[0]).toMatchObject({ kind: 'error', title: expect.stringContaining('The disk is full') });
});

it('starts the app over after a reset, and asks for that where the window cannot', () => {
  const relaunch = vi.fn();
  Object.defineProperty(window, 'electronAPI', { configurable: true, value: { apiStatus: { relaunch } } });
  send({ type: 'APP_RESET_COMPLETE' });
  expect(relaunch).toHaveBeenCalledOnce();
  expect(prompts.notices).toEqual([]);

  Reflect.deleteProperty(window, 'electronAPI');
  send({ type: 'APP_RESET_COMPLETE' });
  expect(prompts.notices).toMatchObject([{ kind: 'warning', title: 'Restart apack to finish' }]);
});
