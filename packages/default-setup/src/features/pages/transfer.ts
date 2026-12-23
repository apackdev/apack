// Pages out to a folder on disk and in from one, with their pictures: those a page shows are in a `media` folder beside it.
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { resolveMedia, storeMedia } from '@apackdev/sdk/utils';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { replacePictures, writePageFile } from './codec.ts';
import { createFolder, isWithin, listFiles, readWhole, underFreeName } from './disk.ts';
import { filesFor, pagesIn, type PageBranch, type ReadFolder } from './folder.ts';

export interface WrittenFolder {
  /** The folder that was made for them */
  directory: string;
  pages: number;
  pictures: number;
  /** What isn't in the folder, and should be */
  problems: string[];
}

/** Writes pages into a new folder in `into`, where nothing that is there already is written over or added to */
export async function writePages(branches: readonly PageBranch[], into: string): Promise<WrittenFolder> {
  // `Pages 2026-12-23`, as Swedish writes a date
  const name = `Pages ${new Date().toLocaleDateString('sv')}`;
  const directory = path.join(into, await underFreeName(name, (free) => createFolder(into, '', free)));
  const files = filesFor(branches);
  const problems: string[] = [];
  let pictures = 0;
  for (const { path: file, page } of files) {
    const there = path.join(directory, ...file.split('/'));
    const media = path.join(path.dirname(there), 'media');
    const shown = new Map<string, string>();
    const content = replacePictures(page.content, (address) => {
      const picture = storedPicture(address);
      if (!picture) return undefined;
      const found = resolveMedia({ ...picture, alt: '', originalUrl: address });
      if (!found) {
        problems.push(`${file}: a picture it shows is gone`);
        return undefined;
      }
      shown.set(picture.filename, found.filePath);
      return `media/${picture.filename}${picture.width ? `#w=${picture.width}` : ''}`;
    });
    await fs.mkdir(shown.size > 0 ? media : path.dirname(there), { recursive: true });
    for (const [name, picture] of shown) await fs.copyFile(picture, path.join(media, name));
    await fs.writeFile(there, writePageFile({ ...page, content }), { flag: 'wx' });
    pictures += shown.size;
  }
  return { directory, pages: files.length, pictures, problems };
}

/** A picture the app keeps, by its address in a text. The query says how wide it is shown, in percent */
function storedPicture(address: string): { entityId: string; filename: string; width?: string } | undefined {
  const [, entityId, filename, width] = /^media:\/\/([\w-]+)\/([\w-]+(?:\.[\w-]+)*)(?:\?w=(\d+))?$/.exec(address) ?? [];
  return entityId && filename ? { entityId, filename, ...(width && { width }) } : undefined;
}

/**
 * Reads the pages in a directory and all under it, and takes the pictures they show into the app. A page that doesn't say
 * which one it is goes by its place in the directory, and by `from`, which says what directory that is
 */
export async function readPages(directory: string, from?: string): Promise<ReadFolder & { pictures: number }> {
  const root = await fs.realpath(directory);
  const problems: string[] = [];
  const texts: { path: string; text: string }[] = [];
  const seen = new Set<string>();
  const readDirectory = async (within: string): Promise<void> => {
    const real = await fs.realpath(path.join(root, within));
    // A link may lead back to where it is
    if (seen.has(real)) return;
    seen.add(real);
    for (const { file, name, kind } of await listFiles(root, within)) {
      try {
        if (kind === 'folder' && name !== 'node_modules') await readDirectory(file);
        if (kind === 'markdown' || kind === 'text') texts.push({ path: file, text: await readWhole(root, file) });
      } catch (error) {
        problems.push(`${file}: ${errorMessage(error)}`);
      }
    }
  };
  await readDirectory('');

  const read = pagesIn(texts, from ?? root);
  problems.push(...read.problems);
  let pictures = 0;
  for (const { id, path: file, page } of read.pages) {
    const addresses = new Set<string>();
    replacePictures(page.content, (address) => void addresses.add(address));
    const stored = new Map<string, string>();
    for (const address of addresses) {
      const picture = pictureBeside(address, path.dirname(path.join(root, file)));
      if (!picture || !isWithin(root, picture.there)) continue;
      try {
        stored.set(address, `${await storeMedia(id, picture.there)}${picture.width ? `?w=${picture.width}` : ''}`);
      } catch {
        problems.push(`${file}: the picture “${address}” can't be read`);
      }
    }
    page.content = replacePictures(page.content, (address) => stored.get(address));
    pictures += stored.size;
  }
  return { pages: read.pages, pictures, problems };
}

/** The file a text shows as a picture, when it says so by a path from its own folder */
function pictureBeside(address: string, directory: string): { there: string; width?: string } | undefined {
  if (/^(?:[a-z][a-z\d+.-]*:|[/\\#?])/i.test(address)) return undefined;
  const [, named, width] = /^([^?#]*)(?:.*?[?#&]w=(\d+))?/.exec(address)!;
  let name = named;
  try {
    name = decodeURIComponent(named);
  } catch {
    // Not written as part of a URL, so it is the name itself
  }
  return { there: path.resolve(directory, name), ...(width && { width }) };
}
