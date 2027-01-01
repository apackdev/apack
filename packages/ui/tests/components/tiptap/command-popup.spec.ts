// @vitest-environment jsdom
// The commands a message can begin with, chosen from a list beside what is typed
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Editor } from '@tiptap/vue-3';
import { shallowReactive } from 'vue';
import { byRole, mount, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import CommandSuggestionPopup from '../../../src/components/tiptap/CommandSuggestionPopup.vue';
import { commandIn, commandSuggestionKey, type SlashCommand } from '../../../src/components/tiptap/extensions/command-suggestion.ts';
import { closeTexts, openText } from '../../_support/text-editor.ts';

let editor: Editor;
let props: { editor: Editor; commands: SlashCommand[]; note?: string; onOpen: (isOpen: boolean) => void };
/** What was said of the list: that it is open, or not */
let states: boolean[];
beforeEach(async () => {
  editor = openText('', { mode: 'input', variant: 'chat', commands: () => props.commands });
  states = [];
  const onOpen = (isOpen: boolean) => void states.push(isOpen);
  props = shallowReactive({ editor, commands: [{ name: 'commit' }, { name: 'review' }], onOpen });
  await mount(CommandSuggestionPopup, props);
  editor.view.focus();
});
afterEach(() => {
  unmountAll();
  closeTexts();
});

async function type(text: string) {
  editor.view.dispatch(editor.state.tr.insertText(text));
  await settle();
}
const listed = () => Array.from(document.querySelectorAll('[role="option"]'), (option) => option.textContent!.trim());

it('lists the commands once a message begins with a slash, and those that hold what is typed after it', async () => {
  await type('a /');
  expect(listed()).toEqual([]);
  editor.commands.clearContent();
  await type('/');
  byRole('listbox', 'Commands');
  expect(listed()).toEqual(['/commit', '/review']);
  await type('v');
  expect(listed()).toEqual(['/review']);
  // One that comes while they are listed is among them
  props.commands = [...props.commands, { name: 'invite' }];
  await settle();
  expect(listed()).toEqual(['/review', '/invite']);
});

it('has the one that is typed whole first, then those that begin with it, and the others after them', async () => {
  props.commands = ['preview', 'Review-all', 'review', 'code-review', 'commit'].map((name) => ({ name }));
  await type('/');
  expect(listed()).toEqual(['/preview', '/Review-all', '/review', '/code-review', '/commit']);
  await type('revi');
  expect(listed()).toEqual(['/Review-all', '/review', '/preview', '/code-review']);
  await type('ew');
  expect(listed()).toEqual(['/review', '/Review-all', '/preview', '/code-review']);
});

it('says as it opens and closes, so that others can be looked for, and what there is to say of that below them', async () => {
  const note = () => document.querySelector('[role="status"]')?.textContent?.trim();
  await type('a ');
  expect(states).toEqual([false]);
  editor.commands.clearContent();
  await type('/');
  await type('re');
  expect([states, note()]).toEqual([[false, true], undefined]);
  props.note = 'Looking for more…';
  await settle();
  expect([listed(), note()]).toEqual([['/review'], 'Looking for more…']);
  await press('Enter');
  expect(states, 'one is chosen').toEqual([false, true, false]);
  editor.commands.clearContent();
  await type('/');
  await press('Escape');
  expect(states).toEqual([false, true, false, true, false]);
});

it('says what each one does and whose it is, and after the one that is chosen what to write there', async () => {
  props.commands = [
    { name: 'commit', description: 'Commits what changed', usage: '[message]', detail: 'Git' },
    { name: 'review', description: 'Looks at what changed' },
  ];
  await type('/');
  expect(listed()).toEqual(['/commitCommits what changedGit', '/reviewLooks at what changed']);
  await press('Enter');
  const asked = () => editor.view.dom.querySelector('[data-command-placeholder]')?.getAttribute('data-command-placeholder');
  expect(asked()).toBe('[message]');
  await type('all of it');
  expect(asked()).toBeUndefined();
  editor.commands.clearContent();
  await type('/review ');
  expect(asked()).toBe('Looks at what changed');
});

it('writes the one that is chosen, and closes', async () => {
  await type('/re');
  await press('Enter');
  expect(editor.getText()).toBe('/review ');
  expect(listed()).toEqual([]);
  // What is written after it is the message
  await type('the last change');
  expect(editor.getText()).toBe('/review the last change');
});

it('writes it over all of the name that is typed, wherever the cursor is in it', async () => {
  await type('/revi');
  editor.commands.setTextSelection(3);
  await press('Enter');
  expect(editor.getText()).toBe('/review ');
});

const pressElsewhere = async () => {
  document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await settle();
};
const chosen = () => commandSuggestionKey.getState(editor.state)!.selectedCommand?.name;

it.each([
  ['Escape', () => press('Escape')],
  ['a press elsewhere', pressElsewhere],
])('leaves what was typed as text with %s, and what is typed on', async (_how, close) => {
  await type('/re');
  await close();
  expect([editor.getText(), listed()]).toEqual(['/re', []]);
  await type('view');
  expect([editor.getText(), listed()]).toEqual(['/review', []]);
  await type(' it');
  expect([editor.getText(), chosen()]).toEqual(['/review it', undefined]);
});

it('takes one that is typed in full with a press elsewhere, as on the button that sends it', async () => {
  await type('/review');
  await pressElsewhere();
  expect([editor.getText(), chosen(), listed()]).toEqual(['/review ', 'review', []]);
  expect(commandIn(editor)).toEqual({ command: { name: 'review' }, text: '' });
});

it('marks the one that is typed in full, also where it comes only once others are listed', async () => {
  props.commands = [{ name: 'pr2md' }];
  await type('/pr');
  props.commands = [...props.commands, { name: 'pr' }];
  await settle();
  await press('Enter');
  expect(chosen()).toBe('pr');
});

it('opens again for a slash that is written anew', async () => {
  await type('/re');
  await press('Escape');
  editor.view.dispatch(editor.state.tr.delete(1, 2));
  editor.view.dispatch(editor.state.tr.insertText('/', 1));
  await settle();
  expect(listed()).toEqual(['/review']);
  // Also one that is typed over it
  await press('Escape');
  editor.commands.setTextSelection({ from: 1, to: 4 });
  await type('/');
  expect(listed()).toEqual(['/commit', '/review']);
  // And for a text that is put in its place
  await press('Escape');
  editor.commands.setContent('/commit all of it');
  expect(chosen()).toBe('commit');
});

it('answers what is written after a command, whatever its name would be in Markdown', async () => {
  const command = { name: 'fix_the_*one*' };
  props.commands = [command];
  await type('/fix_the_*one');
  expect(commandIn(editor)).toBeUndefined();
  await type('* ');
  expect(commandIn(editor)).toEqual({ command, text: '' });
  await type('that is broken');
  editor.commands.setTextSelection({ from: 21, to: 23 });
  editor.commands.toggleBold();
  editor.chain().setTextSelection(editor.state.doc.content.size).splitBlock().insertContent('and this').splitBlock().run();
  expect(commandIn(editor)).toEqual({ command, text: 'that **is** broken\n\nand this' });
});

// As it does when it is pasted, or is a message sent before
it.each(['all of it', '/usr/lib', 'https://example.com/lib and more'])('takes a command that comes whole, before %s', (text) => {
  editor.commands.setContent(`/review ${text}`);
  expect(commandIn(editor)).toEqual({ command: { name: 'review' }, text });
});

it('makes a command that is chosen text again with Escape', async () => {
  await type('/review it');
  expect(chosen()).toBe('review');
  await press('Escape');
  await type(' now');
  expect([editor.getText(), chosen()]).toEqual(['/review it now', undefined]);
});

it('keeps what is in the message where a space before its command is dropped', async () => {
  await type('/review **it** now');
  editor.commands.setTextSelection({ from: 9, to: 11 });
  editor.commands.toggleBold();
  const before = editor.getHTML();
  editor.view.dispatch(editor.state.tr.insertText(' ', 1));
  expect(editor.getHTML()).toBe(before);
});

it('says nothing in code, or for a path', async () => {
  await type('/usr/lib');
  expect(listed()).toEqual([]);
  editor.commands.setContent('```\n/\n```');
  editor.commands.setTextSelection(2);
  await settle();
  expect([editor.isActive('codeBlock'), listed()]).toEqual([true, []]);
});
