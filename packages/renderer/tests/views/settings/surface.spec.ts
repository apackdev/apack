// The Settings surface over this window's acts: starting the app over once it was reset, and telling what went wrong
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { system, type PortOutcome } from '@apackdev/state';
import { HOST } from '@apackdev/host/fe';
import { fakePrompts, startFeTestRuntime } from '@apackdev/sdk/testing/fe';

vi.mock('@/views/settings/canvas/index.vue', () => ({ default: { render: () => null } }));
const { settingsSurface } = await import('@/views/settings/surface');

const originalElectron = Object.getOwnPropertyDescriptor(window, 'electronAPI');
let sys: ReturnType<typeof system>;
let prompts: ReturnType<typeof fakePrompts>;
let stopHost: () => void;
/** How the backend's reset ends, which the case says */
let answer: ((outcome: PortOutcome) => void) | undefined;
beforeEach(() => {
  prompts = fakePrompts();
  stopHost = startFeTestRuntime({ prompts });
  sys = system({ side: 'window' });
  sys.attach({
    tell: () => {},
    ask(to, name, _args, _progress, done) {
      expect([to, name]).toEqual([HOST.settings, 'resetApp']);
      answer = done;
      return () => {};
    },
    follow: () => ({ stop: () => {} }),
  });
  sys.start(HOST.settings, settingsSurface.state as never);
});
afterEach(() => {
  sys.stop();
  stopHost();
  if (originalElectron) Object.defineProperty(window, 'electronAPI', originalElectron);
  else Reflect.deleteProperty(window, 'electronAPI');
});
/** The person asks for a reset, and it ends so */
async function reset(outcome: PortOutcome) {
  sys.send({ ref: HOST.settings } as never, { type: 'APP.RESET' } as never);
  answer!(outcome);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

it('says that the app could not be reset, and why', async () => {
  await reset({ ok: false, failure: { kind: 'failed', message: 'The disk is full' } });
  expect(prompts.notices).toMatchObject([{ kind: 'error', title: expect.stringContaining('The disk is full') }]);
});

it('starts the app over after a reset, and asks for that where the window cannot', async () => {
  const relaunch = vi.fn();
  Object.defineProperty(window, 'electronAPI', { configurable: true, value: { apiStatus: { relaunch } } });
  await reset({ ok: true, value: undefined });
  expect(relaunch).toHaveBeenCalledOnce();
  expect(prompts.notices).toEqual([]);

  Reflect.deleteProperty(window, 'electronAPI');
  await reset({ ok: true, value: undefined });
  expect(prompts.notices).toMatchObject([{ kind: 'warning', title: 'Restart apack to finish' }]);
});
