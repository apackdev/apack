// @vitest-environment jsdom
// What can be done with the picture that is selected in a text
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { Editor } from '@tiptap/vue-3';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import TiptapImageBubbleMenu from '../../../src/components/tiptap/TiptapImageBubbleMenu.vue';
import { closeTexts, openText } from '../../_support/text-editor.ts';

let editor: Editor;
afterEach(() => {
  unmountAll();
  closeTexts();
});

async function open(src: string) {
  const onViewImage = vi.fn();
  editor = openText(`<img src="${src}"><p>after</p>`);
  await mount(TiptapImageBubbleMenu, { editor, onViewImage });
  await nextTick();
  editor.view.focus();
  editor.commands.setNodeSelection(0);
  await vi.waitFor(() => byRole('toolbar', 'Image'));
  return onViewImage;
}
const picture = () => editor.view.dom.querySelector('img')!;
const slider = () => document.querySelector<HTMLInputElement>('[role="toolbar"] input[type="range"]');

function slide(percent: number, isLetGo: boolean) {
  slider()!.value = String(percent);
  slider()!.dispatchEvent(new Event('input', { bubbles: true }));
  if (isLetGo) slider()!.dispatchEvent(new Event('change', { bubbles: true }));
}

it('shows the picture large', async () => {
  const onViewImage = await open('https://example.com/a.png');
  byRole('button', 'View image').click();
  expect(onViewImage.mock.calls).toEqual([['https://example.com/a.png']]);
});

it('makes the picture as wide as the slider says, and writes that once it is let go', async () => {
  await open('https://example.com/a.png?w=50');
  expect(slider()).toBeNull();
  byRole('button', 'Resize image').click();
  await nextTick();
  expect(slider()!.value).toBe('50');

  const written = vi.fn();
  editor.on('update', written);
  slide(75, false);
  expect(picture().style.width).toBe('75%');
  expect(written).not.toHaveBeenCalled();
  slide(80, true);
  expect(written).toHaveBeenCalledOnce();
  expect(picture().getAttribute('src')).toBe('https://example.com/a.png?w=80');
  expect(picture().style.width).toBe('80%');
});

it('takes the picture out of the text', async () => {
  await open('https://example.com/a.png');
  byRole('button', 'Delete image').click();
  expect(editor.view.dom.querySelector('img')).toBeNull();
  expect(editor.getText()).toContain('after');
});

it('gives the text the focus back with Escape', async () => {
  await open('https://example.com/a.png');
  byRole('button', 'View image').focus();
  await press('Escape');
  await vi.waitFor(() => expect(document.activeElement).toBe(editor.view.dom));
});
