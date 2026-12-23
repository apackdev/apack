// The blocks a flow or an action asks the user something with: a choice, a text, a yes or a no, a file, a project
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, reactive, type Component } from 'vue';
import { byRole, mount, press, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import ApprovalButtons from '../../../src/extensions/blocks/input/ApprovalButtons.vue';
import ChoiceInput from '../../../src/extensions/blocks/input/ChoiceInput.vue';
import FilePickerInput from '../../../src/extensions/blocks/input/FilePickerInput.vue';
import ProjectSelectInput from '../../../src/extensions/blocks/input/ProjectSelectInput.vue';
import TextInput from '../../../src/extensions/blocks/input/TextInput.vue';

const selectPath = vi.fn<(options: unknown) => Promise<string | string[] | null>>();
/** What the block answered, in the order it did */
let answers: unknown[];
let cancelled: number;

beforeEach(() => {
  startFeTestRuntime();
  vi.stubGlobal('electronAPI', { fileUtils: { selectPath } });
  answers = [];
  cancelled = 0;
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
  selectPath.mockReset();
});

async function show(block: Component, given: Record<string, unknown> = {}) {
  const props = reactive<{ disabled?: boolean; [name: string]: unknown }>({
    blockId: 'Block-1',
    onSubmit: (answer: unknown) => void answers.push(answer),
    onCancel: () => void cancelled++,
    ...given,
  });
  await mount(block, props);
  return props;
}
async function choose(role: string, name: string) {
  byRole(role, name).click();
  await nextTick();
  await nextTick();
}
async function write(name: string, text: string) {
  const field = byRole('textbox', name) as HTMLInputElement;
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}
const text = () => document.body.textContent!;
const valueOf = (name: string) => (byRole('textbox', name) as HTMLInputElement).value;
const isClosed = (name: string) => (byRole('button', name) as HTMLButtonElement).disabled;
const buttons = () => [...document.querySelectorAll('button')].map((button) => button.textContent!.trim());

describe('a choice', () => {
  const choices = [
    { id: 'red', label: 'Red', description: 'As a rose' },
    { id: 'blue', label: 'Blue' },
  ];
  const chosen = () => [...document.querySelectorAll('[aria-checked="true"]')].map((option) => option.getAttribute('aria-label'));

  it('of one is made with a press, and not by going to it with the arrows', async () => {
    await show(ChoiceInput, { choices });
    byRole('radio', 'Red').focus();
    await press('ArrowDown');
    expect(document.activeElement).toBe(byRole('radio', 'Blue'));
    expect(answers).toEqual([]);
    await press('Enter');
    expect(answers).toEqual(['blue']);
    expect(buttons()).toHaveLength(2);
  });

  it('of several is sent once the person says so, without those taken back', async () => {
    await show(ChoiceInput, { choices, multiSelect: true });
    expect(isClosed('Submit')).toBe(true);
    await choose('checkbox', 'Red');
    await choose('checkbox', 'Blue');
    await choose('checkbox', 'Red');
    expect(chosen()).toEqual(['Blue']);
    await choose('button', 'Submit');
    expect(answers).toEqual([['blue']]);
    await choose('button', 'Cancel');
    expect(cancelled).toBe(1);
  });

  it("may be the person's own words, which take the place of what was chosen as it takes the place of them", async () => {
    await show(ChoiceInput, { choices, multiSelect: true, allowCustom: true });
    await choose('checkbox', 'Red');
    await write('In your own words', ' Green ');
    expect(chosen()).toEqual([]);
    await press('Enter');
    expect(answers).toEqual(['Green']);

    await choose('checkbox', 'Blue');
    expect(valueOf('In your own words')).toBe('');
    await choose('button', 'Submit');
    expect(answers.at(-1)).toEqual(['blue']);
  });

  it('of one takes words too, where they are asked for', async () => {
    await show(ChoiceInput, { choices, allowCustom: true });
    expect(isClosed('Submit')).toBe(true);
    await write('In your own words', 'Green');
    await choose('button', 'Submit');
    expect(answers).toEqual(['Green']);
  });

  it.each([{ multiSelect: false }, { multiSelect: true }])('can be passed over, where that is offered: $multiSelect', async (given) => {
    await show(ChoiceInput, { choices, skipOption: { id: 'none', label: 'Neither' }, ...given });
    await choose('button', 'Neither');
    expect(answers).toEqual(['none']);
    expect(buttons()).not.toContain('Cancel');
  });

  it('begins with what is chosen for the person', async () => {
    await show(ChoiceInput, { choices, multiSelect: true, modelValue: ['red', 'blue'] });
    expect(chosen()).toEqual(['Red', 'Blue']);
    await choose('checkbox', 'Red');
    await choose('button', 'Submit');
    expect(answers).toEqual([['blue']]);
  });
});

describe('a text', () => {
  const fields = () => [...document.querySelectorAll('input, textarea')].map((field) => field.localName);

  it.each([
    { what: 'on one line', given: {}, field: 'input' },
    { what: 'on one line, with suggestions', given: { suggestions: ['Yes'] }, field: 'input' },
    { what: 'on several lines', given: { multiline: true }, field: 'textarea' },
    { what: 'on several lines, with suggestions', given: { multiline: true, suggestions: ['Yes'] }, field: 'textarea' },
  ])('$what has one field to write it in', async ({ given, field }) => {
    await show(TextInput, { placeholder: 'Your name', ...given });
    expect(fields()).toEqual([field]);
    await write('Your name', ' Ada ');
    await choose('button', 'Submit');
    expect(answers).toEqual(['Ada']);
  });

  it('is sent only once there is one', async () => {
    await show(TextInput, { placeholder: 'Your name' });
    await write('Your name', '  ');
    expect(isClosed('Submit')).toBe(true);
  });

  it.each([
    { given: { minLength: 5 }, text: 'Ada', problem: 'Write at least 5 characters' },
    { given: { maxLength: 2 }, text: 'Ada', problem: 'Write at most 2 characters' },
    { given: { pattern: '^\\d+$' }, text: 'Ada', problem: "It can't be written like this" },
  ])('that will not do says why once it was tried, until it is written on: $given', async ({ given, text: words, problem }) => {
    await show(TextInput, { placeholder: 'Your name', ...given });
    await write('Your name', words);
    expect(text()).not.toContain(problem);
    await choose('button', 'Submit');
    expect(text()).toContain(problem);
    expect(answers).toEqual([]);
    await write('Your name', `${words}!`);
    expect(text()).not.toContain(problem);
  });

  it('may be one that is suggested, which answers at once', async () => {
    await show(TextInput, { suggestions: ['Yes', 'Not today'] });
    await choose('button', 'Not today');
    expect(answers).toEqual(['Not today']);
  });

  it('on several lines can be passed over, and begins with what is written for the person', async () => {
    await show(TextInput, { placeholder: 'What to change', multiline: true, modelValue: 'Do less' });
    expect(valueOf('What to change')).toBe('Do less');
    await choose('button', 'Cancel');
    expect(cancelled).toBe(1);
  });

  it('that is a secret is not shown once it is sent, and is not kept', async () => {
    const secret = () => document.querySelector<HTMLInputElement>('input[type="password"]')!;
    await show(TextInput, { inputType: 'password' });
    secret().value = 'hunter2';
    secret().dispatchEvent(new Event('input', { bubbles: true }));
    unmountAll();
    await show(TextInput, { inputType: 'password' });
    expect(secret().value).toBe('');
    unmountAll();
    await show(TextInput, { inputType: 'password', disabled: true, response: 'hunter2' });
    expect(text()).not.toContain('hunter2');
  });
});

describe('a yes or a no', () => {
  it('is given with a press', async () => {
    await show(ApprovalButtons);
    await choose('button', 'Approve');
    await choose('button', 'Deny');
    expect(answers).toEqual([{ approved: true }, { approved: false }]);
    expect(document.querySelectorAll('textarea, input')).toHaveLength(0);
  });

  it('has the names it is given, and may come with a reason', async () => {
    await show(ApprovalButtons, { approveLabel: 'Ship it', denyLabel: 'Wait', allowReason: true });
    await choose('button', 'Ship it');
    await write('Reason', ' Friday ');
    await choose('button', 'Wait');
    expect(answers).toEqual([{ approved: true }, { approved: false, reason: 'Friday' }]);
  });

  it('waits for the reason that has to come with it', async () => {
    await show(ApprovalButtons, { requireReason: true });
    expect([isClosed('Approve'), isClosed('Deny')]).toEqual([true, true]);
    await write('Reason', 'Friday');
    await choose('button', 'Deny');
    expect(answers).toEqual([{ approved: false, reason: 'Friday' }]);
  });

  it('says that edits are accepted from now on with a yes alone', async () => {
    await show(ApprovalButtons, { autoAcceptOption: true });
    await choose('checkbox', 'Auto-accept file edits for session');
    await choose('button', 'Deny');
    await choose('button', 'Approve');
    expect(answers).toEqual([{ approved: false }, { approved: true, autoAccept: true }]);
  });
});

describe('a file or a folder', () => {
  it.each([
    { given: { fileType: 'directory' }, button: 'Choose a folder…', asked: { type: 'directory', allowMultiple: false } },
    { given: { fileType: 'file' }, button: 'Choose a file…', asked: { type: 'file', allowMultiple: false } },
    { given: {}, button: 'Choose a file or a folder…', asked: { type: 'both', allowMultiple: false } },
  ])('chosen in the dialog is the answer: $button', async ({ given, button, asked }) => {
    await show(FilePickerInput, given);
    selectPath.mockResolvedValueOnce(null);
    await choose('button', button);
    expect(answers).toEqual([]);

    selectPath.mockResolvedValueOnce('/site');
    await choose('button', button);
    expect(selectPath).toHaveBeenLastCalledWith(asked);
    expect(answers).toEqual(['/site']);
  });

  it('can be several, beside those there are to begin with, but for one that is taken away', async () => {
    await show(FilePickerInput, { fileType: 'file', allowMultiple: true, modelValue: ['/a.md', '/b.md', '/c.md'] });
    await choose('button', 'Remove /a.md');
    selectPath.mockResolvedValueOnce(['/c.md', '/d.md']);
    await choose('button', 'Choose files…');
    expect(selectPath).toHaveBeenLastCalledWith({ type: 'file', allowMultiple: true });
    expect(answers).toEqual([['/b.md', '/c.md', '/d.md']]);
  });

  it('that is taken away leaves the keyboard where the next is, and at the end with the button that chooses', async () => {
    await show(FilePickerInput, { allowMultiple: true, modelValue: ['/a.md', '/b.md'] });
    await choose('button', 'Remove /a.md');
    expect(document.activeElement).toBe(byRole('button', 'Remove /b.md'));
    await choose('button', 'Remove /b.md');
    expect(document.activeElement).toBe(byRole('button', 'Choose files or folders…'));
  });

  it('that is proposed is taken with a press', async () => {
    await show(FilePickerInput, { fileType: 'directory', modelValue: '/site' });
    await choose('button', 'Submit');
    expect(answers).toEqual(['/site']);
  });

  it('is on its way until the chat says that it was answered, and can be chosen again when it asks again', async () => {
    const props = await show(FilePickerInput, { fileType: 'directory', disabled: false });
    selectPath.mockResolvedValue('/site');
    await choose('button', 'Choose a folder…');
    expect(byRole('button', 'Choose a folder…').ariaBusy ?? byRole('button', 'Choose a folder…').getAttribute('aria-busy')).toBe('true');
    props.disabled = true;
    await nextTick();
    props.disabled = false;
    await nextTick();
    await choose('button', 'Choose a folder…');
    expect(answers).toEqual(['/site', '/site']);
  });

  it('is not asked for where there is no dialog, and says so', async () => {
    vi.stubGlobal('electronAPI', undefined);
    const props = await show(FilePickerInput, { fileType: 'directory', disabled: false });
    expect(text()).toContain("The app's own window is needed to choose a folder");
    expect(buttons()).toEqual([]);
    props.disabled = true;
    await nextTick();
    expect(text().trim(), 'nothing is asked any more').toBe('');
  });
});

it.each([
  { block: ChoiceInput, given: { choices: [{ id: 'red', label: 'Red' }] }, response: 'red', said: 'It is Red' },
  { block: TextInput, given: {}, response: 'Ada', said: 'It is Ada' },
  { block: FilePickerInput, given: {}, response: '/site', said: 'It is /site' },
  { block: ProjectSelectInput, given: { projects: [] }, response: '/site', said: 'It is /site' },
])('says what an answer is where the message has words for it: $said', async ({ block, given, response, said }) => {
  await show(block, { ...given, disabled: true, response, displayText: 'It is' });
  expect(text().trim()).toBe(said);
});

describe('a project', () => {
  it('is answered with its first folder', async () => {
    const projects = [
      { name: 'Site', color: 'red', directories: ['/site', '/site-assets'] },
      { name: 'Nowhere yet', directories: [] },
    ];
    await show(ProjectSelectInput, { projects });
    expect(buttons()).toHaveLength(1);
    document.querySelector('button')!.click();
    expect(answers).toEqual(['/site']);
  });

  it('can not be chosen while there is none, and it says so', async () => {
    await show(ProjectSelectInput, { projects: [] });
    expect(text()).toContain('There is no project yet');
  });
});
