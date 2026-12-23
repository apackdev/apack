// The files of a pack's `src/__generated__/`: which of them are the ones its sources ask for, and writing those that
// aren't. What each says is `@apackdev/pack-build`'s.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash, hash } from 'node:crypto';
import type { PackManifest } from '@apackdev/pack-format';
import { changedPackBuildInputs, readPackBuildInputs, type PackBuildInputs } from '@apackdev/host/build/pack-receipt';
import { PACK_WORK_DIR } from '@apackdev/host/build/pack-workdir';

export const GENERATED_DIR = 'src/__generated__';

/** Each file's text, by its path from the pack's root */
export type GeneratedFiles = Readonly<Record<string, string>>;

/** What the last run was generated from, if that is known, and each file it wrote with its hash */
interface GeneratedRecord {
  readonly key?: string;
  readonly files: Readonly<Record<string, string>>;
}

const recordFile = (root: string): string => path.join(root, PACK_WORK_DIR, 'codegen.json');

function readRecord(root: string): GeneratedRecord | undefined {
  try {
    const { key, files } = JSON.parse(fs.readFileSync(recordFile(root), 'utf8')) as Partial<GeneratedRecord>;
    return files && { key, files };
  } catch {
    return undefined;
  }
}

/** Generating reads modules and JSON, so an edit to a prompt or a stylesheet doesn't run it */
const READ_FOR_GENERATED = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|vue|json)$/;

function keyOf({ files, packages }: PackBuildInputs, manifest?: PackManifest): string {
  const read = Object.entries(files).filter(([file]) => READ_FOR_GENERATED.test(file));
  return createHash('sha256')
    .update(JSON.stringify([manifest, read, packages]))
    .digest('hex');
}

const hasContent = (file: string, expected: string): boolean =>
  fs.existsSync(file) && hash('sha256', fs.readFileSync(file), 'hex') === expected;

/** Whether the files there are what was generated from these inputs, all of them and unedited */
export function isGenerated(root: string, inputs: PackBuildInputs, manifest?: PackManifest): boolean {
  const last = readRecord(root);
  return (
    last?.key === keyOf(inputs, manifest)
    && Object.entries(last.files).every(([file, expected]) => hasContent(path.join(root, file), expected))
  );
}

/** Writes the files that say something else than `files` does, and answers how many there are in all */
export function writeGenerated(root: string, files: GeneratedFiles): number {
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, file);
    // A file that is already right is left alone: a dev server and an editor watch these
    if (hasContent(target, hash('sha256', content, 'hex'))) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return Object.keys(files).length;
}

/** Makes `files` all that is generated for the pack: what these inputs, read before they were generated, ask for */
export function replaceGenerated(root: string, files: GeneratedFiles, inputs: PackBuildInputs, manifest?: PackManifest): number {
  removeLeftovers(root, files);
  const written = writeGenerated(root, files);
  // An edit made meanwhile may be in them or not, so of those it isn't known what they were generated from
  const unchanged = changedPackBuildInputs(inputs, readPackBuildInputs(root)).length === 0;
  const record: GeneratedRecord = {
    ...(unchanged && { key: keyOf(inputs, manifest) }),
    files: Object.fromEntries(Object.entries(files).map(([file, content]) => [file, hash('sha256', content, 'hex')])),
  };
  fs.mkdirSync(path.dirname(recordFile(root)), { recursive: true });
  fs.writeFileSync(recordFile(root), JSON.stringify(record, null, 2) + '\n');
  return written;
}

/** How a generated module starts */
const GENERATED_HEADER = /^\/\/ (?:@generated|Auto-generated) /;

/**
 * Removes the generated files that aren't among `files`: nothing generates them any more, and they would go on compiling
 * into the pack. A file someone put in the folder by hand is in no record and doesn't say it is generated, so it stays.
 */
function removeLeftovers(root: string, files: GeneratedFiles): void {
  const generated = path.join(root, GENERATED_DIR);
  if (!fs.existsSync(generated)) return;
  const last = readRecord(root)?.files ?? {};
  for (const entry of fs.readdirSync(generated, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    const relative = path.relative(root, file).split(path.sep).join('/');
    if (!entry.isFile() || Object.hasOwn(files, relative)) continue;
    if (Object.hasOwn(last, relative) || GENERATED_HEADER.test(fs.readFileSync(file, 'utf8'))) fs.rmSync(file);
  }
}
