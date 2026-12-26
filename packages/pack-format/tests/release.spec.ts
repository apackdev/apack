// A release says one thing: what is beside the archive, what the archive holds and what the pack says of itself agree, or it is
// refused with what is wrong. The app reads an installed pack by the same code, and its specs have more of what a build may say.
import type { PackManifest } from '@apackdev/sdk/framework';
import { describe, expect, it } from 'vitest';
import { checksumIn, PACK_LAYOUT_VERSION, PACK_SNAPSHOT_FORMAT, parseRelease, type ReleaseFiles } from '../src/index.ts';
import { releaseOf, sha256, type ReleaseChanges } from './_support/release.ts';

const manifest: PackManifest = {
  id: 'demo-pack',
  name: 'Demo',
  version: '1.2.0',
  hostVersion: '>=0.4.0',
  features: { memos: { description: 'Short notes' } },
};
const LIMITS = { unpacked: 4 * 1024 ** 2, described: 64 * 1024 };
const parse = (release: ReleaseFiles, limits = LIMITS) => parseRelease(release, limits);

describe('a release', () => {
  it('is read as it was made, and nothing of it is run', async () => {
    const provenance = { repo: 'https://github.com/acme/demo', commit: 'a'.repeat(40) };
    const made = releaseOf(manifest, { files: { 'runtime/documents/start.md': '# Start' }, integrity: { provenance } });
    const release = await parse(made);
    expect(release).toEqual({
      manifest,
      snapshot: { format: PACK_SNAPSHOT_FORMAT },
      integrity: JSON.parse(Buffer.from(made.integrity).toString()),
      sha256: sha256(made.archive),
    });
    expect(release.integrity.provenance).toEqual(provenance);
    expect(Object.keys(release.integrity.files).sort()).toEqual([
      'apack.json',
      'runtime/documents/start.md',
      'runtime/index.cjs',
      'snapshot.json',
    ]);
  });

  it('has its content listed', async () => {
    const memos = { description: 'Short notes', entities: { Note: { fields: { title: { type: 'string' } } } } } as const;
    const withNotes = { ...manifest, features: { memos }, content: { notes: { entities: ['Note'], identity: ['title'] } } };
    const index = { version: 1, packId: 'demo-pack', entries: [{ key: 'notes', count: 1, items: [{ key: 'First' }] }] };
    const files = { 'runtime/content/content.json': JSON.stringify(index), 'runtime/content/notes.content.json': '{"records":[]}' };
    expect((await parse(releaseOf(withNotes, { files }))).content).toEqual(index);
    await expect(parse(releaseOf(withNotes))).rejects.toThrow('Pack "demo-pack" has no runtime/content/notes.content.json');
  });

  it.each<[string, ReleaseChanges, string]>([
    ['has a file changed', { integrity: { files: sealedWith({ 'runtime/index.cjs': 'other' }) } }, 'checksum mismatch runtime/index.cjs'],
    ['has lost a file', { files: { 'snapshot.json': undefined }, integrity: { files: sealedWith() } }, 'missing snapshot.json'],
    ['has one more', { files: { 'runtime/more.js': '' }, integrity: { files: sealedWith() } }, 'unexpected runtime/more.js'],
    ['lists a path no file has', { integrity: { files: sealedWith({ '../out': '' }) } }, 'invalid checksum entry ../out'],
    ['says nothing of its files', { integrity: { files: undefined } }, 'Invalid integrity.json'],
    ['says where it is from in no way that is one', { integrity: { provenance: 'github' } }, 'Invalid integrity.json'],
    [
      'is laid out in another way',
      { integrity: { formatVersion: PACK_LAYOUT_VERSION + 1 } },
      `Pack demo-pack is in format ${PACK_LAYOUT_VERSION + 1}, and this version of apack reads format ${PACK_LAYOUT_VERSION}`,
    ],
    ['is sealed as another pack', { integrity: { id: 'other-pack' } }, "The id in integrity.json isn't the one in the pack's manifest"],
    ['is sealed as another version', { integrity: { version: '9.0.0' } }, 'The version in integrity.json'],
    ['is sealed for another apack', { integrity: { hostVersion: '*' } }, 'The hostVersion in integrity.json'],
    ['has a manifest that is none', { files: { 'apack.json': '{}' }, integrity: { id: 'x' } }, "The id in integrity.json isn't the one"],
    ['has no manifest', { files: { 'apack.json': undefined } }, 'Its apack.json is missing: build the pack again'],
    ['says something that is no JSON', { files: { 'snapshot.json': '{' } }, "Its snapshot.json isn't JSON: "],
    ['is of another format', { files: { 'snapshot.json': '{ "format": 0 }' } }, 'it was built with an older version of apack (format 0)'],
    ['has no backend', { files: { 'runtime/index.cjs': undefined } }, 'Pack "demo-pack" has no runtime/index.cjs'],
    [
      'says of the pack what can’t be',
      { files: { 'apack.json': JSON.stringify({ ...manifest, permissions: ['network'] }) } },
      'apack.json: Unrecognized key: "permissions"',
    ],
  ])('is refused that %s', async (_what, changes, problem) => {
    await expect(parse(releaseOf(manifest, changes))).rejects.toThrow(problem);
  });

  /** What `integrity.json` lists of a plain build of the pack, with other files among them */
  function sealedWith(others: Readonly<Record<string, string>> = {}): Record<string, string> {
    const { files } = JSON.parse(Buffer.from(releaseOf(manifest).integrity).toString()) as { files: Record<string, string> };
    return { ...files, ...Object.fromEntries(Object.entries(others).map(([file, text]) => [file, sha256(text)])) };
  }

  it('is refused when what is beside its archive is of another', async () => {
    const [release, other] = [releaseOf(manifest), releaseOf({ ...manifest, version: '1.3.0' })];
    await expect(parse({ ...release, checksum: other.checksum })).rejects.toThrow(
      `Checksum mismatch for demo-pack-1.2.0.tgz: expected ${sha256(other.archive)}, got ${sha256(release.archive)}`,
    );
    await expect(parse({ ...release, integrity: other.integrity })).rejects.toThrow(
      "demo-pack-1.2.0.tgz.integrity.json isn't the integrity.json in the archive",
    );
    for (const none of [Buffer.from('Not Found'), Buffer.from([0xff, 0xfe, 0x00])]) {
      await expect(parse({ ...release, checksum: none })).rejects.toThrow("demo-pack-1.2.0.tgz.sha256 doesn't contain a SHA-256 checksum");
    }
  });

  it('is taken up to what its reader has room for', async () => {
    const release = releaseOf(manifest, { files: { 'runtime/documents/large.md': 'x'.repeat(2 * 1024 ** 2) } });
    await expect(parse(release)).resolves.toMatchObject({ manifest });
    await expect(parse(release, { ...LIMITS, unpacked: 1024 ** 2 })).rejects.toThrow('comes to more than 1 MB unpacked');
    const talkative = releaseOf({ ...manifest, description: 'x'.repeat(LIMITS.described) });
    await expect(parse(talkative)).rejects.toThrow(/^What it says of itself comes to \d+ bytes, and 65536 is the most that is taken$/);
    // Of all the files that say something, and no other
    const half = 'x'.repeat(LIMITS.described / 2);
    const help = [{ id: 'long', title: 'Long', body: half }];
    const snapshot = JSON.stringify({ format: PACK_SNAPSHOT_FORMAT, help });
    const both = releaseOf({ ...manifest, description: half, help: true }, { files: { 'snapshot.json': snapshot } });
    await expect(parse(both)).rejects.toThrow('What it says of itself comes to ');
    const code = releaseOf({ ...manifest, description: half }, { files: { 'runtime/large.cjs': half } });
    await expect(parse(code)).resolves.toMatchObject({ manifest: { description: half } });
  });
});

it.each<[string, string | undefined]>([
  [`${'a'.repeat(64)}  demo-1.0.0.tgz\n`, 'a'.repeat(64)],
  ['B'.repeat(64), 'b'.repeat(64)],
  [`${'a'.repeat(65)}  demo-1.0.0.tgz`, undefined],
  ['<!doctype html>', undefined],
  ['', undefined],
])('the checksum in %j is %s', (text, checksum) => {
  expect(checksumIn(text)).toBe(checksum);
});
