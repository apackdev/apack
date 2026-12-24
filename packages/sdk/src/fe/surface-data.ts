// What the SDK and the app read of a surface by its ref. A component reads its own with `useState`, which a search across
// everything has no component to call it in.
import { onScopeDispose, shallowReadonly, shallowRef, type Ref } from 'vue';
import { boundFeHost } from '../runtime/fe-host.ts';

/** @internal What `read` answers of the surface's data, until the calling scope is disposed. Undefined while there is no such surface */
export function _useSurfaceData<Data, T>(ref: string, read: (data: Data) => T): Readonly<Ref<T | undefined>> {
  const { stateSystem } = boundFeHost();
  const now = () => {
    const surface = stateSystem.read({ ref }) as { readonly data: Data } | undefined;
    return surface && read(surface.data);
  };
  const value = shallowRef(now());
  onScopeDispose(
    stateSystem.subscribe((changed) => {
      if (changed.includes(ref)) value.value = now();
    }),
  );
  return shallowReadonly(value);
}
