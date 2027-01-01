// What threads are written to a folder as (`export-threads.ts`), and taken in from one (`import-threads.ts`).
import type { Artifact, Message } from '../entities.ts';
import type { BlockConfig, ThreadEntity, ThreadRelation } from './types.ts';

export const EXPORT_FILE = 'exported-threads.json';
/** 1 until a release has users: a change to what is written here is made in place */
export const EXPORT_VERSION = 1;

export interface ExportedThreads {
  version: number;
  threads: ExportedThread[];
}

export interface ExportedThread extends Pick<
  ThreadEntity,
  'id' | 'topic' | 'instructions' | 'status' | 'tags' | 'shortCode' | 'createdAt' | 'pinned' | 'agent'
> {
  messages: ExportedMessage[];
  /** The mode that its agent was in, by its id */
  mode?: string;
  /** The others are named by the short codes they had */
  linkedThreads: Array<{ shortCode: string; relation: ThreadRelation }>;
  forkedFrom?: string;
  artifacts: Array<Pick<Artifact, 'id' | (typeof ARTIFACT_FIELDS)[number]>>;
}

/** What goes along of an artifact */
export const ARTIFACT_FIELDS = ['artifactType', 'title', 'content', 'color', 'createdAt'] as const satisfies ReadonlyArray<keyof Artifact>;

/**
 * What goes along of a message, beside its blocks. What is left out names a row that doesn't, as its turn, or is of a moment:
 * that it waited to be sent, or was hidden by a summary
 */
export const MESSAGE_FIELDS = [
  'text',
  'sender',
  'timestamp',
  'responseTimestamp',
  'blockResponse',
  'forkable',
  'references',
  'isCommand',
  'command',
  'autoHide',
  'asUser',
  'asideText',
  'asideContext',
] as const satisfies ReadonlyArray<keyof Message>;

export type ExportedMessage = Pick<Message, (typeof MESSAGE_FIELDS)[number]> & { blocks?: BlockConfig[] };
