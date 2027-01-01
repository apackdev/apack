// @vitest-environment jsdom
// What can be written at a place in a text, chosen while the text keeps the focus
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { byRole, mount, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import SuggestionList from '../../../src/components/tiptap/SuggestionList.vue';

const FRUIT = ['Apple', 'Banana', 'Cherry'].map((label) => ({ id: label.toLowerCase(), label }));

let editor: Editor;
beforeEach(() => {
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: [StarterKit],
    content: '<p>a # b</p>',
  });
  editor.commands.setTextSelection(4);
  // The element's own `focus` leaves the cursor at the start until later, which a busy machine takes for somebody's choice
  editor.view.focus();
  // Nothing is laid out here, so where the text is and how large the list is are given
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ left: 100, right: 100, top: 400, bottom: 420 });
});
afterEach(() => {
  unmountAll();
  editor.destroy();
  vi.restoreAllMocks();
});

async function list(given: { items?: typeof FRUIT; note?: string; heading?: string; start?: string } = {}) {
  const heard = { choose: vi.fn(), back: vi.fn(), close: vi.fn() };
  const props = reactive({
    editor,
    at: 3,
    label: 'Fruit',
    none: 'No fruit',
    items: FRUIT,
    ...given,
    onChoose: heard.choose,
    onBack: heard.back,
    onClose: heard.close,
  });
  await mount(SuggestionList, props);
  return { ...heard, props };
}
const marked = () => document.querySelector('[aria-selected="true"]')?.textContent?.trim();
/** What a screen reader is told to read, the focus being in the text */
const read = () => document.getElementById(editor.view.dom.getAttribute('aria-activedescendant') ?? '')?.textContent?.trim();

it('goes through what it lists with the arrow keys, which leave the cursor where it is', async () => {
  await list();
  expect([marked(), read()]).toEqual(['Apple', 'Apple']);
  await press('ArrowUp');
  expect(marked()).toBe('Apple');
  await press('ArrowDown');
  await press('ArrowDown');
  await press('ArrowDown');
  expect([marked(), read()]).toEqual(['Cherry', 'Cherry']);
  expect(editor.state.selection.from).toBe(4);
  expect(document.activeElement).toBe(editor.view.dom);
});

it.each(['Enter', 'Tab'])('writes the marked one with %s, and nothing else', async (key) => {
  const { choose } = await list();
  await press('ArrowDown');
  await press(key);
  expect(choose.mock.calls).toEqual([[FRUIT[1]]]);
  expect(editor.getText()).toBe('a # b');
});

it('takes the arrow to the right for it at the end of a line only, where it has nothing else to do', async () => {
  const { choose } = await list();
  await press('ArrowRight');
  expect(choose).not.toHaveBeenCalled();
  editor.commands.setTextSelection(6);
  await press('ArrowRight');
  expect(choose.mock.calls).toEqual([[FRUIT[0]]]);
});

it('begins at the one it is told to, which is brought into view', async () => {
  const shown = vi.spyOn(Element.prototype, 'scrollIntoView');
  await list({ start: 'cherry' });
  expect([marked(), read()]).toEqual(['Cherry', 'Cherry']);
  expect(shown.mock.contexts.map((row) => (row as Element).textContent?.trim())).toEqual(['Cherry']);
});

it('leaves the mark on what it is on as more comes, wherever that is then, and brings it into view', async () => {
  const { props, choose } = await list({ items: FRUIT.slice(0, 2) });
  await press('ArrowDown');
  const shown = vi.spyOn(Element.prototype, 'scrollIntoView');
  props.items = [FRUIT[2]!, ...FRUIT.slice(0, 2)];
  await settle();
  expect([marked(), read()]).toEqual(['Banana', 'Banana']);
  expect(shown.mock.contexts.map((row) => (row as Element).textContent?.trim())).toEqual(['Banana']);
  await press('Enter');
  expect(choose.mock.calls).toEqual([[FRUIT[1]]]);
  // One that is gone leaves it to the first
  props.items = FRUIT.slice(2);
  await settle();
  expect([marked(), read()]).toEqual(['Cherry', 'Cherry']);
});

