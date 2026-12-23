// The keys and the tools the app works with: what a person does to them is asked of the host, whose list is what is shown
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { byRole, fakePrompts, fakeSettings, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import type { SecretMetadata, SecretsStatus } from '@apackdev/sdk/services';

const { send, changeSecrets } = vi.hoisted(() => ({
  send: vi.fn(),
  changeSecrets: vi.fn<(name: string, args: object) => Promise<void>>(async () => {}),
}));
let settings: ReturnType<typeof fakeSettings>;
vi.mock('@/runtime/settings', () => ({ settingsPort: new Proxy({}, { get: (_target, member) => Reflect.get(settings, member) }) }));
vi.mock('@/transport/secrets', () => ({ changeSecrets }));
vi.mock('@apackdev/host/fe', async (original) => ({ ...(await original<object>()), useHostState: () => ({ state, send }) }));

import Providers from '@/views/settings/pages/Providers.vue';

const key = (label: string, more: Partial<SecretMetadata> = {}): SecretMetadata => ({
  id: `id-${label}`,
  provider: 'openai',
  label,
  selected: false,
  createdAt: Date.UTC(2026, 0, 2),
  ...more,
});
const osKeystore: SecretsStatus = { protection: 'os-keystore', backend: 'macOS Keychain' };
const state = ref<{ data: { secrets: SecretMetadata[]; secretsStatus: SecretsStatus; cliTestResults: Record<string, object> } }>({
  data: { secrets: [], secretsStatus: osKeystore, cliTestResults: {} },
});

let answers: { confirm?: boolean; ask?: string };
let prompts: ReturnType<typeof fakePrompts>;
let stopHost: () => void;
beforeEach(() => {
  answers = {};
  prompts = fakePrompts({ confirm: () => answers.confirm ?? false, ask: () => answers.ask });
  settings = fakeSettings({ features: { 'default-setup/code': { cliPaths: { git: '/usr/bin/git' } } } });
  stopHost = startFeTestRuntime({ settings, prompts });
});
afterEach(() => {
  unmountAll();
  stopHost();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const show = async (secrets: SecretMetadata[] = [], secretsStatus = osKeystore) => {
  state.value = { data: { secrets, secretsStatus, cliTestResults: {} } };
  await mount(Providers, { title: 'Providers' });
};
const click = async (role: string, name: string) => {
  byRole(role, name).click();
  await settle();
};
const type = async (name: string, value: string) => {
  // The key itself is a password field, which has no role
  const field = [...document.querySelectorAll<HTMLInputElement>('input')].find(({ labels }) => labels?.[0]?.textContent?.trim() === name)!;
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
};
const provider = (id: string) => document.querySelector<HTMLElement>(`[data-testid="secrets-provider-${id}"]`)!;

describe('API keys', () => {
  it('stores the first key of a provider under the provider’s name', async () => {
    await show();
    await click('button', 'Add a key for OpenAI…');
    await type('Key', ' sk-1 ');
    await click('button', 'Add');
    expect(changeSecrets.mock.calls).toEqual([['add', { provider: 'openai', label: 'OpenAI', value: 'sk-1' }]]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('asks what another key is called, and keeps what was typed when it is refused', async () => {
    await show([key('OpenAI', { selected: true })]);
    await click('button', 'Add a key for OpenAI…');
    await type('Key', 'sk-2');
    const add = () => byRole('button', 'Add') as HTMLButtonElement;
    expect(add().disabled).toBe(true);
    await type('Name', 'openai');
    changeSecrets.mockRejectedValueOnce(new Error('OpenAI already has a key labelled "openai"'));
    add().click();
    await settle();
    expect(byRole('dialog', 'Add a key for OpenAI').textContent).toContain('OpenAI already has a key labelled');
    await type('Name', 'Work');
    add().click();
    await settle();
    expect(changeSecrets.mock.calls.at(-1)).toEqual(['add', { provider: 'openai', label: 'Work', value: 'sk-2' }]);
  });

  it('says which key is used, chooses another, and says when none is chosen', async () => {
    await show([key('Work', { selected: true }), key('Home')]);
    const rowOf = (name: string) => document.querySelector(`[data-testid="secret-${name}"]`)!.textContent;
    expect([rowOf('Work'), rowOf('Home')]).toEqual([expect.stringContaining('In use'), expect.not.stringContaining('In use')]);
    expect(provider('openai').textContent).not.toContain('No key is chosen');
    await click('button', 'Use Home');
    expect(changeSecrets.mock.calls).toEqual([['select', { id: 'id-Home' }]]);
    state.value = { data: { ...state.value.data, secrets: [key('Home')] } };
    await nextTick();
    expect(provider('openai').textContent).toContain('No key is chosen');
    expect(provider('anthropic').textContent).not.toContain('No key is chosen');
  });

  it.each<[string, typeof answers, unknown[]]>([
    ['Rename…', { ask: 'Office' }, [['rename', { id: 'id-Work', label: 'Office' }]]],
    ['Rename…', { ask: 'Work' }, []],
    ['Rename…', {}, []],
    ['Delete…', { confirm: true }, [['delete', { id: 'id-Work' }]]],
    ['Delete…', { confirm: false }, []],
  ])('%s with the answer %j', async (item, given, asked) => {
    answers = given;
    await show([key('Work', { selected: true })]);
    await click('button', 'What to do with Work');
    await click('menuitem', item);
    expect(changeSecrets.mock.calls).toEqual(asked);
  });

  it('replaces what a key holds, under its name', async () => {
    await show([key('Work', { selected: true })]);
    await click('button', 'What to do with Work');
    await click('menuitem', 'Replace the key…');
    await type('Key', 'sk-new');
    await click('button', 'Replace');
    expect(changeSecrets.mock.calls).toEqual([['replaceValue', { id: 'id-Work', value: 'sk-new' }]]);
  });

  it('says why a change was not made', async () => {
    await show([key('Work', { selected: true }), key('Home')]);
    changeSecrets.mockRejectedValueOnce(new Error('The backend is gone'));
    await click('button', 'Use Home');
    expect(prompts.notices).toMatchObject([{ kind: 'error', title: 'Couldn’t use “Home”', text: 'The backend is gone' }]);
  });

  it('keeps custom keys apart, which nothing is chosen of', async () => {
    await show([key('GitHub', { provider: 'custom', selected: true })]);
    expect(document.querySelector('[data-testid="secret-GitHub"]')!.textContent).not.toContain('In use');
    await click('button', 'Add custom key…');
    await type('Name', 'Linear');
    await type('Key', 'lin_1');
    await click('button', 'Add');
    expect(changeSecrets.mock.calls).toEqual([['add', { provider: 'custom', label: 'Linear', value: 'lin_1' }]]);
  });

  it('stores keys without the system’s protection only when the person says so', async () => {
    await show([], { protection: 'unavailable', backend: 'Secret Service' });
    expect(document.querySelector('[data-testid="secrets-protection"]')!.textContent).toContain('Secret Service isn’t available');
    await click('button', 'Store keys unprotected');
    expect(changeSecrets.mock.calls).toEqual([['allowUnprotected', {}]]);
  });
});

describe('command-line tools', () => {
  it('saves where a tool is once the typing rests, with the paths of the others', async () => {
    await show();
    vi.useFakeTimers();
    await type('Codex CLI', '/opt/codex');
    expect(settings.updates).toEqual([]);
    await vi.advanceTimersByTimeAsync(500);
    expect(settings.updates).toEqual([
      {
        target: { kind: 'feature', featureRef: 'default-setup/code' },
        path: ['cliPaths'],
        value: { 'git': '/usr/bin/git', 'codex': '/opt/codex' },
      },
    ]);
  });

  it('takes a path with a space in it as it is typed, though a test stores the path of another tool meanwhile', async () => {
    await show();
    vi.useFakeTimers();
    const field = byRole('textbox', 'Codex CLI') as HTMLInputElement;
    await type('Codex CLI', '/Applications/My ');
    settings.set({ features: { 'default-setup/code': { cliPaths: { git: '/opt/git' } } } });
    await nextTick();
    expect(field.value).toBe('/Applications/My ');
    await type('Codex CLI', '/Applications/My Codex ');
    await vi.advanceTimersByTimeAsync(500);
    expect(settings.updates.map(({ value }) => value)).toEqual([{ git: '/opt/git', codex: '/Applications/My Codex' }]);
    expect(field.value).toBe('/Applications/My Codex');
  });

  it('tests a tool, and says that it works or what is wrong', async () => {
    await show();
    await click('button', 'Test Git');
    expect(send).toHaveBeenCalledWith({ type: 'CLI.TEST', provider: 'git' });
    const answered = async (result: object) => {
      state.value = { data: { ...state.value.data, cliTestResults: { git: result } } };
      await nextTick();
    };
    await answered({ status: 'success' });
    expect(document.querySelector('[aria-label="Works"]')).not.toBeNull();
    await answered({ status: 'error', error: 'git was not found' });
    expect(document.querySelector('[aria-label="Works"]')).toBeNull();
    expect(document.querySelector('[role="alert"]')!.textContent).toBe('git was not found');
  });

  it('has nothing to say of tools without the pack that runs them', async () => {
    settings.set({ features: {} });
    await show();
    expect(document.body.textContent).not.toContain('Command-line tools');
  });
});
