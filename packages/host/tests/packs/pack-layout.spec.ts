// How a build is sealed, staged, archived, read and installed: only as it was built, whole, and with nothing of it run.
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { crc32, gzipSync } from 'node:zlib';
import { testPack, type TestPack } from '@apackdev/host/testing';
import { PACK_SNAPSHOT_FORMAT } from '../../src/pack-format/index.ts';
import { entity, text } from '@apackdev/sdk/define';
import type { PackManifest } from '@apackdev/sdk/framework';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { startTestRuntime } from '@apackdev/sdk/testing';
import * as tar from 'tar';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { packBuildRevision, readPackAsset } from '../../src/packs/assets.ts';
import { readInstalledPacks, writeInstalledPacks } from '../../src/packs/installed.ts';
import {
  installPack,
  installPackFromGitHub,
  installPackFromLocal,
  installPackFromUrl,
  uninstallPack,
  zipCommand,
} from '../../src/packs/installer.ts';
import {
  PACK_LAYOUT,
  PACK_LAYOUT_VERSION,
  createPackArchive,
  extractPackArchive,
  packBuildProblem,
  packFileHashes,
  readPackBuild,
  readPackIntegrity,
  sha256File,
  stagePack,
  verifyPack,
} from '../../src/packs/layout.ts';
import { reseal, writeBuild } from '../../src/testing/builds.ts';

startTestRuntime({ appVersion: '1.0.0' });

let tmp: string;
let stage: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-spec-'));
  stage = path.join(tmp, 'stage');
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const manifestOf = (over: Partial<TestPack> = {}): PackManifest =>
  testPack({
    id: 'demo-pack',
    name: 'Demo Pack',
    version: '1.2.3',
    hostVersion: '>=0.3.0',
    features: {
      memos: { entities: { Memo: entity({ title: text() }) }, surface: { label: 'Memos', icon: 'StickyNote', page: './page.vue' } },
    },
    ...over,
  }).manifest;

/** A pack's folder with its build in `dist`, as `apack pack build` leaves it */
function builtPack(over: Partial<TestPack> = {}): string {
  const root = path.join(tmp, 'src-pack');
  writeBuild(path.join(root, 'dist'), manifestOf(over), {
    files: { 'runtime/index.cjs.map': '{}', 'runtime/fe.js': 'export default {};' },
  });
  fs.writeFileSync(path.join(root, 'pack.ts'), 'throw new Error("The source of the pack was run");');
  return root;
}

/** That pack staged, which is how it is installed */
function staged(over?: Partial<TestPack>): string {
  stagePack(builtPack(over), stage);
  return stage;
}

/** Changes a JSON file of a pack, and leaves the pack as it was sealed */
function edit(file: string, change: (data: Record<string, unknown>) => void): void {
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
  change(data);
  fs.writeFileSync(file, JSON.stringify(data));
}

describe('stagePack', () => {
  it('has all of the build but its source maps, and says what it is and where it is from', () => {
    const info = stagePack(builtPack(), stage, { sdkVersion: '0.1.0', provenance: { commit: 'abc' } });
    expect(info).toMatchObject({
      formatVersion: PACK_LAYOUT_VERSION,
      id: 'demo-pack',
      version: '1.2.3',
      hostVersion: '>=0.3.0',
      sdkVersion: '0.1.0',
      provenance: { commit: 'abc' },
    });
    expect(Object.keys(info.files).sort()).toEqual([
      'apack.json',
      'runtime/content/content.json',
      'runtime/fe.js',
      'runtime/index.cjs',
      'snapshot.json',
    ]);
    expect(info.files['runtime/index.cjs']).toBe(sha256File(path.join(stage, 'runtime/index.cjs')));
    expect(readPackIntegrity(stage)).toEqual(info);
    expect(verifyPack(stage)).toEqual(info);
  });

  it('refuses a pack that isn’t built', () => {
    const root = builtPack();
    fs.rmSync(path.join(root, 'dist', 'runtime'), { recursive: true });
    expect(() => stagePack(root, stage)).toThrow(/not built/);
  });

  it.each(['apack.json', 'runtime/index.cjs', 'runtime/index.cjs.map', 'snapshot.json'])(
    'refuses a build of which %s was changed since, and leaves what is staged',
    (file) => {
      const root = builtPack();
      stagePack(root, stage);
      const before = packFileHashes(stage);
      fs.appendFileSync(path.join(root, 'dist', file), '\n');
      expect(() => stagePack(root, stage)).toThrow(`checksum mismatch ${file}`);
      expect(packFileHashes(stage)).toEqual(before);
    },
  );

  it('refuses a build that says what can’t be, and leaves what is staged', () => {
    const root = builtPack();
    stagePack(root, stage);
    const before = packFileHashes(stage);
    edit(path.join(root, 'dist/snapshot.json'), (snapshot) => (snapshot.help = 'none'));
    reseal(path.join(root, 'dist'));
    expect(() => stagePack(root, stage)).toThrow('snapshot.json');
    expect(packFileHashes(stage)).toEqual(before);
  });

  it('refuses a build that was never sealed', () => {
    const root = builtPack();
    fs.rmSync(path.join(root, 'dist/integrity.json'));
    expect(() => stagePack(root, stage)).toThrow('no integrity.json');
  });

  it('refuses a file that changes while it is copied, and leaves what is staged', () => {
    const root = builtPack();
    stagePack(root, stage);
    const before = packFileHashes(stage);
    const copy = fs.copyFileSync;
    const spy = vi.spyOn(fs, 'copyFileSync').mockImplementation((from, to, mode) => {
      copy(from, to, mode);
      if (String(from).endsWith('/runtime/index.cjs')) fs.appendFileSync(to, '\n// changed during copy');
    });
    syncBuiltinESMExports();
    try {
      expect(() => stagePack(root, stage)).toThrow('checksum mismatch runtime/index.cjs');
      expect(packFileHashes(stage)).toEqual(before);
      expect(fs.readdirSync(tmp).some((file) => file.startsWith('.apack-stage-'))).toBe(false);
    } finally {
      spy.mockRestore();
      syncBuiltinESMExports();
    }
  });
});

