// What Settings asks before it takes something away, and what it does with the answer
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { byRole, fakePrompts, fakeSettings, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';

let settings: ReturnType<typeof fakeSettings>;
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
});
const click = async (name: string) => {
  byRole('button', name).click();
  await settle();
};

it.each([true, false])('forgets what the windows remember of their layout when the person answers %s', async (agreed) => {
  agrees = agreed;
  localStorage.setItem('kept', 'yes');
  await mount(Application, { title: 'Application' });
  await click('Clear cache…');
  expect(prompts.confirmations).toMatchObject([{ action: 'Clear', danger: true }]);
  expect(localStorage.getItem('kept')).toBe(agreed ? null : 'yes');
  expect(prompts.notices).toMatchObject(agreed ? [{ kind: 'success', title: 'App cache cleared' }] : []);
  localStorage.clear();
});
