// What is chosen from within the message: by the commands of the chat that do so, and by the key that takes the next mode. What the
// menus below it choose themselves: `model-picker` and `mode-picker`
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { fakePrompts, settle } from '@apackdev/sdk/testing/fe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { Choice } from '#features/agents/be/agents.ts';
import type { FoundModels } from '#features/agents/be/provider.ts';
import type { AgentInfo, Chosen } from '#features/agents/be/views.ts';
import type { Written } from '#features/threads/fe/chat/composables/useSaying.ts';
import { CLAUDE_CODE, CLAUDE_MODELS, CODEX, NOTHING_CHOSEN, THIRD } from '../../../_support/agent-infos.ts';
import { closeChatInput, openChatInput } from '../../../_support/chat-input.ts';
import { announced, press } from '../../../_support/page.ts';
import { checked, offered, take } from '../../../_support/pointer.ts';

interface Given {
  agent?: AgentInfo;
  /** The models that it is known to have, and those that it says it has once it is asked, where that is something else */
  models?: FoundModels;
  says?: () => Promise<FoundModels>;
  chosen?: Partial<Chosen>;
  isWorking?: boolean;
  /** Whether what is said there can be said */
  isSaid?: boolean;
  /** What is chosen does not hold yet: the backend takes its time */
  isLate?: boolean;
}

const message = () => document.querySelector<TiptapEditorHTMLElement>('.ProseMirror')!;
const text = () => message().editor!.getText();

