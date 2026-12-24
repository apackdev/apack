/**
 * What a pack's `dist` was built from: how a build knows it has nothing to do, and how whoever uses a built pack knows
 * it is still its sources' output.
 *
 * `apack pack build` writes the receipt beside `integrity.json` once the output is sealed. It holds three facts and no
 * path: one hash over everything a build reads that can change, the options that shape the output, and the output's
 * revision. So a `dist` moved to another machine, or another folder, keeps a receipt that is still true.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { changedPackInputs, packInputHashes, type PackInputHashes } from './pack-inputs.ts';
import { PACK_RECEIPT_FILE } from '../packs/assets.ts';
import { readPackBuild } from '../packs/layout.ts';

export { PACK_RECEIPT_FILE } from '../packs/assets.ts';

/** Everything a build reads that can change between one build and the next */
export interface PackBuildInputs {
  /** The pack's own files, each with its hash, so a build can name the one that changed under it */
  readonly files: PackInputHashes;
  /** The packages it is built with, as one hash: what npm installed, and the build of each one linked from a checkout */
  readonly packages: string;
}

export interface PackReceipt {
  readonly inputs: string;
  /** What the build was told that changes its output: `--dev` or `--release`, and nothing for a complete build */
  readonly options: readonly string[];
  readonly revision: string;
}

export function readPackBuildInputs(root: string): PackBuildInputs {
  return { files: packInputHashes(root), packages: packagesHash(root) };
}

export function packBuildInputsHash({ files, packages }: PackBuildInputs): string {
  return createHash('sha256').update(JSON.stringify(files)).update(packages).digest('hex');
}

/**
 * The files among `read` that `inputs` says nothing about, relative to the pack: outside it, or in one of its folders
 * that holds no sources. A build made of one would still be called current after that file changed, so no build is. A
 * file reached through a link in the pack is one of its own, wherever the link leads.
 */
export function untrackedReads(root: string, { files }: PackBuildInputs, read: Iterable<string>): string[] {
  const pack = fs.realpathSync.native(root);
  const linked = [...findPackBuildPackages(root).linked.values()];
  const tracked = new Set([
    ...Object.keys(files).map((file) => fs.realpathSync.native(path.join(pack, file))),
    ...linked.map((directory) => path.join(directory, 'package.json')),
  ]);
  const folders = [path.join(pack, 'src', '__generated__'), ...linked.map((directory) => path.join(directory, 'dist'))];
  // Either separator: Vite's ids have `/` on Windows too
  const isInstalled = (file: string) => file.split(/[\\/]/).includes('node_modules');
  const untracked = new Set<string>();
  for (const file of new Set(read)) {
    // A bundler also lists the modules it made up, which are no file
    if (!path.isAbsolute(file) || isInstalled(file) || !fs.existsSync(file)) continue;
    const real = fs.realpathSync.native(file);
    if (tracked.has(real) || isInstalled(real) || folders.some((folder) => real.startsWith(folder + path.sep))) continue;
    untracked.add(path.relative(pack, real).split(path.sep).join('/'));
  }
  return [...untracked].sort();
}

/** What changed between two readings: the pack's files by name, and its packages as one entry */
export function changedPackBuildInputs(before: PackBuildInputs, after: PackBuildInputs): string[] {
  return [...changedPackInputs(before.files, after.files), ...(before.packages === after.packages ? [] : ['the installed packages'])];
}

/** The packages a pack is built with, where their record and their builds are on disk */
export interface PackBuildPackages {
  /** npm's record of the install, which a pack of another package manager has none of: its lockfile is among its files */
  readonly install?: string;
  /** Each package linked from a checkout, which that record says nothing about but its name, by name */
  readonly linked: ReadonlyMap<string, string>;
}

export function findPackBuildPackages(root: string): PackBuildPackages {
  return { install: nearestInstallRecord(root), linked: linkedPackages(root) };
}

/** What a linked package holds that no build reads: the harness, in @apackdev/tools */
const TEST_KIT = path.join('dist', 'package', 'dist', 'testing');

/** What a build can read of a linked package: its manifest and its `dist`, or nothing when it isn't built */
export function linkedPackageFiles(directory: string): string[] {
  const dist = path.join(directory, 'dist');
  if (!fs.existsSync(dist)) return [];
  const testKit = path.join(directory, TEST_KIT);
  const isRead = ({ parentPath }: fs.Dirent) => parentPath !== testKit && !parentPath.startsWith(testKit + path.sep);
  const built = fs.readdirSync(dist, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && isRead(entry));
  return [path.join(directory, 'package.json'), ...built.map((entry) => path.join(entry.parentPath, entry.name)).sort()];
}

