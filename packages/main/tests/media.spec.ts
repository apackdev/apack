// The pictures a window adds to a message or a document: kept in the folder of what they belong to, and nowhere else.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetElectronStub } from './electron-stub.ts';

const environment = vi.hoisted(() => ({ appDir: '' }));
vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => environment }));

const { addPicture } = await import('../src/modules/media-protocol/add-picture.ts');

const PICTURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
/** Everything the app's folder holds, by its path in it */
const kept = () => fs.readdirSync(environment.appDir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());

beforeEach(() => {
  resetElectronStub();
  environment.appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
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
