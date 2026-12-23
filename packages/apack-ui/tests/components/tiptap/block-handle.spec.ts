// @vitest-environment jsdom
// The handle beside a block, reached with Tab rather than by hovering the block it acts on
import { afterEach, expect, it } from 'vitest';
import { Editor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import TiptapBlockMenu from '../../../src/components/tiptap/TiptapBlockMenu.vue';

let editor: Editor;
afterEach(() => {
  unmountAll();
  editor.destroy();
});

async function handleAt(text: string, content = '<p>one</p><p>two</p><p>three</p>') {
  const element = document.body.appendChild(document.createElement('div'));
  element.className = 'tiptap-editor';
  editor = new Editor({ element, extensions: [StarterKit], content });
  editor.state.doc.descendants((node, pos) => {
    if (node.text === text) editor.commands.setTextSelection(pos);
  });
  await mount(TiptapBlockMenu, { editor });
}
const blocks = () => editor.getText({ blockSeparator: ' ' });

it('moves the block the cursor is in with the arrow keys', async () => {
  await handleAt('two');
  byRole('button', 'Move block (up and down arrow keys)').focus();

  await press('ArrowDown');
  expect(blocks()).toBe('one three two');
  await press('ArrowUp');
  await press('ArrowUp');
  expect(blocks()).toBe('two one three');
  // At the top there is nowhere further to go
  await press('ArrowUp');
  expect(blocks()).toBe('two one three');
});

it('moves a block that is selected whole', async () => {
  await handleAt('one', '<p>one</p><hr><p>two</p>');
  const order = () => editor.state.doc.children.map((node) => node.textContent || node.type.name);
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'horizontalRule') editor.commands.setNodeSelection(pos);
  });
  byRole('button', 'Move block (up and down arrow keys)').focus();

  await press('ArrowDown');

  // The editor keeps an empty paragraph after a last block that holds no text
  expect(order()).toEqual(['one', 'two', 'horizontalRule', 'paragraph']);
});
