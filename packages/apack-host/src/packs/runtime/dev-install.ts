import { resolveAppEnvironment } from '@apackdev/sdk/env';
import { HOST_PACK_ID } from '@apackdev/sdk/ids';
import type { PackRegistry } from '../registry.ts';
import { installPackFromLocal } from '../installer.ts';
import { PackBusyError } from '../operation-claims.ts';
import type { PackBusTarget } from './lifecycle.ts';
import { beginPlacement } from './placement.ts';

/**
 * Installs a development build from a pack's source directory and starts it, for `apack pack dev`. The app copies the
 * files and loads the runtime itself, under its claim on the pack id, so no install, toggle or reload in the Packs view
 * can load a half-copied build.
 *
 * The install is the user's own copy, as a CLI install is: an app default installed this way becomes a
 * user-managed fork. A disabled pack's files and declarations are replaced without starting it.
 */
export async function installDevPack(
  registry: PackRegistry,
  packRoot: string,
  bus: PackBusTarget,
): Promise<{ id: string; dir: string }> {
  using claims = new DisposableStack();
  const placement = beginPlacement(registry, bus);
  const { id, dir } = await installPackFromLocal(packRoot, resolveAppEnvironment().packsDir, {
    ...placement.options,
    beforePlace(manifest) {
      if (manifest.id === HOST_PACK_ID) throw new Error('The host is not an installable pack');
      registry.catalog.assertPackSettings(manifest);
      const claim = registry.claimPackOperation(manifest.id);
      if (!claim) throw new PackBusyError(manifest.id);
      claims.use(claim);
    },
  });
  placement.start(`${id} was installed`);
  return { id, dir };
}
