// Writes the threads to a folder, with all that was said and made in them and the pictures they show.
import { copyMediaByRef, createExportDir, extractMediaRefs, writeExportJson } from '@apackdev/sdk/utils';
import { query } from '#generated/ears.ts';
import { findSession } from '#features/agents/be/repository.ts';
import { modeOfItsOwn } from '#features/agents/be/session-settings.ts';
import type { Message } from '../entities.ts';
import {
  ARTIFACT_FIELDS,
  EXPORT_FILE,
  EXPORT_VERSION,
  MESSAGE_FIELDS,
  type ExportedMessage,
  type ExportedThread,
  type ExportedThreads,
} from './export-types.ts';
import { chatQueries, threadQueries } from './repository/index.ts';
import type { ThreadEntity } from './types.ts';

/** Makes a folder for them in `directory`, and answers the file they are in */
export function exportThreads(directory: string): { filePath: string; threadCount: number } {
  const folder = createExportDir(directory, 'threads');
  const threads = threadQueries.all().map(exportedThread);
  const shown = threads.flatMap(({ instructions, messages }) => [
    instructions,
    ...messages.flatMap(({ text, references }) => [text, ...(references?.images ?? []).map(({ url }) => url)]),
  ]);
  copyMediaByRef(shown.flatMap(extractMediaRefs), folder);
  const written: ExportedThreads = { version: EXPORT_VERSION, threads };
  return { filePath: writeExportJson(folder, EXPORT_FILE, written), threadCount: threads.length };
}

function exportedThread(thread: ThreadEntity): ExportedThread {
  const { id, topic, instructions, status, tags, shortCode, createdAt, pinned, agent } = thread;
  const session = agent && findSession(id, agent);
  return {
    id,
    topic,
    instructions,
    status,
    tags,
    shortCode,
    createdAt,
    pinned,
    agent,
    mode: session ? modeOfItsOwn(session)?.id : undefined,
    messages: threadQueries.messages(id).map(exportedMessage),
    // A block on it is the blocking thread's link, and goes along with that one
    linkedThreads: threadQueries
      .linkedThreads(id)
      .flatMap(({ relation, shortCode: other }) => (relation === 'blocked by' ? [] : [{ relation, shortCode: other }])),
    forkedFrom: query.ids(id).out('forked_from', 'Thread').first(['shortCode'])?.shortCode,
    artifacts: query.of('Artifact').where('thread', id).all(ARTIFACT_FIELDS),
  };
}

function exportedMessage(message: Message): ExportedMessage {
  const said = Object.fromEntries(MESSAGE_FIELDS.map((field) => [field, message[field]])) as unknown as ExportedMessage;
  // A message is read without what its tools were given and gave back, which belongs in a file of all that was said
  return { ...said, ...(message.blocks && { blocks: chatQueries.blocksForCopy(message.id) }) };
}
