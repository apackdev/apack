// The packs as this window holds them: what each says of itself and which of them run.
import { onScopeDispose, readonly, shallowRef } from 'vue';
import { createWindowPackCatalog, HOST, hostManifest } from '@apackdev/host/fe';
import { followHost } from '@/runtime/followed';

export const windowCatalog = createWindowPackCatalog(
  { catalog: followHost(HOST.packs, 'catalog'), dslDefinitions: followHost(HOST.packs, 'dslDefinitions') },
  hostManifest,
);

/** Every pack there is, with what it says of itself, for as long as the calling scope runs */
export function useWindowPacks() {
  const packs = shallowRef(windowCatalog.packs());
  onScopeDispose(
    windowCatalog.subscribe(() => {
      packs.value = windowCatalog.packs();
    }),
  );
  return readonly(packs);
}
