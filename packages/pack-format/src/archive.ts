// A pack's archive, unpacked in memory: a gzipped tar with everything in one folder. `apack pack export` writes the POSIX
// format, and what another `tar` makes of the same folder is read too, GNU's long names included. Nothing a pack can't hold
// comes out of here, and nothing of an archive that isn't whole, because the app writes to the disk what this answers.
import type { Bytes } from './files.ts';
import { isSystemFile } from './layout.ts';

/** A file of an archive */
export interface ArchivedFile {
  readonly bytes: Bytes;
  /** Whether it may be run as a program */
  readonly executable: boolean;
}

export interface UnpackedArchive {
  /** What the one folder in it is called, which says nothing of the pack */
  readonly folder: string;
  /** Its files, by their path in that folder. What a file browser left there is no part of it */
  readonly files: ReadonlyMap<string, ArchivedFile>;
}

/**
 * The files in a `.tgz`. Throws, naming the archive, for one that is damaged, that holds anything but files and folders in
 * one folder, or that comes to more than `limit` bytes: all of it is held in memory at once.
 */
export async function unpackArchive(name: string, archive: Bytes, limit: number): Promise<UnpackedArchive> {
  const entries = [...entriesOf(name, await gunzip(name, archive, limit))];
  _assertArchiveEntries(name, entries);

  const folders = new Set<string>();
  const files = new Map<string, ArchivedFile>();
  const claimed = new Map<string, string>();
  /** Holds every path to be one thing on any disk: macOS and Windows take `A` and `a` for the same. A folder's ends with a slash */
  const claim = (path: string) => {
    const key = path.normalize('NFC').toLowerCase().replace(/\/$/, '');
    const before = claimed.get(key);
    if (before !== undefined && (before !== path || !path.endsWith('/'))) {
      throw new Error(`${name} has two entries that would be one on a disk: ${before} and ${path}`);
    }
    claimed.set(key, path);
  };
  for (const { path, content } of entries) {
    const [folder, ...parts] = path.split('/').filter((part) => part !== '' && part !== '.');
    if (folder === undefined || isSystemFile(parts.at(-1) ?? folder)) continue;
    if (content && parts.length === 0) throw new Error(`${name} must contain exactly one folder at its top level, and no file beside it`);
    folders.add(folder);
    if (!content) continue;
    for (let depth = 1; depth < parts.length; depth++) claim(`${parts.slice(0, depth).join('/')}/`);
    const file = parts.join('/');
    claim(file);
    files.set(file, content);
  }
  const [folder, ...others] = folders;
  if (folder === undefined || others.length > 0) throw new Error(`${name} must contain exactly one folder at its top level`);
  return { folder, files };
}

/** An archive's entry, with its type named when it is one a pack can't hold */
export interface ArchiveEntry {
  readonly path: string;
  readonly refusedType?: string;
}

/** Refuses an archive that holds anything but regular files and folders inside it: a link or a device reaches outside the pack */
export function _assertArchiveEntries(name: string, entries: readonly ArchiveEntry[]): void {
  const refused = entries.flatMap(({ path, refusedType }) => (refusedType ? [`${path} (${refusedType})`] : isInside(path) ? [] : [path]));
  if (refused.length > 0) throw new Error(`${name} contains files that a pack can't include: ${refused.join(', ')}`);
}

/** Whether an entry's path is one inside the folder it is unpacked into, on any platform. None has a zero in it */
const isInside = (path: string): boolean => !/^(?:[\\/]|[a-z]:)/i.test(path) && !path.split(/[\\/]/).includes('..') && !path.includes('\0');

async function gunzip(name: string, archive: Bytes, limit: number): Promise<Bytes> {
  let size = 0;
  const counted = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      size += chunk.length;
      // Ends the unpacking here, whatever the archive says it comes to
      if (size > limit) throw new Error('No more of it is taken');
      controller.enqueue(chunk);
    },
  });
  const unpacked = new Blob([archive]).stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(counted);
  try {
    return new Uint8Array(await new Response(unpacked).arrayBuffer());
  } catch {
    throw new Error(
      size > limit
        ? `${name} comes to more than ${Math.floor(limit / 1024 ** 2)} MB unpacked, and no more is taken`
        : `${name} isn't a gzip file, or not a whole one`,
    );
  }
}

