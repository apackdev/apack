// @vitest-environment jsdom
// The handle beside a block, reached with Tab rather than by hovering the block it acts on
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, provide } from 'vue';
import { Editor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import { EXTRA_BLOCK_ITEMS_KEY, type BlockItem } from '@apackdev/sdk/fe';
import { byRole, mount, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import TiptapBlockMenu from '../../../src/components/tiptap/TiptapBlockMenu.vue';

let editor: Editor;
afterEach(() => {
  unmountAll();
  editor.destroy();
});

/** Puts the cursor in the block that says `text`, or in the last one, with the handle beside it */
async function handleAt(text: string, content = '<p>one</p><p>two</p><p>three</p>', more: BlockItem[] = []) {
  const element = document.body.appendChild(document.createElement('div'));
  element.className = 'tiptap-editor';
  editor = new Editor({ element, extensions: [StarterKit], content });
  editor.commands.setTextSelection(editor.state.doc.content.size);
  editor.state.doc.descendants((node, pos) => {
    if (node.text === text) editor.commands.setTextSelection(pos);
  });
  const Page = defineComponent(() => {
    provide(EXTRA_BLOCK_ITEMS_KEY, more);
    return () => h(TiptapBlockMenu, { editor });
  });
  await mount(Page);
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

describe('a block that is added', () => {
  async function add(kind: string) {
    byRole('button', 'Add block').focus();
    await press('Enter');
    await settle();
    byRole('menuitem', kind).focus();
    await press('Enter');
    await settle();
  }

  it('takes the empty line it is asked for at', async () => {
    await handleAt('', '<p>one</p><p></p>');
    await add('Heading 2');
    expect(editor.getHTML()).toMatch(/^<p>one<\/p><h2><\/h2>/);
    // And is written in at once
    await vi.waitFor(() => expect(document.activeElement).toBe(editor.view.dom));
    expect(editor.isActive('heading', { level: 2 })).toBe(true);
  });

  it('gets a line of its own after one with text in it', async () => {
    await handleAt('one', '<p>one</p><p>two</p>');
    await add('Quote');
    expect(editor.getHTML()).toBe('<p>one</p><blockquote><p></p></blockquote><p>two</p>');
    expect(editor.isActive('blockquote')).toBe(true);
  });

  it('goes to the block that was pointed at, wherever the cursor is', async () => {
    await handleAt('one', '<p>one</p><p>two</p><p>three</p>');
    editor.view.dom.children[1]!.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    await add('Text');
    expect(editor.getHTML()).toBe('<p>one</p><p>two</p><p></p><p>three</p>');
  });

  it('changes nothing until it is chosen', async () => {
    await handleAt('one', '<p>one</p><p>two</p>');
    byRole('button', 'Add block').focus();
    await press('Enter');
    await settle();
    await press('Escape');
    await settle();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(editor.getHTML()).toBe('<p>one</p><p>two</p>');
  });

  it('is one of those the page has first, before the text has its own', async () => {
    const command = vi.fn();
    await handleAt('', '<p></p>', [{ label: 'Page', icon: () => null, command }]);
    byRole('button', 'Add block').focus();
    await press('Enter');
    await settle();
    expect(document.querySelector('[role="menuitem"]')?.textContent?.trim()).toBe('Page');
    byRole('menuitem', 'Page').focus();
    await press('Enter');
    await settle();
    expect(command).toHaveBeenCalledExactlyOnceWith(editor);
  });

  it('can be a reference, which begins with its sign', async () => {
    await handleAt('', '<p></p>');
    await add('Reference');
    expect(editor.getText()).toBe('#');
  });
});
