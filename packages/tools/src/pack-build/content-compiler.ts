// Compiles what a pack ships as content into plain data, from which the app writes its rows: no source of the pack is
// needed for that any more.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { CONTENT_INDEX_FILE, contentFile, type ContentIndex, type ContentIndexEntry } from '@apackdev/sdk/content';
import type { ContentFormat } from '@apackdev/sdk/define';
import { compileFormat } from './content/format.ts';

/** What a pack ships as content, and what it takes to compile it */
export interface PackContent {
  /** The pack it is of, whose items they stay in the app */
  readonly packId: string;
  readonly sources: Readonly<Record<string, ContentToCompile>>;
}

export interface ContentToCompile {
  /** A folder or a file, from the pack's root */
  readonly path: string;
  /** How it is read */
  readonly format: ContentFormat;
  /** The entities its items become */
  readonly entities: readonly string[];
}

export interface CompileContentOptions {
  readonly packDir: string;
  readonly outputDir: string;
  readonly content: PackContent;
  /** Told each key, with how many items it has */
  readonly log?: (line: string) => void;
}

/** What one key compiled to */
export interface Compiled {
  /** What its file holds */
  readonly output: unknown;
  readonly index: Omit<ContentIndexEntry, 'key'>;
  /** The folder with the files its items link to */
  readonly media?: string;
}

/**
 * Writes `<key>.content.json` for each key, the files its items link to under `media/<key>/`, and `content.json`, which
 * lists them. What an earlier run wrote is removed first, whether or not this one gets anywhere. Answers how many items
 * each key has.
 */
export async function compileContent(options: CompileContentOptions): Promise<Record<string, number>> {
  const { packDir, outputDir, content, log = console.log } = options;
  removeCompiledContent(outputDir);
  log(`Compiling pack: ${content.packId}`);

  const compiled = new Map<string, Compiled>();
  const problems: string[] = [];
  for (const [key, { path: named, format, entities }] of Object.entries(content.sources)) {
    const from = path.resolve(packDir, named);
    if (!fs.existsSync(from)) throw new Error(`Content "${key}": source path does not exist: ${from}`);
    const result = await compileFormat(key, from, { packDir, format, entities });
    if ('problems' in result) problems.push(...result.problems);
    else compiled.set(key, result);
  }
  if (problems.length > 0) {
    throw new Error(`The pack's content doesn't compile:\n${problems.map((problem) => `  ✗ ${problem}`).join('\n')}`);
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const write = (file: string, data: unknown) => fs.writeFileSync(path.join(outputDir, file), `${JSON.stringify(data, null, 2)}\n`);
  for (const [key, { output, index, media }] of compiled) {
    write(contentFile(key), output);
    if (media && fs.existsSync(media)) fs.cpSync(media, path.join(outputDir, 'media', key), { recursive: true });
    log(`  ${key}: ${index.count}`);
  }
  const entries = [...compiled].map(([key, { index }]) => ({ key, ...index }));
  write(CONTENT_INDEX_FILE, { version: 1, packId: content.packId, entries } satisfies ContentIndex);
  return Object.fromEntries(entries.map(({ key, count }) => [key, count]));
}

function removeCompiledContent(outputDir: string): void {
  for (const name of fs.existsSync(outputDir) ? fs.readdirSync(outputDir) : []) {
    if (name.endsWith(contentFile('')) || name === CONTENT_INDEX_FILE) fs.rmSync(path.join(outputDir, name));
  }
  fs.rmSync(path.join(outputDir, 'media'), { recursive: true, force: true });
}
