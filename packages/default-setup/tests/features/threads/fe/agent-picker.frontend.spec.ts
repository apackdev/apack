// Who a message goes to, and whether that one plans first: chosen in the two menus under it, and by a right click for the
// chats that are still to come
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { byRole, fakeSettings, mount, settle, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import AgentPicker from '#features/threads/fe/chat/AgentPicker.vue';

vi.mock('#generated/fe.ts', async (load) => ({
  ...(await load<object>()),
  useFeature: () => ({
    view: {
      agents: () => ({
        data: [
          { id: 'claude-code', name: 'Claude Code' },
          { id: 'codex', name: 'Codex' },
        ],
      }),
    },
  }),
}));

const PHASES = { plan: { label: 'Think', color: '#3B82F6' }, edit: { label: 'Do', color: '#6B7280' } };

async function open(stored: Record<string, unknown> = {}) {
  const settings = fakeSettings({
    features: { 'default-setup/agents': { agents: {}, plansFirst: true, phases: PHASES, ...stored } },
  });
  startFeTestRuntime({ settings });
  const picker: { value?: { takeNext(): void } } = {};
  const chosen: { agent?: string; plan?: boolean }[] = [];
  const props = reactive({
    ref: (drawn: unknown) => {
      picker.value = drawn as typeof picker.value;
    },
    agent: 'claude-code',
    plan: true,
    onChoose: (choice: { agent?: string; plan?: boolean }) => {
      chosen.push(choice);
      Object.assign(props, choice);
    },
  });
  await mount(AgentPicker, props);
  return { chosen, settings, picker };
}
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
});

const rows = () => [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
const label = (row: HTMLElement) => row.textContent!.trim();
const checked = () =>
  rows()
    .filter((row) => row.getAttribute('aria-checked') === 'true')
    .map(label);
async function choose(name: string) {
  const row = rows().find((one) => label(one) === name);
  if (!row) throw new Error(`"${name}" is not among ${JSON.stringify(rows().map(label))}`);
  row.click();
  await settle();
}
async function openMenu(name: string) {
  const button = byRole('button', name);
  button.focus();
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await settle();
}
async function rightClick(name: string) {
  byRole('button', name).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
}

it('chooses the agent and the phase, each called what the settings call it', async () => {
  const { chosen } = await open({ agents: { codex: { name: 'My coder' } } });
  await openMenu('Claude Code');
  expect(checked()).toEqual(['Claude Code']);
  await choose('My coder');
  await openMenu('Think');
  await choose('Do');
  expect(chosen).toEqual([{ agent: 'codex' }, { plan: false }]);
  expect(byRole('group', 'Who answers').textContent).toContain('My coder');
  expect(byRole('button', 'Do')).toBeDefined();
});

it('says by a right click what new chats start with, and leaves this one as it is', async () => {
  const { chosen, settings } = await open();
  await rightClick('Claude Code');
  expect(checked()).toEqual(['The one used last']);
  await choose('Codex');
  await rightClick('Think');
  expect(checked()).toEqual(['Think']);
  await choose('Do');
  expect(settings.updates.map(({ path, value }) => [path, value])).toEqual([
    [['defaultAgent'], 'codex'],
    [['plansFirst'], false],
  ]);
  await rightClick('Claude Code');
  await choose('The one used last');
  expect(settings.resets.map(({ path }) => path)).toEqual([['defaultAgent']]);
  expect(chosen).toEqual([]);
});

it('offers no agent that is turned off, and takes none for the one of new chats', async () => {
  const { picker, chosen } = await open({ agents: { codex: { off: true } }, defaultAgent: 'codex' });
  await openMenu('Claude Code');
  expect(rows().map(label)).toEqual(['Claude Code']);
  await choose('Claude Code');
  await rightClick('Claude Code');
  expect(checked()).toEqual(['The one used last']);
  chosen.length = 0;
  picker.value!.takeNext();
  expect(chosen, 'there is no other one').toEqual([]);
});

it('takes the next agent in turn', async () => {
  const { picker, chosen } = await open();
  picker.value!.takeNext();
  await nextTick();
  picker.value!.takeNext();
  expect(chosen).toEqual([{ agent: 'codex' }, { agent: 'claude-code' }]);
});