it('goes to the one it is told to begin at as that comes, unless the mark was put on another', async () => {
  const { props } = await list({ items: FRUIT.slice(0, 2) });
  const begins = { start: 'cherry', items: [FRUIT[2]!, ...FRUIT.slice(0, 2)] };
  Object.assign(props, begins);
  await settle();
  expect([marked(), read()]).toEqual(['Cherry', 'Cherry']);
  Object.assign(props, { start: undefined, items: FRUIT.slice(0, 2) });
  await settle();
  await press('ArrowDown');
  Object.assign(props, begins);
  await settle();
  expect([marked(), read()]).toEqual(['Banana', 'Banana']);
});

it('begins again at its start once something else is typed, and from there on leaves the mark where it is put', async () => {
  const { props } = await list();
  await press('ArrowDown');
  await press('ArrowDown');
  editor.view.dispatch(editor.state.tr.insertText('a'));
  props.items = [...FRUIT];
  await settle();
  expect([marked(), read()]).toEqual(['Apple', 'Apple']);
  await press('ArrowDown');
  props.items = [...FRUIT];
  await settle();
  expect([marked(), read()]).toEqual(['Banana', 'Banana']);
});

it('says below what it lists what else there is to say of that, and in the place of saying that there is nothing', async () => {
  const said = () => Array.from(document.querySelectorAll('[role="status"]'), (line) => line.textContent!.trim());
  const { props } = await list();
  expect(said()).toEqual([]);
  props.note = 'Looking for more…';
  await settle();
  expect(said()).toEqual(['Looking for more…']);
  props.items = [];
  await settle();
  expect(said()).toEqual(['Looking for more…']);
});

it('says so when there is nothing to list, and keeps Enter from the text', async () => {
  const { choose } = await list({ items: [] });
  expect(document.querySelector('[role="status"]')?.textContent).toBe('No fruit');
  expect(read()).toBeUndefined();
  await press('Enter');
  expect(choose).not.toHaveBeenCalled();
  expect(editor.state.doc.childCount).toBe(1);
});

it('is left with Escape, and by a press anywhere but in it', async () => {
  const { close, choose, back } = await list({ heading: 'Food' });
  await press('Escape');
  expect(close.mock.calls).toEqual([['escape']]);
  const pressOn = (element: Element) => element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  pressOn(byRole('option', 'Cherry'));
  pressOn(document.querySelector('[role="presentation"]')!);
  expect(back).toHaveBeenCalledOnce();
  expect(choose.mock.calls).toEqual([[FRUIT[2]]]);
  expect(close).toHaveBeenCalledOnce();
  pressOn(document.body);
  expect(close.mock.calls).toEqual([['escape'], ['press']]);
});

it('stands over the place it is about, or under it when only there is room', async () => {
  const box = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 224, 200));
  const { props } = await list();
  const panel = byRole('listbox', 'Fruit').parentElement!;
  const at = () => [panel.style.left, panel.style.top];
  expect(at()).toEqual(['100px', '194px']);
  box.mockReturnValue(new DOMRect(0, 0, 224, 420));
  // It is measured again for what it lists then
  window.innerHeight = 900;
  props.items = [...FRUIT];
  await press('Shift');
  expect(at()).toEqual(['100px', '426px']);
  // And for what is said below that
  box.mockReturnValue(new DOMRect(0, 0, 224, 220));
  props.note = 'Looking for more…';
  await press('Shift');
  expect(at()).toEqual(['100px', '174px']);
});

it('leaves nothing behind for a screen reader', async () => {
  await list();
  unmountAll();
  expect(editor.view.dom.hasAttribute('aria-activedescendant')).toBe(false);
  expect(editor.view.dom.hasAttribute('aria-controls')).toBe(false);
});
