import type { Editor } from '@tiptap/vue-3';
import type { EditorView } from '@tiptap/pm/view';
import { createLogger } from '@apackdev/sdk/events';
import { notify } from '@apackdev/sdk/fe';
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

const TEXT_GONE = 'The text was closed or reloaded before saving finished. Try again.';
const NOT_SAVED = 'Reading or saving failed. Try again.';

/**
 * Adds an image to the text. Answers why it isn't in there, in words that hold for several images too, or nothing where
 * it is.
 *
 * The editor is taken from `getEditor` again after every await, never held across one.
 *
 * An upload outlives the editor that started it, and the editor is replaced whenever a pack's editor
 * contributions change (`internal/use-contributed-editor.ts`). Writing to the replaced one is **silently
 * lost**: a destroyed editor's `view` is a stub that reports `isDestroyed: false`, so ProseMirror's own guard
 * does not fire, the transaction applies to detached state, and nothing throws. The image simply never
 * appears. Abandoning the upload is the honest outcome — the document it was meant for is gone — so the one
 * thing this must not do is abandon it quietly.
 */
async function uploadAndInsertImage(
  file: File,
  getEditor: () => Editor | undefined,
  entityId: string,
  pos?: number,
): Promise<string | undefined> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) return 'Only PNG, JPEG, GIF and WebP images can be added.';
  if (file.size > MAX_IMAGE_SIZE) return 'Images can be up to 10 MB.';
  const editor = getEditor();
  if (!editor) return TEXT_GONE;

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
      return TEXT_GONE;
    }
    removeUploadPlaceholder(editor.view, id);

    if (!url) return NOT_SAVED;

    if (pos !== undefined) {
      editor
        .chain()
        .focus()
        .insertContentAt(pos, { type: 'image', attrs: { src: url } })
        .run();
    } else {
      editor.chain().focus().setImage({ src: url }).run();
    }
    return undefined;
  } catch (err) {
    URL.revokeObjectURL(previewUrl);
    // Same reason as above: the placeholder belongs to an editor that may no longer be the one on screen
    if (getEditor() === editor) removeUploadPlaceholder(editor.view, id);
    logger.error('Failed to upload image', err instanceof Error ? err : new Error(String(err)));
    return NOT_SAVED;
  }
}

/** Tells the user in one notice how many of the images that were given at once aren't in the text, and why */
async function tellLeftOut(adding: Promise<string | undefined>[]): Promise<void> {
  const problems = (await Promise.all(adding)).filter((problem) => problem !== undefined);
  if (problems.length === 0) return;
  const [left, all] = [problems.length, adding.length];
  const what = all === 1 ? 'the image' : left === all ? `${all} images` : `${left} of ${all} images`;
  notify({ kind: 'warning', title: `Couldn't add ${what}`, text: [...new Set(problems)].join(' ') });
}

/** `getEntityId` answers what the images of the text are kept with, or nothing where it takes none */
export function createImageHandlers(getEditor: () => Editor | undefined, getEntityId: () => string | undefined) {
  function add(event: Event, files: (File | null)[], pos?: number): boolean {
    const entityId = getEntityId();
    const images = files.filter((file) => file !== null && file.type.startsWith('image/')) as File[];
    if (!entityId || images.length === 0) return false;
    event.preventDefault();
    void tellLeftOut(images.map((image) => uploadAndInsertImage(image, getEditor, entityId, pos)));
    return true;
  }

  return {
    handlePaste: (_view: unknown, event: ClipboardEvent) =>
      add(
        event,
        Array.from(event.clipboardData?.items ?? [], (item) => item.getAsFile()),
      ),
    handleDrop: (view: EditorView, event: DragEvent) =>
      add(event, Array.from(event.dataTransfer?.files ?? []), view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos),
  };
}
