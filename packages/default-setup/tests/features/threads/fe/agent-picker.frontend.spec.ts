// Which agent a message goes to: chosen in a menu under it, and by a right click for the threads that are still to come
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { byRole, fakeSettings, mount, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import type { Choice } from '#features/agents/be/agents.ts';
import AgentPicker from '#features/threads/fe/chat/AgentPicker.vue';
import { CLAUDE_CODE, CODEX } from '../../../_support/agent-infos.ts';
import { checked, offered, openMenu, rightClick, take } from '../../../_support/pointer.ts';

vi.mock('#generated/fe.ts', async (load) => ({
  ...(await load<object>()),
  useFeature: () => ({ view: { agents: () => ({ data: [CLAUDE_CODE, CODEX] }) } }),
}));

async function open(stored: Record<string, unknown> = {}) {
  const settings = fakeSettings({ features: { 'default-setup/agents': { agents: {}, ...stored } } });
  startFeTestRuntime({ settings });
  const picker: { value?: { takeNext(): void } } = {};
  const chosen: Choice[] = [];
  const props = reactive({
    ref: (drawn: unknown) => {
      picker.value = drawn as typeof picker.value;
    },
    agent: 'claude-code',
    onChoose: (choice: Choice) => {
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

const button = (name: string) => byRole('button', name);

it('chooses the agent, each called what the settings call it', async () => {
  const { chosen } = await open({ agents: { codex: { name: 'My coder' } } });
  await openMenu(button('Claude Code'));
  expect([offered(), checked()]).toEqual([['Claude Code', 'My coder'], ['Claude Code']]);
  await take('My coder');
  expect(chosen).toEqual([{ agent: 'codex' }]);
  expect(button('My coder')).toBeDefined();
});

it('says by a right click which one new threads start with, and leaves this one as it is', async () => {
  const { chosen, settings } = await open();
  await rightClick(button('Claude Code'));
  expect(document.querySelector('[role="menu"]')!.textContent).toMatch(/^Agent for new threads/);
  expect([offered(), checked()]).toEqual([['Last used', 'Claude Code', 'Codex'], ['Last used']]);
  await take('Codex');
  expect(settings.updates.map(({ path, value }) => [path, value])).toEqual([[['defaultAgent'], 'codex']]);
  await rightClick(button('Claude Code'));
  expect(checked()).toEqual(['Codex']);
  await take('Last used');
  expect(settings.resets.map(({ path }) => path)).toEqual([['defaultAgent']]);
  expect(chosen).toEqual([]);
});

it('offers no agent that is turned off, and takes none for the one of new threads', async () => {
  const { picker, chosen } = await open({ agents: { codex: { off: true } }, defaultAgent: 'codex' });
  expect(await openMenu(button('Claude Code'))).toEqual(['Claude Code']);
  await take('Claude Code');
  await rightClick(button('Claude Code'));
  expect(checked()).toEqual(['Last used']);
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