describe('verifyPack', () => {
  it.each([PACK_LAYOUT_VERSION + 0.25, PACK_LAYOUT_VERSION - 0.25, PACK_LAYOUT_VERSION + 1, -1, String(PACK_LAYOUT_VERSION), null])(
    'refuses another layout than this one, as does whoever serves a file of it: %j',
    (formatVersion) => {
      staged();
      const info = readPackIntegrity(stage);
      expect(readPackAsset(stage, 'demo-pack', packBuildRevision(info), 'runtime/fe.js').toString()).toBe('export default {};');
      fs.writeFileSync(path.join(stage, 'integrity.json'), JSON.stringify({ ...info, formatVersion }));
      expect(() => verifyPack(stage)).toThrow();
      // Asked for by the revision that such a receipt has, so that it is the layout that is refused
      const revision = packBuildRevision(readPackIntegrity(stage));
      expect(() => readPackAsset(stage, 'demo-pack', revision, 'runtime/fe.js')).toThrow('build changed');
    },
  );

  it('names every file that was changed, is missing or doesn’t belong', () => {
    staged();
    fs.appendFileSync(path.join(stage, 'runtime/index.cjs'), '\n// tampered');
    fs.rmSync(path.join(stage, 'runtime/fe.js'));
    fs.writeFileSync(path.join(stage, 'runtime/extra.js'), '');
    expect(() => verifyPack(stage)).toThrow(
      /(?=.*checksum mismatch runtime\/index\.cjs)(?=.*missing runtime\/fe\.js)(?=.*unexpected runtime\/extra\.js)/s,
    );
  });
});

describe('the compiled content of a build', () => {
  const content = { memos: { path: './src/content/memos', format: { format: 'json', entity: 'Memo', identity: ['title'] } } } as const;
  const withContent = () => path.join(builtPack({ content }), 'dist');
  const indexFile = (dist: string) => path.join(dist, 'runtime/content/content.json');

  it('is listed by its index', () => {
    expect(readPackBuild(withContent()).content).toEqual({
      version: 1,
      packId: 'demo-pack',
      entries: [{ key: 'memos', count: 0, items: [] }],
    });
    expect(readPackBuild(path.join(builtPack({ content: undefined }), 'dist')).content).toBeUndefined();
  });

  it.each<[what: string, breakIt: (dist: string) => void]>([
    ['the index is missing', (dist) => fs.rmSync(indexFile(dist))],
    ['the index is another pack’s', (dist) => edit(indexFile(dist), (index) => (index.packId = 'other-pack'))],
    ['the index leaves a kind out', (dist) => edit(indexFile(dist), (index) => (index.entries = []))],
    [
      'the index has a kind the manifest doesn’t name',
      (dist) => edit(indexFile(dist), (index) => (index.entries as object[]).push({ key: 'ghost', count: 0, items: [] })),
    ],
    ['the file of a kind is missing', (dist) => fs.rmSync(path.join(dist, 'runtime/content/memos.content.json'))],
  ])('is refused, and the build with it, wherever that is read, when %s', async (_what, breakIt) => {
    const dist = withContent();
    stagePack(path.dirname(dist), stage);
    const before = packFileHashes(stage);
    breakIt(dist);
    reseal(dist);
    expect(() => readPackBuild(dist)).toThrow(/content/i);
    expect(packBuildProblem(dist)).toMatchObject({ kind: 'unreadable' });
    expect(() => stagePack(path.dirname(dist), stage)).toThrow(/content/i);
    expect(packFileHashes(stage)).toEqual(before);
    const beforePlace = vi.fn();
    await expect(installPackFromLocal(dist, path.join(tmp, 'packs'), { beforePlace })).rejects.toThrow(/content/i);
    expect(beforePlace).not.toHaveBeenCalled();
  });
});

