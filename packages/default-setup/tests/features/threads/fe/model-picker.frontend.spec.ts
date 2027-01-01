// Which model answers, chosen in a menu under the message with how much it thinks and whether it is fast, and by a right click for
// the threads that are still to come. Where what is chosen is kept, and when an agent is asked for its models: `what-is-chosen`
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { fakeSettings, mount, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import type { Choice } from '#features/agents/be/agents.ts';
import type { FoundModels } from '#features/agents/be/provider.ts';
import type { Chosen } from '#features/agents/be/views.ts';
import ModelPicker from '#features/threads/fe/chat/ModelPicker.vue';
import { CLAUDE_CODE, CLAUDE_MODELS, NOTHING_CHOSEN } from '../../../_support/agent-infos.ts';
import { checked, descriptions, disabled, offered, openMenu, rightClick, take } from '../../../_support/pointer.ts';

const CHOSEN: Chosen = { ...NOTHING_CHOSEN, model: 'fake', effort: 'medium' };

/** What new threads start with */
const ofNewThreads = vi.hoisted(() => ({ now: {} as object }));
vi.mock('#generated/fe.ts', async (load) => ({
  ...(await load<object>()),
  useFeature: () => ({ view: { agents: () => ({ data: [CLAUDE_CODE] }), chosen: () => ({ data: { ...CHOSEN, ...ofNewThreads.now } }) } }),
}));

interface Given {
  chosen?: Partial<Chosen>;
  found?: FoundModels;
  note?: string;
  /** What is set for new threads, and what they start with where that is something else */
  set?: object;
  starts?: object;
}

async function open({ chosen = {}, found = CLAUDE_MODELS, note, set = {}, starts = set }: Given = {}) {
  ofNewThreads.now = starts;
  const settings = fakeSettings({ features: { 'default-setup/agents': { agents: { [CLAUDE_CODE.id]: { mode: 'plan', ...set } } } } });
  startFeTestRuntime({ settings });
  const choices: Choice[] = [];
  const look = vi.fn();
  const props = reactive({
    chosen: { ...CHOSEN, ...chosen } as Chosen | undefined,
    found,
    note,
    onLook: look,
    onChoose: (choice: Choice) => choices.push(choice),
  });
  await mount(ModelPicker, props as unknown as Record<string, unknown>);
  return { props, choices, look, settings };
}
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
});

const button = () => document.querySelector('button')!;
const shown = () => button().textContent!.trim();
const menu = () => document.querySelector('[role="menu"]')!.textContent!.trim();
const isFast = () => button().querySelector('[aria-label="Fast mode"]') !== null;
const NAMES = ['Default (recommended)', 'Fake 5', 'Mini 5'];

it('shows which one answers, how much it thinks and whether it is fast', async () => {
  const { props } = await open();
  expect([shown(), isFast()]).toEqual(['Fake 5 Medium', false]);
  // The one that stands for another is shown as what that is
  props.chosen = { ...CHOSEN, model: 'default', effort: 'xhigh', fast: true };
  await nextTick();
  expect([shown(), isFast()]).toEqual(['Fake 5 Extra high', true]);
  props.chosen = { ...CHOSEN, model: 'fake-large', effort: undefined };
  await nextTick();
  expect([shown(), isFast()]).toEqual(['fake-large', false]);
  props.chosen = { ...CHOSEN, model: undefined, effort: undefined };
  await nextTick();
  expect(shown()).toBe('Default model');
  props.chosen = undefined;
  await nextTick();
  expect(shown()).toBe('Default model');
});

it('offers the models with what each is good for, and chooses one without what that has not got', async () => {
  const { choices, look } = await open({ chosen: { effort: 'max', isEffortChosen: true, fast: true } });
  expect(look).not.toHaveBeenCalled();
  expect((await openMenu(button())).slice(0, 3)).toEqual(NAMES);
  // What there is may have changed, and is asked as it opens
  expect(look).toHaveBeenCalledOnce();
  expect(checked()).toEqual(['Fake 5', 'Fast mode']);
  expect(descriptions().slice(0, 3)).toEqual(CLAUDE_MODELS.models.map(({ description }) => description));
  await take('Mini 5');
  await openMenu(button());
  await take('Default (recommended)');
  expect(choices).toEqual([{ model: 'mini', effort: null, fast: null }, { model: 'default' }]);
});

it('offers one that the agent does not list where that is chosen, and nothing of what it can', async () => {
  await open({ chosen: { model: 'fake-large', effort: undefined } });
  expect(await openMenu(button())).toEqual([...NAMES, 'fake-large']);
  expect(checked()).toEqual(['fake-large']);
});

