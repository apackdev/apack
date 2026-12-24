// A message that begins with a slash command. One the user wrote as a page is said in its place. Any other goes out by its
// name, for an agent or a flow to carry out
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { PageCommand } from '#features/pages/views.ts';
import type { PageId } from '#features/pages/entities.ts';
import { settle } from '@apackdev/sdk/testing/fe';
import { closeChatInput, openChatInput } from '../../../_support/chat-input.ts';
import { press } from '../../../_support/page.ts';

const STYLE = { type: 'page', id: 'Document-style', label: 'Style' };
const page = (name: string, more: Partial<PageCommand> = {}): PageCommand => ({
  id: `Document-${name}` as PageId,
  name,
  content: '',
  references: [],
  ...more,
});
const PAGES = [
  page('greet'),
  page('instructions', { content: 'Mine' }),
  page('sum-up', {
    description: 'In a few lines',
    content: 'Sum up $ARGUMENTS, in this [Style](apack-ref://page/Document-style)',
    references: [STYLE],
  }),
];

let sent: unknown[][];
beforeEach(async () => {
  sent = [];
  const hear =
    (kind: string) =>
    (...given: unknown[]) =>
      void sent.push([kind, ...given]);
  await openChatInput({ 'onSend-message': hear('message'), 'onSend-command': hear('command') }, PAGES);
});
afterEach(closeChatInput);

async function type(text: string) {
  const { editor } = document.querySelector<TiptapEditorHTMLElement>('.ProseMirror')!;
  editor!.view.focus();
  editor!.view.dispatch(editor!.state.tr.insertText(text));
  await settle();
}

it('is one of the app’s or one of the pages, and a name that both have is listed once', async () => {
  await type('/');
  const listed = Array.from(document.querySelectorAll('[role="option"]'), (option) => option.textContent!.trim());
  expect(listed).toEqual(expect.arrayContaining(['/pr2md', '/greet', '/sum-upIn a few lines']));
  expect(listed.filter((name) => name === '/instructions')).toHaveLength(1);
});

it('says what the page says, with what was typed after its name and with what it refers to', async () => {
  await type('/sum-up the last week');
  await press('Enter');
  const context = [{ refType: 'page', refId: 'Document-style', shortCode: '', label: 'Style' }];
  await expect
    .poll(() => sent)
    .toEqual([['message', 'Sum up the last week, in this [Style](apack-ref://page/Document-style)', { context }]]);
});

it.each([
  ['a page without a text', '/greet everybody', 'greet', 'everybody'],
  ['one the app has, though a page is called the same', '/instructions Be short', 'instructions', 'Be short'],
])('goes out by its name: %s', async (_which, typed, name, text) => {
  await type(typed);
  await press('Enter');
  await expect.poll(() => sent).toEqual([['command', name, text, {}]]);
});
