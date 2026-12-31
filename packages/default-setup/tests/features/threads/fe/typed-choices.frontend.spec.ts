// What is chosen from within the message: by the commands of the chat that do so, and by the key that takes the next mode. What the
// menus below it choose themselves: `model-picker` and `mode-picker`
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { fakePrompts, settle } from '@apackdev/sdk/testing/fe';
import { afterEach, describe, expect, it } from 'vitest';
import type { Choice } from '#features/agents/be/agents.ts';
import type { FoundModels } from '#features/agents/be/provider.ts';
import type { AgentInfo, Chosen } from '#features/agents/be/views.ts';
import type { Written } from '#features/threads/fe/chat/composables/useSaying.ts';
import { CLAUDE_CODE, CLAUDE_MODELS, CODEX, THIRD } from '../../../_support/agent-infos.ts';
import { closeChatInput, openChatInput } from '../../../_support/chat-input.ts';
import { announced, press } from '../../../_support/page.ts';
import { checked, offered, take } from '../../../_support/pointer.ts';

interface Given {
  agent?: AgentInfo;
  models?: FoundModels;
  chosen?: Partial<Chosen>;
  isWorking?: boolean;
  /** Whether what is said there can be said */
  isSaid?: boolean;
}

const message = () => document.querySelector<TiptapEditorHTMLElement>('.ProseMirror')!;
const text = () => message().editor!.getText();

/** The field of a chat, in which what is chosen holds from then on, and what comes of what is typed there */
async function open({ agent = CLAUDE_CODE, models = CLAUDE_MODELS, chosen = {}, isWorking = false, isSaid = true }: Given = {}) {
  const choices: Choice[] = [];
  const said: Omit<Written, 'references'>[] = [];
  const prompts = fakePrompts();
  const now: Chosen = { agent: agent.id, mode: 'edits', isModeHeld: false, model: 'default', isEffortChosen: false, fast: false };
  const props = await openChatInput(
    {
      chosen: { ...now, ...chosen },
      isWorking,
      onChoose: (choice: Choice) => {
        choices.push(choice);
        props.chosen = { ...(props.chosen as Chosen), ...choice };
      },
      say: async ({ references: _references, ...written }: Written) => {
        said.push(written);
        return isSaid;
      },
    },
    { agent, models, prompts },
  );
  message().focus();
  await settle();
  return {
    async change(to: Partial<Chosen> | undefined) {
      props.chosen = to && { ...(props.chosen as Chosen), ...to };
      await settle();
    },
    choices,
    said,
    told: () => prompts.notices.map(({ title, text: why }) => [title, why]),
    async types(line: string) {
      const { view, state } = message().editor!;
      view.dispatch(state.tr.insertText(`${line} `));
      await settle();
      await press('Enter');
      await settle();
    },
    /** Takes the next mode by its key, and answers which that is */
    async next() {
      expect(await press('Tab', { shiftKey: true })).toBe(true);
      return (props.chosen as Chosen | undefined)?.mode;
    },
  };
}
afterEach(closeChatInput);

const ANOTHER_OWN: FoundModels = { own: 'large', models: [{ id: 'large', label: 'Large', efforts: [] }] };

