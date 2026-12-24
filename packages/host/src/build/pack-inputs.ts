import * as fs from 'node:fs';
import * as path from 'node:path';
import { hash } from 'node:crypto';

/**
 * Whether `name` is a file macOS or Windows writes into a folder shown in a file browser. Looking at a folder is
 * enough to leave one, so none says anything about the folder's contents: not what an author wrote, nor what a build
 * or an installed pack holds.
 */
export function isSystemFile(name: string): boolean {
  return name === '.DS_Store' || name === 'Thumbs.db' || name === 'desktop.ini' || name.startsWith('._'); // macOS, beside each file on a volume that cannot hold its metadata
}

/**
 * Names that are never an input, wherever in the pack they sit. All but the last are what a tool writes into a folder
 * without the pack having been touched, so counting one would make a build stale for having been looked at and a watcher
 * rebuild for a file nobody wrote.
 */
const NEVER_READ = new Set([
  // Version control's own folders
  '.git',
  '.hg',
  '.svn',
  '.jj',
  'node_modules',
  // Vim's test of whether it can write beside the file being saved
  '4913',
  // JetBrains' and Visual Studio's state for the folder, rewritten while it is open
  '.idea',
  '.vs',
  // Tool caches
  '.eslintcache',
  '.turbo',
  '.vite',
  // Guidance for whoever works on the pack. Content and help leave it out as well (`@apackdev/tools/pack-build`)
  'CLAUDE.md',
]);

/**
 * The same, for names that vary: what an editor or the system leaves beside a file while it is open or being
 * saved, and caches named after what they cache. Each is matched against one name, never a path.
 */
const NEVER_READ_PATTERNS: readonly RegExp[] = [
  /\.sw[op]$/, // Vim's swap files
  /~$/, // an editor's backup of the file before a save
  /^\.#/, // Emacs, while a file has unsaved changes
  /^#.*#$/, // Emacs autosave
  /\.tsbuildinfo$/, // TypeScript's incremental build
  /^\.?(?:npm|yarn|pnpm|lerna)-(?:debug|error)\.log/, // a package manager's report of a failure
  /^\.nfs[0-9a-f]+$/i, // a file deleted while open, on a network volume
];

/**
 * Folders at the pack's root that no build reads: what a build, the tooling or a test run wrote there, and the specs and
 * driving scripts, which run against a build. Only at the root: a source folder of the same name further in is the pack's.
 */
const NEVER_READ_AT_ROOT = new Set(['dist', '.apack', 'coverage', 'test-results', 'playwright-report', 'tests', 'drive']);

const neverRead = (name: string) => isSystemFile(name) || NEVER_READ.has(name) || NEVER_READ_PATTERNS.some((pattern) => pattern.test(name));

/**
 * Whether a pack-relative path is an input of the pack's build. Builds, watchers and the check runner share the answer,
 * and a build refuses to use a file it says no to (`untrackedReads`, `./pack-receipt.ts`).
 */
export function isPackInputPath(relative: string): boolean {
  const parts = relative.split(/[\\/]/);
  if (parts.some(neverRead)) return false;
  if (NEVER_READ_AT_ROOT.has(parts[0]!)) return false;
  return parts[0] !== 'src' || parts[1] !== '__generated__';
}

/** The pack's input files, whatever their extension or source folder, sorted within each folder */
export function packInputFiles(root: string, onLink?: (file: string, directory: boolean) => void): string[] {
  const files: string[] = [];
  const ancestors = new Set<string>();
  function walk(dir: string): void {
    const real = fs.realpathSync.native(dir);
    if (ancestors.has(real)) throw new Error(`Cyclic source directory: ${dir}`);
    ancestors.add(real);
    for (const name of fs.readdirSync(dir).sort()) {
      const file = path.join(dir, name);
      const relative = path.relative(root, file).split(path.sep).join('/');
      if (!isPackInputPath(relative)) continue;
      const entry = fs.lstatSync(file, { throwIfNoEntry: false });
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      // Gone since the folder was listed, as a file an editor is replacing is for a moment
      if (!entry || (!stat && !entry.isSymbolicLink())) continue;
      if (!stat) throw new Error(`Broken symbolic link in pack source: ${relative} -> ${fs.readlinkSync(file)}`);
      if (onLink && entry.isSymbolicLink()) onLink(file, stat.isDirectory());
      if (stat.isDirectory()) walk(file);
      else if (stat.isFile()) files.push(relative);
    }
    ancestors.delete(real);
  }
  if (fs.existsSync(root)) walk(root);
  return files;
}

/** A folder to watch for changes to a pack's inputs, and where in the pack what happens in it is */
export interface PackInputWatchTarget {
  readonly directory: string;
  readonly recursive: boolean;
  /** Pack-relative: what `directory` is in the pack, or with `child` what that one entry is */
  readonly relative: string;
  /** The one entry of `directory` that is the pack's: a linked file or folder, seen where it really is */
  readonly child?: string;
}

/**
 * The folders whose changes are changes to the pack's inputs, by the same exclusions as reading them.
 *
 * The pack's own folder is watched for its entries only, and each folder of inputs in it whole. So nothing watches
 * `node_modules`, `dist` or `.apack`, which a recursive watch costs a handle per file of on Linux, and holds against
 * being renamed on Windows.
 */
export function packInputWatchTargets(root: string): PackInputWatchTarget[] {
  const targets: PackInputWatchTarget[] = [{ directory: root, recursive: false, relative: '' }];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory() && isPackInputPath(entry.name))
      targets.push({ directory: path.join(root, entry.name), recursive: true, relative: entry.name });
  }
  packInputFiles(root, (file, directory) => {
    const target = fs.realpathSync.native(file);
    const relative = path.relative(root, file);
    targets.push({ directory: path.dirname(target), recursive: false, relative, child: path.basename(target) });
    if (directory) targets.push({ directory: target, recursive: true, relative });
  });
  return targets;
}

/** Each input file with its content's hash */
export type PackInputHashes = Readonly<Record<string, string>>;

export function packInputHashes(root: string): PackInputHashes {
  const hashes: [file: string, contents: string][] = [];
  for (const file of packInputFiles(root)) {
    try {
      hashes.push([file, hash('sha256', fs.readFileSync(path.join(root, file)), 'hex')]);
    } catch (error) {
      // Gone since it was listed, which a later reading shows as a change
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  // Defines each name, where assigning to one called `__proto__` would leave no entry
  return Object.fromEntries(hashes);
}

/** The files added, removed or rewritten between two readings, sorted */
export function changedPackInputs(before: PackInputHashes, after: PackInputHashes): string[] {
  const hashIn = (hashes: PackInputHashes, file: string) => (Object.hasOwn(hashes, file) ? hashes[file] : undefined);
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((file) => hashIn(before, file) !== hashIn(after, file))
    .sort();
}
