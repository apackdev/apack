// What the packs feature is asked to do, and what a window follows of it. A leaf that the window's code reads too.
import type { PackContentPreview } from '@apackdev/sdk/content';
import type { ImportResult } from '@apackdev/sdk/utils';
import type { DeclaredPacks } from '../../packs/catalog-types.ts';
import type { LoadedPackEntry } from '../../packs/layout-types.ts';
import type { AppPackSourceSummary, InstalledPackSummary } from '../../packs/registry.ts';

/** `follow('host/packs', 'list')`: the packs as the page of Settings about them shows them */
export interface PackListView {
  packs: InstalledPackSummary[];
  /** What the app itself ships, which a pack can be restored or updated from */
  appPackSources: AppPackSourceSummary[];
  appPackSourceProblems: { id: string; message: string }[];
}

/**
 * `follow('host/packs', 'catalog')`: what the packs declare, and which of them run. What a window is built from, so it
 * leaves out the definitions that only an editor reads: `follow('host/packs', 'dslDefinitions')` has those
 */
export interface DeclaredPacksView extends DeclaredPacks {
  running: LoadedPackEntry[];
}

/** A pack as an operation left it */
interface PackPlaced {
  packId: string;
  version: string;
}

/** `busy`: another operation holds the pack. `refused`: it was not done, or was done with a problem the message states */
type PackRefusal = 'busy' | 'refused';

/** One item of a pack's content, by its content key */
interface ContentItem {
  packId: string;
  key: string;
}

export type PacksAsks = {
  install: { args: { packSlug: string; sourceKind?: string; sha256?: string }; answer: PackPlaced; refuses: PackRefusal };
  /** Puts the user's own version where an app default is */
  replace: {
    args: { packId: string; packSlug: string; sourceKind?: string; sha256?: string };
    answer: PackPlaced;
    refuses: PackRefusal;
  };
  /** Puts the version the app ships back, enabled */
  restore: { args: { packId: string; sourceRevision: string }; answer: PackPlaced; refuses: PackRefusal };
  uninstall: { args: { packId: string }; answer: void; refuses: PackRefusal };
  /** Moves an app-managed pack to the version the app ships now */
  updateFromApp: { args: { packId: string; sourceRevision: string }; answer: PackPlaced; refuses: PackRefusal };
  /** Moves a pack to its newest release where it came from */
  update: { args: { packId: string }; answer: PackPlaced; refuses: PackRefusal };
  toggleEnabled: { args: { packId: string }; answer: { enabled: boolean }; refuses: PackRefusal };
  /** Reads the packs directory again, for a pack put there or taken away by hand */
  refresh: { args: {}; answer: void };
  checkForUpdates: { args: {}; answer: void };

  previewContent: { args: { directory: string }; answer: PackContentPreview; refuses: 'refused' };
  importContent: {
    args: {
      directory: string;
      /** Per content entry, `null` for all of its items or the names of some. One that is not named is imported whole */
      include?: Record<string, string[] | null>;
      mode?: 'keep-existing' | 'replace-on-collision' | 'wipe-and-replace';
      restartBrain?: boolean;
    };
    answer: { result: Record<string, ImportResult>; errors: string[] };
    refuses: 'refused';
  };
  /** Writes the pack's version of one item over the user's: the version they were offered, or the shipped one back */
  restoreContentItem: { args: ContentItem; answer: void; refuses: 'refused' };
  /** Keeps the user's own item against the version they were offered, which is not offered again */
  dismissContentOffer: { args: ContentItem; answer: void };
  /** Deletes an item the pack no longer ships */
  deleteContentItem: { args: ContentItem; answer: void };

  /** The window that asks has loaded a pack's frontend, so the pack's systems may start talking to it */
  clientReady: { args: { packId: string; registrationId: string }; answer: void; refuses: 'refused' };

  /** `apack pack dev`: loads the pack's rebuilt files */
  devReload: { args: { packId: string }; answer: void; refuses: PackRefusal | 'forbidden' };
  /** `apack pack dev`: installs the build in a pack's own directory */
  devInstall: { args: { root: string }; answer: { packId: string }; refuses: PackRefusal | 'forbidden' };
};
