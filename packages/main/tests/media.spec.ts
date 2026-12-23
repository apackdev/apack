// The pictures pages add to messages and documents, kept in the folder of what they belong to and served from nowhere
// else, and the files of the person's that a page plays.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { protocol, resetElectronStub } from './electron-stub.ts';

const environment = vi.hoisted(() => ({ appDir: '' }));
vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => environment }));

const { addPicture, installMedia } = await import('../src/modules/media.ts');

const PICTURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
/** Everything the app's folder holds, by its path in it */
const kept = () => fs.readdirSync(environment.appDir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());

/** What a page gets for the address of a picture, asked for by the page of `origin` when it reads it itself */
const show = async (address: string, origin?: string) =>
  protocol.schemes.get('media')!(new Request(address, origin === undefined ? {} : { headers: { Origin: origin } }));

beforeEach(() => {
  resetElectronStub();
  environment.appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
  installMedia();
});
afterEach(() => {
  fs.rmSync(environment.appDir, { recursive: true, force: true });
});

it('keeps a picture in the folder of what it belongs to, and answers the address that finds it', async () => {
  const address = await addPicture('Document-1', PICTURE.toString('base64'), 'image/png');
  const [, entityId, filename] = address.match(/^media:\/\/([^/]+)\/([^/]+\.png)$/)!;
  expect(entityId).toBe('Document-1');
  expect(fs.readFileSync(path.join(environment.appDir, 'media', entityId!, filename!)).equals(PICTURE)).toBe(true);
});

it('keeps two of the same picture as two', async () => {
  const add = () => addPicture('Document-1', PICTURE.toString('base64'), 'image/png');
  expect(await add()).not.toBe(await add());
  expect(kept()).toHaveLength(2);
});

it.each(['', '..', '../elsewhere', 'a/b', 'a\\b'])('refuses %j as what it belongs to, and writes nothing', async (entityId) => {
  await expect(addPicture(entityId, PICTURE.toString('base64'), 'image/png')).rejects.toThrow('Invalid entityId');
  expect(kept()).toEqual([]);
});

it('refuses what is not a picture a window may show, and one larger than 10 MB', async () => {
  await expect(addPicture('Document-1', PICTURE.toString('base64'), 'image/svg+xml')).rejects.toThrow('Unsupported image type');
  await expect(addPicture('Document-1', PICTURE.toString('base64'), 'constructor')).rejects.toThrow('Unsupported image type');
  const large = Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64');
  await expect(addPicture('Document-1', large, 'image/png')).rejects.toThrow('Image exceeds 10MB limit');
  expect(kept()).toEqual([]);
});

it('serves a picture at the address it was given, and lets the page that reads one read it', async () => {
  const address = await addPicture('Document-1', PICTURE.toString('base64'), 'image/png');
  const shown = await show(address);
  expect(Buffer.from(await shown.arrayBuffer()).equals(PICTURE)).toBe(true);
  expect(shown.headers.get('Access-Control-Allow-Origin')).toBeNull();
  // Copying a picture fetches it, from a page whose origin a request names "null"
  expect((await show(address, 'null')).headers.get('Access-Control-Allow-Origin')).toBe('null');
});

it.each([
  'media://../secret.png',
  'media://Document-1/..%2F..%2Fsecret.png',
  'media://Document-1/%2E%2E%2F%2E%2E%2Fsecret.png',
  'media://Document-1/',
  'media://Document-1/gone.png',
])('serves nothing at %s', async (address) => {
  await addPicture('Document-1', PICTURE.toString('base64'), 'image/png');
  fs.writeFileSync(path.join(environment.appDir, 'secret.png'), 'the person’s');
  expect((await show(address)).status).toBe(404);
});

it('gives a video element the file of the person’s it plays, and says when there is none', async () => {
  const film = path.join(environment.appDir, 'a film & more.mp4');
  fs.writeFileSync(film, 'film');
  const play = (file: string) => {
    const answer = vi.fn();
    protocol.files.get('local-file')!({ url: `local-file://file?path=${encodeURIComponent(file)}` }, answer);
    return answer.mock.calls;
  };
  expect(play(film)).toEqual([[film]]);
  expect(play(`${film}.gone`)).toEqual([[{ error: -6 }]]);
  expect(play('')).toEqual([[{ error: -6 }]]);
});
