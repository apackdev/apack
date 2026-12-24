// The packs that come with the app: what a pack is installed from at first, restored from and updated from.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PACK_FILE } from '../pack-format/index.ts';
import type { PackManifest } from '@apackdev/sdk/framework';
import { PACK_ID_PATTERN } from '@apackdev/sdk/define';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { packManifestFile, readBuiltPackSource } from './layout.ts';

export interface AppPackSource {
  readonly id: string;
  readonly dir: string;
  readonly manifest: PackManifest;
  /** What would be installed of it */
  readonly files: Readonly<Record<string, string>>;
  readonly sourceRevision: string;
}

export interface AppPackSourceProblem {
  readonly id: string;
  readonly dir: string;
  readonly message: string;
}

export interface AppPackSources {
  readonly sources: readonly AppPackSource[];
  readonly problems: readonly AppPackSourceProblem[];
}

/** The packs in `root`, each folder of it with a build or a source. Where two are the same pack, neither is taken */
export function readAppPackSources(root: string): AppPackSources {
  if (!fs.existsSync(root)) return { sources: [], problems: [] };
  const sources: AppPackSource[] = [];
  const problems: AppPackSourceProblem[] = [];
  const claims = new Map<string, string[]>();
  for (const entry of fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const dir = path.join(root, entry.name);
    const manifest = packManifestFile(dir);
    if (!manifest && !fs.existsSync(path.join(dir, PACK_FILE))) continue;
    let id = entry.name;
    try {
      const hint: unknown = manifest && JSON.parse(fs.readFileSync(manifest, 'utf8'));
      if (hint && typeof hint === 'object' && 'id' in hint && typeof hint.id === 'string' && PACK_ID_PATTERN.test(hint.id)) id = hint.id;
      const source = readBuiltPackSource(dir);
      id = source.manifest.id;
      sources.push({ id, dir, ...source });
    } catch (error) {
      problems.push({ id, dir, message: errorMessage(error) });
    }
    claims.set(id, [...(claims.get(id) ?? []), dir]);
  }
  const ambiguous = new Set<string>();
  for (const [id, dirs] of claims) {
    if (dirs.length < 2) continue;
    ambiguous.add(id);
    for (const dir of dirs) problems.push({ id, dir, message: `Duplicate app-shipped pack "${id}" in ${dirs.join(' and ')}` });
  }
  return { sources: sources.filter((source) => !ambiguous.has(source.id)), problems };
}