describe('readPackBuild', () => {
  it.each(['runtime/index.cjs', 'runtime/fe.js'])('refuses a build sealed without the %s its manifest speaks of', async (file) => {
    const dist = path.join(builtPack(), 'dist');
    fs.rmSync(path.join(dist, file));
    reseal(dist);
    expect(() => readPackBuild(dist)).toThrow(`Pack "demo-pack" has no ${file}`);
    const beforePlace = vi.fn();
    await expect(installPackFromLocal(dist, path.join(tmp, 'packs'), { beforePlace })).rejects.toThrow(`has no ${file}`);
    expect(beforePlace).not.toHaveBeenCalled();
  });

  it('asks no frontend of a pack that draws nothing', () => {
    expect(readPackBuild(staged({ features: { memos: {} } })).manifest.features).toEqual({ memos: { description: 'The memos of a test' } });
  });

  it('runs none of it, and reads each file once', () => {
    staged();
    const reads = vi.spyOn(fs, 'readFileSync');
    syncBuiltinESMExports();
    try {
      expect(readPackBuild(stage).manifest.id).toBe('demo-pack');
      for (const file of [PACK_LAYOUT.manifest, PACK_LAYOUT.snapshot]) {
        expect(reads.mock.calls.filter(([name]) => name === path.join(stage, file))).toHaveLength(1);
      }
    } finally {
      reads.mockRestore();
      syncBuiltinESMExports();
    }
  });

  it('knows a build by its files, wherever it lies and in whatever order they are listed', () => {
    const root = builtPack();
    stagePack(root, stage);
    const { revision } = readPackBuild(stage);
    expect(revision).toMatch(/^[a-f0-9]{64}$/);
    const copy = path.join(tmp, 'copy');
    fs.cpSync(stage, copy, { recursive: true });
    edit(
      path.join(copy, 'integrity.json'),
      (integrity) => (integrity.files = Object.fromEntries(Object.entries(integrity.files as object).reverse())),
    );
    expect(readPackBuild(copy).revision).toBe(revision);

    fs.appendFileSync(path.join(root, 'dist/runtime/index.cjs'), '\n// new build');
    reseal(path.join(root, 'dist'));
    stagePack(root, stage);
    expect(readPackBuild(stage).revision).not.toBe(revision);
  });

  it('refuses files of two builds, though each of them is whole', () => {
    staged();
    const read = fs.readFileSync;
    let replaced = false;
    const spy = vi.spyOn(fs, 'readFileSync').mockImplementation((file, options) => {
      if (file === path.join(stage, 'runtime/index.cjs') && !replaced) {
        replaced = true;
        edit(path.join(stage, 'snapshot.json'), (snapshot) => (snapshot.sdkVersion = 'new'));
        reseal(stage);
      }
      return read(file, options);
    });
    syncBuiltinESMExports();
    try {
      expect(() => readPackBuild(stage)).toThrow('checksum mismatch snapshot.json');
      expect(replaced).toBe(true);
      expect(readPackBuild(stage).snapshot.sdkVersion).toBe('new');
    } finally {
      spy.mockRestore();
      syncBuiltinESMExports();
    }
  });

  it.each(['id', 'version'] as const)(
    'refuses a receipt with another %s than the pack, before anything of it is installed',
    async (field) => {
      staged();
      const packsDir = path.join(tmp, 'installed');
      const installed = await installPackFromLocal(stage, packsDir);
      const before = fs.readFileSync(path.join(installed.dir, 'integrity.json'), 'utf8');
      edit(path.join(stage, 'integrity.json'), (integrity) => (integrity[field] = field === 'id' ? 'another-pack' : '9.9.9'));
      expect(() => readPackBuild(stage)).toThrow("isn't the one in the pack's manifest");
      const beforePlace = vi.fn();
      await expect(installPackFromLocal(stage, packsDir, { beforePlace })).rejects.toThrow("isn't the one in the pack's manifest");
      expect(beforePlace).not.toHaveBeenCalled();
      expect(fs.readFileSync(path.join(installed.dir, 'integrity.json'), 'utf8')).toBe(before);
    },
  );

  it.each(['../outside', '/absolute', 'runtime/../index.cjs', 'runtime\\index.cjs', 'integrity.json'])(
    'refuses a receipt that lists %s, which is no path of a file in it',
    (file) => {
      staged();
      edit(path.join(stage, 'integrity.json'), (integrity) => ((integrity.files as Record<string, string>)[file] = 'a'.repeat(64)));
      expect(() => readPackBuild(stage)).toThrow(`invalid checksum entry ${file}`);
    },
  );

  it.each([null, [], {}, { files: {} }])('refuses what is no receipt: %j', (integrity) => {
    staged();
    fs.writeFileSync(path.join(stage, 'integrity.json'), JSON.stringify(integrity));
    expect(() => readPackBuild(stage)).toThrow('Invalid integrity.json');
  });

  it('refuses a link, which no receipt lists', () => {
    staged();
    fs.symlinkSync('index.cjs', path.join(stage, 'runtime/linked.cjs'));
    expect(() => readPackBuild(stage)).toThrow('symbolic link: runtime/linked.cjs');
  });

  it('lists a file called __proto__ as any other', () => {
    staged();
    fs.writeFileSync(path.join(stage, '__proto__'), 'data');
    reseal(stage);
    expect(readPackBuild(stage).integrity.files.__proto__).toBe(sha256File(path.join(stage, '__proto__')));
  });
});

describe('bundle archives', () => {
  it('round-trips through a reproducible .tgz with a matching .sha256 file', async () => {
    staged();
    const first = await createPackArchive(stage, path.join(tmp, 'out1'));
    const second = await createPackArchive(stage, path.join(tmp, 'out2'));
    expect(path.basename(first.file)).toBe('demo-pack-1.2.3.tgz');
    expect(second.sha256).toBe(first.sha256);
    expect(fs.readFileSync(first.checksumFile, 'utf-8')).toBe(`${first.sha256}  demo-pack-1.2.3.tgz\n`);

    const extracted = await extractPackArchive(first.file, path.join(tmp, 'extract'), first.sha256);
    expect(path.basename(extracted)).toBe('demo-pack');
    expect(verifyPack(extracted).version).toBe('1.2.3');
  });

  it('refuses an archive whose checksum does not match', async () => {
    staged();
    const { file } = await createPackArchive(stage, path.join(tmp, 'out'));
    await expect(extractPackArchive(file, path.join(tmp, 'extract'), '0'.repeat(64))).rejects.toThrow(/Checksum mismatch/);
  });
});

