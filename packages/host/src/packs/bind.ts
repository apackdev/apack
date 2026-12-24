// A pack's code, bound to what the app was told of the pack before any of that code ran.
import { contentAppliers } from '@apackdev/sdk/content';
import type { Pack } from '@apackdev/sdk/define';
import { registrationOf, type PackManifest, type PackRegistration } from '@apackdev/sdk/framework';

/**
 * What a pack registers: its facts from its manifest, and the code that `pack.ts` defines under the same names. Throws,
 * naming the place, when one of the two has a name the other hasn't.
 */
export const bindPack = (manifest: PackManifest, pack: Pack): PackRegistration => ({
  ...registrationOf(pack, manifest),
  appliers: contentAppliers(manifest.content),
});
