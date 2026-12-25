// What comes out of an archive is what went into it, whichever `tar` made it, and nothing comes out of one that isn't whole or
// holds what a pack can't.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { gzipSync } from 'node:zlib';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import * as tar from 'tar';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { unpackArchive } from '../src/index.ts';
import { saidBefore, tarOf, tgzOf, type Entry } from './_support/release.ts';

const LIMIT = 8 * 1024 ** 2;
const unpack = (archive: Uint8Array<ArrayBuffer>, limit = LIMIT) => unpackArchive('demo-1.0.0.tgz', archive, limit);
/** Changes a header, and its checksum to what it comes to then */
function change(header: Buffer, by: (header: Buffer) => void): void {
  by(header);
  header.write('        ', 148);
  header.write(
    `${header
      .reduce((sum, byte) => sum + byte, 0)
      .toString(8)
      .padStart(6, '0')}\0 `,
    148,
  );
}
const pack: Entry[] = [
  { path: 'demo/', type: 'Directory' },
  { path: 'demo/apack.json', body: '{}' },
];
/** What was unpacked, as text by path */
async function filesIn(archive: Uint8Array<ArrayBuffer>): Promise<Record<string, string>> {
  const { files } = await unpack(archive);
  return Object.fromEntries([...files].map(([file, { bytes }]) => [file, Buffer.from(bytes).toString()]));
}

describe('an archive that a tar made', () => {
  /** Names and sizes that a header has to be written in another way for */
  const TREE: Readonly<Record<string, string>> = {
    'apack.json': '{}',
    'an empty file': '',
    'runtime/one-block': 'x'.repeat(512),
    'runtime/one-more': 'y'.repeat(513),
    'runtime/a..b': 'dots',
    'documents/Übersicht – 設計.md': 'ä',
    [`${'n'.repeat(120)}.md`]: 'a long name',
    [`${'folder/'.repeat(20)}deep.md`]: 'a long path',
    [`${'f'.repeat(90)}/${'g'.repeat(90)}/${'h'.repeat(150)}.md`]: 'longer than any header has room for',
  };
  /** What POSIX's own header takes, with nothing before it that says more */
  const plain = (file: string) => /^[ -~]*$/.test(file) && file.length < 240 && path.posix.basename(file).length < 100;
  let dir: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-archive-'));
    for (const [file, text] of Object.entries(TREE)) {
      for (const root of plain(file) ? ['whole', 'plain'] : ['whole']) {
        fs.mkdirSync(path.dirname(path.join(dir, root, 'demo', file)), { recursive: true });
        fs.writeFileSync(path.join(dir, root, 'demo', file), text);
      }
    }
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('as `apack pack export` does has each file, whatever it is called and however long that is', async () => {
    const file = path.join(dir, 'export.tgz');
    const cwd = path.join(dir, 'whole/demo');
    await tar.create({ gzip: true, file, cwd, prefix: 'demo', portable: true, noMtime: true }, fs.readdirSync(cwd));
    expect(await filesIn(fs.readFileSync(file))).toEqual(TREE);
  });

  it.each(['ustar', 'pax', 'gnu'])("of the system's own, in the format %s", async (format) => {
    // The one of macOS and Windows calls GNU's by another name than GNU's does
    const named = format === 'gnu' && (await execFileWhileWorking('tar', ['--version'])).stdout.includes('bsdtar') ? 'gnutar' : format;
    const file = path.join(dir, `${format}.tgz`);
    const from = path.join(dir, format === 'ustar' ? 'plain' : 'whole');
    await execFileWhileWorking('tar', [`--format=${named}`, '-czf', file, '-C', from, 'demo']);
    const expected = Object.entries(TREE).filter(([name]) => format !== 'ustar' || plain(name));
    expect(expected.length).toBeGreaterThan(4);
    expect(await filesIn(fs.readFileSync(file))).toEqual(Object.fromEntries(expected));
  });

  it('of a repository, as `git archive` makes one, says first what it was made of', async () => {
    const commit = { ...saidBefore(`comment=${'a'.repeat(40)}`), path: 'pax_global_header', type: 'GlobalExtendedHeader' } as const;
    const archive = tgzOf(commit, ...pack);
    expect(await filesIn(archive)).toEqual({ 'apack.json': '{}' });
  });

  it('may say how long a file is before the entry, for one that a header has no number for', async () => {
    const long = tarOf(saidBefore('size=5'), { path: 'demo/long', body: 'hello' });
    change(long.subarray(1024, 1536), (header) => header.write('00000000000\0', 124));
    expect(await filesIn(gzipSync(long))).toEqual({ long: 'hello' });
  });

  it("may have more about a file where POSIX has the beginning of a long path, in GNU's own format", async () => {
    const archive = tarOf({ path: 'demo/dated', body: 'x' });
    change(archive.subarray(0, 512), (header) => {
      header.write('ustar  \0', 257);
      header.write('14000000000\0', 345);
    });
    expect(await filesIn(gzipSync(archive))).toEqual({ dated: 'x' });
  });

  it('says which files may be run', async () => {
    const { folder, files } = await unpack(tgzOf(...pack, { path: 'demo/tool', body: '#!', mode: 0o755 }));
    expect(folder).toBe('demo');
    expect([...files].map(([file, { executable }]) => [file, executable])).toEqual([
      ['apack.json', false],
      ['tool', true],
    ]);
  });

  it('may have names that are only much alike', async () => {
    const alike = ['a/b', 'a-b', 'a.b', 'ab', 'a b/a', 'a/a/b', 'b/a/b', 'a/bb'];
    expect(Object.keys(await filesIn(tgzOf(...alike.map((file) => ({ path: `demo/${file}`, body: 'x' })))))).toEqual(alike);
  });

  it('leaves out what a file browser left in the folder', async () => {
    const left = ['._demo', 'demo/.DS_Store', 'demo/runtime/._index.cjs', 'demo/Thumbs.db'].map((file) => ({ path: file, body: 'left' }));
    expect(await filesIn(tgzOf(...pack, ...left))).toEqual({ 'apack.json': '{}' });
  });
});

