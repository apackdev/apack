import { vi } from 'vitest';
import { Editor } from '@tiptap/vue-3';
import { createExtensions } from '../../src/components/tiptap/extensions.ts';

const opened: Editor[] = [];

/**
 * A text editor in the page, with what the app's own of that kind has. Nothing is laid out in jsdom, so where its text is has
 * to be given: what stands beside the text asks for it, and so does the text when it scrolls
 */
export function openText(content: string, kind: Parameters<typeof createExtensions>[0] = { mode: 'editor' }): Editor {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: createExtensions(kind),
    content,
    editable: kind.mode !== 'viewer',
  });
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ left: 100, right: 100, top: 400, bottom: 420 });
  opened.push(editor);
  return editor;
}

/** A spec does it after each test, once what it drew beside them is gone */
export function closeTexts(): void {
  for (const editor of opened.splice(0)) editor.destroy();
}
