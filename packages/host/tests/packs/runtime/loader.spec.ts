// The code of the installed packs, loaded: of each that is on, whole, for this app and what its manifest says, and of no other.
import './test-host.ts';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { testPack, type TestPack } from '@apackdev/host/testing';
import { PACK_SNAPSHOT_FORMAT } from '../../../src/pack-format/index.ts';
import { _appDirOf } from '@apackdev/sdk/utils';
import { onLog } from '@apackdev/sdk/events';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { packBuildRevision } from '../../../src/packs/assets.ts';
import { readInstalledPacks, savePackEnabled, writeInstalledPacks } from '../../../src/packs/installed.ts';
import {
  getLoadedPackEntries,
  getPacksWithClientLoadedFrontends,
  PACK_LAYOUT,
  PACK_LAYOUT_VERSION,
  readPackBuild,
  readPackIntegrity,
} from '../../../src/packs/layout.ts';
import { createPackRegistry, type PackRegistry } from '../../../src/packs/registry.ts';
import { clearPackRequireCache, loadAppPacks, loadExternalPacks } from '../../../src/packs/runtime/loader.ts';
import { reseal, writeBuild, writeRunnableBuild } from '../../../src/testing/builds.ts';

let tmp: string;
let packsDir: string;
let registry: PackRegistry;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-loader-test-'));
  vi.stubEnv('APACK_ENV', 'test');
  vi.stubEnv('APACK_USER_DATA_DIR', tmp);
  packsDir = path.join(_appDirOf(tmp), 'packs');
  registry = createPackRegistry();
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** A pack that is installed and does nothing, with what its code runs as it is loaded */
const install = (id: string, prologue = '', version = '1.0.0') =>
  writeRunnableBuild(packsDir, { definition: `{ id: '${id}', name: '${id}', features: {} }`, prologue, version });

/** One that is installed of which no code may run: it throws */
function installUnrun(pack: TestPack): string {
  const dir = path.join(packsDir, pack.id);
  writeBuild(dir, testPack(pack).manifest);
  return dir;
}

const loadedIds = () => loadExternalPacks(registry).map(({ manifest }) => manifest.id);

/** What is logged from here to the end of the case */
function logged(): string[] {
  const messages: string[] = [];
  onTestFinished(onLog(({ level, message }) => void (['warn', 'error'].includes(level) && messages.push(message))));
  return messages;
}

