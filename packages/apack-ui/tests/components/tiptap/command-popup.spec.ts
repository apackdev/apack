// @vitest-environment jsdom
// The commands a message can begin with, chosen from a list beside what is typed
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Editor } from '@tiptap/vue-3';
import { byRole, mount, press, settle, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import CommandSuggestionPopup from '../../../src/components/tiptap/CommandSuggestionPopup.vue';
import { commandSuggestionKey } from '../../../src/components/tiptap/extensions/command-suggestion.ts';
import { closeTexts, openText } from '../../_support/text-editor.ts';

const COMMANDS = [
  { name: 'commit', placeholder: 'What changed' },
  { name: 'review', placeholder: 'What to look at' },
];

let editor: Editor;
beforeEach(async () => {
  const shell = { at: 'running', data: { surfaceIds: [], commands: COMMANDS } };
  startFeTestRuntime({ stateSystem: { read: () => shell, subscribe: () => () => {} } as never });
  editor = openText('', { mode: 'input', variant: 'chat' });
  await mount(CommandSuggestionPopup, { editor });
  editor.view.focus();
});
afterEach(() => {
  unmountAll();
  closeTexts();
  stopFeTestRuntime();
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