describe('a command', () => {
  it.each<[string, Choice, string]>([
    ['/model mini', { model: 'mini' }, 'Model: Mini 5'],
    ['/model mini 5', { model: 'mini' }, 'Model: Mini 5'],
    ['/model Default', { model: 'default' }, 'Model: Fake 5'],
    // The agent may have it all the same
    ['/model Fake_large[1m]', { model: 'Fake_large[1m]' }, 'Model: Fake_large[1m]'],
    ['/effort high', { effort: 'high' }, 'Effort: High'],
    ['/effort xhigh', { effort: 'xhigh' }, 'Effort: Extra high'],
    ['/effort Extra high', { effort: 'xhigh' }, 'Effort: Extra high'],
    ['/effort default', { effort: null }, 'Effort: Default'],
    ['/effort auto', { effort: null }, 'Effort: Default'],
    ['/fast', { fast: true }, 'Fast mode: On'],
    ['/fast ON', { fast: true }, 'Fast mode: On'],
    ['/fast off', { fast: false }, 'Fast mode: Off'],
    ['/permissions auto', { mode: 'auto' }, 'Mode: Auto'],
    ['/permissions Everything', { mode: 'everything' }, 'Mode: Everything'],
    ['/plan', { mode: 'plan' }, 'Mode: Plan'],
  ])('chooses what is typed after it, and tells no agent: %s', async (line, choice, says) => {
    const { types, choices, said, told } = await open();
    await types(line);
    expect([choices, said, told()]).toEqual([[choice], [], []]);
    expect([announced(), text(), document.activeElement]).toEqual([says, '', message()]);
  });

  it('turns fast mode off where it is on, and leaves what another model has not got', async () => {
    const { types, choices } = await open({ chosen: { fast: true, effort: 'max', isEffortChosen: true } });
    await types('/model mini');
    await types('/model fake');
    expect(choices).toEqual([{ model: 'mini', effort: null, fast: null }, { model: 'fake' }]);
  });

  it('turns fast mode off again', async () => {
    const { types, choices } = await open();
    await types('/fast');
    await types('/fast');
    expect(choices).toEqual([{ fast: true }, { fast: false }]);
  });

  it('takes the model that the agent goes by itself for the default one, where that has none of the name', async () => {
    const { types, choices } = await open({ agent: CODEX, models: ANOTHER_OWN, chosen: { model: 'other' } });
    await types('/model default');
    expect(choices).toEqual([{ model: 'large' }]);
  });

  it.each([
    ['/model', 'Mini 5', 'Default (recommended)', { model: 'mini' }],
    ['/effort', 'Mini 5', 'Default (recommended)', { model: 'mini' }],
    ['/permissions', 'Auto', 'Edits', { mode: 'auto' }],
  ])('shows what there is where nothing follows it, and gives the keys back: %s', async (line, one, now, choice) => {
    const { types, choices } = await open();
    await types(line);
    expect([text(), checked()]).toEqual(['', [now]]);
    expect(offered()).toContain(one);
    await take(one);
    expect([choices, offered(), document.activeElement]).toEqual([[choice], [], message()]);
  });

  it('shows what it can be followed by, as the agent and its model have it', async () => {
    const { change } = await open();
    const shown = async (line: string) => {
      message().editor!.commands.setContent('');
      message().editor!.view.dispatch(message().editor!.state.tr.insertText(`${line} `));
      await settle();
      return document.querySelector('[data-command-placeholder]')!.getAttribute('data-command-placeholder');
    };
    expect(await shown('/permissions')).toBe('[ask | edits | plan | auto | everything]');
    expect(await shown('/effort')).toBe('[low | medium | high | extra high | max]');
    await change({ model: 'mini' });
    expect(await shown('/effort')).toBe('[low | medium | high]');
    await change({ model: 'other' });
    expect(await shown('/effort')).toBe('Choose how much the model thinks');
  });

  const HELD = 'Claude Code works on a goal. Until it is done, it stays in “Everything”. Type “/goal pause” to choose its mode.';
  const held = { mode: 'everything', isModeHeld: true };
  it.each<[string, Given, string]>([
    ['/effort max', { chosen: { model: 'mini' } }, 'Mini 5 has no effort “Max”. It has Low, Medium, and High.'],
    ['/effort whole', {}, 'Fake 5 has no effort “whole”. It has Low, Medium, High, Extra high, and Max.'],
    ['/effort low', { models: ANOTHER_OWN, chosen: { model: 'large' } }, 'Large has no effort “Low”. It always thinks as much.'],
    ['/fast', { chosen: { model: 'mini' } }, 'Mini 5 has no fast mode.'],
    [
      '/fast on',
      { models: { ...CLAUDE_MODELS, withoutFast: 'It needs a paid plan.' } },
      "Claude Code can't use fast mode here. It needs a paid plan.",
    ],
    ['/fast please', {}, 'Fast mode is either “on” or “off”.'],
    ['/permissions wild', {}, 'Claude Code has no mode “wild”. It has Ask, Edits, Plan, Auto, and Everything.'],
    [
      '/permissions auto',
      { models: { ...CLAUDE_MODELS, withoutModes: { auto: 'Its settings forbid it.' } } },
      "Claude Code can't be in “Auto” here. Its settings forbid it.",
    ],
    ['/permissions ask', { chosen: held }, HELD],
    ['/plan', { chosen: held }, HELD],
    ['/plan the garden', { chosen: held }, HELD],
    [
      '/plan the garden',
      { isWorking: true },
      'Claude Code is at work, and would go into “Plan” with that. Wait until it is done, or stop it first.',
    ],
  ])('says why something can not be chosen, which stays written: %s', async (line, given, why) => {
    const { types, choices, said, told } = await open(given);
    await types(line);
    expect([choices, said, told()]).toEqual([[], [], [["Couldn't choose that", why]]]);
    expect(text().trim()).toBe(line);
  });

  it.each<[string, Given]>([
    ['at once', {}],
    ['also at work, where that begins to plan with its next turn', { agent: CODEX, isWorking: true }],
    ['also at work, where it plans already', { chosen: { mode: 'plan' }, isWorking: true }],
  ])('says what is to be planned to the agent, with the mode for it: %s', async (_when, given) => {
    const { types, choices, said } = await open(given);
    await types('/plan 1. the *whole* garden');
    expect([choices, said, text()]).toEqual([[], [{ text: '1\\. the \\*whole\\* garden', mode: 'plan' }], '']);
  });

  it('is there again with what was to be planned, where that could not be said', async () => {
    const { types } = await open({ isSaid: false });
    await types('/plan the garden');
    expect(text()).toBe('/plan the garden');
  });

  it('is none of the chat where the agent has no modes, but whatever that makes of it', async () => {
    const { types, choices, said } = await open({ agent: THIRD, models: { models: [] } });
    await types('/plan the garden');
    await types('/permissions');
    expect([choices, said]).toEqual([[], [{ text: '/plan the garden' }, { text: '/permissions' }]]);
  });
});