describe('which packs are loaded', () => {
  it('is none without a packs folder, or with nothing in it', () => {
    expect(loadedIds()).toEqual([]);
    fs.mkdirSync(path.join(packsDir, '.placing'), { recursive: true });
    expect(loadedIds()).toEqual([]);
  });

  it('is each that is on, by id, with what it defines, where it lies and which build it is', () => {
    const dir = writeRunnableBuild(packsDir, {
      definition: `{
        id: 'notes-pack', name: 'Notes', onInit() {},
        features: {
          notes: defineFeature({
            description: 'Notes', entities: { Note: entity({ title: text() }) }, services: { hello: () => 'hi' },
            system: state()({ data: {}, on: { PING: () => undefined } }),
          }),
        },
      }`,
    });
    install('a-pack');
    install('off-pack');
    savePackEnabled('off-pack', false);

    const [first, notes, ...others] = loadExternalPacks(registry);
    expect([first.manifest.id, others]).toEqual(['a-pack', []]);
    const { revision, integrity, manifest } = readPackBuild(dir);
    expect(notes).toMatchObject({ manifest, dir, build: { revision, files: integrity.files } });
    expect(notes.registration).toMatchObject({
      id: 'notes-pack',
      features: { notes: { services: ['hello'], system: expect.anything() } },
      ears: { entities: { Note: 'Note' } },
      lifecycle: { onInit: expect.any(Function) },
    });
    expect((notes.registration.services!.hello as () => string)()).toBe('hi');
  });

  it.each<[what: string, breakIt: (dir: string) => void, problem: string]>([
    ['no build in it', (dir) => fs.rmSync(dir, { recursive: true }), 'integrity.json'],
    ['a build that was never sealed', (dir) => fs.rmSync(path.join(dir, PACK_LAYOUT.integrity)), 'integrity.json'],
    [
      'a build that says what can’t be',
      (dir) => {
        fs.writeFileSync(path.join(dir, PACK_LAYOUT.snapshot), JSON.stringify({ format: PACK_SNAPSHOT_FORMAT, help: 'none' }));
        reseal(dir);
      },
      'snapshot.json',
    ],
    [
      'a build without the code it speaks of',
      (dir) => {
        fs.rmSync(path.join(dir, PACK_LAYOUT.runtimeEntry));
        reseal(dir);
      },
      'has no runtime/index.cjs',
    ],
    [
      'a file changed since',
      (dir) => fs.appendFileSync(path.join(dir, PACK_LAYOUT.runtimeEntry), '\n'),
      'checksum mismatch runtime/index.cjs',
    ],
    [
      'another layout',
      (dir) => {
        const integrity = { ...readPackIntegrity(dir), formatVersion: PACK_LAYOUT_VERSION + 1 };
        fs.writeFileSync(path.join(dir, PACK_LAYOUT.integrity), JSON.stringify(integrity));
      },
      `${PACK_LAYOUT_VERSION + 1}`,
    ],
  ])('leaves out a folder with %s, and says why: in the log, and to whoever asks what became of the pack', (_what, breakIt, problem) => {
    const dir = installUnrun({ id: 'broken-pack' });
    breakIt(dir);
    fs.mkdirSync(dir, { recursive: true });
    const messages = logged();
    expect(loadedIds()).toEqual([]);
    expect(messages).toEqual([expect.stringContaining('Skipping broken-pack:')]);
    expect(messages[0]).toContain(problem);
    expect(registry.loadProblem('broken-pack')).toContain(problem);
  });

  it('leaves out a pack in a folder of another name', () => {
    writeBuild(path.join(packsDir, 'local-pack'), testPack({ id: 'other-pack' }).manifest);
    expect(loadedIds()).toEqual([]);
    expect(registry.loadProblem('local-pack')).toContain('The folder "local-pack" contains another pack, "other-pack"');
  });

  it.each([
    ['>=99.0.0', false],
    ['>=0.0.1 <0.0.2', false],
    ['>=0.1.0', true],
  ])('goes by the versions of the app it says it works with: %s', (hostVersion, isLoaded) => {
    if (isLoaded)
      writeRunnableBuild(packsDir, { definition: `{ id: 'ranged', name: 'Ranged', hostVersion: '${hostVersion}', features: {} }` });
    else installUnrun({ id: 'ranged', hostVersion });
    expect(loadedIds()).toEqual(isLoaded ? ['ranged'] : []);
    expect(registry.loadProblem('ranged')).toBe(isLoaded ? undefined : `it requires apack ${hostVersion}, and this is version 1.0.0`);
  });

  it.each([
    [
      'an older',
      undefined,
      `it was built with an older version of apack (no format, SDK 0.1.0), and this version reads format ${PACK_SNAPSHOT_FORMAT}. Install a newer version of the pack, or build it again.`,
    ],
    [
      'a newer',
      PACK_SNAPSHOT_FORMAT + 1,
      `it was built with a newer version of apack (format ${PACK_SNAPSHOT_FORMAT + 1}, SDK 0.1.0), and this version reads format ${PACK_SNAPSHOT_FORMAT}. Update apack to use it.`,
    ],
  ])('leaves out one that %s command line built, saying which of the two to move', (_which, format, reason) => {
    const dir = installUnrun({ id: 'other-build' });
    fs.writeFileSync(path.join(dir, PACK_LAYOUT.snapshot), JSON.stringify({ format, sdkVersion: '0.1.0' }));
    reseal(dir);
    expect(loadedIds()).toEqual([]);
    expect(registry.loadProblem('other-build')).toContain(reason);
  });
});

