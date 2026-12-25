// A release written by hand, for the cases about what is read of one: each says what it changes, and no build is run for it.
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { PackManifest } from '@apackdev/sdk/framework';
import * as tar from 'tar';
import { PACK_LAYOUT_VERSION, PACK_SNAPSHOT_FORMAT, type PackIntegrity, type ReleaseFiles } from '../../src/index.ts';

export interface Entry {
  path: string;
  type?: tar.Header['type'];
  linkpath?: string;
  body?: string;
  mode?: number;
}

/** A tar written header by header, since `tar`'s own `create` can't be asked for most of what a case needs */
export function tarOf(...entries: Entry[]): Buffer {
  const blocks = entries.flatMap(({ path, type = 'File', linkpath, body = '', mode = 0o644 }) => {
    const content = Buffer.from(body);
    const head = Buffer.alloc(512);
    new tar.Header({ path, type, linkpath, size: content.length, mode, mtime: new Date(0) }).encode(head);
    return [head, content, Buffer.alloc((512 - (content.length % 512)) % 512)];
  });
  return Buffer.concat([...blocks, Buffer.alloc(1024)]);
}

/** Says something of the entry after it that its own header has no room for: a line that begins with how long it is, that number included */
export function saidBefore(what: string): Entry {
  const rest = Buffer.byteLength(` ${what}\n`);
  let length = rest;
  while (length !== String(length).length + rest) length = String(length).length + rest;
  return { path: 'demo/said', type: 'ExtendedHeader', body: `${length} ${what}\n` };
}

export const tgzOf = (...entries: Entry[]): Buffer<ArrayBuffer> => gzipSync(tarOf(...entries));

export const sha256 = (content: string | Uint8Array): string => createHash('sha256').update(content).digest('hex');

export interface ReleaseChanges {
  /** Files of the build besides, or in place of, those that such a pack has. One that is undefined is left out */
  files?: Readonly<Record<string, string | undefined>>;
  /** What its integrity says otherwise than the build has it */
  integrity?: Partial<Record<keyof PackIntegrity, unknown>>;
}

/** The release of a pack whose code throws when anything runs it */
export function releaseOf(manifest: PackManifest, { files = {}, integrity = {} }: ReleaseChanges = {}): ReleaseFiles {
  const { id, version, hostVersion } = manifest;
  const built = Object.entries({
    'apack.json': JSON.stringify(manifest),
    'snapshot.json': JSON.stringify({ format: PACK_SNAPSHOT_FORMAT }),
    'runtime/index.cjs': 'throw new Error("The code of the pack was run");',
    ...files,
  }).filter((file): file is [string, string] => file[1] !== undefined);
  const hashes = Object.fromEntries(built.map(([file, text]) => [file, sha256(text)]));
  const sealed = JSON.stringify({ formatVersion: PACK_LAYOUT_VERSION, id, version, hostVersion, files: hashes, ...integrity });
  const archive = tgzOf(...[...built, ['integrity.json', sealed]].map(([file, body]) => ({ path: `${id}/${file}`, body })));
  const name = `${id}-${version}.tgz`;
  return { name, archive, checksum: Buffer.from(`${sha256(archive)}  ${name}\n`), integrity: Buffer.from(sealed) };
}
