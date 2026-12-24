/**
 * Artifact Service
 *
 * Creates and updates the artifacts a thread holds. A window sees them through the views `artifacts` and `artifact`,
 * which run again after each of these writes, so nothing here tells a window anything.
 */

import { getAttr, transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';

import { chatCommands } from '../repository/index.ts';
import type { ArtifactType } from '#features/threads/be/types.ts';

export interface CreateArtifactOptions {
  artifactType: ArtifactType;
  title: string;
  content: unknown;
  threadId?: IdOf;
  color?: string;
}

export interface UpdateArtifactOptions {
  title?: string;
  content?: unknown;
}

/**
 * Create an artifact, linked to `threadId` when it names one
 * @example
 * const { artifactId } = create({ artifactType: 'markdown', title: 'Findings', content: '# Findings', threadId });
 */
export function create(options: CreateArtifactOptions): { artifactId: IdOf } {
  return transact(() => chatCommands.createArtifact(options));
}

/** An artifact's content as it is stored, or nothing when there is no such artifact */
export function contentOf(artifactId: IdOf): unknown {
  return getAttr(artifactId, 'content');
}

/** Patches an artifact's title and/or content in place, for one that changes after it was made */
export function update(artifactId: IdOf, options: UpdateArtifactOptions): void {
  transact(() => chatCommands.updateArtifact(artifactId, { title: options.title, content: options.content }));
}

/** `services.artifact`: a thread's artifact writes, and the content one holds */
export const artifactService = {
  create,
  update,
  contentOf,
};
