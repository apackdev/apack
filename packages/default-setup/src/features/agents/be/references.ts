// What the user attached to a message, as an agent is told of it: in words, as images, and as folders it may read.
import { dirname, parse } from 'node:path';
import { readMediaBuffer } from '@apackdev/sdk/utils';
import type { IdOf } from '@apackdev/sdk/define';
import { noteQueries } from '#features/notes/be/repository/index.ts';
import { threadQueries } from '#features/threads/be/repository/index.ts';
import { libraryQueries } from '#features/library/be/repository/index.ts';
import type { ContextReference, MessageReferences } from '#features/threads/be/types.ts';
import type { TurnImage } from './provider.ts';
import { sessionsOf } from './repository.ts';

export interface Attached {
  /** A paragraph for each thing that is not an image, and the name of each that is */
  text: string;
  images: TurnImage[];
  dirs: string[];
}

export function readAttached({ files = [], context = [], images = [] }: MessageReferences = {}): Attached {
  const pictures = images.flatMap(({ url, name }) => {
    const [, entityId, filename] = /^media:\/\/([^/]+)\/(.+)$/.exec(url) ?? [];
    if (!entityId || !filename) return [];
    const file = readMediaBuffer({ entityId, filename, alt: name, originalUrl: url });
    return file ? [{ name: name || filename, mimeType: file.mimeType, data: file.data.toString('base64') }] : [];
  });
  return {
    text: [
      ...files.map(({ path }) => `[Attached file: ${path}]`),
      ...context.flatMap((reference) => describe(reference) ?? []),
      ...pictures.map(({ name }) => `[Image: ${name}]`),
    ].join('\n\n'),
    images: pictures.map(({ mimeType, data }) => ({ mimeType, data })),
    // A file at the top of a disk does not open all of it
    dirs: [...new Set(files.map(({ path }) => dirname(path)))].filter((folder) => folder !== parse(folder).root),
  };
}

/** What was attached, by name alone: enough for an agent that reads of the message later */
export function namesOfAttached({ files = [], context = [], images = [] }: MessageReferences = {}): string[] {
  return [...files.map(({ path }) => path), ...context.map(({ label }) => label), ...images.map(({ name }) => name)];
}

function describe({ refType, refId, label }: ContextReference): string | undefined {
  const id = refId as IdOf;
  switch (refType) {
    case 'note': {
      const note = noteQueries.byIdDTO(id);
      return note ? `--- Note: ${note.title} ---\n${note.content}\n---` : `[Note: ${label} (not found)]`;
    }
    case 'thread': {
      const thread = threadQueries.byId(id);
      if (!thread) return `[Thread: ${label} (not found)]`;
      const refs = sessionsOf(id).flatMap(({ provider, ref }) => (ref ? [`${provider} session ${ref}`] : []));
      return `[Thread: ${thread.topic}${refs.length > 0 ? ` (${refs.join(', ')})` : ''}]`;
    }
    case 'document': {
      const linked = libraryQueries.resolveSymlinkPath(id);
      if (linked) return `[Library doc: ${label} → ${linked.absolutePath}]`;
      const text = libraryQueries.getText(id);
      return text ? `--- Doc: ${label} ---\n${text}\n---` : `[Library doc: ${label} (not found)]`;
    }
    case 'folder': {
      const linked = libraryQueries.resolveSymlinkPath(id);
      return `[Library folder: ${label} ${linked ? `→ ${linked.absolutePath}` : `(id: ${id})`}]`;
    }
    default:
      return undefined;
  }
}
