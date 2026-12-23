// @vitest-environment jsdom
// The lists the bubble menu opens, which take the arrow keys while they are open, over text that is typed over
import { afterEach, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { Editor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import { mount, unmountAll } from '@apackdev/sdk/testing/fe';
import BubbleMenuColorSelector from '../../../src/components/tiptap/bubble-menu/BubbleMenuColorSelector.vue';
import BubbleMenuNodeSelector from '../../../src/components/tiptap/bubble-menu/BubbleMenuNodeSelector.vue';

let editor: Editor;
afterEach(() => {
  unmountAll();
  editor.destroy();
});

it.each([
  ['text style', BubbleMenuNodeSelector],
  ['color', BubbleMenuColorSelector],
])('closes the %s list when the text it is for is typed over', async (_, selector) => {
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: [StarterKit],
    content: '<p>one two</p>',
  });
  editor.commands.setTextSelection({ from: 1, to: 4 });
  const root = await mount(selector, { editor });
  const opener = root.querySelector<HTMLElement>('[aria-expanded]')!;
  opener.click();
  await nextTick();
  expect(opener.getAttribute('aria-expanded')).toBe('true');

  editor.view.dispatch(editor.state.tr.insertText('x'));
  await nextTick();

  expect(opener.getAttribute('aria-expanded')).toBe('false');
});