/** The field of a chat, in which what is chosen holds from then on, and what comes of what is typed there */
async function open(given: Given = {}) {
  const { agent = CLAUDE_CODE, models = CLAUDE_MODELS, says, chosen = {}, isWorking = false, isSaid = true, isLate = false } = given;
  const findModels = vi.fn(says ?? (async () => models));
  const choices: Choice[] = [];
  const said: Omit<Written, 'references'>[] = [];
  const prompts = fakePrompts();
  const props = await openChatInput(
    {
      chosen: { ...NOTHING_CHOSEN, agent: agent.id, model: 'default', ...chosen },
      isWorking,
      onChoose: (choice: Choice) => {
        choices.push(choice);
        if (!isLate) props.chosen = { ...(props.chosen as Chosen), ...choice };
      },
      say: async ({ references: _references, ...written }: Written) => {
        said.push(written);
        return isSaid;
      },
    },
    { agent, models, findModels, prompts },
  );
  message().focus();
  await settle();
  return {
    async change(to: Partial<Chosen> | undefined) {
      props.chosen = to && { ...(props.chosen as Chosen), ...to };
      await settle();
    },
    /** The message goes to another chat from here on, of which nothing is known for a moment */
    async leave() {
      props.where = { agent: agent.id, folder: '/work/tides' };
      await nextTick();
    },
    choices,
    said,
    /** How often it was asked which models it has */
    asked: () => findModels.mock.calls.length,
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
/** What it may have said before its user changed that */
const WITHOUT_FAST: FoundModels = { ...CLAUDE_MODELS, withoutFast: 'It needs a paid plan.' };
const WITHOUT_AUTO: FoundModels = { ...CLAUDE_MODELS, withoutModes: { auto: 'Its settings forbid it.' } };
const WITHOUT_PLAN: FoundModels = { ...CLAUDE_MODELS, withoutModes: { plan: 'Its settings forbid it.' } };
const THINKS_MORE: FoundModels = { own: 'large', models: [{ id: 'large', label: 'Large', efforts: ['low', 'max'] }] };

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
  const HELD_AS_IT_IS = 'Codex works on a goal. Until it is done, it stays in “Custom”. Type “/goal pause” to choose its mode.';
  const held = { mode: 'everything', isModeHeld: true };
  it.each<[string, Given, string]>([
    ['/effort max', { chosen: { model: 'mini' } }, 'Mini 5 has no effort “Max”. It has Low, Medium, and High.'],
    ['/effort whole', {}, 'Fake 5 has no effort “whole”. It has Low, Medium, High, Extra high, and Max.'],
    ['/effort low', { models: ANOTHER_OWN, chosen: { model: 'large' } }, 'Large has no effort “Low”. It always thinks as much.'],
    ['/fast', { chosen: { model: 'mini' } }, 'Mini 5 has no fast mode.'],
    ['/fast on', { models: WITHOUT_FAST }, "Claude Code can't use fast mode here. It needs a paid plan."],
    ['/fast please', {}, 'Fast mode is either “on” or “off”.'],
    ['/permissions wild', {}, 'Claude Code has no mode “wild”. It has Ask, Edits, Plan, Auto, and Everything.'],
    ['/permissions auto', { models: WITHOUT_AUTO }, "Claude Code can't be in “Auto” here. Its settings forbid it."],
    ['/permissions ask', { chosen: held }, HELD],
    ['/plan', { chosen: held }, HELD],
    ['/plan the garden', { chosen: held }, HELD],
    ['/plan', { agent: CODEX, chosen: { mode: undefined, isModeHeld: true } }, HELD_AS_IT_IS],
  ])('says why something can not be chosen, which stays written: %s', async (line, given, why) => {
    const { types, choices, said, told } = await open(given);
    await types(line);
    expect([choices, said, told()]).toEqual([[], [], [["Couldn't choose that", why]]]);
    expect(text().trim()).toBe(line);
  });

  it.each<[string, Given, FoundModels, Choice]>([
    ['/fast on', { models: WITHOUT_FAST }, CLAUDE_MODELS, { fast: true }],
    ['/permissions auto', { models: WITHOUT_AUTO }, CLAUDE_MODELS, { mode: 'auto' }],
    ['/effort max', { models: ANOTHER_OWN, chosen: { model: 'large' } }, THINKS_MORE, { effort: 'max' }],
    // Which one that is it alone can say
    ['/model default', { agent: CODEX, models: { models: [] } }, ANOTHER_OWN, { model: 'large' }],
  ])('asks the agent before it says no, for that may have another answer by now: %s', async (line, given, now, choice) => {
    const { types, choices, told, asked } = await open({ ...given, says: async () => now });
    await types(line);
    expect([choices, told(), text(), asked()]).toEqual([[choice], [], '', 1]);
  });

  it.each(['/fast on', '/fast please', '/permissions wild', '/effort auto', '/model mini'])(
    'asks the agent nothing where that changes nothing: %s',
    async (line) => {
      const { types, asked } = await open();
      await types(line);
      expect(asked()).toBe(0);
    },
  );

  it('shows which models there are where the agent can’t say which one it goes by itself', async () => {
    const { types, choices, told } = await open({ agent: CODEX, models: { models: ANOTHER_OWN.models }, chosen: { model: undefined } });
    await types('/model default');
    expect([choices, told(), offered()]).toEqual([[], [], ['Large']]);
  });

  it.each<[string, FoundModels, Choice[]]>([
    ['/fast on', WITHOUT_FAST, [{ fast: true }]],
    // Nothing is said to it but what is written there by then
    ['/plan the garden', WITHOUT_PLAN, []],
  ])('leaves what the user wrote since, where the agent had to be asked first: %s', async (line, models, chosen) => {
    const { promise, resolve } = Promise.withResolvers<FoundModels>();
    const { types, choices, said } = await open({ models, says: () => promise });
    await types(line);
    message().editor!.commands.insertContent('and on');
    resolve(CLAUDE_MODELS);
    await settle();
    expect([choices, said, text()]).toEqual([chosen, [], `${line} and on`]);
  });

  it('is not carried out once the message goes to another chat', async () => {
    const { promise, resolve } = Promise.withResolvers<FoundModels>();
    const { types, leave, choices, told } = await open({ models: WITHOUT_FAST, says: () => promise });
    await types('/fast on');
    await leave();
    resolve(CLAUDE_MODELS);
    await settle();
    expect([choices, told(), text().trim()]).toEqual([[], [], '/fast on']);
  });

  it.each<[string, Given]>([
    ['at once', {}],
    ['while it is at work, in a turn that stays as it is', { isWorking: true }],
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

  it('leaves out those that the agent can not be in there, and asks it whether that is still so as it passes one', async () => {
    const answers = [WITHOUT_AUTO, CLAUDE_MODELS];
    const { next, asked } = await open({ models: WITHOUT_AUTO, says: async () => answers.shift()! });
    const passed = [];
    for (let time = 0; time < 6; time += 1) passed.push([await next(), asked()]);
    expect(passed).toEqual([
      ['plan', 0],
      ['ask', 1],
      ['edits', 1],
      ['plan', 1],
      ['ask', 2],
      ['edits', 2],
    ]);
    await next();
    expect(await next()).toBe('auto');
  });

  it('goes on from the one that it took last, also before the agent is known to be in that', async () => {
    const { change, next, choices } = await open({ isLate: true });
    await next();
    await next();
    expect(choices).toEqual([{ mode: 'plan' }, { mode: 'auto' }]);
    await change({ mode: 'ask' });
    await next();
    expect(choices.at(-1)).toEqual({ mode: 'edits' });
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

  it('chooses nothing for another chat by what holds in the one before, which is shown until it is known', async () => {
    const { leave, next, choices } = await open();
    await leave();
    await next();
    expect(choices).toEqual([]);
    await settle();
    await next();
    expect(choices).toEqual([{ mode: 'plan' }]);
  });
});
