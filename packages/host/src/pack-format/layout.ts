/** The file at a pack's root whose default export defines it (`definePack`). A folder that has one is a pack's source */
export const PACK_FILE = 'pack.ts';

/** Where the modules are that are generated for a pack, from its root. Its typed doors are among them */
export const GENERATED_DIR = 'src/__generated__';

/** The generated module by which a window enters the pack's frontend. A pack without one has no frontend */
export const FRONTEND_ENTRY = `${GENERATED_DIR}/frontend.ts`;

/** Where things are in a build of a pack, which is what `dist/`, an archive and an installed pack are alike */
export const PACK_LAYOUT = {
  /** What the pack says of itself */
  manifest: 'apack.json',
  /** What else there is to read of it without running it */
  snapshot: 'snapshot.json',
  /** What the build is, and each of its files with its hash */
  integrity: 'integrity.json',
  runtimeDir: 'runtime',
  runtimeEntry: 'runtime/index.cjs',
  feEntry: 'runtime/fe.js',
  feStyles: 'runtime/fe.css',
  contentDir: 'runtime/content',
  documentsDir: 'runtime/documents',
  workersDir: 'runtime/workers',
} as const;

/**
 * The version of this layout, which a build states and the app compares: one that puts its files elsewhere would lack
 * something and nobody would hear of it. It moves with a path above once there are packs that aren't built with the app
 * they are installed in.
 */
export const PACK_LAYOUT_VERSION = 2;

export interface PackIntegrity {
  formatVersion: number;
  id: string;
  version: string;
  hostVersion?: string;
  sdkVersion?: string;
  /** Where its source is, for a pack that was archived from a repository */
  provenance?: { repo?: string; commit?: string };
  /** sha256 of every file in the pack except integrity.json, keyed by pack-relative path. */
  files: Record<string, string>;
}
