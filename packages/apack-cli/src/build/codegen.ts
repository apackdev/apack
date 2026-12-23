// Codegen as the CLI runs it: which files of `src/__generated__/` are the ones the pack's sources ask for, and writing
// them when they aren't. What each file says is `@apackdev/pack-build`'s (`generatePackFiles`).
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash, hash } from 'node:crypto';
import type { PackManifest } from '@apackdev/pack-format';
import { generatePackFiles } from '@apackdev/pack-build';
import { compileSettingsDefinition } from '@apackdev/host/packs';
import { readPackBuildInputs, type PackBuildInputs } from '@apackdev/host/build/pack-receipt';
import { PACK_WORK_DIR } from '@apackdev/host/build/pack-workdir';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { holdPackBuildLock } from './build-lock.ts';
import { readValidManifest } from '../utils';

const GENERATED_DIR = 'src/__generated__';

/** What the last run was generated from, and each file it wrote with its hash */
interface CodegenRecord {
  readonly key: string;
  readonly files: Readonly<Record<string, string>>;
}

const recordFile = (root: string): string => path.join(root, PACK_WORK_DIR, 'codegen.json');

function readRecord(root: string): CodegenRecord | undefined {
  try {
    const { key, files } = JSON.parse(fs.readFileSync(recordFile(root), 'utf8')) as Partial<CodegenRecord>;
    return key && files ? { key, files } : undefined;
  } catch {
    return undefined;
  }
}

/** Codegen reads modules and JSON, so an edit to a prompt or a stylesheet doesn't run it */
const READ_BY_CODEGEN = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|vue|json)$/;

function codegenKey(manifest: PackManifest, { files, packages }: PackBuildInputs): string {
  const read = Object.entries(files).filter(([file]) => READ_BY_CODEGEN.test(file));
  return createHash('sha256')
    .update(JSON.stringify([manifest, read, packages]))
    .digest('hex');
}

const hasContent = (file: string, expected: string): boolean =>
  fs.existsSync(file) && hash('sha256', fs.readFileSync(file), 'hex') === expected;

/** How a generated module starts */
const GENERATED_HEADER = /^\/\/ (?:@generated|Auto-generated) /;

/**
 * Removes the generated files this run doesn't write: nothing generates them any more, and they would go on compiling
 * into the pack. A file someone put in the folder by hand is in no record and doesn't say it is generated, so it stays.
 */
function removeLeftovers(root: string, written: ReadonlySet<string>, last: CodegenRecord | undefined): void {
  const generated = path.join(root, GENERATED_DIR);
  if (!fs.existsSync(generated)) return;
  for (const entry of fs.readdirSync(generated, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    const relative = path.relative(root, file).split(path.sep).join('/');
    if (!entry.isFile() || written.has(relative)) continue;
    if (Object.hasOwn(last?.files ?? {}, relative) || GENERATED_HEADER.test(fs.readFileSync(file, 'utf8'))) fs.rmSync(file);
  }
}

/**
 * Writes `src/__generated__/` when the pack's sources ask for other files than are there, and answers how many it wrote:
 * none when they are current. The caller holds the pack's build lock.
 */
export async function generatePackModules(
  root: string,
  manifest: PackManifest,
  inputs: PackBuildInputs,
  { force = false }: { force?: boolean } = {},
): Promise<number> {
  const key = codegenKey(manifest, inputs);
  const last = readRecord(root);
  const current = last?.key === key && Object.entries(last.files).every(([file, expected]) => hasContent(path.join(root, file), expected));
  if (current && !force) return 0;

  const files = await generatePackFiles(manifest, { packRoot: root, validateSettings: compileSettingsDefinition });
  removeLeftovers(root, new Set(Object.keys(files)), last);
  const record: CodegenRecord = {
    key,
    files: Object.fromEntries(Object.entries(files).map(([file, content]) => [file, hash('sha256', content, 'hex')])),
  };
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, file);
    // A file that is already right is left alone: a dev server and an editor watch these
    if (hasContent(target, record.files[file]!)) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  fs.mkdirSync(path.dirname(recordFile(root)), { recursive: true });
  fs.writeFileSync(recordFile(root), JSON.stringify(record, null, 2) + '\n');
  return Object.keys(files).length;
}

/** `apack pack build --codegen`: the generated modules alone, for an editor and a typecheck to read */
export async function runCodegen(root: string, options: { force?: boolean } = {}): Promise<number> {
  const manifest = readValidManifest(root);
  using _lock = await holdPackBuildLock(root, {
    what: 'apack pack build --codegen',
    onWait: (holder) => console.log(`Waiting for ${holder} to finish...`),
  });
  return generatePackModules(root, manifest, readPackBuildInputs(root), options);
}

/**
 * Runs codegen after `apack pack add` or `apack pack init` wrote new files. Reading what a pack declares takes its own
 * `@apackdev/sdk`, which a pack scaffolded moments ago may not have installed: then the scaffold stands, and the pack's
 * `prepare` script generates when `npm install` runs.
 */
export async function regenerateAfterScaffold(root: string): Promise<boolean> {
  try {
    await runCodegen(root);
    return true;
  } catch (error) {
    // A name that doesn't resolve before `npm install` reads the same as a mistake in the pack, so say what happened and
    // let `npm install` be the next step either way
    console.log(`\n  ${GENERATED_DIR}/ not generated: ${errorMessage(error)}. Run: npm install (it generates them)`);
    return false;
  }
}
