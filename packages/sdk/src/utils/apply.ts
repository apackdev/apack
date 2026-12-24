import * as fs from 'fs';
import * as path from 'path';
import { boundHost } from '../runtime/host-runtime.ts';
import { _parseContentIndex, CONTENT_INDEX_FILE, type ContentIndex } from '../content/content-index.ts';
import type { ApplyRecord, ContentSelection, ImportMode, ImportResult } from './apply-types.ts';

export { applyRecord } from './apply-types.ts';
export type {
  AppliedItem,
  ApplyContext,
  ApplyRecord,
  ApplyResult,
  ContentApplier,
  ContentSelection,
  ImportMode,
  ImportResult,
} from './apply-types.ts';

/** The content keys a registered pack has appliers for (its registration's `appliers`): the only keys an import of its content can touch */
export function registeredContentKeys(packId: string): string[] {
  return boundHost()
    .packs.appliers(packId)
    .map((applier) => applier.key);
}

/** @internal The index of a directory of compiled content */
export const _readContentIndex = (compiledDir: string): ContentIndex =>
  _parseContentIndex(JSON.parse(fs.readFileSync(path.join(compiledDir, CONTENT_INDEX_FILE), 'utf8')));

/**
 * The pack that compiled a content directory, from its content.json. Content keys start with it, so two
 * packs' records with the same entry key and identity write an entity each.
 */
export function contentPackId(compiledDir: string): string {
  return _readContentIndex(compiledDir).packId;
}

/** Writes a pack's compiled content, with the appliers of the registered pack that its content.json names */
export function importCompiledContent(options: {
  compiledDir: string;
  include?: Record<string, ContentSelection | undefined>;
  mode?: ImportMode;
  applied?: ApplyRecord;
  verbose?: boolean;
}): Record<string, ImportResult> {
  const log = options.verbose ? console.log.bind(console) : () => {};
  const result: Record<string, ImportResult> = {};
  const packId = contentPackId(options.compiledDir);
  const wiped = new Set<string>();
  for (const applier of boundHost().packs.appliers(packId)) {
    const inc = options.include?.[applier.key];
    if (inc instanceof Set && inc.size === 0) {
      log(`  ${applier.key} section skipped by include filter`);
      result[applier.key] = { created: 0, updated: 0, skipped: 0 };
      continue;
    }
    result[applier.key] = applier.apply({
      compiledDir: options.compiledDir,
      include: inc,
      mode: options.mode,
      wiped,
      applied: options.applied,
      log,
    });
  }

  return result;
}

// --- Helpers available to appliers ---

export function loadJSON<T>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch (err) {
    console.warn(`[content] Failed to parse ${path.basename(filePath)}:`, (err as Error).message);
    return null;
  }
}

export function selectsAll(inc: ContentSelection | undefined): boolean {
  return inc === undefined || inc === true;
}
