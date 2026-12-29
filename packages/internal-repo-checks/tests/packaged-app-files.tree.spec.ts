import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { population } from '@apackdev/sdk/testing';
import { createBuildSession } from '../../../build/build-metadata.ts';
import { completeBuildFixture } from './_support/app-build.ts';
import { repoFiles } from './_support/repo-files.ts';
import { WORKSPACES } from '../../../scripts/lib/steps.ts';
import { PACK_WORK_DIR } from '@apackdev/host/build/pack-workdir';
import * as fileMatcher from 'app-builder-lib/out/fileMatcher.js';
import { FileMatcher } from 'app-builder-lib/out/fileMatcher.js';
import { doMergeConfigs } from 'app-builder-lib/out/util/config/config.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// What the app installs, asked of the matcher electron-builder itself builds from `electron-builder.mjs`.
//
// Nothing else looks at that file but `npm run build:production`, and a pattern that is wrong says nothing: excluding
// `.ts` files alone would strip the CLI's scaffold templates out of the installed app, which only shows once the app is
// packaged and what arrived is listed.
//
// Two things this spec does that a check on a config usually does not:
//
//   - **It names no file that a tree could be walked for.** The matcher answers about any string, so nothing would say
//     that a path written here is one no file has. A population that comes from the tree cannot be fiction.
//   - **It mutates the pattern list and asserts the answer flips.** The list is data this spec already holds, so
//     a pattern can be filtered out of a copy in memory and the matcher rebuilt for microseconds. Without that,
//     "no staged file ships" passes just as well when nothing excludes them and nothing is there to ship.
//
// `FileMatcher` is app-builder-lib's, reached by its internal path, which an electron-builder upgrade may move.
// That fails here, loudly, naming itself — against a text comparison that cannot fail for the right reason at
// all, it is the better trade. This package declares `app-builder-lib` at electron-builder's own version rather
// than reaching it through hoisting, so the coupling is in a manifest where an upgrade has to look at it.
//
// Line comments, not a doc block: half the subject matter is glob patterns, and a `*` before a `/` ends one.

await packagesBuiltOrRefuse();

const terminalIsLinked = fs.lstatSync(path.join(REPO_ROOT, 'node_modules/@apackdev/terminal')).isSymbolicLink();

/** The `files` array electron-builder is given, which is also the data the mutation cases edit a copy of */
let patterns: string[];

const stage = createBuildSession({ APACK_ENV: 'production' });
completeBuildFixture(stage);
afterAll(() => {
  vi.unstubAllEnvs();
  fs.rmSync(stage, { recursive: true, force: true });
});
beforeAll(async () => {
  vi.stubEnv('APACK_BUILD_ROOT', stage);
  // Load the same config the packaging command uses.
  const config = (await import(pathToFileURL(path.join(REPO_ROOT, 'electron-builder.mjs')).href)).default as { files: (string | object)[] };
  patterns = config.files.filter((file): file is string => typeof file === 'string');
});

/**
 * The filter electron-builder would use for a pattern list, built once per list.
 *
 * `createFilter()` compiles every pattern into a `Minimatch`, so building one per path made this file 485ms
 * where it is 69 — the populations are a couple of thousand files and each case asks about all of them. Keyed
 * by the array, which is why each case hoists its own list rather than calling `without()` in a loop.
 */
const filters = new Map<readonly string[], (file: string, stat: never) => boolean>();
function filterFor(used: string[]): (file: string, stat: never) => boolean {
  // `from` is the directory the patterns are relative to; the macro expander is identity, because none of these
  // patterns carries a macro. The filter reads nothing off a stat but whether it is a directory.
  const known = filters.get(used) ?? new FileMatcher(REPO_ROOT, 'app', (pattern) => pattern, used).createFilter();
  filters.set(used, known);
  return known;
}

/** Whether the app would carry `relative`, under the given patterns */
const shipsUnder = (used: string[], relative: string): boolean =>
  filterFor(used)(path.join(REPO_ROOT, relative), { isDirectory: () => false } as never);

const ships = (relative: string) => shipsUnder(patterns, relative);
const without = (...dropped: string[]) => patterns.filter((pattern) => !dropped.includes(pattern));

