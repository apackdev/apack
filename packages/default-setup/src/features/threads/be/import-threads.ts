// Takes in the threads of a folder that `export-threads.ts` wrote. Each keeps its id, so what names it from elsewhere still
// finds it, and one that is here already is left as it is. The file may be of anyone, so nothing in it is taken for granted.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { IdOf } from '@apackdev/sdk/define';
import { untypedQuery } from '@apackdev/sdk/ears';
import { restoreMediaRefs } from '@apackdev/sdk/utils';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { transact, write } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import { EXPORT_FILE, EXPORT_VERSION, MESSAGE_FIELDS, type ExportedMessage, type ExportedThread } from './export-types.ts';
import { chatCommands, threadCommands } from './repository/index.ts';
import { ThreadRelations, type BlockConfig, type ThreadLink } from './types.ts';

/** Answers how many came in, and why others didn't, or not with all they had */
export function importThreads(folder: string): { created: number; errors: string[] } {
  const read = readThreads(folder);
  if ('error' in read) return { created: 0, errors: [read.error] };
  const errors: string[] = [];
  /** The threads of the file that are in the app, by the short codes they had; and those of them that came in just now */
  const here = new Map<string, IdOf>();
  const cameIn = new Set<IdOf>();

  for (const thread of read.threads) {
    try {
      if (untypedQuery.withTrashed.ids(thread.id as IdOf).exists()) {
        errors.push(`"${thread.topic}" is here already, and was left as it is`);
      } else {
        // One that can not be taken in to its end is not there in part
        errors.push(...transact(() => takeIn(thread, folder)));
        cameIn.add(thread.id);
      }
      here.set(thread.shortCode, thread.id);
    } catch (error) {
      errors.push(`"${thread.topic}" could not be taken in: ${errorMessage(error)}`);
    }
  }
  for (const thread of read.threads) {
    try {
      errors.push(...linkAsBefore(thread, here, cameIn));
    } catch (error) {
      errors.push(`"${thread.topic}" could not be linked as it was: ${errorMessage(error)}`);
    }
  }
  return { created: cameIn.size, errors };
}

function readThreads(folder: string): { threads: ExportedThread[] } | { error: string } {
  const file = path.join(folder, EXPORT_FILE);
  if (!fs.existsSync(file)) return { error: `No ${EXPORT_FILE} found in ${folder}` };
  let read: { version?: unknown; threads?: unknown } | null;
  try {
    read = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return { error: `${EXPORT_FILE} can not be read: ${errorMessage(error)}` };
  }
  if (!Array.isArray(read?.threads) || read.threads.some((thread) => typeof thread?.topic !== 'string')) {
    return { error: `${EXPORT_FILE} has no threads in it` };
  }
  if (read.version !== EXPORT_VERSION)
    return { error: `${EXPORT_FILE} was written by another version of the app. Export the threads again` };
  return { threads: read.threads };
}

/** Makes a thread with all that was said and made in it, and answers what of that it had to leave out */
function takeIn(thread: ExportedThread, folder: string): string[] {
  const { id, topic, createdAt, pinned, agent, plan } = thread;
  const { statuses, tags } = settingsOf('threads').get();
  threadCommands.create({
    id,
    topic,
    createdAt,
    pinned,
    instructions: restoreMediaRefs(thread.instructions, id, folder),
    status: statuses.some(({ label }) => label === thread.status) ? thread.status : undefined,
    tags: thread.tags?.filter((tag) => tags.some(({ name }) => name === tag)),
  });
  write(id).setMany({ agent, plan });
  for (const message of thread.messages) takeInMessage(id, message, folder);

  return thread.artifacts.flatMap(({ title = '', ...artifact }) => {
    try {
      chatCommands.createArtifact({ ...artifact, title, threadId: id });
      return [];
    } catch (error) {
      return [`"${title}" of "${topic}" could not be taken in: ${errorMessage(error)}`];
    }
  });
}

function takeInMessage(threadId: IdOf, message: ExportedMessage, folder: string): void {
  const said = Object.fromEntries(MESSAGE_FIELDS.map((field) => [field, message[field]])) as unknown as ExportedMessage;
  const { id } = chatCommands.addMessage({ ...said, threadId, blocks: message.blocks?.map(asOver), skipRelink: true });
  // Its pictures are kept with it, and it has another id here
  const { text, references } = said;
  const shown = restoreMediaRefs(text, id, folder);
  if (shown !== text) write(id).set('text', shown);
  const images = references?.images?.map((image) => ({ ...image, url: restoreMediaRefs(image.url, id, folder) }));
  if (images) write(id).set('references', { ...references, images });
}

/** Nothing waits here for an answer that an agent waited for where the thread is from */
const asOver = (block: BlockConfig): BlockConfig =>
  block.type === 'request' ? { ...block, props: { ...block.props, closed: true } } : block;

/**
 * Links a thread to the others as it was where it is from, also to one that was here before. Two that both were are linked as
 * they are here. Answers which links it had to leave out
 */
function linkAsBefore(thread: ExportedThread, here: ReadonlyMap<string, IdOf>, cameIn: ReadonlySet<IdOf>): string[] {
  const { topic, forkedFrom } = thread;
  const id = here.get(thread.shortCode);
  if (!id) return [];
  const problems: string[] = [];
  const find = (shortCode: string): IdOf | undefined => {
    const other = here.get(shortCode);
    if (!other && cameIn.has(id)) problems.push(`"${topic}" was linked to ${shortCode}, which is not among them`);
    return other && (cameIn.has(id) || cameIn.has(other)) ? other : undefined;
  };

  const links = thread.linkedThreads.flatMap(({ relation, shortCode }): ThreadLink[] => {
    const other = find(shortCode);
    if (!other) return [];
    if (ThreadRelations.includes(relation)) return [{ relation, id: other }];
    problems.push(`"${topic}": "${relation}" isn't a kind of thread link (${ThreadRelations.join(', ')})`);
    return [];
  });
  const source = forkedFrom && find(forkedFrom);
  if (source) threadCommands.linkFork(source, id);
  threadCommands.addLinks(id, links);
  return problems;
}
