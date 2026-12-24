// What the packs feature is asked to do, and what a window follows of it. A leaf that the window's code reads too.
import type { PackContentPreview } from '@apackdev/sdk/content';
import type { CatalogPack, PackManifest } from '@apackdev/sdk/framework';
import type { ContentOffer, ImportResult } from '@apackdev/sdk/utils';
import type { LoadedPackEntry } from '../../packs/layout-types.ts';

/** A pack's version as the app ships it */
export interface AppPackSourceSummary {
  id: string;
  name: string;
  version: string;
  /** Which build it is, for asking to have exactly that one installed */
  sourceRevision: string;
}

/** An item of a pack's content that the user changed, and that the pack has changed or dropped since */
export interface PackContentOffer extends ContentOffer {
  /** Its content key, which is what deciding about it names */
  key: string;
  label: string;
}

/** An installed pack: what it says of itself, what the app has recorded of it, and what is wrong with it */
export interface InstalledPackSummary {
  id: string;
  /** Its id, for one whose build can't be read */
  name: string;
  /** None where its build can't be read */
  manifest?: PackManifest;
  dir: string;
  enabled: boolean;
  /** Whether a start of the app brings it to the version the app ships */
  updatesWith: 'app' | 'user';
  installedAt?: string;
  installedFrom?: string;
  availableVersion?: string;
  updateCheckError?: string;
  /** The app's version, for a pack that updates with the app and has another */
  appUpdate?: AppPackSourceSummary;
  /** Why the app's own version of it can't be used, for a pack that updates with the app */
  appSourceProblem?: string;
  /** Why it doesn't run, although it is on */
  loadProblem?: string;
  /** What the user has to decide about its content */
  contentOffers: PackContentOffer[];
  /** What they decided to keep as they changed it */
  contentKept: Array<Pick<PackContentOffer, 'key' | 'label'>>;
}

/** `follow('host/packs', 'list')`: the packs as the page of Settings about them shows them */
export interface PackListView {
  packs: InstalledPackSummary[];
  /** The packs that come with the app, which one that is installed can be restored or updated from */
  appPackSources: AppPackSourceSummary[];
  appPackSourceProblems: { id: string; message: string }[];
}

/**
 * `follow('host/packs', 'catalog')`: the packs there are, and which of them run. What a window is built from, so it leaves
 * out what only a page or an editor reads: `follow('host/help', 'catalog')`, `follow('host/packs', 'dslDefinitions')`
 */
export interface PackCatalogUpdate {
  packs: readonly CatalogPack[];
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
      /** What becomes of items that are there already: they are replaced, unless it says otherwise */
      mode?: 'keep-existing' | 'replace-on-collision' | 'wipe-and-replace';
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
