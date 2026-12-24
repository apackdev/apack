import { computed, ref } from 'vue';
import { storage } from '../../state/shared.ts';

const KEY = 'chat-sent-history';
/** How many of them are kept */
const MOST = 100;

/**
 * The texts that were sent before, which the arrow keys go through as they do in a terminal: `show` puts one where the
 * user writes. One that was cleared comes back a step after the newest.
 */
export function useSentHistory(show: (text: string) => void) {
  const sent = read();
  /** The one that is shown */
  const at = ref<number>();
  let cleared = '';
  let isShowing = false;

  function showAt(index: number | undefined, text: string) {
    isShowing = true;
    show(text);
    isShowing = false;
    at.value = index;
  }

  return {
    isShown: computed(() => at.value !== undefined),

    showPrevious() {
      const index = Math.max((at.value ?? sent.length) - 1, 0);
      if (sent.length > 0) showAt(index, sent[index]);
    },

    showNext() {
      if (at.value !== undefined) {
        const index = at.value + 1;
        if (index < sent.length) showAt(index, sent[index]);
        else showAt(undefined, '');
      } else if (cleared) {
        showAt(undefined, cleared);
        cleared = '';
      }
    },

    /** The text changed, which leaves the one that was shown where it was the user who changed it */
    changed() {
      if (!isShowing) at.value = undefined;
    },

    /** Clears what is written */
    clear(written: string) {
      showAt(undefined, '');
      cleared = written;
    },

    remember(text: string) {
      at.value = undefined;
      cleared = '';
      if (!text) return;
      sent.push(text);
      sent.splice(0, sent.length - MOST);
      storage.set(KEY, JSON.stringify(sent));
    },
  };
}

function read(): string[] {
  try {
    const kept: unknown = JSON.parse(storage.get(KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((text) => typeof text === 'string') : [];
  } catch {
    return [];
  }
}
