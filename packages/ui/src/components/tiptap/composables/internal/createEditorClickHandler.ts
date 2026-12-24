import { openLink } from '@apackdev/sdk/fe';

export function createEditorClickHandler(emit: { imageClick: (src: string) => void }) {
  return (_view: unknown, _pos: number, event: MouseEvent) => {
    // A click alone puts the cursor there: with Cmd or Ctrl it opens what is under it
    if (!(event.ctrlKey || event.metaKey)) return false;
    const target = event.target as HTMLElement;
    const img = target.closest('img');
    if (img?.src) {
      emit.imageClick(img.src);
      return true;
    }
    const href = target.closest('a')?.getAttribute('href');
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