describe('what an archive may unpack', () => {
  interface Entry {
    path: string;
    type?: tar.Header['type'];
    linkpath?: string;
    body?: string;
  }
  /** A .tgz written header by header, since tar's own `create` can't be asked for most of these */
  function archiveOf(...entries: Entry[]): string {
    const blocks = entries.flatMap(({ path: name, type = 'File', linkpath, body = '' }) => {
      const header = new tar.Header({ path: name, type, linkpath, size: body.length, mode: 0o644, mtime: new Date(0) });
      const head = Buffer.alloc(512);
      header.encode(head);
      const content = Buffer.alloc(Math.ceil(body.length / 512) * 512);
      content.write(body);
      return [head, content];
    });
    const file = path.join(tmp, 'crafted.tgz');
    fs.writeFileSync(file, gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)])));
    return file;
  }
  /** A zip of stored entries, each with its Unix mode, which is what makes one a link */
  function zipOf(...entries: Array<{ path: string; body: string; mode: number }>): Buffer {
    const locals: Buffer[] = [],
      directory: Buffer[] = [];
    for (const { path: name, body, mode } of entries) {
      // Version needed 10, no flags, stored, no date, then checksum, both sizes and the name's length
      const shared = Buffer.alloc(26);
      shared.writeUInt16LE(10, 0);
      shared.writeUInt32LE(crc32(body), 10);
      shared.writeUInt32LE(body.length, 14);
      shared.writeUInt32LE(body.length, 18);
      shared.writeUInt16LE(name.length, 22);
      const rest = Buffer.alloc(14);
      rest.writeUInt32LE((mode << 16) >>> 0, 6);
      rest.writeUInt32LE(Buffer.concat(locals).length, 10);
      directory.push(Buffer.from('PK\x01\x02'), Buffer.from([30, 3]), shared, rest, Buffer.from(name));
      locals.push(Buffer.from('PK\x03\x04'), shared, Buffer.from(name + body));
    }
    const end = Buffer.alloc(22);
    end.write('PK\x05\x06');
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(Buffer.concat(directory).length, 12);
    end.writeUInt32LE(Buffer.concat(locals).length, 16);
    return Buffer.concat([...locals, ...directory, end]);
  }
  const pack: Entry[] = [
    { path: 'demo/', type: 'Directory' },
    { path: 'demo/apack.json', body: '{}' },
  ];

  it.each<[string, Entry, string]>([
    ['a symbolic link', { path: 'demo/link', type: 'SymbolicLink', linkpath: '/etc' }, 'demo/link (SymbolicLink)'],
    ['a hard link', { path: 'demo/link', type: 'Link', linkpath: 'demo/apack.json' }, 'demo/link (Link)'],
    ['a device', { path: 'demo/dev', type: 'CharacterDevice' }, 'demo/dev (CharacterDevice)'],
    ['a pipe', { path: 'demo/pipe', type: 'FIFO' }, 'demo/pipe (FIFO)'],
    ['a path above the destination', { path: 'demo/../../escaped', body: 'x' }, 'demo/../../escaped'],
    ['an absolute path', { path: '/tmp/apack-escaped', body: 'x' }, '/tmp/apack-escaped'],
    ['a path on another Windows drive', { path: 'c:/escaped', body: 'x' }, 'c:/escaped'],
  ])('refuses %s, writing nothing', async (_what, entry, named) => {
    const destination = path.join(tmp, 'extract/into');

    await expect(extractPackArchive(archiveOf(...pack, entry), destination)).rejects.toThrow(
      `crafted.tgz contains files that a pack can't include: ${named}`,
    );

    expect(fs.existsSync(destination)).toBe(false);
    expect(fs.existsSync(path.join(tmp, 'escaped'))).toBe(false);
  });

  it('unpacks regular files and folders, a name with dots in it included', async () => {
    const extracted = await extractPackArchive(archiveOf(...pack, { path: 'demo/a..b', body: 'x' }), path.join(tmp, 'extract'));
    expect(fs.readdirSync(extracted).sort()).toEqual(['a..b', 'apack.json']);
  });

  const zippedPack = { path: 'demo/apack.json', body: '{}', mode: 0o100644 };

  it.each<[string, { path: string; body: string; mode: number }, string]>([
    ['a link', { path: 'demo/link', body: '/etc', mode: 0o120777 }, 'demo/link (SymbolicLink)'],
    ['a pipe', { path: 'demo/pipe', body: '', mode: 0o010644 }, 'demo/pipe (FIFO)'],
    ['a path above the destination', { path: 'demo/../../escaped', body: 'x', mode: 0o100644 }, 'demo/../../escaped'],
    ['an absolute path', { path: '/tmp/apack-escaped', body: 'x', mode: 0o100644 }, '/tmp/apack-escaped'],
  ])('refuses a zip holding %s', async (_what, entry, named) => {
    const file = path.join(tmp, 'crafted.zip');
    fs.writeFileSync(file, zipOf(zippedPack, entry));
    await expect(installPackFromLocal(file, path.join(tmp, 'packs'))).rejects.toThrow(
      `crafted.zip contains files that a pack can't include: ${named}`,
    );
  });

  it.each<[string, () => Buffer]>([
    ['is cut short', () => zipOf(zippedPack).subarray(0, -10)],
    [
      'lists more than it holds',
      () => {
        const zip = zipOf(zippedPack);
        zip.writeUInt16LE(2, zip.length - 12);
        return zip;
      },
    ],
    ['is empty', () => Buffer.alloc(0)],
  ])('refuses a zip that %s', async (_what, bytes) => {
    const file = path.join(tmp, 'crafted.zip');
    fs.writeFileSync(file, bytes());
    await expect(installPackFromLocal(file, path.join(tmp, 'packs'))).rejects.toThrow("crafted.zip isn't a zip file apack can read");
  });

  it("unpacks a zip on Windows with the system's own tar, which has no unzip", () => {
    expect(zipCommand('C:\\pack.zip', 'C:\\out', 'win32', { SystemRoot: 'D:\\Windows' })).toEqual([
      'D:\\Windows\\System32\\tar.exe',
      ['-xf', 'C:\\pack.zip', '-C', 'C:\\out'],
    ]);
    expect(zipCommand('/pack.zip', '/out', 'linux', {})).toEqual(['unzip', ['-o', '/pack.zip', '-d', '/out']]);
  });
});

describe('what a file browser leaves in an installed pack', () => {
  const LEFT = ['.DS_Store', 'runtime/.DS_Store', 'Thumbs.db', 'desktop.ini', 'runtime/._index.cjs'];
  async function installed(): Promise<string> {
    const { dir } = await installPackFromLocal(builtPack(), path.join(tmp, 'packs'));
    return dir;
  }

  it('is no part of the build: the pack still verifies, unchanged', async () => {
    const dir = await installed();
    const { revision } = readPackBuild(dir);
    for (const file of LEFT) fs.writeFileSync(path.join(dir, file), 'left');
    expect(readPackBuild(dir).revision).toBe(revision);
  });

  it('is never served, not even from a receipt that lists it', async () => {
    const dir = await installed();
    fs.writeFileSync(path.join(dir, '.DS_Store'), 'left');
    expect(() => readPackAsset(dir, 'demo-pack', packBuildRevision(readPackIntegrity(dir)), '.DS_Store')).toThrow('does not declare asset');

    expect(packFileHashes(dir)).not.toHaveProperty(['.DS_Store']);
    const listed = readPackIntegrity(dir);
    listed.files['.DS_Store'] = sha256File(path.join(dir, '.DS_Store'));
    fs.writeFileSync(path.join(dir, 'integrity.json'), JSON.stringify(listed));
    expect(() => verifyPack(dir)).toThrow('missing .DS_Store');
    expect(() => readPackAsset(dir, 'demo-pack', packBuildRevision(listed), '.DS_Store')).toThrow('does not declare asset');
  });

  it.each(['notes.txt', '.DS_Store.js', 'runtime/.hidden', '.apack.json.swp'])('excuses nothing else: %s is refused', async (file) => {
    const dir = await installed();
    fs.writeFileSync(path.join(dir, file), 'left');
    expect(() => verifyPack(dir)).toThrow(`unexpected ${file}`);
  });

  it('is a file: a link of such a name is refused as any other', async () => {
    const dir = await installed();
    fs.symlinkSync('/etc/hosts', path.join(dir, '.DS_Store'));
    expect(() => verifyPack(dir)).toThrow('Pack contains a symbolic link: .DS_Store');
  });
});

