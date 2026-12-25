// What a pack is once it is built, and what an app may believe of one. Everything here reads or compares plain data, so it
// runs anywhere: no file, no Node module and no code of a pack.
export { FRONTEND_ENTRY, GENERATED_DIR, PACK_FILE, PACK_LAYOUT, PACK_LAYOUT_VERSION, type PackIntegrity } from './layout.ts';
export {
  _snapshotFormatMismatch,
  PACK_SNAPSHOT_FORMAT,
  parseManifest,
  parseSnapshot,
  type PackSnapshot,
  type SnapshotFormatMismatch,
} from './read.ts';
export { isHostCompatible } from './host-compatibility.ts';
