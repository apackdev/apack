import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { population } from '@apackdev/sdk/testing';
import { REPO_ROOT } from '../../../scripts/lib/packaged-app.ts';
import { isUnder } from '../../../scripts/lib/runner.ts';
import { namesOf, SUITES, WORKSPACES } from '../../../scripts/lib/steps.ts';
import { repoFiles } from './_support/repo-files.ts';
import { OTHER_REPOSITORY_PACKAGES, isFirstParty } from '@apackdev/host/build/bundled-packages';
import { REPOSITORIES, releaseOf, releaseUrl, repositoryOf } from '../../../scripts/lib/external-packages.mjs';

/**
 * **A workspace manifest names every package by a version a registry could hold, and the root decides where the
 * code comes from.** The packages of our other repositories (`elmdb`, `@elmdb/ears`, `@apackdev/git`,
 * `@apackdev/terminal`, `@apackdev/terminal-view`) are depended on as `0.1.0`, and the root's `overrides` maps each to
 * the tarball its repository's release holds (`npm run deps:pin`), or to a local checkout while one is worked on
 * (`npm run deps:local`). A `file:` spec in a workspace manifest is a path only this checkout has: published, it names
 * nothing, and kept, it puts a second answer to "where does this come from" beside the root's.
 */
const THIS_FILE = path.basename(import.meta.filename);
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;

/** `<package>: <field>.<dependency> is <spec>` for every `file:` spec the manifests hold */
function fileSpecs(manifests: ReadonlyArray<{ where: string; manifest: Record<string, unknown> }>): string[] {
  return manifests.flatMap(({ where, manifest }) =>
    DEPENDENCY_FIELDS.flatMap((field) =>
      Object.entries((manifest[field] ?? {}) as Record<string, string>)
        .filter(([, spec]) => spec.startsWith('file:'))
        .map(([name, spec]) => `${where}: ${field}.${name} is ${spec}`),
    ),
  );
}

describe('workspace manifests', () => {
  it('hold no file: spec, which only the root overrides may', () => {
    const manifests = population(
      'workspace manifests',
      [...WORKSPACES.keys()].map((dir) => ({
        where: `packages/${dir}/package.json`,
        manifest: JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'packages', dir, 'package.json'), 'utf8')) as Record<string, unknown>,
      })),
      { atLeast: 10 },
    );
    expect(fileSpecs(manifests), 'name the package by version, and map it in the root package.json\'s "overrides"').toEqual([]);
  });

  it('are read in every dependency field', () => {
    expect(
      fileSpecs([{ where: 'x', manifest: Object.fromEntries(DEPENDENCY_FIELDS.map((field) => [field, { a: 'file:../a', b: '^1' }])) }]),
    ).toEqual(DEPENDENCY_FIELDS.map((field) => `x: ${field}.a is file:../a`));
  });

  it("are the root's overrides' to point at a release or a checkout", () => {
    const root = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { overrides?: Record<string, unknown> };
    const external = Object.entries(root.overrides ?? {}).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && /^(https:|file:)/.test(entry[1]),
    );
    expect(
      population('overrides naming a release or a checkout', external)
        .map(([name]) => name)
        .sort(),
    ).toEqual(
      Object.values(REPOSITORIES)
        .flatMap(({ packages }) => Object.keys(packages))
        .sort(),
    );
    // A URL is the one `deps:pin` writes for its repository: the release of a commit, and that release's file for it
    for (const [name, spec] of external.filter(([, spec]) => spec.startsWith('https:'))) {
      const release = releaseOf(spec);
      expect(release?.repo, `${name}: ${spec}`).toBe(repositoryOf(name));
      expect(spec).toBe(releaseUrl(release!.repo, release!.commit, name));
    }
    // The scope's packages another repository publishes are third-party to the notices and the bundle records
    // (`isFirstParty`), which knows them by name: the external ones of the scope, and no other
    expect(
      external
        .map(([name]) => name)
        .filter((name) => name.startsWith('@apackdev/'))
        .sort(),
    ).toEqual([...OTHER_REPOSITORY_PACKAGES].sort());
    // And so is the platform package `@apackdev/terminal` installs its broker from, which no override names
    expect(
      ['@apackdev/terminal-darwin-arm64', '@apackdev/terminal-win32-x64', '@apackdev/terminal-view', '@apackdev/sdk'].map(isFirstParty),
    ).toEqual([false, false, false, true]);
  });

  it('read a URL as a release only when it is one of ours', () => {
    const commit = 'a'.repeat(40);
    expect(releaseOf(releaseUrl('elmdb', commit, 'elmdb'))).toEqual({ repo: 'elmdb', commit });
    expect(releaseOf(`https://github.com/someone/elmdb/releases/download/pkg-${commit}/elmdb-0.1.0.tgz`)).toBeUndefined();
    expect(releaseOf(`https://github.com/spankyed/elmdb/releases/download/pkg-${commit.slice(7)}/elmdb-0.1.0.tgz`)).toBeUndefined();
    expect(releaseOf('file:../elmdb/crates/elmdb-node')).toBeUndefined();
  });
});

/**
 * The workspaces each may name in its manifest. One that is under another never knows of it: the SDK runs in a pack, in a
 * test and in the app alike, and the bridge into the window is sandboxed. A manifest names all that its code imports, by
 * the lint rule `apack/imports`
 */
