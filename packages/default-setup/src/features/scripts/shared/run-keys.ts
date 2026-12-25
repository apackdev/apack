// The keys that run what is open on a page. A code editor would begin a line with them, so the page hears them first.
import { watch, type Ref } from 'vue';
import { asPressed, shortcutOf, type Shortcut } from '@apackdev/sdk/utils/pure';

/** Runs it on the keys its command has now, wherever the focus is in `page` */
export function useRunKeys(page: Readonly<Ref<HTMLElement | null>>, shortcut: () => Shortcut | undefined, run: () => void): void {
  const hear = (event: KeyboardEvent) => {
    const keys = shortcut();
    if (!keys || shortcutOf(event) !== asPressed(keys)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) run();
  };
  watch(page, (element) => element?.addEventListener('keydown', hear, { capture: true }));
}