// **A dependency's files are asked of another matcher**, the one electron-builder copies `node_modules` with
// (app-builder-lib's `getNodeModuleFileMatcher`): `**/*` followed by the list's patterns, as electron-builder's
// config merge normalizes them into one file set, which `doMergeConfigs` does here too.
//
// The function is exported but marked `@internal`, so app-builder-lib's declarations leave it out: its shape here is
// the one `platformPackager.js` calls it with.
const { getNodeModuleFileMatcher } = fileMatcher as unknown as {
  getNodeModuleFileMatcher(
    appDir: string,
    destination: string,
    macroExpander: (pattern: string) => string,
    platformSpecificBuildOptions: object,
    packager: never,
  ): FileMatcher;
};
const nodeModuleFilters = new Map<readonly string[], (file: string, stat: never) => boolean>();
function nodeModuleFilterFor(used: string[]): (file: string, stat: never) => boolean {
  // A copy, because the merge normalizes the array it is given in place
  const packager = { config: doMergeConfigs([{ files: [...used] }]), debugLogger: { isEnabled: false } };
  const known =
    nodeModuleFilters.get(used)
    ?? getNodeModuleFileMatcher(REPO_ROOT, 'app', (pattern: string) => pattern, {}, packager as never).createFilter();
  nodeModuleFilters.set(used, known);
  return known;
}

/** Whether the app would carry `relative`, a file of a dependency under `node_modules`, under the given patterns */
const dependencyShipsUnder = (used: string[], relative: string): boolean =>
  nodeModuleFilterFor(used)(path.join(REPO_ROOT, relative), { isDirectory: () => false } as never);

/**
 * Every file under `dir`, relative to the repo root — the population a case asks about, never a literal.
 *
 * Dirents rather than names, so one recursive read answers both what is there and what is a file, without a
 * `statSync` per entry across a few thousand of them.
 */
function filesUnder(dir: string): string[] {
  const root = path.join(REPO_ROOT, dir);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(REPO_ROOT, path.join(entry.parentPath, entry.name)));
}

/**
 * A license, licence, notice or copying file, in any case and with any extension, the word anywhere in the name:
 * `@tiptap/pm` keeps the notices of what it bundles in `THIRD_PARTY_LICENSES.md`
 */
const LICENSE_LIKE = /(licen[cs]e|notice|copying)/i;

/** A directory entry that is a directory, or a link to one: the workspaces are links */
const isDirectory = (dir: string, entry: fs.Dirent): boolean =>
  entry.isDirectory()
  || (entry.isSymbolicLink() && fs.statSync(path.join(dir, entry.name), { throwIfNoEntry: false })?.isDirectory() === true);

/**
 * The files at the root of every package installed at the top of `node_modules`, linked ones included, relative to
 * the repo root: one read per package rather than a walk of the whole tree, which is hundreds of thousands of files.
 * Nested installs are left out: the patterns judge a file by its name and path, so a nested copy's license file is
 * judged as a top-level one is, unless its path runs through a directory a pattern names.
 */
