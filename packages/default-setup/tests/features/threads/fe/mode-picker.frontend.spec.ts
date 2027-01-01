// How the agent works that a message goes to: chosen in a menu under it, and by a right click for the threads that are still to
// come. What chooses it from within the message: `typed-choices`. Where what is chosen is kept: `what-is-chosen`
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { byRole, fakeSettings, mount, press, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import type { Choice } from '#features/agents/be/agents.ts';
import type { AgentInfo, Chosen } from '#features/agents/be/views.ts';
import ModePicker from '#features/threads/fe/chat/ModePicker.vue';
import { CLAUDE_CODE, CODEX, NOTHING_CHOSEN, THIRD } from '../../../_support/agent-infos.ts';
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
const inMode = (mode: string | undefined, agent = CLAUDE_CODE.id): Chosen => ({ ...NOTHING_CHOSEN, agent, mode });

interface Given {
  agent?: AgentInfo;
  isModeHeld?: boolean;
  isInTurn?: boolean;
  without?: Record<string, string>;
}

/** The picker for a thread whose agent is in this mode, in which each that is chosen holds from then on */
async function open(mode?: string, given: Given = {}) {
  const { agent = CLAUDE_CODE, isModeHeld = false, isInTurn = false, without } = given;
  const settings = fakeSettings({ features: { 'default-setup/agents': { agents: {} } } });
  startFeTestRuntime({ settings });
  const choices: Choice[] = [];
  /** What it was on each time that somebody looked at which there are */
  const looks: string[] = [];
  const props = reactive({
    chosen: { ...inMode(mode, agent.id), isModeHeld, isInTurn } as Chosen | undefined,
    without,
    onLook: () => looks.push(shown()),
    onChoose: (choice: Choice) => {
      choices.push(choice);
      props.chosen = { ...props.chosen!, ...choice } as Chosen;
    },
  });
  await mount(ModePicker, props as unknown as Record<string, unknown>);
  return { props, choices, looks, settings };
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

it('says why the agent can not be in one there', async () => {
  const { looks } = await open('ask', { without: { auto: 'Auto mode disabled by settings.' } });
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

it('can not be chosen while a goal holds it, which it says. New threads are none of that goal’s', async () => {
  await open('everything', { isModeHeld: true });
  await openMenu(button());
  expect(menu()).toMatch(/^Held by its goal/);
  expect([checked(), disabled()]).toEqual([['Everything'], offered()]);
  await press('Escape');
  await rightClick(button());
  expect([checked(), disabled()]).toEqual([['Edits'], []]);
});

it.each([
  { agent: CODEX, isInTurn: true, waits: true },
  { agent: CODEX, isInTurn: false, waits: false },
  { agent: CLAUDE_CODE, isInTurn: true, waits: false },
])(
  'says that one holds in full from the next turn on where it does: $agent.name, in a turn: $isInTurn',
  async ({ agent, isInTurn, waits }) => {
    const { choices } = await open('edits', { agent, isInTurn });
    await openMenu(button());
    expect(menu().startsWith('In full from the next turn on')).toBe(waits);
    await take('Ask');
    expect(choices).toEqual([{ mode: 'ask' }]);
  },
);

it('is the one that the keys went to, also where the turn ends before that is pressed', async () => {
  const { props, choices } = await open('edits', { agent: CODEX, isInTurn: true });
  await openMenu(button());
  byRole('menuitemcheckbox', 'Auto').focus();
  props.chosen = { ...props.chosen!, isInTurn: false };
  await nextTick();
  expect(menu()).toMatch(/^Ask/);
  await press('Enter');
  await vi.waitFor(() => expect(choices).toEqual([{ mode: 'auto' }]));
});

it('has nothing to choose for an agent without modes, and before it is known who answers', async () => {
  const { props } = await open(undefined, { agent: THIRD });
  expect([shown(), await openMenu(button())]).toEqual(['Mode', []]);
  props.chosen = undefined;
  await nextTick();
  expect([shown(), offered()]).toEqual(['Mode', []]);
});
