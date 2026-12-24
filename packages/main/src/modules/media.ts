// The files a page shows by an address of the app's own: the pictures it added to messages and documents (`media:`),
// and what the person opens from their disk (`local-file:`).
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { net, protocol } from 'electron';
import { getAppEnvironment } from '../app-environment.ts';
import { onAsk } from '../ipc.ts';

/** The kinds of picture a page may add, by the extension each file is given */
const EXTENSIONS = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/gif', 'gif'],
  ['image/webp', 'webp'],
]);

const MAX_BYTES = 10 * 1024 * 1024;

/** Serves both schemes, and keeps the pictures pages add. Only once the app is ready, which Electron requires. */
export function installMedia(): void {
  onAsk('media:upload', (_window, entityId, base64, mimeType) => addPicture(entityId, base64, mimeType));

  protocol.handle('media', async (request) => {
    const file = pictureAt(request.url);
    return readableBy(request, file ? await net.fetch(pathToFileURL(file).href) : new Response('Not found', { status: 404 }));
  });

  // Deprecated, and what lets a video seek: it answers a request for a part of the file. The scheme has no privileges,
  // since a video element needs none.
  protocol.registerFileProtocol('local-file', ({ url }, answer) => {
    const file = new URL(url).searchParams.get('path');
    // -6 is Chromium's ERR_FILE_NOT_FOUND
    answer(file && existsSync(file) ? file : { error: -6 });
  });
}

/** Keeps a picture with the entity it belongs to, answering the address a page shows it by */
export async function addPicture(entityId: string, base64: string, mimeType: string): Promise<string> {
  if (!isFolderName(entityId)) throw new Error('Invalid entityId');
  const extension = EXTENSIONS.get(mimeType);
  if (!extension) throw new Error(`This type of image isn't supported: ${mimeType}`);
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > MAX_BYTES) throw new Error("Images can't be larger than 10 MB");

  const name = `${randomUUID()}.${extension}`;
  await fs.mkdir(folderOf(entityId), { recursive: true });
  await fs.writeFile(join(folderOf(entityId), name), bytes);
  return `media://${entityId}/${name}`;
}

/** The file behind an address `addPicture` gave, or undefined when there is none */
export function pictureAt(address: string): string | undefined {
  const { hostname: entityId, pathname } = new URL(address);
  const name = decodeURIComponent(pathname.slice(1));
  if (!isFolderName(entityId) || !name || name.includes('..')) return undefined;
  const file = join(folderOf(entityId), name);
  return existsSync(file) ? file : undefined;
}

/** Whether what a page calls an entity names a folder of its own, rather than a way to another one */
const isFolderName = (entityId: string) => entityId !== '' && !entityId.includes('..') && !/[/\\]/.test(entityId);

/** Where the pictures of an entity are, which the API reads there too (`_getMediaPath`, `@apackdev/sdk/utils`) */
const folderOf = (entityId: string) => join(getAppEnvironment().appDir, 'media', entityId);

/**
 * Says that a page's `fetch` may read this response, which copying a picture does. Granted to whichever origin asked:
 * only the app's own pages reach this handler (`file:`, which a request names "null", or the dev server's). The request
 * of a picture element names none, and gets the response as it is.
 */
function readableBy(request: Request, response: Response): Response {
  const origin = request.headers.get('Origin');
  if (!origin) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  return new Response(response.body, { status: response.status, headers });
}
