// What the list and the board leave out, and what is selected in the list, as this window has them.
import { computed } from 'vue';
import { useState } from '#generated/state-fe.ts';
import { FIRST_FILTER, type ListFilter } from '../state/catalog.ts';

export function useListFilter() {
  const { child } = useState('threads');
  const { state: catalog, send } = useState(() => child('catalog'));
  return {
    filter: computed(() => catalog.value?.data.filter ?? FIRST_FILTER),
    selection: computed(() => catalog.value?.data.selection ?? []),
    change: (change: Partial<ListFilter>) => send({ type: 'SET_FILTER', change }),
    clear: () => send({ type: 'CLEAR_FILTER' }),
    select: (ids: readonly string[]) => send({ type: 'SELECT_THREADS', ids: [...ids] }),
  };
}