const BLOCK = 512;
const FOLDER = '5';
/** A regular file, by its own type or by none, as before there was one */
const FILE: ReadonlySet<string> = new Set(['0', '\0']);
/** What isn't there for itself: more about the entry after it, about every one after it, and about where a link leads */
const ABOUT_OTHERS: ReadonlySet<string> = new Set(['x', 'L', 'g', 'K']);
const REFUSED: Readonly<Record<string, string>> = {
  '1': 'Link',
  '2': 'SymbolicLink',
  '3': 'CharacterDevice',
  '4': 'BlockDevice',
  '6': 'FIFO',
};

interface TarEntry extends ArchiveEntry {
  /** Of a file */
  readonly content?: ArchivedFile;
}

/** What an entry's own header has no room for, said by one before it */
interface Extended {
  path?: string;
  size?: number;
}

function* entriesOf(name: string, tar: Bytes): Generator<TarEntry> {
  const damaged = () => new Error(`${name} isn't a tar archive, or not a whole one`);
  let at = 0;
  const take = (size: number): Bytes => {
    if (at + size > tar.length) throw damaged();
    return tar.subarray(at, (at += size));
  };
  let extended: Extended = {};
  for (let header = take(BLOCK); header.some((byte) => byte !== 0); header = take(BLOCK)) {
    const field = (start: number, length: number) => textBeforeZero(header.subarray(start, start + length));
    const number = (start: number, length: number) => {
      const digits = /^ *([0-7]+) *$/.exec(field(start, length))?.[1];
      if (digits === undefined) throw damaged();
      return Number.parseInt(digits, 8);
    };
    const magic = PATHS.decode(header.subarray(257, 263));
    // All of the header's bytes, with its own eight taken for spaces
    const sum = header.reduce((total, byte, index) => total + (index >= 148 && index < 156 ? 0x20 : byte), 0);
    if ((magic !== 'ustar\0' && magic !== 'ustar ') || number(148, 8) !== sum) throw damaged();

    const type = String.fromCharCode(header[156]!);
    const size = (ABOUT_OTHERS.has(type) ? undefined : extended.size) ?? number(124, 12);
    const bytes = take(size);
    take((BLOCK - (size % BLOCK)) % BLOCK);
    if (ABOUT_OTHERS.has(type)) {
      if (type === 'x') extended = { ...extended, ...posixRecords(bytes, damaged) };
      if (type === 'L') extended = { ...extended, path: textBeforeZero(bytes) };
      // What git says of all of them is the commit they are of. A name or a size for all would be read by some and not by others
      if (type === 'g' && Object.keys(posixRecords(bytes, damaged)).length > 0) throw damaged();
      continue;
    }
    // GNU's own format has something else where POSIX has the beginning of a long path
    const prefix = magic === 'ustar\0' ? field(345, 155) : '';
    const path = extended.path ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    extended = {};
    if (FILE.has(type)) yield { path, content: { bytes, executable: (number(100, 8) & 0o111) !== 0 } };
    else if (type === FOLDER) yield { path };
    else yield { path, refusedType: REFUSED[type] ?? `type ${type}` };
  }
  // It ends with two empty blocks, and after them there is nothing either
  take(BLOCK);
  if (tar.subarray(at - BLOCK).some((byte) => byte !== 0)) throw damaged();
}

/** What POSIX's extended header says of an entry: a line for each thing, `<length of the line> <key>=<value>` */
function posixRecords(records: Uint8Array, damaged: () => Error): Extended {
  const said: Extended = {};
  for (let at = 0, end: number; at < records.length; at = end) {
    const [space, equals] = [records.indexOf(0x20, at), records.indexOf(0x3d, at)];
    const length = PATHS.decode(records.subarray(at, Math.max(at, space)));
    end = at + Number(length);
    if (!/^\d+$/.test(length) || space > equals || equals >= end || records[end - 1] !== 0x0a) throw damaged();
    const key = PATHS.decode(records.subarray(space + 1, equals));
    // Only what is asked for: an attribute of a file may be anything but text
    const value = () => PATHS.decode(records.subarray(equals + 1, end - 1));
    if (key === 'path') said.path = value();
    if (key === 'size') {
      if (!/^\d{1,15}$/.test(value())) throw damaged();
      said.size = Number(value());
    }
  }
  return said;
}

/** A name that isn't UTF-8 is one that no `integrity.json` lists, so it is told by that */
const PATHS = new TextDecoder('utf-8', { ignoreBOM: true });

/** The text of a field, which a zero ends where it doesn't fill it */
function textBeforeZero(field: Uint8Array): string {
  const end = field.indexOf(0);
  return PATHS.decode(end === -1 ? field : field.subarray(0, end));
}