function packagesHash(root: string): string {
  const { install, linked } = findPackBuildPackages(root);
  const hash = createHash('sha256');
  if (install) hash.update(fs.readFileSync(install));
  for (const [name, directory] of linked) {
    for (const file of linkedPackageFiles(directory)) {
      const content = fs.readFileSync(file);
      hash.update(`${name}/${path.relative(directory, file).split(path.sep).join('/')}\0${content.length}\0`).update(content);
    }
  }
  return hash.digest('hex');
}

function* ancestors(directory: string): Generator<string> {
  for (let current = fs.realpathSync.native(directory); ; current = path.dirname(current)) {
    yield current;
    if (path.dirname(current) === current) return;
  }
}

function nearestInstallRecord(root: string): string | undefined {
  for (const directory of ancestors(root)) {
    const record = path.join(directory, 'node_modules', '.package-lock.json');
    if (fs.existsSync(record)) return record;
  }
  return undefined;
}

/** The scopes whose packages a checkout links: this repository's workspaces, and the ones `npm run deps:local` points at */
const LINKED_SCOPES = ['@apackdev', '@elmdb'];

/** The packages `root` resolves to a directory outside every `node_modules`, by name, with that directory */
function linkedPackages(root: string): Map<string, string> {
  const found = new Map<string, string | undefined>();
  for (const directory of ancestors(root)) {
    for (const scope of LINKED_SCOPES) {
      const scopeDir = path.join(directory, 'node_modules', scope);
      for (const entry of fs.existsSync(scopeDir) ? fs.readdirSync(scopeDir) : []) {
        const name = `${scope}/${entry}`;
        const link = path.join(scopeDir, entry);
        if (found.has(name) || !fs.existsSync(link)) continue;
        const real = fs.realpathSync.native(link);
        found.set(name, real.split(path.sep).includes('node_modules') ? undefined : real);
      }
    }
  }
  return new Map([...found].filter((pair): pair is [string, string] => pair[1] !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));
}

export function writePackReceipt(dist: string, receipt: PackReceipt): void {
  fs.writeFileSync(path.join(dist, PACK_RECEIPT_FILE), JSON.stringify(receipt, null, 2) + '\n');
}

/** The receipt in `dist`, or undefined when there is none or it isn't one */
export function readPackReceipt(dist: string): PackReceipt | undefined {
  let value: Partial<PackReceipt> | null;
  try {
    value = JSON.parse(fs.readFileSync(path.join(dist, PACK_RECEIPT_FILE), 'utf8')) as Partial<PackReceipt> | null;
  } catch {
    return undefined;
  }
  return typeof value?.inputs === 'string'
    && typeof value.revision === 'string'
    && Array.isArray(value.options)
    && value.options.every((option) => typeof option === 'string')
    ? { inputs: value.inputs, options: value.options, revision: value.revision }
    : undefined;
}

/**
 * Why the pack's `dist` isn't a build of its sources as they are now, or undefined when it is. `inputs` is what those
 * sources are, for a caller that has read them.
 */
export function staleBuildReason(root: string, inputs: PackBuildInputs = readPackBuildInputs(root)): string | undefined {
  const dist = path.join(root, 'dist');
  const receipt = readPackReceipt(dist);
  if (!receipt) return fs.existsSync(dist) ? 'dist has no build receipt' : 'it has no dist';
  try {
    if (readPackBuild(dist).revision !== receipt.revision) return 'dist is not the output its receipt was written for';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return packBuildInputsHash(inputs) === receipt.inputs ? undefined : 'its sources or its installed packages changed since it was built';
}

/** The receipt of a `dist` that is all of the pack's build, and of its sources as they are now; or an error saying what to run */
export function assertPackBuildCurrent(root: string): PackReceipt {
  const reason = staleBuildReason(root);
  if (reason) throw new Error(`The build of the pack at ${root} is out of date: ${reason}. Run "apack pack build"`);
  const receipt = readPackReceipt(path.join(root, 'dist'))!;
  if (receipt.options.includes('--dev')) {
    throw new Error(`The build of the pack at ${root} is a development build, which leaves parts out. Run "apack pack build"`);
  }
  return receipt;
}
