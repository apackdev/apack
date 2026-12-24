// @vitest-environment jsdom
// Words looked for in the text of an editor, from the key that opens the bar to the text having the focus again
import { afterEach, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/vue-3';
import { byRole, mount, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import TiptapSearchBar from '../../../src/components/tiptap/TiptapSearchBar.vue';
import { closeTexts, openText } from '../../_support/text-editor.ts';

let editor: Editor;
afterEach(() => {
  unmountAll();
  closeTexts();
});

async function open(content: string) {
  editor = openText(content);
  await mount(TiptapSearchBar, { editor });
  editor.view.focus();
  await press('f', { metaKey: true });
  await settle();
}
const field = () => byRole('searchbox', 'Find in text') as HTMLInputElement;
const place = () => document.querySelector('[role="search"]')!.textContent!.trim();
const found = () =>
  Array.from(editor.view.dom.querySelectorAll('.search-highlight'), (match) => match.classList.contains('search-highlight-current'));

async function write(words: string) {
  field().value = words;
  field().dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

it('goes from match to match, and around', async () => {
  await open('<p>one cat</p><p>Cat two</p>');
  expect(document.activeElement).toBe(field());
  await write('cat');
  expect([place(), found()]).toEqual(['1 of 2', [true, false]]);
  await press('Enter');
  expect([place(), found()]).toEqual(['2 of 2', [false, true]]);
  await press('Enter');
  expect(place()).toBe('1 of 2');
  await press('Enter', { shiftKey: true });
  expect(place()).toBe('2 of 2');
});

it('says how many there are as the text changes under it', async () => {
  await open('<p>one cat</p>');
  await write('cat');
  editor.commands.insertContentAt(1, 'cat ');
  await settle();
  expect(place()).toBe('1 of 2');
});

it('closes with Escape, marks nothing any more and leaves the text to be written in', async () => {
  await open('<p>one cat</p>');
  await write('cat');
  await press('Escape');
  expect(document.querySelector('[role="search"]')).toBeNull();
  expect(found()).toEqual([]);
  await vi.waitFor(() => expect(document.activeElement).toBe(editor.view.dom));
});
