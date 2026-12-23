// The keys of a whole page, such as the one that saves what is on it.
import { watch, type Ref } from 'vue';
import { hotkeyOf, matchesHotkey } from '@apackdev/sdk/fe';
import type { Shortcut } from '@apackdev/sdk/utils/pure';

/**
 * Hears these keys wherever the focus is in `page`, and before what has it does: a code editor has uses of its own for some.
 * One that answers `false` leaves the key to what has the focus. The page should take the focus itself (`tabindex="-1"`),
 * or a press beside a field leaves nothing that hears them.
 */
export function usePageKeys(
  page: Readonly<Ref<HTMLElement | null>>,
  keys: Readonly<Partial<Record<Shortcut, () => boolean | void>>>,
): void {
  const hear = (event: KeyboardEvent) => {
    const pressed = (Object.keys(keys) as Shortcut[]).find((shortcut) => matchesHotkey(event, hotkeyOf(shortcut)));
    if (!pressed || keys[pressed]!() === false) return;
    event.preventDefault();
    event.stopPropagation();
  };
  watch(page, (element) => element?.addEventListener('keydown', hear, { capture: true }));
}
