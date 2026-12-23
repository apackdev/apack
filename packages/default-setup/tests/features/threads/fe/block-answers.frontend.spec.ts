import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { system } from '@apackdev/state';
import type { BlockFrontendBinding } from '@apackdev/sdk/fe';
import type { BlockCatalogEntry } from '@apackdev/sdk/framework';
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
import { provide } from '#generated/state-fe.ts';
import { button, mount, press, unmountAll } from '../../../_support/page.ts';

const components = {
  approval: ApprovalButtons,
  choice: ChoiceInput,
  'file-picker': FilePickerInput,
  'project-select': ProjectSelectInput,
  question: QuestionInput,
  text: TextInput,
};
let window: ReturnType<typeof system>;

beforeEach(() => {
  const entries = Object.entries(components).map(([type, component]) => {
    const declaration = { kind: 'input' as const, fe: `src/${type}.vue` };
    return { type, component, declaration };
  });
  const declared = entries.map(({ type, declaration }): BlockCatalogEntry => ({
    packId: 'default-setup',
    origin: 'native',
    enabled: true,
    type,
    declaration,
  }));
  const bound = new Map(
    entries.map(({ type, component, declaration }): [string, BlockFrontendBinding] => [
      type,
      { packId: 'default-setup', declaration, binding: { type, fe: { component } } },
    ]),
  );
  startFeTestRuntime({
    catalog: {
      status: () => 'ready',
      problem: () => undefined,
      references: () => [],
      frontend: () => [],
      steps: () => [],
      artifacts: () => [],
      blocks: () => declared,
      events: () => [],
      dsl: () => [],
      subscribe: () => () => {},
    },
    packs: { blockBindings: () => bound, onChanged: () => () => {} } as never,
  });
  window = system({ side: 'window' });
  window.start('default-setup/threads', threadsState);
});
afterEach(() => {
  unmountAll();
  window.stop();
  stopFeTestRuntime();
});

const choices = [
  { id: 'red', label: 'Red' },
  { id: 'blue', label: 'Blue' },
];
const blocks = {
  approval: { type: 'approval', props: {} },
  choice: { type: 'choice', props: { choices } },
  file: { type: 'file-picker', props: { fileType: 'directory' } },
  project: { type: 'project-select', props: { projects: [{ id: 'p', name: 'Site', color: 'red', directories: ['/site'] }] } },
  question: { type: 'question', props: { questions: [{ id: 'which', question: 'Which?', options: choices }] } },
  text: { type: 'text', props: {} },
};

const answered: Array<[string, Array<keyof typeof blocks>, BlockResponse, string]> = [
  ['a question', ['question'], { answers: { which: { selected: ['blue'], words: 'a dark one' } } }, 'AnsweredBlue, a dark one'],
  ['a question that was skipped', ['question'], { cancelled: true }, 'Skipped'],
  ['a choice', ['choice'], 'blue', 'Selected:blue'],
  ['a choice of several', ['choice'], ['red', 'blue'], 'Selected:red, blue'],
  ['a text', ['text'], 'Do less', 'Response submittedDo less'],
  ['a plan answered in words rather than approved', ['text', 'approval'], 'Do less', 'Response submittedDo less'],
  ['a folder', ['file'], '/site', 'Selected files:/site'],
  ['a project', ['project', 'file'], '/site', 'Selected project:Site'],
];
it.each(answered)('shows the answer given to %s', async (_what, shown, response, text) => {
  await mount(
    InteractionContainer,
    { blocks: shown.map((name) => blocks[name]), messageId: 'Message-1', isDisabled: true, response },
    (app) => {
      provide(app, window);
    },
  );
  expect(document.body.textContent?.replace(/\s*\n\s*/g, '')).toContain(text);
});

it('answers with what the pressed option decides, and with its flags', async () => {
  const submitted = vi.fn();
  await mount(ApprovalButtons, {
    onSubmit: submitted,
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
