// How the agent works that a message goes to: chosen in a menu under it, one after another by a key, and by a right click for
// the threads that are still to come. That its key is Shift+Tab, and where what is chosen is kept: `what-is-chosen`
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { fakePrompts, fakeSettings, mount, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import type { Choice } from '#features/agents/be/agents.ts';
import type { AgentInfo, Chosen } from '#features/agents/be/views.ts';
import ModePicker from '#features/threads/fe/chat/ModePicker.vue';
import { CLAUDE_CODE, CODEX, THIRD } from '../../../_support/agent-infos.ts';
import { checked, descriptions, disabled, offered, openMenu, rightClick, take } from '../../../_support/pointer.ts';

vi.mock('#generated/fe.ts', async (load) => ({
  ...(await load<object>()),
  useFeature: () => ({
    view: {
      agents: () => ({ data: [CLAUDE_CODE, CODEX, THIRD] }),
      // Each has its own for new threads
      chosen: (where: () => { agent: string } | undefined) => ({
        get data(): Chosen | undefined {
          const agent = where()?.agent;
          return agent === undefined ? undefined : inMode(agent === CODEX.id ? 'plan' : 'edits', agent);
        },
      }),
    },
  }),
}));

/** What is chosen where an agent is in this mode */
const inMode = (mode: string | undefined, agent = CLAUDE_CODE.id): Chosen => ({
  agent,
  mode,
  isModeHeld: false,
  isEffortChosen: false,
  fast: false,
});

interface Given {
  agent?: AgentInfo;
  isModeHeld?: boolean;
  isWorking?: boolean;
  without?: Record<string, string>;
}

/** The picker for a thread whose agent is in this mode, in which each that is chosen holds from then on */
async function open(mode?: string, given: Given = {}) {
  const { agent = CLAUDE_CODE, isModeHeld = false, isWorking = false, without } = given;
  const settings = fakeSettings({ features: { 'default-setup/agents': { agents: {} } } });
  const prompts = fakePrompts();
  startFeTestRuntime({ settings, prompts });
  const picker: { value?: { takeNext(): void } } = {};
  const choices: Choice[] = [];
  /** What it was on each time that somebody looked at which there are */
  const looks: string[] = [];
  const props = reactive({
    ref: (drawn: unknown) => {
      picker.value = drawn as typeof picker.value;
    },
    chosen: { ...inMode(mode, agent.id), isModeHeld } as Chosen | undefined,
    without,
    isWorking,
    onLook: () => looks.push(shown()),
    onChoose: (choice: Choice) => {
      choices.push(choice);
      props.chosen = { ...props.chosen!, ...choice } as Chosen;
    },
  });
  await mount(ModePicker, props as unknown as Record<string, unknown>);
  return {
    props,
    choices,
    looks,
    settings,
    prompts,
    async takeNext() {
      picker.value!.takeNext();
      await nextTick();
      return shown();
    },
  };
}
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
});

const button = () => document.querySelector('button')!;
const shown = () => button().textContent!.trim();
const menu = () => document.querySelector('[role="menu"]')!.textContent!.trim();

it.each([CLAUDE_CODE, CODEX])('offers the modes of $name with what it does in each, and chooses one', async (agent) => {
  const { choices } = await open('edits', { agent });
  expect(shown()).toBe('Edits');
  expect(await openMenu(button())).toEqual(['Ask', 'Edits', 'Plan', 'Auto', 'Everything']);
  expect(checked()).toEqual(['Edits']);
  expect(disabled()).toEqual([]);
  const said = descriptions();
  expect(said.map((one) => one.toLowerCase())).toEqual(agent.modes.map(({ means }) => `${means}.`.toLowerCase()));
  for (const one of said) expect(one).toMatch(/^[A-Z]/);
  await take('Plan');
  expect(choices).toEqual([{ mode: 'plan' }]);
  expect(shown()).toBe('Plan');
});