describe('verified installation candidate', () => {
  it.each(['unsealed-change', 'valid-replacement', 'changed-provenance'])(
    'refuses %s during copying before teardown or replacement',
    async (kind) => {
      const packsDir = path.join(tmp, 'packs');
      const installed = await installPackFromLocal(builtPack(), packsDir);
      const before = readPackBuild(installed.dir).revision;
      const source = path.join(tmp, 'incoming-layout');
      stagePack(builtPack({ version: '2.0.0' }), source);
      const copy = fs.cpSync;
      const spy = vi.spyOn(fs, 'cpSync').mockImplementation((from, to, options) => {
        if (String(from) === fs.realpathSync(source)) {
          const receipt = readPackIntegrity(source);
          if (kind === 'changed-provenance') receipt.provenance = { commit: 'different-origin' };
          else fs.appendFileSync(path.join(source, 'runtime/index.cjs'), '\n// changed during copying');
          if (kind === 'valid-replacement') receipt.files = packFileHashes(source);
          fs.writeFileSync(path.join(source, 'integrity.json'), JSON.stringify(receipt));
        }
        copy(from, to, options);
      });
      syncBuiltinESMExports();
      const beforePlace = vi.fn();
      try {
        await expect(installPackFromLocal(source, packsDir, { beforePlace })).rejects.toThrow(
          kind === 'unsealed-change' ? 'checksum mismatch runtime/index.cjs' : 'The pack changed while it was being installed',
        );
        expect(beforePlace).not.toHaveBeenCalled();
        expect(readPackBuild(installed.dir).revision).toBe(before);
        expect(fs.readdirSync(packsDir)).toEqual(['demo-pack']);
      } finally {
        spy.mockRestore();
        syncBuiltinESMExports();
      }
    },
  );

  it('keeps the verified candidate independent of changes to the source during teardown', async () => {
    const source = path.join(tmp, 'incoming-layout');
    stagePack(builtPack(), source);
    const expected = readPackBuild(source);
    const result = await installPackFromLocal(source, path.join(tmp, 'packs'), {
      beforePlace: (manifest) => {
        expect(manifest.id).toBe(expected.manifest.id);
        fs.appendFileSync(path.join(source, 'runtime/index.cjs'), '\n// changed after candidate acceptance');
        const receipt = readPackIntegrity(source);
        receipt.files = packFileHashes(source);
        fs.writeFileSync(path.join(source, 'integrity.json'), JSON.stringify(receipt));
      },
    });
    expect(readPackBuild(result.dir).revision).toBe(expected.revision);
    expect(result.integrity).toEqual(expected.integrity);
    expect(readPackBuild(source).revision).not.toBe(expected.revision);
  });

  it.each(['hostVersion', 'id'] as const)('checks copied %s when the source changed after its initial hint was read', async (field) => {
    const packsDir = path.join(tmp, 'packs');
    const installed = await installPackFromLocal(builtPack(), packsDir);
    const before = readPackBuild(installed.dir).revision;
    const source = path.join(tmp, 'incoming-layout');
    stagePack(builtPack({ version: '2.0.0' }), source);
    const read = fs.readFileSync;
    let changed = false;
    const spy = vi.spyOn(fs, 'readFileSync').mockImplementation((file, options) => {
      if (file === path.join(source, 'integrity.json') && !changed) {
        changed = true;
        edit(path.join(source, 'apack.json'), (manifest) => (manifest[field] = field === 'hostVersion' ? '>=9.0.0' : 'other-pack'));
        reseal(source);
      }
      return read(file, options);
    });
    syncBuiltinESMExports();
    const beforePlace = vi.fn();
    try {
      await expect(installPackFromLocal(source, packsDir, { hostVersion: '0.3.14', beforePlace })).rejects.toThrow(
        field === 'hostVersion' ? '>=9.0.0' : 'The pack changed while it was being installed',
      );
      expect(changed).toBe(true);
      expect(beforePlace).not.toHaveBeenCalled();
      expect(readPackBuild(source).manifest[field]).toBe(field === 'hostVersion' ? '>=9.0.0' : 'other-pack');
      expect(readPackBuild(installed.dir).revision).toBe(before);
      expect(fs.readdirSync(packsDir)).toEqual(['demo-pack']);
    } finally {
      spy.mockRestore();
      syncBuiltinESMExports();
    }
  });

  it('does not let hook-owned metadata edits change the installation target or result', async () => {
    const source = path.join(tmp, 'incoming-layout');
    stagePack(builtPack(), source);
    const expected = readPackBuild(source);
    const result = await installPackFromLocal(source, path.join(tmp, 'packs'), {
      beforePlace: (manifest) => {
        const editable = manifest as { id: string; version: string };
        editable.id = '../outside';
        editable.version = 'changed';
      },
    });
    expect(result.id).toBe('demo-pack');
    expect(result.version).toBe('1.2.3');
    expect(result.dir).toBe(path.join(tmp, 'packs/demo-pack'));
    expect(readPackBuild(result.dir).revision).toBe(expected.revision);
    expect(fs.existsSync(path.join(tmp, 'outside'))).toBe(false);
  });

  it('cleans the private candidate and retains the installed build if teardown refuses', async () => {
    const packsDir = path.join(tmp, 'packs');
    const installed = await installPackFromLocal(builtPack(), packsDir);
    const before = readPackBuild(installed.dir).revision;
    await expect(
      installPackFromLocal(builtPack({ version: '2.0.0' }), packsDir, {
        beforePlace: () => {
          throw new Error('teardown refused');
        },
      }),
    ).rejects.toThrow('teardown refused');
    expect(readPackBuild(installed.dir).revision).toBe(before);
    expect(fs.readdirSync(packsDir)).toEqual(['demo-pack']);
  });
});

