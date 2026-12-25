// A pack may be anybody's, and say as much as its reader takes. What reading it costs grows with how much it is, and no faster:
// with one search through a list for each item of another, what takes a blink here takes minutes, and an app does nothing else
// meanwhile.
import type { PackManifest } from '@apackdev/sdk/framework';
import { expect, it } from 'vitest';
import { PACK_LAYOUT_VERSION, PACK_SNAPSHOT_FORMAT, parseBuild, parseManifest, unpackArchive } from '../src/index.ts';
import { parseSnapshot } from '../src/read.ts';
import { saidBefore, tgzOf } from './_support/release.ts';

/** Far more than there is of anything in a pack */
const MANY = 150_000;
/** What none of these comes near, and a search for each of so many goes far past */
const SECONDS = 5;

const names = Array.from({ length: MANY }, (_, at) => `n${at.toString(36)}`);
const each = <T>(value: T): Record<string, T> => Object.fromEntries(names.map((name) => [name, value]));
const plain: PackManifest = { id: 'demo', name: 'Demo', version: '1.0.0', features: {} };
const feature = { description: '' };
const script = (properties: object) => ({
  id: 'a',
  label: 'A',
  kind: 'action',
  category: '',
  code: '',
  params: { type: 'object', properties },
});

/** The seconds of the processor that `work` takes, which on a busy machine are as many */
async function secondsOf(work: () => unknown): Promise<number> {
  const before = process.threadCpuUsage();
  await work();
  const { user, system } = process.threadCpuUsage(before);
  return (user + system) / 1e6;
}

it('reads a manifest with very many of what is asked about by its name', async () => {
  const notes = { ...feature, entities: each({ required: [] }) };
  const entities = { ...plain, features: { notes }, content: { notes: { entities: names, identity: [] } } };
  expect(await secondsOf(() => parseManifest(entities))).toBeLessThan(SECONDS);
  expect(await secondsOf(() => parseManifest({ ...plain, scripts: [script(each({}))] }))).toBeLessThan(SECONDS);
});

it('reads a snapshot with very many of what its manifest speaks of', async () => {
  const format = PACK_SNAPSHOT_FORMAT;
  const helped = { ...plain, features: each(feature), help: true } as const;
  const articles = names.map((id) => ({ id, title: 'A', body: '' }));
  expect(await secondsOf(() => parseSnapshot({ format, help: articles }, helped))).toBeLessThan(SECONDS);
  const about = [{ id: 'a', title: 'A', body: '', features: names }];
  expect(await secondsOf(() => parseSnapshot({ format, help: about }, helped))).toBeLessThan(SECONDS);
  const languages = { ...plain, dsl: each({}) };
  expect(await secondsOf(() => parseSnapshot({ format, dslDefinitions: each('') }, languages))).toBeLessThan(SECONDS);
});

it('reads a build with very many kinds of content', async () => {
  const compiled = names.map((name) => `runtime/content/${name}.content.json`);
  const listed = ['apack.json', 'snapshot.json', 'runtime/index.cjs', 'runtime/content/content.json', ...compiled];
  const hashes = new Map(listed.map((file) => [file, 'a'.repeat(64)]));
  const said = new Map<string, Uint8Array>(
    Object.entries({
      'integrity.json': { formatVersion: PACK_LAYOUT_VERSION, id: 'demo', version: '1.0.0', files: Object.fromEntries(hashes) },
      'apack.json': { ...plain, content: each({ entities: [], identity: [] }) },
      'snapshot.json': { format: PACK_SNAPSHOT_FORMAT },
      'runtime/content/content.json': { version: 1, packId: 'demo', entries: names.map((key) => ({ key, count: 0, items: [] })) },
    }).map(([file, content]) => [file, Buffer.from(JSON.stringify(content))]),
  );
  expect(await secondsOf(() => parseBuild({ hashes, read: (file) => said.get(file) }))).toBeLessThan(SECONDS);
});

it('reads an archive whose every file is at the bottom of many folders of its own', async () => {
  const paths = Array.from({ length: 5_000 }, (_, at) => `demo/${at}/${'a/'.repeat(490)}a`);
  const archive = tgzOf(...paths.flatMap((path) => [saidBefore(`path=${path}`), { path: 'demo/other' }]));
  expect(await secondsOf(() => unpackArchive('demo.tgz', archive, 32 * 1024 ** 2))).toBeLessThan(SECONDS);
});

it('refuses a manifest where every feature declares the same', async () => {
  const same = { ...plain, features: each({ ...feature, designation: 'daily' }) };
  const said = `The designation "daily" is declared ${MANY} times`;
  expect(await secondsOf(() => expect(() => parseManifest(same)).toThrow(said))).toBeLessThan(SECONDS);
});

it('refuses a manifest at the first value of another kind, of very many that are far down', async () => {
  let wrong: Record<string, unknown> = each(1);
  for (let depth = 0; depth < 200; depth++) wrong = { a: { type: 'object', properties: wrong } };
  const manifest = { ...plain, scripts: [script(wrong)] };
  const place = `apack.json scripts.0.params${'.properties.a'.repeat(200)}.properties.n0: `;
  const refused = () => expect(() => parseManifest(manifest)).toThrow(`${place}Invalid input: expected object, received number`);
  expect(await secondsOf(refused)).toBeLessThan(SECONDS);
});
