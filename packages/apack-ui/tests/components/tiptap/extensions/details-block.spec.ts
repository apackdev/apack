// @vitest-environment jsdom
// Text that is folded away under its summary: opened and closed by its button, and by its summary where it is only read
import { afterEach, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/vue-3';
import { byRole, press, unmountAll } from '@apackdev/sdk/testing/fe';
import { closeTexts, openText } from '../../../_support/text-editor.ts';

afterEach(() => {
  closeTexts();
  unmountAll();
});

const folded = (isOpen: boolean) =>
  `<details${isOpen ? ' open' : ''}><summary>More</summary><div data-type="detailsContent"><p>Within</p></div></details>`;
const isOpen = ({ view }: Editor) => view.dom.querySelector('[data-type="details"]')!.classList.contains('is-open');
const written = ({ state }: Editor) => state.doc.firstChild!.attrs.open;

it('is opened and closed by a button that says which it does, and written so', () => {
  const editor = openText(folded(true));
  expect([isOpen(editor), written(editor)]).toEqual([true, true]);
  const button = byRole('button', 'Collapse');
  expect(button.getAttribute('aria-expanded')).toBe('true');
  button.click();
  expect([isOpen(editor), written(editor)]).toEqual([false, false]);
  expect(byRole('button', 'Expand').getAttribute('aria-expanded')).toBe('false');
  byRole('button', 'Expand').click();
  expect([isOpen(editor), written(editor)]).toEqual([true, true]);
});

it('follows a change that comes another way, as undoing one', () => {
  const editor = openText(folded(true));
  byRole('button', 'Collapse').click();
  editor.commands.undo();
  expect(isOpen(editor)).toBe(true);
  byRole('button', 'Collapse');
});

it('takes the keys of its button for itself: they write nothing', async () => {
  const editor = openText(folded(true));
  byRole('button', 'Collapse').focus();
  await press('Enter');
  expect(isOpen(editor)).toBe(false);
  expect(editor.state.doc.firstChild!.textContent).toBe('MoreWithin');
  // And the next press finds it where it was
  expect(document.activeElement).toBe(byRole('button', 'Expand'));
});

it('opens by its summary too where the text is only read, and changes nothing in it', () => {
  const editor = openText(folded(false), { mode: 'viewer' });
  const changed = vi.fn();
  editor.on('update', changed);
  const summary = editor.view.dom.querySelector('summary')!;
  summary.click();
  expect(isOpen(editor)).toBe(true);
  summary.click();
  expect(isOpen(editor)).toBe(false);
  expect(changed).not.toHaveBeenCalled();
});

it('leaves its summary to be written in where the text is edited', () => {
  const editor = openText(folded(false));
  editor.view.dom.querySelector('summary')!.click();
  expect(isOpen(editor)).toBe(false);
});

it('leaves a link in its summary to open what it leads to', () => {
  const editor = openText(folded(false).replace('More', '<a href="https://example.com">More</a>'), { mode: 'viewer' });
  editor.view.dom.addEventListener('click', (event) => event.preventDefault());
  editor.view.dom.querySelector('a')!.click();
  expect(isOpen(editor)).toBe(false);
});