function dependencyRootFiles(): string[] {
  const nodeModules = path.join(REPO_ROOT, 'node_modules');
  const packageDirs = fs
    .readdirSync(nodeModules, { withFileTypes: true })
    .filter((entry) => isDirectory(nodeModules, entry) && !entry.name.startsWith('.'))
    .flatMap((entry) =>
      entry.name.startsWith('@')
        ? fs
            .readdirSync(path.join(nodeModules, entry.name), { withFileTypes: true })
            .filter((scoped) => isDirectory(path.join(nodeModules, entry.name), scoped))
            .map((scoped) => path.join(entry.name, scoped.name))
        : [entry.name],
    );
  return packageDirs.flatMap((dir) =>
    fs
      .readdirSync(path.join(nodeModules, dir), { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join('node_modules', dir, entry.name)),
  );
}

/**
 * Whether the package a dependency file is at the root of ships at all: the list leaves out some packages whole
 * (`@types`, test runners), and a license file of a package the app doesn't carry is owed to nobody. It asks the
 * matcher under test, so a pattern dropping a whole package is not caught here; one is dropped on purpose.
 */
const packageShips = (file: string): boolean => dependencyShipsUnder(patterns, path.join(path.dirname(file), 'package.json'));

const TEMPLATES = 'packages/tools/templates';
/** The `apack` command, as it is built */
const COMMAND = 'packages/tools/dist/package';
const PACKED_TEMPLATES = `${COMMAND}/templates`;

describe("the packaged app's file list", () => {
  /**
   * The scaffold's templates, from the source tree — tracked, so this case needs no build — at the path
   * `bundle-package` copies them to. That mapping is the one thing derived rather than read, so the case below
   * checks it against the built tree when there is one.
   */
  const packedTemplates = () =>
    population('the scaffold templates', filesUnder(TEMPLATES)).map((file) => path.join(PACKED_TEMPLATES, path.relative(TEMPLATES, file)));

  it("keeps every one of the CLI's scaffold templates", () => {
    expect(packedTemplates().filter((file) => !ships(file))).toEqual([]);
  });

  /** The mutation: some are TypeScript, which the list leaves out before it takes what was built */
  it('would lose its TypeScript templates if what was built were taken first', () => {
    const built = `${COMMAND}/**`;
    const typescript = packedTemplates().filter((file) => file.endsWith('.ts'));
    const first = [built, ...without(built)];
    expect(population('the TypeScript templates', typescript).filter((file) => shipsUnder(first, file))).toEqual([]);
  });

  /**
   * The terminal broker the app runs, as a packaged app resolves it: `@apackdev/terminal`'s runtime entry, and the
   * platform package it answers the binary from, with the notices beside it and, on Windows, the ConPTY. The
   * population is the packages as installed here, so this machine's platform package is the one asked about. A local
   * checkout that is linked (`npm run deps:local`) has none, and no app is packaged with one.
   */
  it.skipIf(terminalIsLinked)('carries the terminal broker where the packaged app resolves it', () => {
    const platformPackage = `node_modules/@apackdev/terminal-${process.platform}-${process.arch}`;
    // Declarations aside, which the app carries of no package
    const installed = population(
      'the terminal broker packages',
      [...filesUnder('node_modules/@apackdev/terminal'), ...filesUnder(platformPackage)].filter((file) => !file.endsWith('.d.ts')),
    );
    expect(
      population(
        'the broker binary',
        installed.filter((file) => /\/apack-terminal(\.exe)?$/.test(file)),
      ).filter((file) => !dependencyShipsUnder(patterns, file)),
    ).toEqual([]);
    expect(installed.filter((file) => !dependencyShipsUnder(patterns, file))).toEqual([]);
    // And the case can fail: an exclusion naming the platform package takes the binary
    expect(
      installed
        .filter((file) => file.startsWith(platformPackage))
        .filter((file) => dependencyShipsUnder([...patterns, '!**/node_modules/@apackdev/terminal-*/**'], file)),
    ).toEqual([]);
  });

  /** Both are there once esbuild is installed: what its API starts, and the copy that is its command line */
  it("carries esbuild's binary once, where its API starts it", () => {
    const binaries = filesUnder('node_modules/@esbuild').filter((file) => /\/esbuild(\.exe)?$/.test(file));
    expect(population("esbuild's binary", binaries).filter((file) => !dependencyShipsUnder(patterns, file))).toEqual([]);
    const commandLine = population("esbuild's command line", filesUnder('node_modules/esbuild/bin'));
    expect(commandLine.filter((file) => dependencyShipsUnder(patterns, file))).toEqual([]);
  });

  describe('of the workspaces', () => {
    const ENTRY = 'packages/entry-point.mjs';
    /** Every file of theirs that git has: sources, specs, configs, pages of the renderer. None has its build there */
    const tracked = () => repoFiles((file) => file.startsWith('packages/'));
    /** Files that git has none of, whether there is one here or not: a pack's working directory, and what vitest keeps */
    const kept = ['packages/server/node_modules/.vite/vitest/results.json', 'node_modules/@app/renderer/dist/index.html'].concat(
      [...WORKSPACES.keys()].map((pkg) => path.join('packages', pkg, PACK_WORK_DIR, 'a-file')),
    );

    it('ships the entry and the manifests, and nothing else but what is built', () => {
      const manifests = [...WORKSPACES.keys()].map((pkg) => `packages/${pkg}/package.json`);
      expect(population('the files of the workspaces', tracked(), { atLeast: 2000 }).filter(ships).sort()).toEqual(
        [ENTRY, ...manifests].sort(),
      );
      expect(kept.filter(ships)).toEqual([]);
    });

    /** The mutation: a wider pattern takes specs, pages and what a pack's build keeps along with what is built */
    it('would ship much else if it took the folders whole', () => {
      const whole = ['packages/**/*', ...patterns];
      const more = [...tracked(), ...kept].filter((file) => shipsUnder(whole, file) && !ships(file));
      expect(more).toEqual(
        expect.arrayContaining(['packages/renderer/index.html', path.join('packages/default-setup', PACK_WORK_DIR, 'a-file')]),
      );
    });
  });

  /**
   * Every license and notice file of every installed dependency ships, which the dependencies' licenses ask a
   * redistribution to carry: the population is what is installed here, so a dependency added later is asked about
   * without anyone naming it.
   */
  const dependencyLicenses = () =>
    population(
      "the dependencies' license and notice files",
      dependencyRootFiles().filter((file) => LICENSE_LIKE.test(path.basename(file)) && packageShips(file)),
    );

  it("ships every dependency's license and notice files", () => {
    expect(dependencyLicenses().filter((file) => !dependencyShipsUnder(patterns, file))).toEqual([]);
  });

  it("ships the app's own license", () => {
    const own = population(
      "the app's own license files",
      fs.readdirSync(REPO_ROOT).filter((name) => LICENSE_LIKE.test(name)),
    );
    expect(own.filter((file) => !ships(file))).toEqual([]);
  });

  /** The mutation: an exclusion of `LICENSE*` takes nearly all of them */
  it('would lose them to an exclusion of LICENSE*', () => {
    const stripped = [...patterns, '!**/LICENSE*'];
    expect(
      dependencyLicenses().filter((file) => !dependencyShipsUnder(stripped, file)).length,
      'nothing was dropped, so the case cannot tell a list that keeps them from one that does not',
    ).toBeGreaterThan(0);
  });

  /**
   * Markdown is excluded, and a license only in Markdown (esbuild's and vite's are `LICENSE.md`) still ships: the
   * exclusion spares license-like names. Both halves, so the pattern can neither stop excluding Markdown nor start
   * excluding licenses without one of them failing.
   */
  const markdownExclusion = () => {
    const found = patterns.filter((pattern) => pattern.startsWith('!') && pattern.endsWith('.md'));
    expect(found, 'the list should hold exactly one Markdown exclusion').toHaveLength(1);
    return found[0];
  };

  it('ships license files written in Markdown, and leaves out other Markdown', () => {
    const markdown = dependencyRootFiles().filter((file) => file.toLowerCase().endsWith('.md') && packageShips(file));
    const licenses = population(
      'the license files in Markdown',
      markdown.filter((file) => LICENSE_LIKE.test(path.basename(file))),
    );
    // README and CHANGELOG files electron-builder drops by itself whatever the list says, so they say nothing of it
    const others = population(
      'the other Markdown files',
      markdown.filter((file) => !LICENSE_LIKE.test(path.basename(file)) && !/^(readme|changelog)\.md$/i.test(path.basename(file))),
    );
    expect(licenses.filter((file) => !dependencyShipsUnder(patterns, file))).toEqual([]);
    expect(others.filter((file) => dependencyShipsUnder(patterns, file))).toEqual([]);
    // The mutation: a plain `*.md` exclusion drops the Markdown licenses
    const plain = patterns.map((pattern) => (pattern === markdownExclusion() ? '!**/*.md' : pattern));
    expect(licenses.filter((file) => !dependencyShipsUnder(plain, file)).length).toBeGreaterThan(0);
  });

  describe('over the built trees', () => {
    /** What a pack's tests run on, which a pack has its own of: it is built into the command's folder */
    const forTests = (file: string) => file.startsWith(`${COMMAND}/dist/testing/`);

    it.each([COMMAND, 'packages/default-setup/dist'])('ships every file of %s, which the app starts from there', (dir) => {
      const built = population(dir, filesUnder(dir)).filter((file) => !forTests(file));
      expect(built.filter((file) => !ships(file))).toEqual([]);
    });

    /** The app's builds and the command have them inside, and a pack is built with the packages of its own folder */
    it("leaves out our own packages but the SDK's manifest, where the command reads its version", () => {
      const ours = [...WORKSPACES].filter(([, { name }]) => name.startsWith('@apackdev/'));
      const built = ours.flatMap(([dir]) => filesUnder(`packages/${dir}/dist`));
      const notStarted = built.filter((file) => !file.startsWith(COMMAND) || forTests(file));
      expect(population('what is built of our packages', notStarted).filter(ships)).toEqual([]);
      // Each is linked into node_modules, where electron-builder finds all of it
      const whole = [...repoFiles((file) => file.startsWith('packages/')), ...built];
      const linked = ours.flatMap(([dir, { name }]) =>
        whole.filter((file) => file.startsWith(`packages/${dir}/`)).map((file) => file.replace(`packages/${dir}`, `node_modules/${name}`)),
      );
      expect(linked.filter((file) => dependencyShipsUnder(patterns, file))).toEqual(['node_modules/@apackdev/sdk/package.json']);
    });

    /** The mapping the templates cases derive: what `bundle-package` copied is what they assumed it would */
    it('carries the templates at the path the build copies them to', () => {
      const packed = population('the packed templates', filesUnder(PACKED_TEMPLATES)).map((file) => path.relative(PACKED_TEMPLATES, file));
      const source = filesUnder(TEMPLATES).map((file) => path.relative(TEMPLATES, file));
      expect(packed.sort()).toEqual(source.sort());
    });
  });
});
