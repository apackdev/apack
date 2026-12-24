// What is shown while the stored settings are none the app can start from: what is wrong, and what putting it right takes
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import type { SettingsRecovery as Recovery, SettingsWriteResult } from '@apackdev/sdk/types';
import { byRole, fakePrompts, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import SettingsRecovery from '@/views/settings/SettingsRecovery.vue';

const io = vi.hoisted(() => ({ recover: vi.fn<(request: unknown) => Promise<SettingsWriteResult>>(), relaunch: vi.fn() }));
vi.mock('@/runtime/settings', () => ({ windowSettings: { recover: io.recover } }));

let agrees: boolean;
let prompts: ReturnType<typeof fakePrompts>;
let stopHost: () => void;
beforeEach(() => {
  agrees = true;
  prompts = fakePrompts({ confirm: () => agrees });
  stopHost = startFeTestRuntime({ prompts });
  io.recover.mockImplementation(async (request) => {
    structuredClone(request); // The window's transport clones a request, which a Vue proxy doesn't survive
    return { status: 'saved' };
  });
  vi.stubGlobal('electronAPI', { apiStatus: { relaunch: io.relaunch } });
});
afterEach(() => {
  unmountAll();
  stopHost();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

async function render(recovery: Recovery) {
  const props = reactive({ recovery });
  await mount(SettingsRecovery, props);
  return props;
}
const click = async (role: string, name: string) => {
  byRole(role, name).click();
  await settle();
};
const words = () => document.body.textContent;

const invalid: Recovery = {
  version: { runId: 'run', revision: 0 },
  problems: [
    { target: { kind: 'app' }, path: ['projects'], message: 'must be array' },
    { target: { kind: 'feature', featureRef: 'memo/notes' }, path: ['limit'], message: 'must be integer' },
  ],
};

it('says what is wrong and where, resets those groups once the person agrees, and offers to start the app again', async () => {
  const props = await render(invalid);
  expect(words()).toContain('app · projects: must be array');
  agrees = false;
  await click('button', 'Reset selected settings…');
  expect(io.recover).not.toHaveBeenCalled();
  agrees = true;
  await click('button', 'Reset selected settings…');
  expect(prompts.confirmations.at(-1)).toMatchObject({ text: expect.stringContaining('app, features/memo/notes'), danger: true });
  expect(io.recover.mock.calls).toEqual([[{ version: invalid.version, reset: invalid.problems.map(({ target }) => target) }]]);
  props.recovery = { version: { ...invalid.version, revision: 1 }, problems: [] };
  await settle();
  expect(words()).toContain('Settings repaired');
  await click('button', 'Restart apack');
  expect(io.relaunch).toHaveBeenCalledTimes(1);
});

it('resets only the groups that are chosen', async () => {
  await render(invalid);
  await click('checkbox', 'app');
  await click('button', 'Reset selected settings…');
  expect(io.recover.mock.calls).toEqual([[{ version: invalid.version, reset: [invalid.problems[1].target] }]]);
});

it('offers only to reset everything when what is stored is no settings at all', async () => {
  await render({ ...invalid, problems: [{ path: [], message: 'Malformed document' }] });
  expect([...document.querySelectorAll('button')].map((button) => button.textContent?.trim())).toEqual(['Reset all settings…']);
  await click('button', 'Reset all settings…');
  expect(prompts.confirmations[0].text).toContain("packs that aren't available");
  expect(io.recover.mock.calls).toEqual([[{ version: invalid.version, reset: 'all' }]]);
});

it('resets what the person was asked about, and says so when the host refuses since it has changed', async () => {
  const props = await render(invalid);
  io.recover.mockResolvedValue({ status: 'refused', problems: ['Review current problems'] });
  const { confirm } = prompts;
  prompts.confirm = (confirmation) => {
    props.recovery = { ...invalid, version: { ...invalid.version, revision: 1 } };
    return confirm(confirmation);
  };
  await click('button', 'Reset selected settings…');
  expect(io.recover.mock.calls).toMatchObject([[{ version: invalid.version }]]);
  expect(words()).toContain('Review current problems');
  expect(words()).not.toContain('Settings repaired');
});
