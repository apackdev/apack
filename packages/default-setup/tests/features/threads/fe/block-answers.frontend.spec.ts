// A message that asks for something: each kind of block says what was answered to it, and what is chosen and written in one
// goes out as its answer
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { system } from '@apackdev/state';
import { surfaceDrafts } from '@apackdev/sdk/fe';
import type { CatalogPack } from '@apackdev/sdk/framework';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import InteractionContainer from '#features/threads/fe/chat/interactions/InteractionContainer.vue';
import threadsState from '#features/threads/fe/state.ts';
import type { BlockResponse } from '#features/threads/be/types.ts';
import ApprovalButtons from '#extensions/blocks/input/ApprovalButtons.vue';
import ChoiceInput from '#extensions/blocks/input/ChoiceInput.vue';
import FilePickerInput from '#extensions/blocks/input/FilePickerInput.vue';
import ProjectSelectInput from '#extensions/blocks/input/ProjectSelectInput.vue';
import QuestionInput from '#extensions/blocks/input/QuestionInput.vue';
import TextInput from '#extensions/blocks/input/TextInput.vue';
import TogglesBlock from '#extensions/blocks/display/TogglesBlock.vue';
import { provide } from '#generated/fe.ts';
import { ref } from '#generated/ref.ts';
import { button, mount, press, unmountAll } from '../../../_support/page.ts';

const tell = vi.hoisted(() => vi.fn());
vi.mock('#generated/events.ts', async (load) => ({ ...(await load<object>()), tell }));

const MESSAGE = { id: 'Message-1', sender: 'assistant', text: '', timestamp: 1 };

const components = {
  approval: ApprovalButtons,
  choice: ChoiceInput,
  'file-picker': FilePickerInput,
  'project-select': ProjectSelectInput,
  question: QuestionInput,
  text: TextInput,
  toggles: TogglesBlock,
};
let window: ReturnType<typeof system>;

const packId = 'default-setup';
const pack: CatalogPack = {
  enabled: true,
  manifest: {
    id: packId,
    name: 'Default setup',
    version: '1.0.0',
    features: {
      threads: {
        description: 'Threads',
        blocks: Object.fromEntries(Object.keys(components).map((type) => [type, { kind: 'input', fe: true }])),
      },
    },
  },
};

beforeEach(() => {
  const bound = Object.entries(components).map(
    ([type, component]) => [type, { packId, binding: { type, kind: 'input', fe: { component } } }] as const,
  );
  startFeTestRuntime({
    catalog: { status: () => 'ready', packs: () => [pack], dslDefinitions: () => ({}), subscribe: () => () => {} },
    packs: { blockBindings: () => new Map(bound), onChanged: () => () => {} } as never,
  });
  window = system({ side: 'window' });
  window.start('default-setup/threads', threadsState);
});
afterEach(() => {
  unmountAll();
  window.stop();
  tell.mockClear();
  stopFeTestRuntime();
});

const choices = [
  { id: 'red', label: 'Red' },
  { id: 'blue', label: 'Blue' },
];
const blocks = {
  approval: { id: 'Block-1', type: 'approval', props: {} },
  choice: { id: 'Block-2', type: 'choice', props: { choices, skipOption: { id: 'none', label: 'No colour' } } },
  file: { id: 'Block-3', type: 'file-picker', props: { fileType: 'directory' } },
  project: { id: 'Block-4', type: 'project-select', props: { projects: [{ name: 'Site', color: 'red', directories: ['/site'] }] } },
  question: { id: 'Block-5', type: 'question', props: { questions: [{ id: 'which', question: 'Which?', options: choices }] } },
  text: { id: 'Block-6', type: 'text', props: { multiline: true } },
  secret: { id: 'Block-7', type: 'text', props: { inputType: 'password' } },
  toggles: { id: 'Block-8', type: 'toggles', props: { toggles: [{ id: 'worktree', label: 'Worktree' }] } },
};

