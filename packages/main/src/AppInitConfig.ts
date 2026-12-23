/** Where the app's other two builds are, which `packages/entry-point.mjs` says */
export type AppInitConfig = {
  preload: { path: string };
  /** The directory of the built pages, or the address of the dev server that serves them */
  renderer: { directory: string } | URL;
};