describe('an archive is refused', () => {
  it.each<[string, Entry, string]>([
    ['a symbolic link', { path: 'demo/link', type: 'SymbolicLink', linkpath: '/etc' }, 'demo/link (SymbolicLink)'],
    ['a hard link', { path: 'demo/link', type: 'Link', linkpath: 'demo/apack.json' }, 'demo/link (Link)'],
    ['a device', { path: 'demo/dev', type: 'CharacterDevice' }, 'demo/dev (CharacterDevice)'],
    ['a pipe', { path: 'demo/pipe', type: 'FIFO' }, 'demo/pipe (FIFO)'],
    ['a type of its own', { path: 'demo/sparse', type: 'SparseFile' }, 'demo/sparse (type S)'],
    ['a path above the folder', { path: 'demo/../../escaped', body: 'x' }, 'demo/../../escaped'],
    ['such a path as Windows writes it', { path: 'demo/..\\..\\escaped', body: 'x' }, 'demo/..\\..\\escaped'],
    ['an absolute path', { path: '/tmp/apack-escaped', body: 'x' }, '/tmp/apack-escaped'],
    ['a path on another Windows drive', { path: 'c:/escaped', body: 'x' }, 'c:/escaped'],
    ['a type and a path at once', { path: '../link', type: 'SymbolicLink', linkpath: '/etc' }, '../link (SymbolicLink)'],
  ])('for %s', async (_what, entry, named) => {
    await expect(unpack(tgzOf(...pack, entry))).rejects.toThrow(`demo-1.0.0.tgz contains files that a pack can't include: ${named}`);
  });

  it('for a path that only the header before an entry says', async () => {
    for (const path of ['demo/../../escaped', 'demo/ends\0.js', `demo/${'longer than macOS takes/'.repeat(50)}`]) {
      await expect(unpack(tgzOf(...pack, saidBefore(`path=${path}`), { path: 'demo/fine', body: 'x' }))).rejects.toThrow(
        `contains files that a pack can't include: ${path}`,
      );
    }
    const broken = [
      'path=demo/x\n', // no length
      '99 path=demo/x\n', // longer than there is
      '0x11 path=demo/x\n', // a length that is no plain number
      '15 path=demo/x ', // no end of the line
      '4 x\n', // a line that says nothing
      '4 x\n15 path=demo/x\n', // such a line before one that does
      '12 size=0x1\n', // a size that is no plain number
    ];
    for (const body of broken) {
      await expect(unpack(tgzOf(...pack, { ...saidBefore(''), body }, { path: 'demo/fine', body: 'x' })), body).rejects.toThrow(
        "isn't a tar archive, or not a whole one",
      );
    }
  });

  it('for a name that is said to be the name of every entry', async () => {
    const all: Entry = { path: 'pax_global_header', type: 'GlobalExtendedHeader', body: '15 path=demo/x\n' };
    await expect(unpack(tgzOf(all, ...pack))).rejects.toThrow("isn't a tar archive, or not a whole one");
  });

  it.each<[string, string[], string]>([
    ['there twice', ['runtime/index.cjs'], 'runtime/index.cjs and runtime/index.cjs'],
    ['spelled in other letters', ['Runtime/Index.cjs'], 'runtime/ and Runtime/'],
    ['the folder of another', ['runtime'], 'runtime and runtime/'],
    ['written in two ways that look the same', ['\u00fc.md', 'u\u0308.md'], '\u00fc.md and u\u0308.md'],
    // What comes between the two by any order of their letters is in neither's way
    ['the folder of one further on', ['a', 'a-b', 'a.js', 'a/c'], 'a and a/'],
    ['in a folder that another file spells otherwise', ['a/1/x', 'A/2/x', 'a/3/x'], 'a/ and A/'],
    ['in such a folder further down', ['a/b/1', 'a/b-c/1', 'a/B/2'], 'a/b/ and a/B/'],
  ])('for a file that is %s, since it would be one on a disk', async (_what, files, named) => {
    const entries = ['runtime/index.cjs', ...files].map((file) => ({ path: `demo/${file}`, body: 'x' }));
    // A name that isn't plain is said by a header before the entry
    const written = entries.flatMap(({ path, body }) => [saidBefore(`path=${path}`), { path: 'demo/other', body }]);
    await expect(unpack(tgzOf(...pack, ...written))).rejects.toThrow(`has two entries that would be one on a disk: ${named}`);
  });

  it.each<[string, Entry[]]>([
    ['nothing', []],
    ['two folders', [...pack, { path: 'other/', type: 'Directory' }]],
    ['a file beside the folder', [...pack, { path: 'README.md', body: 'x' }]],
    ['files in no folder', [{ path: './apack.json', body: '{}' }]],
  ])('for %s at its top level', async (_what, entries) => {
    await expect(unpack(tgzOf(...entries))).rejects.toThrow('demo-1.0.0.tgz must contain exactly one folder at its top level');
  });

  const whole = tgzOf(...pack);
  const changed = (at: number) => {
    const copy = Buffer.from(whole);
    copy[at < 0 ? copy.length + at : at]! ^= 0xff;
    return copy;
  };
  it.each<[string, Buffer<ArrayBuffer>]>([
    ['is empty', Buffer.alloc(0)],
    ['is no gzip file', tarOf(...pack) as Buffer<ArrayBuffer>],
    ['is cut short', whole.subarray(0, -10)],
    ['has a byte changed', changed(40)],
    ['has another checksum than what it holds', changed(-8)],
    ['comes to something else than it says', changed(-3)],
    ['has something after it', Buffer.concat([whole, Buffer.from('more')])],
  ])('that %s', async (_what, archive) => {
    await expect(unpack(archive)).rejects.toThrow("demo-1.0.0.tgz isn't a gzip file, or not a whole one");
  });

  const inside = tarOf(...pack);
  const copied = (by: (header: Buffer) => void) => {
    const copy = Buffer.from(inside);
    by(copy.subarray(512, 1024));
    return copy;
  };
  it.each<[string, Buffer]>([
    ['is no tar', Buffer.from('no tar'.repeat(200))],
    ['ends in the middle of a file', inside.subarray(0, 1200)],
    ['ends without saying so', inside.subarray(0, -1024)],
    ['ends with one empty block', inside.subarray(0, -512)],
    ['goes on after its end', Buffer.concat([inside, Buffer.from('more')])],
    ['is two of them', Buffer.concat([inside, inside])],
    ['has a header that was changed', copied((header) => header.write('x', 0))],
    ['has a header from before POSIX', copied((header) => change(header, () => header.fill(0, 257, 265)))],
    ['has a file larger than itself', tarOf({ path: 'demo/x', body: 'x' }).fill('7', 124, 135)],
  ])('whose tar %s', async (_what, bytes) => {
    await expect(unpack(gzipSync(bytes))).rejects.toThrow("demo-1.0.0.tgz isn't a tar archive, or not a whole one");
  });

  it('that comes to more than its reader has room for, however small it is', async () => {
    const large = tgzOf(...pack, { path: 'demo/large', body: 'x'.repeat(3 * 1024 ** 2) });
    expect(large.length).toBeLessThan(10_000);
    await expect(unpack(large, 1024 ** 2)).rejects.toThrow('demo-1.0.0.tgz comes to more than 1 MB unpacked, and no more is taken');
    expect(Object.keys(await filesIn(large))).toEqual(['apack.json', 'large']);
  });
});
