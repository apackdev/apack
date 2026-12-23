import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { join } from 'node:path';
import { getMediaBasePath } from './paths.ts';

/** The kinds of picture a window may add, by the extension each file is given */
const EXTENSIONS = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/gif', 'gif'],
  ['image/webp', 'webp'],
]);

const MAX_BYTES = 10 * 1024 * 1024;

/** Keeps a picture with the entity it belongs to, answering the address a window shows it by */
export async function addPicture(entityId: string, base64: string, mimeType: string): Promise<string> {
  // It names the picture's folder
  if (!entityId || entityId.includes('..') || entityId.includes('/') || entityId.includes('\\')) {
    throw new Error('Invalid entityId');
  }
  const extension = EXTENSIONS.get(mimeType);
  if (!extension) throw new Error(`Unsupported image type: ${mimeType}`);
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > MAX_BYTES) throw new Error('Image exceeds 10MB limit');

  const filename = `${randomUUID()}.${extension}`;
  const folder = join(getMediaBasePath(), entityId);
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(join(folder, filename), bytes);
  return `media://${entityId}/${filename}`;
}
