// A message that begins with a slash command. One the user wrote as a page is said in its place. Any other goes out by its
// name, for the agent or a flow to carry out
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { PageCommand } from '#features/pages/views.ts';
import type { PageId } from '#features/pages/entities.ts';
import type { MessageReferences } from '#features/threads/be/types.ts';
import type { Written } from '#features/threads/fe/chat/composables/useSaying.ts';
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
  page('goal', { content: 'Mine' }),
  page('sum-up', {
    description: 'In a few lines',
    content: 'Sum up $ARGUMENTS, in this [Style](apack-ref://page/Document-style)',
    references: [STYLE],
  }),
];

let said: { text: string; command?: string; references?: MessageReferences }[];
beforeEach(async () => {
  said = [];
  const say = async ({ references, ...written }: Written) => {
    said.push({ ...written, references: await references });
    return true;
  };
  await openChatInput({ say }, PAGES);
});
afterEach(closeChatInput);

async function type(text: string) {
  const { editor } = document.querySelector<TiptapEditorHTMLElement>('.ProseMirror')!;
  editor!.view.focus();
  editor!.view.dispatch(editor!.state.tr.insertText(text));
  await settle();
}

it('is one of the agent’s, of the flows or of the pages, and a name that two have is listed once', async () => {
  await type('/');
  const listed = Array.from(document.querySelectorAll('[role="option"]'), (option) => option.textContent!.trim());
  expect(listed).toEqual(['/goalWork until it is reached', '/pr2md', '/instructions', '/greet', '/sum-upIn a few lines']);
});

it('says what the page says, with what was typed after its name and with what it refers to', async () => {
  await type('/sum-up the last week');
  await press('Enter');
  const context = [{ refType: 'page', refId: 'Document-style', shortCode: '', label: 'Style' }];
  await expect
    .poll(() => said)
    .toEqual([{ text: 'Sum up the last week, in this [Style](apack-ref://page/Document-style)', references: { context } }]);
});

it.each([
  ['a page without a text', '/greet everybody', 'greet', 'everybody'],
  ['one the agent has, though a page is called the same', '/goal Be short', 'goal', 'Be short'],
])('goes out by its name: %s', async (_which, typed, command, text) => {
  await type(typed);
  await press('Enter');
  await expect.poll(() => said).toEqual([{ command, text }]);
});

it('goes out as words where it is no command', async () => {
  await type('/nothing of the kind');
  await press('Enter');
  await expect.poll(() => said).toEqual([{ text: '/nothing of the kind' }]);
});
