// The packs as a window knows them, once the backend has told it that these are installed and run
import { createWindowPackCatalog, hostManifest } from '@apackdev/host/fe';
import type { PackManifest } from '@apackdev/sdk/framework';

export function catalogOf(...manifests: PackManifest[]) {
  const packs = [hostManifest, ...manifests].map((manifest) => ({ manifest, enabled: true }));
  const running = manifests.map((manifest) => ({ id: manifest.id, registrationId: `${manifest.id} runs`, manifest }));
  const catalog = createWindowPackCatalog(
    {
      catalog(tell) {
        tell({ packs, running });
        return () => {};
      },
      dslDefinitions: () => () => {},
    },
    hostManifest,
  );
  void catalog.connect();
  return catalog;
}