describe('Shift+Tab', () => {
  it('takes one mode after another, and goes from the one that asks for nothing to the one that asks for most, but not into it', async () => {
    const { change, next, choices } = await open({ chosen: { mode: 'ask' } });
    const passed = [];
    for (let time = 0; time < 5; time += 1) passed.push(await next());
    expect(passed).toEqual(['edits', 'plan', 'auto', 'ask', 'edits']);
    expect(announced()).toBe('Mode: Edits');
    for (const mode of ['everything', undefined]) {
      await change({ mode });
      expect(await next()).toBe('ask');
    }
    expect(choices).toHaveLength(7);
  });

  it('leaves out those that the agent can not be in there', async () => {
    const { next } = await open({ models: { ...CLAUDE_MODELS, withoutModes: { auto: 'Its settings forbid it.' } } });
    const passed = [];
    for (let time = 0; time < 3; time += 1) passed.push(await next());
    expect(passed).toEqual(['plan', 'ask', 'edits']);
  });

  it('says why where the mode is held by a goal', async () => {
    const { next, choices, told } = await open({ chosen: { mode: 'everything', isModeHeld: true } });
    expect(await next()).toBe('everything');
    expect(choices).toEqual([]);
    expect(told()).toEqual([["Couldn't choose that", expect.stringContaining('works on a goal')]]);
  });

  it('has nothing to choose from an agent without modes, and before it is known who answers', async () => {
    const { change, next, choices } = await open({ agent: THIRD, chosen: { mode: undefined } });
    await next();
    await change(undefined);
    await next();
    expect(choices).toEqual([]);
  });
});
