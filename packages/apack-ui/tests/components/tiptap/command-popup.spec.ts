// @vitest-environment jsdom
// The commands a message can begin with, chosen from a list beside what is typed
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Editor } from '@tiptap/vue-3';
import { byRole, mount, press, settle, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import CommandSuggestionPopup from '../../../src/components/tiptap/CommandSuggestionPopup.vue';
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

it('leaves what was typed as it is with Escape', async () => {
  await type('/re');
  await press('Escape');
  expect(listed()).toEqual([]);
  expect(editor.getText()).toBe('/re');
});

it('takes back what was typed once something else is pressed', async () => {
  await type('/re');
  document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await settle();
  expect(listed()).toEqual([]);
  expect(editor.getText()).toBe('');
});