describe('installation acceptance', () => {
  it('keeps the prior verified build when runtime acceptance refuses a replacement', async () => {
    const packsDir = path.join(tmp, 'packs');
    const installed = await installPackFromLocal(builtPack(), packsDir);
    const previous = readPackBuild(installed.dir);
    const accept = vi.fn((candidate) => {
      expect(candidate).toMatchObject({ id: installed.id, version: '2.0.0', dir: installed.dir });
      expect(readPackBuild(candidate.dir).integrity).toEqual(candidate.integrity);
      expect(readPackBuild(candidate.dir).revision).not.toBe(previous.revision);
      throw new Error('runtime registration refused');
    });
    await expect(installPackFromLocal(builtPack({ version: '2.0.0' }), packsDir, { accept })).rejects.toThrow(
      'runtime registration refused',
    );
    expect(accept).toHaveBeenCalledOnce();
    expect(readPackBuild(installed.dir)).toEqual(previous);
    expect(fs.readdirSync(packsDir)).toEqual([installed.id]);
  });

  it('removes a refused first installation', async () => {
    const packsDir = path.join(tmp, 'packs');
    await expect(
      installPackFromLocal(builtPack(), packsDir, {
        accept: (candidate) => {
          expect(readPackBuild(candidate.dir).integrity).toEqual(candidate.integrity);
          throw new Error('runtime registration refused');
        },
      }),
    ).rejects.toThrow('runtime registration refused');
    expect(fs.readdirSync(packsDir)).toEqual([]);
  });

  it('publishes accepted bytes and keeps result metadata independent of the callback', async () => {
    const packsDir = path.join(tmp, 'packs');
    await installPackFromLocal(builtPack(), packsDir);
    const result = await installPackFromLocal(builtPack({ version: '2.0.0' }), packsDir, {
      accept: (candidate) => {
        expect(readPackBuild(candidate.dir).integrity).toEqual(candidate.integrity);
        candidate.integrity.files['runtime/index.cjs'] = 'callback mutation';
        return undefined;
      },
    });
    expect(result.integrity).toEqual(readPackBuild(result.dir).integrity);
    expect(result.version).toBe('2.0.0');
    expect(fs.readdirSync(packsDir)).toEqual([result.id]);
  });
});