describe('what is remembered of the packs', () => {
  const others = () => readInstalledPacks().map(({ id }) => id);
  /** One that was turned off, and one that is no longer there */
  const remember = () =>
    writeInstalledPacks([
      { id: 'kept-pack', enabled: false, installedFrom: 'owner/kept-pack' },
      { id: 'removed-pack', enabled: true, installedFrom: 'owner/removed-pack' },
    ]);

  it.each(['.kept-pack.placing.json', '.kept-pack.previous-42-deadbeef'])('stays for one whose folder %s may still bring back', (name) => {
    fs.mkdirSync(packsDir, { recursive: true });
    remember();
    if (name.endsWith('.json')) fs.writeFileSync(path.join(packsDir, name), '{');
    else fs.mkdirSync(path.join(packsDir, name));
    expect(loadedIds()).toEqual([]);
    expect(readInstalledPacks()).toEqual([expect.objectContaining({ id: 'kept-pack', enabled: false, installedFrom: 'owner/kept-pack' })]);
  });

  it('stays while its build can’t be read, so a pack that was off is off once it can', () => {
    const dir = installUnrun({ id: 'kept-pack' });
    remember();
    fs.writeFileSync(path.join(dir, PACK_LAYOUT.manifest), '{');
    expect(loadedIds()).toEqual([]);
    expect(others()).toEqual(['kept-pack']);
    installUnrun({ id: 'kept-pack' });
    expect(loadedIds()).toEqual([]);
    expect(readInstalledPacks()).toEqual([expect.objectContaining({ enabled: false, installedFrom: 'owner/kept-pack' })]);
  });
});

