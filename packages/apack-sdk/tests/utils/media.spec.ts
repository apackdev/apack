// Pictures by the addresses that texts have of them: what is one, where it is, and how it goes out with an export and in again
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { copyMediaByRef, extractMediaRefs, readMediaBuffer, resolveMedia, restoreMediaRefs, storeMedia } from '../../src/utils/media.ts';

let folder: string;
let media: string;

beforeEach(() => {
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'media-')));
  vi.stubEnv('APACK_ENV', 'development');
  vi.stubEnv('APACK_USER_DATA_DIR', path.join(folder, 'data'));
  media = path.join(folder, 'data', 'apack', 'media');
  put(path.join(media, '..', 'secrets.json'), 'secret');
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(folder, { recursive: true, force: true });
});

function put(file: string, text: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

/** The files in a folder and all under it, by their paths from there */
const filesIn = (directory: string): string[] =>
  fs.existsSync(directory)
    ? (fs.readdirSync(directory, { recursive: true }) as string[])
        .filter((file) => fs.statSync(path.join(directory, file)).isFile())
        .toSorted()
    : [];

it('finds each picture a text shows, however wide, and the one whose address it is given', () => {
  expect(
    extractMediaRefs('A ![cat](media://Note-1/cat.png?w=50)\nand ![](media://Note-2/a dog.jpg), ![web](https://example.com/3.png)'),
  ).toEqual([
    { entityId: 'Note-1', filename: 'cat.png' },
    { entityId: 'Note-2', filename: 'a dog.jpg' },
  ]);
  expect(extractMediaRefs('media://Note-1/cat.png')).toEqual([{ entityId: 'Note-1', filename: 'cat.png' }]);
});

it.each(['media://../secrets.json', 'media://Note-1/../../secrets.json', 'media://Note-1/..', 'media://./secrets.json'])(
  'takes nothing for a picture that is not in the folder of an entity: %s',
  (address) => {
    put(path.join(media, 'Note-1', 'cat.png'), 'cat');
    const [, entityId, filename] = /^media:\/\/([^/]+)\/(.+)$/.exec(address)!;
    expect(extractMediaRefs(`![](${address})`)).toEqual([]);
    expect(resolveMedia({ entityId, filename })).toBeNull();
    expect(readMediaBuffer({ entityId, filename })).toBeNull();
  },
);

it('goes out with an export and in again as a picture of another', async () => {
  const address = await storeMedia('Note-1', put(path.join(folder, 'Cat.PNG'), 'cat'));
  expect(readMediaBuffer(extractMediaRefs(address)[0])).toEqual({ data: Buffer.from('cat'), mimeType: 'image/png' });

  const text = `![cat](${address}?w=50) ![gone](media://Note-1/gone.png)`;
  const out = path.join(folder, 'export');
  copyMediaByRef(extractMediaRefs(text), out);
  const name = path.basename(address);
  expect(filesIn(out)).toEqual([path.join('media', 'Note-1', name)]);

  expect(restoreMediaRefs(text, 'Note-2', out), 'one that did not come along is left as it is').toBe(
    `![cat](media://Note-2/${name}?w=50) ![gone](media://Note-1/gone.png)`,
  );
  expect(filesIn(media)).toEqual([path.join('Note-1', name), path.join('Note-2', name)]);
});

it('takes nothing in from outside of an export, and writes nothing outside of the pictures', () => {
  const out = path.join(folder, 'export');
  put(path.join(out, 'media', 'Note-1', 'cat.png'), 'cat');
  put(path.join(out, 'secrets.json'), 'theirs');
  const text = '![](media://../secrets.json) ![](media://Note-1/../../secrets.json)';
  expect(restoreMediaRefs(text, 'Note-2', out)).toBe(text);
  expect(() => restoreMediaRefs('![](media://Note-1/cat.png)', '..', out)).toThrow(`".." isn't a valid ID`);
  expect(filesIn(media)).toEqual([]);
  expect(filesIn(path.join(media, '..'))).toEqual(['secrets.json']);
  expect(fs.readFileSync(path.join(media, '..', 'secrets.json'), 'utf8')).toBe('secret');
});