const answered: Array<[string, Array<keyof typeof blocks>, BlockResponse, string]> = [
  ['a question', ['question'], { answers: { which: { selected: ['blue'], words: 'a dark one' } } }, 'Blue — a dark one'],
  ['a question that was skipped', ['question'], { cancelled: true }, 'Skipped'],
  ['a choice', ['choice'], 'blue', 'Blue'],
  ['a choice of several', ['choice'], ['red', 'blue'], 'Red, Blue'],
  ['a choice that was passed over', ['choice'], 'none', 'No colour'],
  ['a text', ['text'], 'Do less', 'Do less'],
  ['a secret, but for the secret', ['secret'], 'hunter2', 'Secret (hidden)'],
  ['a plan answered in words rather than approved', ['text', 'approval'], 'Do less', 'Do less'],
  ['a yes', ['approval'], { approved: true, reason: 'It is small' }, 'ApprovedIt is small'],
  ['a no', ['approval'], { approved: false }, 'Denied'],
  ['a folder', ['file'], '/site', '/site'],
  ['several files', ['file'], ['/a.md', '/b.md'], '/a.md/b.md'],
  ['a folder that was passed over', ['project', 'file'], { cancelled: true }, 'Skipped'],
  ['a project', ['project', 'file'], '/site', 'Site: /site'],
  [
    'a folder with what was switched on beside it',
    ['toggles', 'file'],
    { path: '/site', toggles: { worktree: true }, _source: 'file-picker' },
    'Worktree: On/site',
  ],
];
it.each(answered)('shows the answer given to %s', async (_what, shown, response, text) => {
  await mount(
    InteractionContainer,
    {
      blocks: shown.map((name) => blocks[name]),
      threadId: 'Thread-1',
      message: { ...MESSAGE, blockResponse: response, responseTimestamp: 2 },
    },
    (app) => {
      provide(app, window);
    },
  );
  expect(document.body.textContent?.replace(/\s*\n\s*/g, '')).toContain(text);
});

it('keeps what is chosen and written until it is sent, and sends what is switched on beside a folder along with it', async () => {
  const draw = (...names: Array<keyof typeof blocks>) =>
    mount(InteractionContainer, { blocks: names.map((name) => blocks[name]), threadId: 'Thread-1', message: MESSAGE }, (app) =>
      provide(app, window),
    );
  const field = () => document.querySelector('textarea')!;

  await draw('text');
  field().value = 'Do le';
  field().dispatchEvent(new Event('input', { bubbles: true }));
  unmountAll();
  await draw('text');
  expect(field().value).toBe('Do le');
  unmountAll();

  const props = reactive({ blocks: [blocks.text], threadId: 'Thread-1', message: MESSAGE });
  await mount(InteractionContainer, props, (app) => provide(app, window));
  props.blocks = [{ ...blocks.text, id: 'Block-9' }];
  await nextTick();
  expect(field().value, 'another block has nothing written in it').toBe('');
  unmountAll();

  await draw('toggles', 'project');
  document.querySelector<HTMLElement>('[role="switch"]')!.click();
  unmountAll();
  await draw('toggles', 'project');
  expect(document.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('true');
  document.querySelector<HTMLElement>('li button')!.click();
  expect(tell).toHaveBeenCalledExactlyOnceWith('threads', {
    type: 'INTERACTIVE_MSG_RESPONSE',
    threadId: 'Thread-1',
    messageId: 'Message-1',
    response: { path: '/site', toggles: { worktree: true }, _source: 'project-select' },
  });
});

it('keeps nothing of a question that was answered, or that nobody touched', async () => {
  const kept = () => surfaceDrafts(ref('threads')).names();
  const props = reactive({ blocks: [blocks.text, blocks.toggles], threadId: 'Thread-1', message: { ...MESSAGE } });
  await mount(InteractionContainer, props, (app) => provide(app, window));
  expect(kept(), 'what the switches begin with is not what a person chose').toEqual([]);

  const field = document.querySelector('textarea')!;
  field.value = 'Do le';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector<HTMLElement>('[role="switch"]')!.click();
  await nextTick();
  expect(kept()).toEqual(['block:Block-6:words', 'block:Block-8:values']);

  // From here or from anywhere else
  Object.assign(props.message, { blockResponse: 'Do less', responseTimestamp: 2 });
  await nextTick();
  expect(kept()).toEqual([]);
});

it('answers with what the pressed option decides, and with its flags', async () => {
  const submitted = vi.fn();
  await mount(ApprovalButtons, {
    onSubmit: submitted,
    blockId: 'Block-1',
    options: [
      { label: 'Allow', variant: 'primary', flags: { decision: 'accept' } },
      { label: 'Yes, clear context', variant: 'primary', flags: { clearContext: true } },
      { label: 'Deny', variant: 'danger', flags: { decision: 'decline' } },
      { label: 'Refuse', variant: 'neutral', flags: { approved: false } },
    ],
  });
  for (const option of ['Allow', 'Yes, clear context', 'Deny', 'Refuse']) {
    button(option).focus();
    await press('Enter');
  }
  expect(submitted.mock.calls.map(([answer]) => answer)).toEqual([
    { approved: true, decision: 'accept' },
    { approved: true, clearContext: true },
    { approved: false, decision: 'decline' },
    { approved: false },
  ]);
});
