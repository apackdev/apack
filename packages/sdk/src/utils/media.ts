// The pictures the app keeps. Each is a file in the folder of the entity it belongs to, and a text shows it by its address,
// `media://<entityId>/<filename>`, with `?w=50` after it where it is shown smaller.
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { _getMediaPath, ensureDirectoryExists } from './paths.ts';

export interface MediaRef {
  entityId: string;
  filename: string;
}

export interface ResolvedMedia extends MediaRef {
  filePath: string;
  mimeType: string;
}

const ADDRESS = /media:\/\/([^/\s]+)\/([^)?]+)/g;

const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
};

/** Whether it names one thing in a folder, and leads nowhere else */
const isPlain = (name: string): boolean => name === path.basename(name) && !['', '.', '..'].includes(name);

/**
 * Whether these name a file in the folder of one entity. A text comes from anywhere, so what it calls a picture may lead to
 * any file there is
 */
const isInFolder = ({ entityId, filename }: MediaRef): boolean => isPlain(entityId) && isPlain(filename);

/** The pictures whose addresses are in a text, or the one whose address it is */
export function extractMediaRefs(text: string): MediaRef[] {
  return [...text.matchAll(ADDRESS)].map(([, entityId, filename]) => ({ entityId, filename })).filter(isInFolder);
}

/** Where a picture is, and what it is. Null where there is none */
export function resolveMedia(ref: MediaRef): ResolvedMedia | null {
  const filePath = path.join(_getMediaPath(), ref.entityId, ref.filename);
  if (!isInFolder(ref) || !fs.existsSync(filePath)) return null;
  return { ...ref, filePath, mimeType: MIME_TYPES[path.extname(ref.filename).toLowerCase()] || 'application/octet-stream' };
}

/** Reads a picture whole. Null where there is none */
export function readMediaBuffer(ref: MediaRef): { data: Buffer; mimeType: string } | null {
  const found = resolveMedia(ref);
  return found && { data: fs.readFileSync(found.filePath), mimeType: found.mimeType };
}

/**
 * Keeps a copy of a picture with those of an entity, and answers the address its text shows it by. The copy is named
 * after what is in it, so the same picture is kept once however often it is stored.
 */
export async function storeMedia(entityId: string, file: string): Promise<string> {
  const bytes = await fs.promises.readFile(file);
  const directory = path.join(_getMediaPath(), entityId);
  const filename = createHash('sha256').update(bytes).digest('hex').slice(0, 32) + path.extname(file).toLowerCase();
  await fs.promises.mkdir(directory, { recursive: true });
  await fs.promises.writeFile(path.join(directory, filename), bytes);
  return `media://${entityId}/${filename}`;
}

/** Copies pictures into an export, where each is at `media/<entityId>/<filename>`. One that is gone is passed over */
export function copyMediaByRef(refs: readonly MediaRef[], exportDir: string): void {
  for (const ref of refs) {
    const found = resolveMedia(ref);
    if (found) copyInto(path.join(exportDir, 'media', ref.entityId), found);
  }
}

/** Takes the pictures of a text in from an export, as those of an entity, and answers the text with their addresses there */
export function restoreMediaRefs(text: string, entityId: string, exportDir: string): string {
  // An export says itself what its entities are called
  if (!isPlain(entityId)) throw new Error(`"${entityId}" isn't a valid ID`);
  let restored = text;
  for (const ref of extractMediaRefs(text)) {
    const filePath = path.join(exportDir, 'media', ref.entityId, ref.filename);
    if (!fs.existsSync(filePath)) continue;
    copyInto(path.join(_getMediaPath(), entityId), { ...ref, filePath });
    restored = restored.replaceAll(`media://${ref.entityId}/${ref.filename}`, `media://${entityId}/${ref.filename}`);
  }
  return restored;
}

function copyInto(directory: string, { filename, filePath }: Pick<ResolvedMedia, 'filename' | 'filePath'>): void {
  ensureDirectoryExists(directory);
  fs.copyFileSync(filePath, path.join(directory, filename));
}
