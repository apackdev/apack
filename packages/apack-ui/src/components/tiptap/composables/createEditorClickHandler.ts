import { openLink } from '@apackdev/sdk/fe';

type ClickEmit = {
  noteLinkClick: (noteId: string) => void;
  imageClick: (src: string) => void;
};

export function createEditorClickHandler(emit: ClickEmit) {
  return (_view: unknown, _pos: number, event: MouseEvent) => {
    // Sub-document links open on regular click (no modifier needed)
    const subDocumentEl = (event.target as HTMLElement).closest('.sub-document-link');
    if (subDocumentEl) {
      const noteId = subDocumentEl.getAttribute('data-note-id');
      if (noteId) {
        emit.noteLinkClick(noteId);
        return true;
      }
    }
    // document:// inline links also open on regular click (no modifier needed)
    const anchor = (event.target as HTMLElement).closest('a');
    const href = anchor?.getAttribute('href');
    if (href?.startsWith('document://')) {
      emit.noteLinkClick(href.slice('document://'.length));
      return true;
    }
    // Cmd+click on image → open lightbox
    if (event.metaKey || event.ctrlKey) {
      const img = (event.target as HTMLElement).closest('img');
      if (img?.src) {
        emit.imageClick(img.src);
        return true;
      }
    }
    // Other links require ctrl/cmd+click in editor mode
    if (!(event.ctrlKey || event.metaKey)) return false;
    if (!href) return false;
    const url = /^https?:\/\//.test(href) ? href : `https://${href}`;
    openLink(url);
    return true;
  };
}

export function createViewerClickHandler(emit: { imageClick: (src: string) => void; openLink?: (href: string) => void }) {
  // DOM clicks also cover repeated clicks that ProseMirror classifies as double/triple clicks.
  return (_view: unknown, event: MouseEvent) => {
    // Links open on regular click in viewer mode
    const anchor = (event.target as HTMLElement).closest('a');
    const href = anchor?.getAttribute('href');
    if (href) {
      event.preventDefault();
      if (emit.openLink) emit.openLink(href);
      else {
        const url = /^https?:\/\//.test(href) ? href : `https://${href}`;
        openLink(url);
      }
      return true;
    }
    const img = (event.target as HTMLElement).closest('img');
    if (img?.src) {
      event.preventDefault();
      emit.imageClick(img.src);
      return true;
    }
    return false;
  };
}
