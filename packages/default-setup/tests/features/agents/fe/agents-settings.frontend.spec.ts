// The agents on their page of the settings: what each is called and started by, whether it is there, and which of them is
// meant where nobody says
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { byRole, fakeSettings, mount, press, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import type { AgentId } from '../../../_support/agent-programs.ts';
import AgentsSettings from '#features/agents/fe/AgentsSettings.vue';
import { CLAUDE_CODE, CODEX } from '../../../_support/agent-infos.ts';

const { check, agents, modes } = vi.hoisted(() => ({
  check: vi.fn(),
  agents: { now: {} as { data?: unknown; error?: string; refresh?: () => void } },
  /** The mode that new threads start in with each, by itself */
  modes: { 'claude-code': 'edits', codex: 'ask' },
}));
vi.mock('#generated/fe.ts', async (load) => ({
  ...(await load<object>()),
  useFeature: () => ({
    view: {
      agents: () => agents.now,
      chosen: (where: object | (() => { agent: AgentId })) => {
        const { agent }: { agent: AgentId } = typeof where === 'function' ? where() : { agent: 'claude-code', ...where };
        return { data: { agent, mode: modes[agent], isModeHeld: false } };
      },
    },
    run: { check },
  }),
}));

let settings: ReturnType<typeof fakeSettings>;
/** Opens the page over what is set, and answers how that reads now */
async function open(stored: Record<string, unknown>) {
  settings = fakeSettings({ features: { 'default-setup/agents': { agents: {}, ...stored } } });
  startFeTestRuntime({ settings });
  await mount(AgentsSettings);
  return () => settings.get<Record<string, unknown>>({ kind: 'feature', featureRef: 'default-setup/agents' });
}

beforeEach(() => {
  agents.now = {
    data: [CLAUDE_CODE, CODEX],
  };
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  check.mockReset().mockResolvedValue({ ok: true, value: { program: '/bin/codex', account: 'user@example.com' } });
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
  vi.useRealTimers();
});

const agent = (name: string) => byRole('group', name);
const inside = <E extends HTMLElement>(name: string, selector: string) => agent(name).querySelector<E>(selector)!;
const field = (of: string, label: string) =>
  [...agent(of).querySelectorAll('input')].find((input) => input.labels?.[0]?.textContent?.trim() === label)!;
function write(into: HTMLInputElement, text: string) {
  into.value = text;
  into.dispatchEvent(new Event('input', { bubbles: true }));
}

it('says that the one used last is taken, once the one that was chosen is turned off', async () => {
  const stored = await open({ defaultAgent: 'codex', oneOffAgent: 'codex' });
  expect(byRole('combobox', 'Agent for new threads').textContent).toContain('Codex');

  inside('Codex', '[role="switch"]').click();
  await vi.runAllTimersAsync();

  expect(byRole('combobox', 'Agent for new threads').textContent).toContain('Last used (Claude Code)');
  expect(byRole('combobox', 'Agent for short answers').textContent).toContain('Same as new threads (Claude Code)');
  // It is the one again as soon as it can be chosen again
  expect(stored()).toMatchObject({ defaultAgent: 'codex', agents: { codex: { off: true } } });
});

it('says why the agents can’t be shown, and offers no choice among none', async () => {
  const refresh = vi.fn();
  agents.now = { error: 'The database is closed', refresh };
  await open({ defaultAgent: 'codex' });

  expect(document.querySelector('[role="alert"]')?.textContent).toContain('The database is closed');
  expect(document.querySelector('[role="combobox"]')).toBeNull();
  byRole('button', 'Try again').click();
  expect(refresh).toHaveBeenCalledOnce();
});

it('says which mode new threads start in with each agent, and keeps another one beside what else is set of it', async () => {
  const stored = await open({ agents: { codex: { name: 'My coder' } } });
  const shown = (name: string) => inside(name, '[role="combobox"]');
  expect([shown('Claude Code'), shown('Codex')].map((list) => list.textContent!.trim())).toEqual(['Edits', 'Ask']);
  shown('Codex').focus();
  for (const key of ['Enter', 'ArrowDown', 'ArrowDown', 'Enter']) {
    await press(key);
    await vi.runAllTimersAsync();
  }
  expect(stored()).toEqual({ agents: { codex: { name: 'My coder', mode: 'plan' } } });
});

it('leaves one that can be chosen, and says why', async () => {
  await open({ agents: { codex: { off: true } } });
  expect(inside('Claude Code', '[role="switch"]').matches(':disabled')).toBe(true);
  expect(agent('Claude Code').textContent).toContain('At least one agent must be enabled');
  expect(inside('Codex', '[role="switch"]').matches(':disabled')).toBe(false);
});

it('keeps what an agent is called once the user pauses or the page closes, and nothing of a field that was emptied', async () => {
  const stored = await open({ agents: { codex: { program: '/opt/codex' } } });
  write(field('Codex', 'Name'), 'My coder');
  expect(settings.updates).toEqual([]);
  await vi.advanceTimersByTimeAsync(500);
  expect(stored()).toMatchObject({ agents: { codex: { name: 'My coder', program: '/opt/codex' } } });

  write(field('Codex', 'Program'), ' ');
  await vi.advanceTimersByTimeAsync(500);
  expect(stored()).toEqual({ agents: { codex: { name: 'My coder' } } });

  write(field('Codex', 'Name'), 'Its last name');
  unmountAll();
  await vi.runAllTimersAsync();
  expect(stored()).toEqual({ agents: { codex: { name: 'Its last name' } } });
});

it('keeps what was typed last when the page goes away at once', async () => {
  const stored = await open({});
  write(field('Codex', 'Name'), 'My coder');
  unmountAll();
  await vi.runAllTimersAsync();
  expect(stored()).toMatchObject({ agents: { codex: { name: 'My coder' } } });
});

it('looks for an agent where the user just wrote that it is', async () => {
  const stored = await open({});
  let lookedAt: unknown;
  check.mockImplementation(async () => {
    lookedAt = stored();
    return { ok: false, failure: { kind: 'not-there', message: `Codex wasn't found at "/opt/codex"` } };
  });
  write(field('Codex', 'Program'), '/opt/codex');
  byRole('button', 'Check Codex').click();
  await vi.runAllTimersAsync();

  expect(check).toHaveBeenCalledExactlyOnceWith({ agent: 'codex' });
  expect(lookedAt).toMatchObject({ agents: { codex: { program: '/opt/codex' } } });
  expect(inside('Codex', '[role="status"]').textContent).toContain(`Codex wasn't found at "/opt/codex"`);
  expect(agent('Codex').textContent).toContain('install-codex');

  // It was not looked for where the user writes that it is now
  write(field('Codex', 'Program'), '/usr/bin/codex');
  await vi.runAllTimersAsync();
  expect(inside('Codex', '[role="status"]').textContent).toBe('');
  expect(stored()).toMatchObject({ agents: { codex: { program: '/usr/bin/codex' } } });
});

it.each([
  ['who is signed in', { account: 'user@example.com' }, 'Signed in: user@example.com', undefined],
  ['that nobody is, and how one is', {}, 'Not signed in', 'codex login'],
  ['why it can not say who', { problem: 'It gave no answer' }, "Couldn't tell who is signed in: It gave no answer", undefined],
])('says %s', async (_what, found, said, typed) => {
  check.mockResolvedValue({ ok: true, value: { program: '/bin/codex', ...found } });
  await open({});
  byRole('button', 'Check Codex').click();
  await vi.runAllTimersAsync();
  expect(inside('Codex', '[role="status"]').textContent).toContain(said);
  expect(agent('Codex').querySelector('code')?.textContent).toBe(typed);
  expect(agent('Codex').textContent).toContain('/bin/codex');
});
