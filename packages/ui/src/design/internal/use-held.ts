import { computed, shallowRef, type WritableComputedRef } from 'vue';

/**
 * Something about a component that whoever draws it may hold, such as whether it is open: what it is given wins, and
 * with nothing given it is kept here. Either way `tell` says each change.
 */
export function useHeld<T>(given: () => T | undefined, tell: (value: T) => void, first: T): WritableComputedRef<T> {
  const own = shallowRef(first);
  return computed({
    get: () => given() ?? own.value,
    set: (value) => {
      own.value = value;
      tell(value);
    },
  });
}