it('says by a right click in which mode new threads start with this agent, and leaves this one as it is', async () => {
  const { choices, settings } = await open('ask', { agent: CODEX });
  await rightClick(button());
  expect(menu()).toMatch(/^Mode for new threads/);
  expect([offered(), checked()]).toEqual([['Ask', 'Edits', 'Plan', 'Auto', 'Everything'], ['Plan']]);
  await take('Auto');
  expect(settings.updates.map(({ path, value }) => [path, value])).toEqual([[['agents', 'codex', 'mode'], 'auto']]);
  expect(choices).toEqual([]);
  expect(shown()).toBe('Ask');
});

it('looks other than in any other mode where the agent does everything unasked', async () => {
  const { props } = await open('ask');
  const looks = new Map<string, string>();
  for (const mode of ['ask', 'edits', 'plan', 'auto', 'everything', undefined]) {
    props.chosen = inMode(mode);
    await nextTick();
    looks.set(shown(), button().className);
  }
  const unlike = [...looks].filter(([, look]) => look !== looks.get('Ask')).map(([name]) => name);
  expect([looks.size, unlike]).toEqual([6, ['Everything']]);
});

it('takes one after another in turn, and goes from the one that asks for nothing to the one that asks for most, but not into it', async () => {
  const { takeNext, props, choices } = await open('ask');
  const passed = [];
  for (let press = 0; press < 5; press += 1) passed.push(await takeNext());
  expect(passed).toEqual(['Edits', 'Plan', 'Auto', 'Ask', 'Edits']);
  for (const mode of ['everything', undefined]) {
    props.chosen = inMode(mode);
    await nextTick();
    expect(await takeNext()).toBe('Ask');
  }
  expect(choices).toHaveLength(7);
});

it('leaves out those that the agent can not be in there, and says why', async () => {
  const { takeNext, looks } = await open('ask', { without: { auto: 'Auto mode disabled by settings.' } });
  const passed = [];
  for (let press = 0; press < 3; press += 1) passed.push(await takeNext());
  expect(passed).toEqual(['Edits', 'Plan', 'Ask']);
  expect(looks).toEqual([]);
  await openMenu(button());
  // Which those are is asked as it opens
  expect(looks).toEqual(['Ask']);
  expect(disabled()).toEqual(['Auto']);
  expect(descriptions()[offered().indexOf('Auto')]).toBe('Auto mode disabled by settings.');
});

it('says that it is one of the user’s own where its settings are of none', async () => {
  await open(undefined);
  expect(shown()).toBe('Custom');
  await openMenu(button());
  expect(checked()).toEqual([]);
});

it('is held by a goal, and says so to who would change it', async () => {
  const { choices, prompts, takeNext } = await open('everything', { isModeHeld: true });
  await openMenu(button());
  expect(menu()).toMatch(/^Held by its goal/);
  expect([checked(), disabled()]).toEqual([['Everything'], offered()]);
  expect(await takeNext()).toBe('Everything');
  expect(prompts.notices).toEqual([
    {
      kind: 'info',
      title: 'Claude Code works on a goal',
      text: 'Until it is done, it stays in “Everything”. Type “/goal pause” to choose its mode.',
    },
  ]);
  expect(choices).toEqual([]);
});

it.each([
  { agent: CODEX, isWorking: true, waits: true },
  { agent: CODEX, isWorking: false, waits: false },
  { agent: CLAUDE_CODE, isWorking: true, waits: false },
])('says that one holds from the next turn on where it does: $agent.name, at work: $isWorking', async ({ agent, isWorking, waits }) => {
  const { choices } = await open('edits', { agent, isWorking });
  await openMenu(button());
  expect(menu().startsWith('From the next turn on')).toBe(waits);
  await take('Ask');
  expect(choices).toEqual([{ mode: 'ask' }]);
});

it('has nothing to choose for an agent without modes, and before it is known who answers', async () => {
  const { props, takeNext, choices } = await open(undefined, { agent: THIRD });
  expect([shown(), await openMenu(button())]).toEqual(['Mode', []]);
  props.chosen = undefined;
  await nextTick();
  expect(await takeNext()).toBe('Mode');
  expect(choices).toEqual([]);
});
