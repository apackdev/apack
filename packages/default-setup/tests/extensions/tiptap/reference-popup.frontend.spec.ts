// @vitest-environment jsdom
// What a `#` in a text can refer to, chosen from lists beside it: first a category, then something that is in it
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { Editor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import { ReferenceNode } from '@apackdev/ui/components/tiptap/extensions/reference-node';
import { resolveName } from '@apackdev/sdk/ids';
import type { ReferenceCatalogEntry } from '@apackdev/sdk/framework';
import type { ReferenceItem } from '@apackdev/sdk/fe/references';
import { byRole, mount, press, settle, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import { isSuggestionActive } from '../../../src/extensions/tiptap/active-suggestions.ts';
import { ReferenceSuggestion } from '../../../src/extensions/tiptap/reference-suggestion.ts';
import ReferenceSuggestionPopup from '../../../src/extensions/tiptap/ReferenceSuggestionPopup.vue';

const featureRef = resolveName('garden', 'reference-test');
const NOTES: ReferenceItem[] = [
  { id: 'Note-1', label: 'Bread', shortCode: 'NOT-1', type: 'note' },
  { id: 'Note-2', label: 'Wine', shortCode: 'NOT-2', type: 'note' },
];
const icon = () => null;
const declaration: ReferenceCatalogEntry['declaration'] = {
  types: {
    note: { category: 'notes', icon: 'File', svgElements: [] },
    talk: { category: 'talks', icon: 'File', svgElements: [] },
  },
  categories: {
    notes: { label: 'Notes', icon: 'File', useItems: '' },
    talks: { label: 'Open threads', icon: 'File', useItems: '' },
  },
};

let editor: Editor;
beforeEach(async () => {
  const useItems = { notes: () => ref(NOTES), talks: () => ref<ReferenceItem[]>([]) };
  const categories = Object.entries(useItems).map(
    ([id, use]) => [id, { featureRef, binding: { label: id, icon, useItems: use } }] as const,
  );
  const types = Object.entries(declaration.types).map(
    ([id, { category }]) => [id, { featureRef, binding: { category, icon, svgElements: [] } }] as const,
  );
  startFeTestRuntime({
    catalog: {
      status: () => 'ready',
      references: () => [{ packId: 'reference-test', featureRef, origin: 'native', enabled: true, declaration }],
      subscribe: () => () => {},
    } as never,
    packs: {
      referenceTypes: () => new Map(types),
      referenceCategories: () => new Map(categories),
      onChanged: () => () => {},
    } as never,
  });
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: [StarterKit, ReferenceNode, ReferenceSuggestion],
  });
  // Nothing is laid out here, so where the text is has to be given
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ left: 100, right: 100, top: 400, bottom: 420 });
  await mount(ReferenceSuggestionPopup, { editor });
  editor.view.focus();
});
afterEach(() => {
  unmountAll();
  editor.destroy();
  stopFeTestRuntime();
});

async function type(text: string) {
  editor.view.dispatch(editor.state.tr.insertText(text));
  await settle();
}
const listed = () =>
  Array.from(document.querySelectorAll('[role="option"] .truncate:first-of-type'), (option) => option.textContent!.trim());

it('leads from a category to what is in it, and writes that as a reference', async () => {
  await type('See #');
  byRole('listbox', 'Reference categories');
  expect(listed()).toEqual(['Notes', 'Open threads']);
  await press('Enter');
  byRole('listbox', 'Notes');
  expect([editor.getText(), listed()]).toEqual(['See #notes:', ['Bread', 'Wine']]);

  await type('win');
  expect(listed()).toEqual(['Wine']);
  await press('Enter');
  expect(listed()).toEqual([]);
  expect(editor.getJSON().content![0]!.content).toEqual([
    { type: 'text', text: 'See ' },
    { type: 'reference', attrs: { refType: 'note', refId: 'Note-2', shortCode: 'NOT-2', label: 'Wine' } },
    { type: 'text', text: ' ' },
  ]);
});

it('takes a category that is typed in full, also one of two words', async () => {
  await type('#open');
  expect(listed()).toEqual(['Open threads']);
  await type('threads:');
  expect(byRole('status', 'No matching items')).toBeDefined();
});

it('leads back to the categories, by its heading and by Backspace', async () => {
  await type('#notes:');
  await press('Backspace');
  expect([editor.getText(), listed()]).toEqual(['#', ['Notes', 'Open threads']]);
  await type('notes:');
  document.querySelector('[role="presentation"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  await settle();
  expect([editor.getText(), listed()]).toEqual(['#', ['Notes', 'Open threads']]);
});

const pressElsewhere = async () => {
  document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await settle();
};

it.each([
  ['Escape', () => press('Escape')],
  ['a press elsewhere', pressElsewhere],
])('leaves what was typed as text with %s, and what is typed on', async (_how, close) => {
  await type('See #no');
  await close();
  expect([editor.getText(), listed()]).toEqual(['See #no', []]);
  await type('tes:');
  expect([editor.getText(), listed()]).toEqual(['See #notes:', []]);
  // Also where text before it moves it
  editor.view.dispatch(editor.state.tr.insertText('Do ', 1));
  await type('b');
  expect(listed()).toEqual([]);
});

it('opens again for another sign, and for one that is written anew', async () => {
  await type('#no');
  await press('Escape');
  await type(' #');
  expect(listed()).toEqual(['Notes', 'Open threads']);
  editor.commands.setContent('<p>#</p>');
  editor.commands.setTextSelection(2);
  await settle();
  expect(listed()).toEqual(['Notes', 'Open threads']);
  await press('Escape');
  editor.commands.setTextSelection({ from: 1, to: 2 });
  await type('#');
  expect(listed()).toEqual(['Notes', 'Open threads']);
});

// The editor asks, so that Escape closes the list and nothing else
it('tells the editor whether a list is open', async () => {
  expect(isSuggestionActive(editor.state)).toBe(false);
  await type('#');
  expect(isSuggestionActive(editor.state)).toBe(true);
  await type(' ');
  expect(isSuggestionActive(editor.state)).toBe(false);
});

it('says nothing where the letters after the sign are meant for something else, or are code', async () => {
  await type('#colour');
  expect(document.querySelector('.z-popover')).toBeNull();
  editor.commands.setContent('<pre><code>a </code></pre>');
  editor.commands.setTextSelection(3);
  await type('#');
  expect(document.querySelector('.z-popover')).toBeNull();
});
