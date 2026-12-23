import { computed, getCurrentScope, onScopeDispose, shallowRef, type ComputedRef } from 'vue';
import { selectCatalogDeclarations } from '../framework/catalog-selection.ts';
import type { DslCatalogEntry } from '../framework/catalog-view.ts';
import { boundFeHost } from '../runtime/fe-host.ts';

/**
 * What the packs declare for the editor of each kind of script, with the built text of its types, which a window is sent
 * when it first asks for one. A pack that is disabled counts too, since what was saved is still to be read; a kind that
 * several packs declare is left out. It follows the catalog until the calling scope is disposed.
 */
export function useDslDeclarations(): ComputedRef<readonly DslCatalogEntry[]> {
  if (!getCurrentScope()) throw new Error('useDslDeclarations requires an active Vue effect scope');
  const { catalog } = boundFeHost();
  const revision = shallowRef(0);
  onScopeDispose(
    catalog.subscribe(() => {
      revision.value++;
    }),
  );
  return computed(() => {
    void revision.value;
    return selectCatalogDeclarations(catalog.dsl());
  });
}