describe('the code of a pack', () => {
  it('has the app’s own copies of the packages the app has, by any path of theirs', () => {
    install(
      'zod-pack',
      `const { z } = require('zod/v4');
       exports.found = { zod: require('zod'), z, state: require('@apackdev/state').state, parsed: z.string().parse('ok') };`,
    );
    expect(loadedIds()).toEqual(['zod-pack']);
    const { found } = require(path.join(packsDir, 'zod-pack', PACK_LAYOUT.runtimeEntry)) as { found: Record<string, unknown> };
    expect(found).toMatchObject({ parsed: 'ok', state: expect.any(Function) });
    expect(found.z).toBe((require('zod/v4') as { z: unknown }).z);
    expect(found.zod).toBe(require('zod'));
  });

  it.each([
    [
      'a module of the SDK that this app hasn’t',
      `require('@apackdev/sdk/rpc');`,
      "@apackdev/sdk/rpc isn't provided by this apack: rebuild the pack with the current @apackdev/tools",
    ],
    ['an error of its own', `throw new Error('no such luck');`, 'its code (runtime/index.cjs) failed: no such luck'],
  ])('that ends in %s is that pack’s problem alone', (_what, prologue, problem) => {
    install('bad-pack', prologue);
    install('good-pack');
    const messages = logged();
    expect(loadedIds()).toEqual(['good-pack']);
    expect(registry.loadProblem('bad-pack')).toContain(problem);
    expect(messages).toEqual([expect.stringContaining('Failed to load bad-pack runtime (runtime/index.cjs):')]);
  });

  it.each<[what: string, code: string, problem: RegExp]>([
    ['has no pack for its default export', 'exports.registration = {};', /its default export isn't a pack/],
    [
      'is another pack’s',
      `const { definePack } = require('@apackdev/sdk/define'); exports.default = definePack({ id: 'other-pack', name: 'Other', features: {} });`,
      /other-pack/,
    ],
    [
      'is another build’s',
      `const { defineFeature, definePack } = require('@apackdev/sdk/define');
       exports.default = definePack({ id: 'stale-pack', name: 'Stale', features: { notes: defineFeature({ description: 'Notes' }) } });`,
      /notes.*views/,
    ],
  ])('is refused when it %s', (_what, code, problem) => {
    const dir = installUnrun({ id: 'stale-pack', features: { notes: { views: { all: () => [] } } } });
    fs.writeFileSync(path.join(dir, PACK_LAYOUT.runtimeEntry), code);
    reseal(dir);
    expect(loadedIds()).toEqual([]);
    expect(registry.loadProblem('stale-pack')).toMatch(problem);
  });

  it('is loaded afresh, as it is installed by then, for an app that starts where one ran before', () => {
    for (const answer of ['first', 'second']) {
      writeRunnableBuild(packsDir, {
        definition: `{ id: 'started-twice', name: 'Twice', features: { notes: defineFeature({ description: 'Notes', services: { hello: () => '${answer}' } }) } }`,
      });
      const { loaded } = loadAppPacks(createPackRegistry());
      expect(loaded.map(({ registration }) => (registration.services!.hello as () => string)())).toEqual([answer]);
    }
  });

  it('is forgotten by the path of a link too, and that of a pack beside it isn’t', () => {
    const [dir, sibling] = [install('linked-pack'), install('linked-pack-other')];
    const link = path.join(tmp, 'link');
    fs.symlinkSync(dir, link, 'dir');
    expect(loadedIds()).toHaveLength(2);
    const [entry, other] = [link, sibling].map((folder) => require.resolve(path.join(folder, PACK_LAYOUT.runtimeEntry)));
    expect(require.cache).toHaveProperty([entry]);
    clearPackRequireCache(link);
    expect(require.cache).not.toHaveProperty([entry]);
    expect(require.cache).toHaveProperty([other]);
  });
});

describe('the packs an app starts with', () => {
  it('are the installed ones, though the app has a pack of the same id to install', () => {
    const shipped = path.join(tmp, 'shipped');
    writeBuild(path.join(shipped, 'notes', 'dist'), testPack({ id: 'notes-pack', name: 'As shipped' }).manifest);
    const app = createPackRegistry({ appPackSourcesDir: () => shipped });
    const dir = install('notes-pack', '', '2.0.0');
    loadAppPacks(app);
    expect(app.loadedPacks()).toMatchObject([{ dir, manifest: { version: '2.0.0' }, build: { revision: readPackBuild(dir).revision } }]);
    expect(app.catalog.getSnapshot().appPackSources.sources).toMatchObject([{ manifest: { name: 'As shipped' } }]);
  });

  it('are one of two with a name in common, and the problem of the other names both', () => {
    for (const id of ['z-pack', 'a-pack']) {
      writeRunnableBuild(packsDir, {
        definition: `{ id: '${id}', name: '${id}', features: { notes: defineFeature({ description: 'Notes', designation: 'notes' }) } }`,
      });
    }
    expect(loadAppPacks(registry).loaded.map(({ manifest }) => manifest.id)).toEqual(['a-pack']);
    expect(registry.designation('notes')).toBe('a-pack/notes');
    expect(registry.loadProblem('z-pack')).toBe('Designation "notes" is claimed by both "a-pack/notes" and "z-pack/notes"');
  });
});

describe('what a window is told of the packs that run', () => {
  it('is what each was when it was loaded, whatever became of its folder since', () => {
    writeRunnableBuild(packsDir, {
      definition: `{ id: 'drawn', name: 'Drawn', features: { notes: defineFeature({ description: 'Notes', surface: { label: 'Notes', icon: 'StickyNote', page: './page.vue' } }) } }`,
      files: { [PACK_LAYOUT.feStyles]: 'body {}' },
    });
    install('plain');
    loadAppPacks(registry);
    const [drawn, plain] = registry.loadedPacks();
    const told = getLoadedPackEntries(registry);
    expect(told).toEqual([
      {
        id: 'drawn',
        registrationId: drawn.registrationId,
        manifest: drawn.manifest,
        buildRevision: packBuildRevision(readPackIntegrity(drawn.dir!)),
        feEntry: PACK_LAYOUT.feEntry,
        feStyles: PACK_LAYOUT.feStyles,
      },
      { id: 'plain', registrationId: plain.registrationId, manifest: plain.manifest, buildRevision: plain.build.revision },
    ]);
    fs.rmSync(packsDir, { recursive: true });
    expect(getLoadedPackEntries(registry)).toEqual(told);
    expect(getPacksWithClientLoadedFrontends(registry)).toEqual(['drawn']);
  });
});
