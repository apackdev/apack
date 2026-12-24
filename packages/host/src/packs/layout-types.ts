import type { PackManifest } from '@apackdev/sdk/framework';

/** A pack whose code runs, as the windows are told of it */
export interface LoadedPackEntry {
  id: string;
  /** Made anew each time the pack's code is registered, so a window tells a pack that was started again from the one it knew */
  registrationId: string;
  /** What its running code was bound to, which a window binds its frontend to */
  manifest: PackManifest;
  /** Which build of it runs. The app's own pack has none */
  buildRevision?: string;
  /** Its frontend and its styles, for a pack that has them, in its folder */
  feEntry?: string;
  feStyles?: string;
  /** Where `apack pack dev` serves its frontend from source */
  developmentBaseUrl?: string;
}
