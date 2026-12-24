// Applies default-setup's content sources as its definition declares them and snapshots the entities they
// produce, with ids and timestamps normalized, so two pipelines can be compared entity for entity.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { compilePack, describeImportedPack, type PackConfig } from '@apackdev/pack-build';
import {
  applyRecord,
  importCompiledContent,
  type ApplyRecord,
  type AppliedItem,
  type ImportMode,
  type ApplyResult,
  type ContentSelection,
} from '@apackdev/sdk/utils';
import type { IdOf } from '@apackdev/sdk/define';
import { findRelations, untypedQuery as query } from '@apackdev/sdk/ears';
import { entityIds } from '@apackdev/sdk/testing';
import { resetTestData } from '@apackdev/testing/harness';
import pack from '../../pack.ts';

export const PACK_DIR = path.resolve(import.meta.dirname, '../..');
export const FIXTURES = path.join(PACK_DIR, 'tests/_support/fixtures/content-parity');

/**
 * The record that makes a run an **apply**: what the last one wrote, and the containers this one fills.
 * `applyPacks` is the only caller that passes one, so a spec that wants the merge's rules about the user's
 * entities builds it the way that does — and one that passes nothing is an import, which is what asking for
 * a pack's data back is.
 */
export const applyAfter = (previous?: ApplyRecord): ApplyRecord => {
  if (!previous) return applyRecord();
  const items = new Map<string, AppliedItem>(previous.before);
  for (const [key, item] of previous.written) items.set(key, item);
  for (const key of previous.removed) items.delete(key);
  return applyRecord(items);
};

/** The content keys the parity gate covers */
export const PARITY_KEYS = ['actions', 'prompts'] as const;
const SNAPSHOT_TYPES = ['Action', 'Prompt'];

/** How the pack's own content is compiled */
const own = describeImportedPack(PACK_DIR, pack).content;

/** The sources a scenario content: a fixture version of every parity key, or the pack's own sources */
export type SourceSet = 'v1' | 'v2' | 'default-setup';

/** Compiles the parity keys' sources, each as the pack compiles its own, into a fresh directory */
export async function compileContent(from: SourceSet): Promise<string> {
  const sources: PackConfig['sources'] = {};
  for (const key of PARITY_KEYS) {
    const declared = own.sources[key];
    if (from === 'default-setup') {
      if (declared) sources[key] = declared;
      continue;
    }
    const folder = path.join(FIXTURES, from, key);
    if (!fs.existsSync(folder)) continue;
    if (!declared || !('path' in declared)) throw new Error(`The pack has no folder of ${key} for a fixture's to stand in for`);
    sources[key] = { ...declared, path: path.relative(PACK_DIR, folder) };
  }
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'content-parity-'));
  await compilePack({ packDir: PACK_DIR, outputDir, packConfig: { name: own.name, sources } });
  return outputDir;
}

/** Empties the in-memory database */
export function resetDatabase(): void {
  resetTestData();
}

/**
 * An **import**: no record, which is the user asking for the pack's content back. The modes are the whole of
 * its policy, and it detects no edit and removes nothing, so it is what the parity goldens are recorded
 * through — a scenario that content one fixture version over another is about the modes, not about a merge.
 */
export function apply(
  compiledDir: string,
  options: { mode?: ImportMode; include?: Record<string, ContentSelection> } = {},
): Record<string, ApplyResult> {
  const result = importCompiledContent({ compiledDir, mode: options.mode, include: options.include });
  return Object.fromEntries(PARITY_KEYS.map((key) => [key, result[key]]));
}

export interface Snapshot {
  rows: Record<string, Record<string, unknown>>;
  /** `source --kind--> target`, in creation order */
  relations: string[];
}

const typeOf = (id: string) => id.slice(0, id.indexOf('-'));
// Which item an entity came from, which carries ids a normalized snapshot must not hold; edited-flows.spec.ts covers it
const DROPPED_FIELDS = new Set(['id', 'createdAt', 'updatedAt', 'contentKey']);

export function snapshot(): Snapshot {
  const ids = entityIds() as string[];
  const rows = new Map<string, Record<string, unknown>>();
  const relations: Array<{ source: string; kind: string; target: string }> = findRelations().map(({ source, kind, target }) => ({
    source,
    kind,
    target,
  }));
  for (const id of ids) {
    if (!SNAPSHOT_TYPES.includes(typeOf(id))) continue;
    const row = (query.withTrashed.ids(id as IdOf).pickAll() as Array<Record<string, unknown>>)[0];
    if (row) rows.set(id, row);
  }

  // Stable aliases: a type and the name of what is of it
  const alias = new Map<string, string>();
  for (const [id, { label }] of rows) {
    let name = `${typeOf(id)}:${label}`;
    for (let n = 2; [...alias.values()].includes(name); n++) name = `${typeOf(id)}:${label}#${n}`;
    alias.set(id, name);
  }
  const replaceIds = (text: string) => text.replace(/\b[A-Z][A-Za-z]+-[A-Za-z0-9]{6,}\b/g, (id) => alias.get(id) ?? id);

  const normalized: Snapshot['rows'] = {};
  for (const [id, row] of rows) {
    const fields = Object.fromEntries(
      Object.entries(row)
        .filter(([key]) => !DROPPED_FIELDS.has(key))
        .sort(([a], [b]) => a.localeCompare(b)),
    );
    normalized[alias.get(id)!] = JSON.parse(replaceIds(JSON.stringify(fields)));
  }

  return {
    rows: Object.fromEntries(Object.entries(normalized).sort(([a], [b]) => a.localeCompare(b))),
    // Sorted, as rows are: a golden is read by diffing it, so nothing in it may depend on
    // the order a run happened to produce. Insert a content key in the middle of `PARITY_KEYS` and an
    // unsorted field moves every line, which is a diff nobody can confirm is the change they meant.
    relations: relations
      .filter((r) => rows.has(r.source) || rows.has(r.target))
      .map((r) => `${alias.get(r.source) ?? r.source} --${r.kind}--> ${alias.get(r.target) ?? r.target}`)
      .sort(),
  };
}
