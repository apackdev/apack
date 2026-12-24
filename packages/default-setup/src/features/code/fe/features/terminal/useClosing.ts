import { computed } from 'vue';
import { X } from 'lucide-vue-next';
import { useState } from '#generated/fe.ts';
import { asksBeforeClosing } from './closing.ts';

/** What closes terminals, for each menu and button that offers it. Its name says with "…" that the person is asked before */
export function useClosing() {
  const { child } = useState('code');
  const { state, send } = useState(() => child('terminal'));
  const more = computed(() => (asksBeforeClosing(state.value?.data.settings) ? '…' : ''));
  const closing = (name: string, ids: readonly string[]) => ({
    label: `${name}${more.value}`,
    icon: X,
    danger: true,
    run: () => send({ type: 'terminal.CLOSE', ids }),
  });
  return {
    closing: (id: string) => closing('Close terminal', [id]),
    /** Those there are as it is chosen: one that comes while the person is asked was no part of the question */
    closingAll: () => closing('Close all terminals', state.value?.data.terminals.map(({ id }) => id) ?? []),
  };
}
