import { computed, ref, type Ref } from 'vue';

/** How many rows a page of the keyboard is */
const PAGE = 20;

/**
 * Rows the keyboard takes as one thing: Tab reaches one of them, and the arrows go to the others. Each of the `count`
 * rows in `list` is marked `data-row`. The row itself takes the focus, or what `inRow` selects in it.
 */
export function useRowKeys(list: Readonly<Ref<HTMLElement | null>>, count: () => number, inRow = '') {
  const active = ref(0);
  const rows = () => [...(list.value?.querySelectorAll('[data-row]') ?? [])];

  function rowOf(at: EventTarget | null): number | undefined {
    const row = (at as Element | null)?.closest('[data-row]');
    return row ? rows().indexOf(row) : undefined;
  }

  return {
    /** The number of the row that something is in */
    rowOf,
    /** The row that Tab reaches: the one the keys were on, or the first when there are fewer now */
    tabStop: computed(() => (active.value < count() ? active.value : 0)),
    onFocus: (event: FocusEvent) => {
      active.value = rowOf(event.target) ?? active.value;
    },
    /** Goes where the key leads from the row that has the focus. Whether it was a key that leads somewhere */
    move(event: KeyboardEvent): boolean {
      const at = rowOf(event.target);
      if (at === undefined || !(event.target as Element).matches(inRow || '[data-row]')) return false;
      if (event.altKey || event.ctrlKey || event.metaKey) return false;
      const last = count() - 1;
      const to = {
        ArrowDown: at + 1,
        ArrowUp: at - 1,
        PageDown: at + PAGE,
        PageUp: at - PAGE,
        Home: 0,
        End: last,
      }[event.key];
      if (to === undefined) return false;
      const row = rows()[Math.min(Math.max(to, 0), last)];
      const target = inRow ? row?.querySelector<HTMLElement>(inRow) : (row as HTMLElement | undefined);
      target?.focus();
      // One that is seen in part the browser leaves where it is
      target?.scrollIntoView({ block: 'nearest' });
      event.preventDefault();
      return true;
    },
  };
}