describe('installPackFromLocal (pack layout path)', () => {
  it('removes its temporary staging directory when the build is refused', async () => {
    const root = builtPack();
    edit(path.join(root, 'dist/apack.json'), (manifest) => (manifest.version = '2.0.0'));
    const staging = vi.spyOn(fs, 'mkdtempDisposableSync');
    syncBuiltinESMExports();
    const created = () =>
      staging.mock.results.flatMap((result) =>
        result.type === 'return' && typeof result.value?.path === 'string' ? [result.value.path] : [],
      );
    try {
      await expect(installPackFromLocal(root, path.join(tmp, 'packs'))).rejects.toThrow('checksum mismatch apack.json');
      expect(created()).toHaveLength(1);
      expect(fs.existsSync(created()[0])).toBe(false);
    } finally {
      const directories = created();
      staging.mockRestore();
      syncBuiltinESMExports();
      for (const directory of directories) fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each(['source', 'staged'])('leaves the installed build, and its pack running, when a %s one was changed since', async (kind) => {
    const packsDir = path.join(tmp, 'packs');
    const installed = await installPackFromLocal(builtPack(), packsDir);
    const before = packFileHashes(installed.dir);
    const root = builtPack({ version: '2.0.0' });
    if (kind === 'staged') stagePack(root, stage);
    const [input, manifest] = kind === 'staged' ? [stage, 'apack.json'] : [root, 'dist/apack.json'];
    edit(path.join(input, manifest), ({ features }) => ((features as Record<string, object>).added = { description: 'Not built' }));
    const beforePlace = vi.fn();
    await expect(installPackFromLocal(input, packsDir, { beforePlace })).rejects.toThrow('checksum mismatch apack.json');
    expect(beforePlace).not.toHaveBeenCalled();
    expect(packFileHashes(installed.dir)).toEqual(before);
  });

  it.each(['directory', 'archive'])('routes a local %s through the sourceKind selector', async (kind) => {
    let inputPath = builtPack();
    if (kind === 'archive') {
      stagePack(inputPath, stage);
      inputPath = (await createPackArchive(stage, path.join(tmp, 'out'))).file;
    }
    const result = await installPack(inputPath, 'local', path.join(tmp, 'packs'));
    expect(result).toMatchObject({ id: 'demo-pack', version: '1.2.3' });
    expect(verifyPack(result.dir).id).toBe('demo-pack');
  });
  it('stages a built source pack and installs only the staged pack', async () => {
    const packsDir = path.join(tmp, 'packs');
    const result = await installPackFromLocal(builtPack(), packsDir);

    expect(result.integrity.id).toBe('demo-pack');
    expect(fs.readdirSync(result.dir).sort()).toEqual(['apack.json', 'integrity.json', 'runtime', 'snapshot.json']);
    expect(verifyPack(result.dir).version).toBe('1.2.3');
    // no staging or replacement leftovers in the packs dir
    expect(fs.readdirSync(packsDir)).toEqual(['demo-pack']);
  });

  // At install, rather than skipped at the app's next start
  it('refuses a pack an older apack CLI built than the app reads, leaving nothing installed', async () => {
    const packsDir = path.join(tmp, 'packs');
    const source = builtPack();
    edit(path.join(source, 'dist/snapshot.json'), (snapshot) => delete snapshot.format);

    await expect(installPackFromLocal(source, packsDir, { packFormat: PACK_SNAPSHOT_FORMAT })).rejects.toThrow(
      `Pack "demo-pack" can't be installed: it was built with an older version of apack (no format), and this version reads format ${PACK_SNAPSHOT_FORMAT}. Install a newer version of the pack, or build it again.`,
    );
    expect(fs.existsSync(path.join(packsDir, 'demo-pack'))).toBe(false);
  });

  // `apack pack install` and `apack pack dev` pass the format the app recorded, which need not be the one this process reads
  it("checks against the app's format, not this process's: refusing one only this process reads, installing one only the app reads", async () => {
    const packsDir = path.join(tmp, 'packs');
    const appFormat = PACK_SNAPSHOT_FORMAT + 1;

    await expect(installPackFromLocal(builtPack(), packsDir, { packFormat: appFormat })).rejects.toThrow(
      `Pack "demo-pack" can't be installed: it was built with an older version of apack (format ${PACK_SNAPSHOT_FORMAT}), and this version reads format ${appFormat}. Install a newer version of the pack, or build it again.`,
    );
    expect(fs.existsSync(path.join(packsDir, 'demo-pack'))).toBe(false);

    const source = builtPack();
    edit(path.join(source, 'dist/snapshot.json'), (snapshot) => (snapshot.format = appFormat));
    reseal(path.join(source, 'dist'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await installPackFromLocal(source, packsDir, { packFormat: appFormat });
      expect(fs.existsSync(path.join(packsDir, 'demo-pack', 'apack.json'))).toBe(true);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('says a pack newer than the app reads needs the app updated', async () => {
    const source = builtPack();
    await expect(installPackFromLocal(source, path.join(tmp, 'packs'), { packFormat: PACK_SNAPSHOT_FORMAT - 1 })).rejects.toThrow(
      `it was built with a newer version of apack (format ${PACK_SNAPSHOT_FORMAT}), and this version reads format ${PACK_SNAPSHOT_FORMAT - 1}. Update apack to use it.`,
    );
  });

  // No apack that records its format has started with the data dir, so nothing says which one it reads
  it("installs, when the app's format isn't known, a pack in a format this process doesn't read, warning that the app decides", async () => {
    const packsDir = path.join(tmp, 'packs');
    const source = builtPack();
    edit(path.join(source, 'dist/snapshot.json'), (snapshot) => (snapshot.format = PACK_SNAPSHOT_FORMAT + 1));
    reseal(path.join(source, 'dist'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await installPackFromLocal(source, packsDir);

      expect(fs.existsSync(path.join(packsDir, 'demo-pack', 'apack.json'))).toBe(true);
      const warning = warn.mock.calls.flat().join('\n');
      expect(warning).toContain(
        `"demo-pack" may not load: it was built with a newer version of apack (format ${PACK_SNAPSHOT_FORMAT + 1})`,
      );
      expect(warning).toContain("Which format apack reads isn't recorded");
    } finally {
      warn.mockRestore();
    }
  });

  it('installs a verified archive and replaces the previous version', async () => {
    const packsDir = path.join(tmp, 'packs');
    await installPackFromLocal(builtPack({ version: '1.0.0' }), packsDir);

    staged({ version: '2.0.0' });
    const { file, sha256 } = await createPackArchive(stage, path.join(tmp, 'out'));
    const result = await installPackFromLocal(file, packsDir, { sha256 });

    expect(result.version).toBe('2.0.0');
    expect(fs.readdirSync(packsDir)).toEqual(['demo-pack']);
  });

  it('refuses a tampered bundle and leaves the installed version in place', async () => {
    const packsDir = path.join(tmp, 'packs');
    await installPackFromLocal(builtPack({ version: '1.0.0' }), packsDir);

    staged({ version: '2.0.0' });
    fs.appendFileSync(path.join(stage, 'runtime/index.cjs'), '\n// tampered');

    await expect(installPackFromLocal(stage, packsDir)).rejects.toThrow(/failed verification/);
    expect(JSON.parse(fs.readFileSync(path.join(packsDir, 'demo-pack', 'apack.json'), 'utf-8')).version).toBe('1.0.0');
    expect(fs.readdirSync(packsDir)).toEqual(['demo-pack']);
  });

  it('refuses an unbuilt pack directory, naming the build it needs', async () => {
    const root = builtPack();
    fs.rmSync(path.join(root, 'dist'), { recursive: true });
    await expect(installPackFromLocal(root, path.join(tmp, 'packs'))).rejects.toThrow(
      `The pack at ${root} is not built. Run "apack pack build" first.`,
    );
    expect(fs.existsSync(path.join(tmp, 'packs', 'demo-pack'))).toBe(false);
  });

  it('refuses a pack the host version does not satisfy', async () => {
    await expect(
      installPackFromLocal(builtPack({ hostVersion: '>=99.0.0' }), path.join(tmp, 'packs'), { hostVersion: '0.3.14' }),
    ).rejects.toThrow(/requires apack >=99\.0\.0, and this is version 0\.3\.14/);
  });

  it('accepts prerelease hosts within range', async () => {
    const result = await installPackFromLocal(builtPack({ hostVersion: '>=0.3.0' }), path.join(tmp, 'packs'), {
      hostVersion: '0.4.0-beta.1',
    });
    expect(result.id).toBe('demo-pack');
  });
});

describe('installPackFromLocal (checksums)', () => {
  /** The built pack zipped up, or null where `zip` isn't installed. */
  async function zippedPack(): Promise<string | null> {
    const zipPath = path.join(tmp, 'pack.zip');
    try {
      await execFileWhileWorking('zip', ['-r', zipPath, '.'], { cwd: builtPack() });
    } catch {
      return null;
    }
    return zipPath;
  }

  it('refuses a .zip whose checksum does not match, unpacking nothing', async () => {
    const zipPath = await zippedPack();
    if (!zipPath) return;
    const packsDir = path.join(tmp, 'packs');

    await expect(installPackFromLocal(zipPath, packsDir, { sha256: '0'.repeat(64) })).rejects.toThrow(/Checksum mismatch for pack\.zip/);
    expect(fs.readdirSync(packsDir)).toEqual([]);
  });

  it('installs a .zip whose checksum matches', async () => {
    const zipPath = await zippedPack();
    if (!zipPath) return;
    const packsDir = path.join(tmp, 'packs');

    const result = await installPackFromLocal(zipPath, packsDir, { sha256: sha256File(zipPath) });
    expect(result.version).toBe('1.2.3');
  });
});

describe('installPackFromGitHub', () => {
  /** A release of demo-pack serving its archive from memory; `checksum` defaults to the archive's own, null publishes none. */
  async function mockRelease(checksum?: string | null) {
    staged();
    const { file, sha256 } = await createPackArchive(stage, path.join(tmp, 'out'));
    const name = path.basename(file);
    const published = checksum === undefined ? sha256 : checksum;
    const assets = [
      { name, browser_download_url: `https://example.test/${name}` },
      ...(published === null ? [] : [{ name: `${name}.sha256`, browser_download_url: `https://example.test/${name}.sha256` }]),
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.startsWith('https://api.github.com/')) return new Response(JSON.stringify({ assets }), { status: 200 });
        if (url.endsWith('.sha256')) return new Response(`${published}  ${name}\n`, { status: 200 });
        return new Response(fs.readFileSync(file), { status: 200 });
      }),
    );
    return { name };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(['', 'invalid', 'a'.repeat(63)])('refuses a malformed explicit pin before any GitHub request: %s', async (sha256) => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    await expect(installPackFromGitHub('acme/pack@v1.2.3', path.join(tmp, 'packs'), { sha256 })).rejects.toThrow(/64-character SHA-256/);
    expect(request).not.toHaveBeenCalled();
  });

  it.each([undefined, 'github'])('routes a GitHub release with sourceKind %s', async (sourceKind) => {
    await mockRelease();

    const result = await installPack('acme/pack', sourceKind, path.join(tmp, 'packs'));
    expect(result.version).toBe('1.2.3');
  });

  it('encodes release tags as a single URL component', async () => {
    await mockRelease();
    await installPackFromGitHub('acme/pack@release/v1.2.3', path.join(tmp, 'packs'));
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe('https://api.github.com/repos/acme/pack/releases/tags/release%2Fv1.2.3');
  });

  it('publishes the source and keeps the disabled choice before CLI or development acceptance', async () => {
    await mockRelease();
    const installedPacksFile = path.join(tmp, 'installed-packs.json');
    const packsDir = path.join(tmp, 'packs');
    const rows = () => readInstalledPacks(installedPacksFile, { strict: true });
    const retained = {
      id: 'demo-pack',
      enabled: false,
      updatesWith: 'user' as const,
      installedAt: new Date(0).toISOString(),
      lastError: 'content failed',
    };
    writeInstalledPacks(
      [{ ...retained, installedFrom: 'old/source', availableVersion: '1.2.3', availableTag: 'v1.2.3', updateCheckError: 'stale check' }],
      installedPacksFile,
    );
    const installedFrom = 'acme/pack@v1.2.3';
    await installPackFromGitHub(installedFrom, packsDir, {
      installedPacksFile,
      accept: () => {
        expect(rows()).toEqual([{ ...retained, installedFrom }]);
      },
    });
    expect(rows()).toEqual([{ ...retained, installedFrom }]);
    await installPackFromLocal(builtPack({ version: '2.0.0' }), packsDir, {
      installedPacksFile,
      accept: () => {
        expect(rows()).toEqual([retained]);
      },
    });
    expect(rows()).toEqual([retained]);
  });

  it('refuses a release with no checksum asset, naming how to publish one', async () => {
    const { name } = await mockRelease(null);

    await expect(installPackFromGitHub('acme/pack@v1.2.3', path.join(tmp, 'packs'))).rejects.toThrow(
      `Release v1.2.3 of acme/pack has no ${name}.sha256, so the download can't be verified. Attach one to the release, or install the pack with a checksum you know.`,
    );
    expect(fs.existsSync(path.join(tmp, 'packs'))).toBe(false);
  });

  it("refuses a release whose published checksum isn't the archive's", async () => {
    await mockRelease('0'.repeat(64));

    await expect(installPackFromGitHub('acme/pack', path.join(tmp, 'packs'))).rejects.toThrow(/Checksum mismatch/);
  });

  it('refuses a checksum file that holds something else', async () => {
    await mockRelease('not a checksum');

    await expect(installPackFromGitHub('acme/pack', path.join(tmp, 'packs'))).rejects.toThrow(/doesn't contain a SHA-256 checksum/);
  });
});

describe('installPackFromUrl', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([undefined, 'url'])('routes a URL with sourceKind %s under a timeout', async (sourceKind) => {
    staged();
    const { file, sha256 } = await createPackArchive(stage, path.join(tmp, 'out'));
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(fs.readFileSync(file), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await installPack('https://example.test/demo-pack-1.2.3.tgz', sourceKind, path.join(tmp, 'packs'), { sha256 });
    expect(result.version).toBe('1.2.3');
    expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('names the URL when the download times out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('The operation was aborted due to timeout');
      }),
    );

    await expect(installPackFromUrl('https://example.test/demo-pack-1.2.3.tgz', path.join(tmp, 'packs'))).rejects.toThrow(
      'Downloading https://example.test/demo-pack-1.2.3.tgz failed: The operation was aborted due to timeout',
    );
  });
});

// The id is joined onto the packs dir and deleted recursively, whoever passes it
describe('uninstallPack', () => {
  it.each([['..'], [''], ['a/../..'], ['.'], ['/tmp']])('refuses %j, which is not a pack id, and deletes nothing', async (packId) => {
    const packsDir = path.join(tmp, 'data', 'packs');
    fs.mkdirSync(path.join(packsDir, 'demo-pack'), { recursive: true });

    await expect(uninstallPack(packId, packsDir, { installedPacksFile: path.join(tmp, 'installed-packs.json') })).rejects.toThrow(
      `"${packId}" isn't a pack ID`,
    );
    expect(fs.existsSync(path.join(packsDir, 'demo-pack'))).toBe(true);
  });

  it('deletes an installed pack', async () => {
    const packsDir = path.join(tmp, 'packs');
    fs.mkdirSync(path.join(packsDir, 'demo-pack'), { recursive: true });

    await uninstallPack('demo-pack', packsDir, { installedPacksFile: path.join(tmp, 'installed-packs.json') });
    expect(fs.existsSync(path.join(packsDir, 'demo-pack'))).toBe(false);
    expect(fs.existsSync(packsDir)).toBe(true);
  });
});
