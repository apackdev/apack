// What is made in a thread and kept beside it.
import type { IdOf } from '@apackdev/sdk/define';
import { create, update } from '#generated/ears.ts';
import type { ArtifactType } from '../types.ts';

/** An artifact to be made. One that is imported brings its `id` and when it was made */
export interface NewArtifact {
  id?: string;
  createdAt?: number;
  artifactType: ArtifactType;
  title: string;
  content: unknown;
  threadId?: IdOf;
  color?: string;
}

export function createArtifact({ id, createdAt, threadId, color, ...artifact }: NewArtifact): { artifactId: IdOf } {
  const brought = { ...(id && { id: id as IdOf<'Artifact'> }), ...(createdAt && { createdAt }) };
  return { artifactId: create('Artifact', { ...brought, ...artifact, thread: threadId, ...(color && { color }) }) };
}

/** Changes an artifact's title, its content or both */
export function updateArtifact(artifactId: IdOf, { title, content }: { title?: string; content?: unknown }): void {
  update(artifactId, { title, content });
}