const MAY_NAME: Record<string, readonly string[]> = {
  '@apackdev/sdk': [],
  '@apackdev/ui': ['@apackdev/sdk'],
  '@apackdev/pack-format': ['@apackdev/sdk'],
  '@apackdev/pack-build': ['@apackdev/sdk', '@apackdev/pack-format'],
  '@apackdev/host': ['@apackdev/sdk', '@apackdev/pack-format', '@apackdev/pack-build'],
  '@apackdev/testing': ['@apackdev/sdk', '@apackdev/pack-format', '@apackdev/pack-build', '@apackdev/host'],
  '@apackdev/cli': [
    '@apackdev/sdk',
    '@apackdev/pack-format',
    '@apackdev/pack-build',
    '@apackdev/host',
    '@apackdev/testing',
    '@apackdev/ui',
  ],
  // The published packages, as any pack
  '@app/default-setup': ['@apackdev/sdk', '@apackdev/ui', '@apackdev/testing'],
  '@app/server': ['@apackdev/sdk', '@apackdev/pack-format', '@apackdev/host'],
  '@app/renderer': ['@apackdev/sdk', '@apackdev/ui', '@apackdev/host'],
  '@app/preload': ['@apackdev/sdk', '@app/internal-electron-versions'],
  // And it starts the server, the renderer and the CLI from their place on disk, which `namesOf` leaves out
  '@app/main': ['@apackdev/sdk', '@apackdev/host', '@app/preload', '@app/internal-electron-versions'],
  '@app/internal-electron-versions': [],
  '@app/internal-repo-checks': ['@apackdev/sdk', '@apackdev/pack-format', '@apackdev/host'],
};

describe('a workspace', () => {
  type Manifest = Parameters<typeof namesOf>[0];
  const workspacesIn = (manifest: Manifest) => namesOf(manifest).filter((name) => name in MAY_NAME);
  const aboveIn = (manifest: Manifest) => workspacesIn(manifest).filter((name) => !MAY_NAME[manifest.name]!.includes(name));
  const unusedIn = (manifest: Manifest, texts: readonly string[]) =>
    workspacesIn(manifest).filter((name) => !texts.some((text) => text.includes(name)));

  it('names those that are under it, and none beside or above', () => {
    const workspaces = [...WORKSPACES.values()];
    expect(workspaces.map(({ name }) => name).sort(), 'every workspace is in the table').toEqual(Object.keys(MAY_NAME).sort());
    population('dependencies between workspaces', workspaces.flatMap(workspacesIn), { atLeast: 20 });
    expect(workspaces.map((manifest) => [manifest.name, aboveIn(manifest)]).filter(([, above]) => above!.length > 0)).toEqual([]);
  });

  // The steps of `npm run chain` run again for what a manifest names, so one that names too much runs them for nothing
  it('names none that it has no use for', () => {
    const code = repoFiles((file) => !/package\.json$|\.md$/.test(file) && !file.endsWith(THIS_FILE));
    const unused = [...WORKSPACES].flatMap(([dir, manifest]) => {
      const texts = code
        .filter((file) => isUnder(file, `packages/${dir}`))
        .map((file) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'));
      return unusedIn(manifest, texts).map((name) => `packages/${dir}/package.json: ${name}`);
    });
    expect(unused).toEqual([]);
  });

  it('is asked about every field that names a package', () => {
    for (const field of DEPENDENCY_FIELDS) {
      const kit = { name: '@apackdev/ui', [field]: { '@apackdev/sdk': '*', '@apackdev/host': '*', vue: '*' } };
      expect(aboveIn(kit), field).toEqual(['@apackdev/host']);
      expect(unusedIn(kit, ["import { useShell } from '@apackdev/sdk/fe';"]), field).toEqual(['@apackdev/host']);
    }
  });
});

describe("the workspaces' type checks", () => {
  // One that took another workspace's build would hold its code to whatever was last built, and pass
  it('read the source of what they import, but for a pack, which takes the packages as they are published', () => {
    const packs = ['tests/packs/', 'packages/apack-cli/templates/', ...SUITES.filter(({ ofPack }) => ofPack).map(({ cwd }) => `${cwd}/`)];
    const configs = repoFiles((file) => /^tsconfig.*\.json$/.test(path.basename(file)) && !packs.some((pack) => file.startsWith(pack))).map(
      (file) => {
        const parsed = ts.getParsedCommandLineOfConfigFile(path.join(REPO_ROOT, file), undefined, {
          ...ts.sys,
          readDirectory: () => [],
          onUnRecoverableConfigFileDiagnostic: ({ messageText }) => {
            throw new Error(`${file}: ${ts.flattenDiagnosticMessageText(messageText, ' ')}`);
          },
        })!;
        const { include } = parsed.raw as { include?: string[] };
        return { file, compiles: include !== undefined, conditions: parsed.options.customConditions };
      },
    );
    const compiling = population(
      'configurations that compile something',
      configs.filter(({ compiles }) => compiles),
      { atLeast: 15 },
    );

    expect(compiling.filter(({ conditions }) => !conditions?.includes('@apackdev/source')).map(({ file }) => file)).toEqual([]);
  });
});
