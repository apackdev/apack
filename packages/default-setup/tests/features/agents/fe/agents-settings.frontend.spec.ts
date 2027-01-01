// The agents on their page of the settings: what each is called and started by, whether it is there, and which of them is
// meant where nobody says
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { byRole, fakeSettings, mount, press, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import type { AgentId } from '../../../_support/agent-programs.ts';
import type { FoundModels } from '#features/agents/be/provider.ts';
import type { Chosen } from '#features/agents/be/views.ts';
import AgentsSettings from '#features/agents/fe/AgentsSettings.vue';
import { CLAUDE_CODE, CLAUDE_MODELS, CODEX, NOTHING_CHOSEN } from '../../../_support/agent-infos.ts';

const { check, findModels, agents, models } = vi.hoisted(() => ({
  check: vi.fn(),
  findModels: vi.fn(),
  agents: { now: {} as { data?: unknown; error?: string; refresh?: () => void } },
  models: {} as Record<string, FoundModels>,
}));
/** The mode that new threads start in with each, where none is set */
const BY_ITSELF = { 'claude-code': 'edits', 'codex': 'ask' };
const CODEX_MODELS: FoundModels = { own: 'large', models: [{ id: 'large', label: 'Large', efforts: ['low', 'high'], effort: 'low' }] };
vi.mock('#generated/fe.ts', async (load) => {
  const generated = await load<typeof import('#generated/fe.ts')>();
  const useFeature = () => {
    const settings = generated.useSettings('agents');
    /** What new threads start with. How much a model thinks by itself, its agent says, and whether it can answer fast */
    const chosenOf = (agent: AgentId): Chosen => {
      const { mode = BY_ITSELF[agent], model = models[agent]!.own, effort, fast } = settings.value.value?.agents[agent] ?? {};
      const its = models[agent]!.models.find(({ id }) => id === model);
      const isFast = fast === true && (!its || its.fast !== undefined);
      return { ...NOTHING_CHOSEN, agent, mode, model, effort: effort ?? its?.effort, isEffortChosen: effort !== undefined, fast: isFast };
    };
    return {
      view: {
        agents: () => agents.now,
        models: (where: () => { agent: AgentId }) => ({ data: models[where().agent] }),
        chosen: (where: object | (() => { agent: AgentId })) => ({
          get data() {
            return chosenOf(typeof where === 'function' ? where().agent : 'claude-code');
          },
        }),
      },
      run: { check, findModels },
    };
  };
  return { ...generated, useFeature };
});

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
  Object.assign(models, { 'claude-code': CLAUDE_MODELS, 'codex': CODEX_MODELS });
  findModels.mockReset().mockResolvedValue({ ok: true });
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

/** The lists of an agent, each by what is chosen in it: its model, how much that thinks, and its mode */
const lists = (name: string) => [...agent(name).querySelectorAll<HTMLElement>('[role="combobox"]')];
const chosenOf = (name: string) => lists(name).map((list) => list.textContent!.trim());
/** Chooses from one of them with the keys, the arrows from the one that is chosen on */
async function pick(list: HTMLElement, ...arrows: Array<'ArrowDown' | 'ArrowUp'>) {
  list.focus();
  for (const key of ['Enter', ...arrows, 'Enter']) {
    await press(key);
    await vi.runAllTimersAsync();
  }
}
const isOn = (toggle: HTMLElement) => toggle.ariaChecked === 'true';
const fastMode = (name: string) => [...agent(name).querySelectorAll<HTMLButtonElement>('[role="switch"]')][1];

it('says what new threads start with, with each agent, and keeps another choice beside what else is set of it', async () => {
  const stored = await open({ agents: { codex: { name: 'My coder' } } });
  expect(chosenOf('Claude Code')).toEqual(['As set in Claude Code (Fake 5)', 'Default (Medium)', 'Edits']);
  expect(chosenOf('Codex')).toEqual(['As set in Codex (Large)', 'Default (Low)', 'Ask']);
  await pick(lists('Codex')[2]!, 'ArrowDown', 'ArrowDown');
  expect(stored()).toEqual({ agents: { codex: { name: 'My coder', mode: 'plan' } } });
  await pick(lists('Codex')[1]!, 'ArrowDown', 'ArrowDown');
  await pick(lists('Codex')[0]!, 'ArrowDown');
  expect(stored()).toEqual({ agents: { codex: { name: 'My coder', mode: 'plan', model: 'large', effort: 'high' } } });
  expect(chosenOf('Codex')).toEqual(['Large', 'High', 'Plan']);
});

it('keeps of what is set of a model what the next one has as well, and leaves each to the agent again', async () => {
  const set = { mode: 'ask', model: 'fake', effort: 'max', fast: true };
  const stored = await open({ agents: { 'claude-code': set } });
  expect([chosenOf('Claude Code'), isOn(fastMode('Claude Code')!)]).toEqual([['Fake 5', 'Max', 'Ask'], true]);
  await pick(lists('Claude Code')[0]!, 'ArrowDown');
  expect(stored()).toEqual({ agents: { 'claude-code': { mode: 'ask', model: 'mini' } } });
  // How much that thinks by itself nobody said, and fast mode it has none
  expect([chosenOf('Claude Code'), fastMode('Claude Code')]).toEqual([['Mini 5', 'Default', 'Ask'], undefined]);

  await pick(lists('Claude Code')[1]!, 'ArrowDown');
  expect(stored()).toEqual({ agents: { 'claude-code': { mode: 'ask', model: 'mini', effort: 'low' } } });
  await pick(lists('Claude Code')[0]!, 'ArrowUp', 'ArrowUp', 'ArrowUp');
  expect(stored()).toEqual({ agents: { 'claude-code': { mode: 'ask', effort: 'low' } } });
  await pick(lists('Claude Code')[1]!, 'ArrowUp');
  fastMode('Claude Code')!.click();
  await vi.runAllTimersAsync();
  expect(stored()).toEqual({ agents: { 'claude-code': { mode: 'ask', fast: true } } });
});

it('says why there is no fast mode, shows a model that the agent does not list, and what there is where it could not be asked', async () => {
  models['claude-code'] = { ...CLAUDE_MODELS, withoutFast: 'It needs a paid plan.' };
  models.codex = { models: [] };
  findModels.mockResolvedValue({ ok: false, failure: { kind: 'not-there', message: 'It gave no answer' } });
  await open({ agents: { codex: { model: 'fake-large' } } });
  expect(fastMode('Claude Code')!.matches(':disabled')).toBe(true);
  expect(agent('Claude Code').textContent).toContain('It needs a paid plan.');
  expect(chosenOf('Codex')).toEqual(['fake-large', 'Ask']);
});

it('asks each for its models as the page opens, whichever is set', async () => {
  await open({ agents: { codex: { model: 'large' } } });
  const asked = () => findModels.mock.calls.map(([{ agent }]) => agent as string);
  expect(asked().toSorted()).toEqual(['claude-code', 'codex']);
});

it('asks for the models again once the agent is found', async () => {
  models.codex = { models: [] };
  findModels.mockResolvedValue({ ok: false, failure: { kind: 'not-there', message: "Codex wasn't found" } });
  check.mockResolvedValueOnce({ ok: false, failure: { kind: 'not-there', message: "Codex wasn't found" } });
  await open({});
  await vi.runAllTimersAsync();
  const its = () => agent('Codex').textContent;
  expect(its()).toContain("Couldn't ask Codex for its models: Codex wasn't found");
  findModels.mockClear();
  byRole('button', 'Check Codex').click();
  await vi.runAllTimersAsync();
  expect(findModels).not.toHaveBeenCalled();

  findModels.mockResolvedValue({ ok: true });
  write(field('Codex', 'Program'), '/opt/codex');
  byRole('button', 'Check Codex').click();
  await vi.runAllTimersAsync();
  expect(findModels).toHaveBeenCalledOnce();
  expect(its()).not.toContain("Couldn't ask");
});

it('asks the one that was found, and no longer the one that was there before', async () => {
  const calledOff: string[] = [];
  findModels.mockImplementation(({ agent: id }: { agent: string }, { signal }: { signal: AbortSignal }) => {
    const { promise, reject } = Promise.withResolvers<never>();
    signal.addEventListener('abort', () => {
      calledOff.push(id);
      reject(signal.reason);
    });
    return promise;
  });
  await open({});
  findModels.mockReset().mockResolvedValue({ ok: true });
  write(field('Codex', 'Program'), '/opt/codex');
  byRole('button', 'Check Codex').click();
  await vi.runAllTimersAsync();
  expect(calledOff).toEqual(['codex']);
  expect(findModels).toHaveBeenCalledOnce();
});

it.each<[string, FoundModels, string]>([
  ['the agent can’t use it any more', { ...CLAUDE_MODELS, withoutFast: 'It needs a paid plan.' }, 'It needs a paid plan.'],
  ['the model that it goes by has none', { ...CLAUDE_MODELS, own: 'mini' }, 'Mini 5 has no fast mode.'],
])('has fast mode be switched off where it is set and %s', async (_, found, why) => {
  models['claude-code'] = found;
  const stored = await open({ agents: { 'claude-code': { fast: true } } });
  const toggle = fastMode('Claude Code')!;
  expect([isOn(toggle), toggle.matches(':disabled')]).toEqual([true, false]);
  expect(agent('Claude Code').textContent).toContain(why);
  toggle.click();
  await vi.runAllTimersAsync();
  expect(stored()).toEqual({ agents: { 'claude-code': { fast: false } } });
  // There is nothing to switch on
  expect(fastMode('Claude Code')?.matches(':disabled') ?? true).toBe(true);
});

it('leaves fast mode out with a model that has none, also where it did not hold before', async () => {
  models['claude-code'] = { ...CLAUDE_MODELS, own: 'mini' };
  const stored = await open({ agents: { 'claude-code': { fast: true } } });
  await pick(lists('Claude Code')[0]!, 'ArrowDown', 'ArrowDown', 'ArrowDown');
  expect(stored()).toEqual({ agents: { 'claude-code': { model: 'mini' } } });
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
