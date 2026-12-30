// The bytes of a file as the text an editor shows, and that text as the file's bytes again.
import * as fs from 'node:fs/promises';

/**
 * What a file of UTF-8 may begin with. It is no part of the text: a window is given the text without it, and a save puts
 * it back where the file has one
 */
const BYTE_ORDER_MARK = '\uFEFF';

export const withoutMark = (text: string): string => (text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text);

/** The text of a file's bytes. Where they are not UTF-8, what can't be read of them is replaced: writing that text would change them */
export function fileText(bytes: Uint8Array): { text: string; isOtherEncoding: boolean } {
  try {
    return { text: withoutMark(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)), isOtherEncoding: false };
  } catch {
    return { text: new TextDecoder().decode(bytes), isOtherEncoding: true };
  }
}

/**
 * The text of a file, for whoever has to know what a program finds in it; nothing where there is none that can be read. What is
 * no file is none: a pipe would be waited for. Its mark says whether it takes two bytes for each letter
 */
export async function readText(file: string): Promise<string | undefined> {
  const found = await fs.stat(file).catch(() => undefined);
  const bytes = found?.isFile() ? await fs.readFile(file).catch(() => undefined) : undefined;
  if (!bytes) return undefined;
  const isWide = bytes[0] === 0xff && bytes[1] === 0xfe;
  return new TextDecoder(isWide ? 'utf-16le' : 'utf-8').decode(bytes);
}

/** Whether a file begins with a byte order mark. One that isn't there yet doesn't */
async function hasMark(file: string): Promise<boolean> {
  const mark = Buffer.from(BYTE_ORDER_MARK);
  const opened = await fs.open(file).catch(() => undefined);
  if (!opened) return false;
  await using handle = opened;
  const { buffer } = await handle.read(Buffer.alloc(mark.length), 0, mark.length, 0);
  return buffer.equals(mark);
}

/** Makes `text` the text of a file, or of a new one */
export async function writeText(file: string, text: string): Promise<void> {
  await fs.writeFile(file, (await hasMark(file)) ? BYTE_ORDER_MARK + text : text);
}
