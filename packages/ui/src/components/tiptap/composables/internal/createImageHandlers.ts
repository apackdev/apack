import type { Editor } from '@tiptap/vue-3';
import type { EditorView } from '@tiptap/pm/view';
import { createLogger } from '@apackdev/sdk/events';
import { addUploadPlaceholder, removeUploadPlaceholder } from '../../extensions/internal/image-upload-placeholder.ts';

const logger = createLogger('tiptap-image-upload');

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const MAX_IMAGE_SIZE = 10 * 1024 * 1024; // 10MB

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(',')[1]); // strip data URI prefix
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

let placeholderCounter = 0;

/**
 * The editor is taken from `getEditor` again after every await, never held across one.
 *
 * An upload outlives the editor that started it, and the editor is replaced whenever a pack's editor
 * contributions change (`internal/use-contributed-editor.ts`). Writing to the replaced one is **silently
 * lost**: a destroyed editor's `view` is a stub that reports `isDestroyed: false`, so ProseMirror's own guard
 * does not fire, the transaction applies to detached state, and nothing throws. The image simply never
 * appears. Abandoning the upload is the honest outcome — the document it was meant for is gone — so the one
 * thing this must not do is abandon it quietly.
 */
async function uploadAndInsertImage(file: File, getEditor: () => Editor | undefined, entityId: string | undefined, pos?: number) {
  const editor = getEditor();
  if (!editor || !entityId) return false;
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) return false;
  if (file.size > MAX_IMAGE_SIZE) return false;

  const insertPos = pos ?? editor.state.selection.from;
  const id = `upload-${++placeholderCounter}`;
  const previewUrl = URL.createObjectURL(file);

  addUploadPlaceholder(editor.view, id, insertPos, previewUrl);

  try {
    const base64 = await fileToBase64(file);
    const url = await window.electronAPI?.media.upload(entityId, base64, file.type);
    URL.revokeObjectURL(previewUrl);
    if (getEditor() !== editor) {
      logger.warn('An image finished uploading after its editor was replaced, so it was not inserted', { file: file.name });
      return false;
    }
    removeUploadPlaceholder(editor.view, id);

    if (!url) return false;

    if (pos !== undefined) {
      editor
        .chain()
        .focus()
        .insertContentAt(pos, { type: 'image', attrs: { src: url } })
        .run();
    } else {
      editor.chain().focus().setImage({ src: url }).run();
    }
    return true;
  } catch (err) {
    URL.revokeObjectURL(previewUrl);
    // Same reason as above: the placeholder belongs to an editor that may no longer be the one on screen
    if (getEditor() === editor) removeUploadPlaceholder(editor.view, id);
    logger.error('Failed to upload image', err instanceof Error ? err : new Error(String(err)));
    return false;
  }
}

export function createImageHandlers(getEditor: () => Editor | undefined, getEntityId: () => string | undefined, isDisabled: () => boolean) {
  return {
    handlePaste: (_view: unknown, event: ClipboardEvent) => {
      if (isDisabled()) return false;
      const items = event.clipboardData?.items;
      if (!items) return false;

      let handled = false;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (!file) continue;
          if (!handled) {
            event.preventDefault();
            handled = true;
          }
          uploadAndInsertImage(file, getEditor, getEntityId());
        }
      }
      return handled;
    },
    handleDrop: (view: EditorView, event: DragEvent) => {
      if (isDisabled()) return false;
      const files = event.dataTransfer?.files;
      if (!files?.length) return false;

      let handled = false;
      for (const file of files) {
        if (file.type.startsWith('image/')) {
          if (!handled) {
            event.preventDefault();
            handled = true;
          }
          const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
          uploadAndInsertImage(file, getEditor, getEntityId(), coords?.pos);
        }
      }
      return handled;
    },
  };
}
