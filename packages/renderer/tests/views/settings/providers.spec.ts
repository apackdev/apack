// The keys the app works with: what a person does to them is asked of the host, whose list is what is shown
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { byRole, fakePrompts, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import type { ViewUpdate } from '@apackdev/sdk/framework';
import type { SecretMetadata, SecretsSnapshot, SecretsStatus } from '@apackdev/sdk/services';

const { changeSecrets } = vi.hoisted(() => ({
  changeSecrets: vi.fn<(name: string, args: object) => Promise<void>>(async () => {}),
}));
vi.mock('@/transport/secrets', () => ({ changeSecrets }));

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
/** Shows the window the stored keys, or why they can't be read, as the host does */
let tell: (update: ViewUpdate) => void;
const tellOf = (value: SecretsSnapshot) => tell({ ok: true, value, commit: 0 });

let answers: { confirm?: boolean; ask?: string };
let prompts: ReturnType<typeof fakePrompts>;
let stopHost: () => void;
beforeEach(() => {
  answers = {};
  prompts = fakePrompts({ confirm: () => answers.confirm ?? false, ask: () => answers.ask });
  stopHost = startFeTestRuntime({
    prompts,
    client: {
      watchView: ({ ref, view }, observer) => {
        expect([ref, view]).toEqual(['host/secrets', 'stored']);
        tell = observer;
        return () => {};
      },
    },
  });
});
afterEach(() => {
  unmountAll();
  stopHost();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const show = async (secrets: SecretMetadata[] = [], status = osKeystore) => {
  await mount(Providers, { title: 'Providers' });
  tellOf({ secrets, status });
  await nextTick();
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
  it('says why they can’t be read, and not that there are none', async () => {
    const root = await mount(Providers, { title: 'Providers' });
    tell({ ok: false, error: 'secrets.json can’t be read', commit: 0 });
    await nextTick();
    expect(root.querySelector('[role="alert"]')?.textContent).toMatch(/Couldn’t load the keys.*secrets\.json can’t be read/);
    expect(root.textContent).not.toContain('No custom keys');
    // It is read afresh, and what is there then is shown
    await click('button', 'Try again');
    tellOf({ secrets: [key('Work', { selected: true })], status: osKeystore });
    await nextTick();
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(root.querySelector('[data-testid="secret-Work"]')).not.toBeNull();
  });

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
    changeSecrets.mockRejectedValueOnce(new Error('There’s already a key named "openai" for OpenAI'));
    add().click();
    await settle();
    expect(byRole('dialog', 'Add a key for OpenAI').textContent).toContain('already a key named "openai"');
    await type('Name', 'Work');
    add().click();
    await settle();
    expect(changeSecrets.mock.calls.at(-1)).toEqual(['add', { provider: 'openai', label: 'Work', value: 'sk-2' }]);
  });

  it('says which key is used, chooses another, and says when none is chosen', async () => {
    await show([key('Work', { selected: true }), key('Home')]);
    const rowOf = (name: string) => document.querySelector(`[data-testid="secret-${name}"]`)!.textContent;
    expect([rowOf('Work'), rowOf('Home')]).toEqual([expect.stringContaining('In use'), expect.not.stringContaining('In use')]);
    expect(provider('openai').textContent).not.toContain('No key in use');
    await click('button', 'Use Home');
    expect(changeSecrets.mock.calls).toEqual([['select', { id: 'id-Home' }]]);
    tellOf({ secrets: [key('Home')], status: osKeystore });
    await nextTick();
    expect(provider('openai').textContent).toContain('No key in use');
    expect(provider('anthropic').textContent).not.toContain('No key in use');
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
    await click('button', 'Actions for Work');
    await click('menuitem', item);
    expect(changeSecrets.mock.calls).toEqual(asked);
  });

  it('replaces what a key holds, under its name', async () => {
    await show([key('Work', { selected: true })]);
    await click('button', 'Actions for Work');
    await click('menuitem', 'Replace key…');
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