it('offers how much it is to think, and what that is where nobody chooses', async () => {
  const { choices, props } = await open();
  expect((await openMenu(button())).slice(3)).toEqual(['Effort: Medium', 'Fast mode']);
  await take('Effort: Medium');
  const within = offered().slice(-6);
  expect(within).toEqual(['Default', 'Low', 'Medium', 'High', 'Extra high', 'Max']);
  expect(checked()).toEqual(['Fake 5', 'Default']);
  expect(descriptions().at(-6)).toBe('Medium');
  await take('High');
  expect(choices).toEqual([{ effort: 'high' }]);

  props.chosen = { ...CHOSEN, model: 'mini', effort: 'high', isEffortChosen: true };
  await nextTick();
  await openMenu(button());
  await take('Effort: High');
  expect(offered().slice(-4)).toEqual(['Default', 'Low', 'Medium', 'High']);
  expect(checked()).toEqual(['Mini 5', 'High']);
  // How much that is the agent didn't say of this one
  expect(descriptions().at(-4)).toBe('');
  await take('Default');
  expect(choices.at(-1)).toEqual({ effort: null });
});

it('turns fast mode on and off where the model has it, and says why it can not', async () => {
  const { choices, props } = await open();
  await openMenu(button());
  expect(descriptions().at(-1)).toBe('Answers faster, and costs more');
  await take('Fast mode');
  props.chosen = { ...CHOSEN, fast: true };
  await nextTick();
  await openMenu(button());
  expect(checked()).toEqual(['Fake 5', 'Fast mode']);
  await take('Fast mode');
  expect(choices).toEqual([{ fast: true }, { fast: false }]);

  props.found = { ...CLAUDE_MODELS, withoutFast: 'It needs a paid plan.' };
  props.chosen = CHOSEN;
  await nextTick();
  await openMenu(button());
  expect([disabled(), descriptions().at(-1)]).toEqual([['Fast mode'], 'It needs a paid plan.']);
  props.chosen = { ...CHOSEN, model: 'mini' };
  await nextTick();
  expect(offered()).not.toContain('Fast mode');
});

it('turns fast mode off also where the agent can’t use it any more', async () => {
  const { choices } = await open({ chosen: { fast: true }, found: { ...CLAUDE_MODELS, withoutFast: 'It needs a paid plan.' } });
  await openMenu(button());
  expect([checked(), disabled(), descriptions().at(-1)]).toEqual([['Fake 5', 'Fast mode'], [], 'It needs a paid plan.']);
  await take('Fast mode');
  expect(choices).toEqual([{ fast: false }]);
});

it('says from when on it holds while the agent is in a turn, and what is to be said of the models', async () => {
  const { props } = await open({ chosen: { isInTurn: true } });
  await openMenu(button());
  expect(menu()).toMatch(/^From the next turn on/);
  props.chosen = CHOSEN;
  props.found = { models: [] };
  props.note = 'Asking Claude Code for its models…';
  await nextTick();
  expect(menu()).toBe('Asking Claude Code for its models…fake');
});

it('says by a right click on which one new threads start with this agent, and leaves this one as it is', async () => {
  const { choices, settings, look } = await open({ chosen: { model: 'mini' }, set: {} });
  const written = () => settings.updates.map(({ path, value }) => [path, value]).at(-1);
  await rightClick(button());
  expect(look).toHaveBeenCalledOnce();
  expect(menu()).toMatch(/^Model for new threads/);
  expect(offered()).toEqual(['As set in Claude Code', ...NAMES, 'Effort: Medium', 'Fast mode']);
  expect(checked()).toEqual(['As set in Claude Code']);
  await take('Fake 5');
  expect(written()).toEqual([['agents', 'claude-code'], { mode: 'plan', model: 'fake' }]);
  expect(choices).toEqual([]);
  expect(shown()).toBe('Mini 5 Medium');
});

it.each<[string, string, FoundModels, string]>([
  ['their model has none', 'mini', CLAUDE_MODELS, 'Mini 5 has no fast mode.'],
  ['the agent can’t use it any more', 'fake', { ...CLAUDE_MODELS, withoutFast: 'It needs a paid plan.' }, 'It needs a paid plan.'],
])('shows that fast mode is set for new threads, and turns it off, also where %s', async (_, model, found, why) => {
  const { settings } = await open({ found, set: { fast: true }, starts: { model, fast: false } });
  await rightClick(button());
  expect([checked(), disabled(), descriptions().at(-1)]).toEqual([['As set in Claude Code', 'Fast mode'], [], why]);
  await take('Fast mode');
  expect(settings.updates.map(({ value }) => value)).toEqual([{ mode: 'plan', fast: false }]);
});

it('leaves out of what is set for new threads what another model has not got, whether that holds or not', async () => {
  const set = { effort: 'max', fast: true };
  const { settings } = await open({ set, starts: { model: 'mini', effort: 'max', isEffortChosen: true, fast: false } });
  await rightClick(button());
  await take('Mini 5');
  expect(settings.updates.map(({ value }) => value)).toEqual([{ mode: 'plan', model: 'mini' }]);
});

it('leaves all of that to the agent again for new threads', async () => {
  const { settings } = await open({ set: { model: 'fake', effort: 'max', isEffortChosen: true, fast: true } });
  await rightClick(button());
  expect(checked()).toEqual(['Fake 5', 'Fast mode']);
  await take('As set in Claude Code');
  const [{ value }] = settings.updates;
  expect(value).not.toHaveProperty('model');
  expect(value).not.toHaveProperty('effort');
  expect(value).not.toHaveProperty('fast');
  expect(value).toMatchObject({ mode: 'plan' });
});
