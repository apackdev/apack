// What Settings asks before it takes something away, and what it does with the answer
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { byRole, fakePrompts, fakeSettings, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
let settings: ReturnType<typeof fakeSettings>;
vi.mock('@apackdev/host/fe', async (original) => ({
  ...(await original<object>()),
  useHostState: () => ({ state: ref({ at: 'idle', data: { resetting: false } }), send }),
}));
vi.mock('@/runtime/settings', () => ({
  settingsPort: new Proxy({}, { get: (_target, member) => Reflect.get(settings, member) }),
  useWindowSettingsSnapshot: () => ref(undefined),
}));

import Application from '@/views/settings/pages/Application.vue';

let agrees: boolean;
let prompts: ReturnType<typeof fakePrompts>;
let stopHost: () => void;
beforeEach(() => {
  prompts = fakePrompts({ confirm: () => agrees });
  settings = fakeSettings();
  stopHost = startFeTestRuntime({ prompts, settings });
});
afterEach(() => {
  unmountAll();
  stopHost();
  vi.clearAllMocks();
});
const click = async (name: string) => {
  byRole('button', name).click();
  await settle();
};

describe.each([true, false])('when the person answers %s', (agreed) => {
  beforeEach(() => {
    agrees = agreed;
  });

  it('resets the app', async () => {
    await mount(Application, { title: 'Application' });
    await click('Reset app…');
    expect(prompts.confirmations).toMatchObject([{ action: 'Erase everything', danger: true }]);
    expect(send.mock.calls).toEqual(agreed ? [[{ type: 'APP.RESET' }]] : []);
  });

  it('forgets what the windows remember of their layout', async () => {
    localStorage.setItem('kept', 'yes');
    await mount(Application, { title: 'Application' });
    await click('Clear cache…');
    expect(prompts.confirmations).toMatchObject([{ action: 'Clear', danger: true }]);
    expect(localStorage.getItem('kept')).toBe(agreed ? null : 'yes');
    expect(prompts.notices).toMatchObject(agreed ? [{ kind: 'success', title: 'App cache cleared' }] : []);
    localStorage.clear();
  });
});
