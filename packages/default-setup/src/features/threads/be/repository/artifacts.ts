// What is made in a thread and kept beside it.
import type { ArtifactItem } from '@apackdev/sdk/artifacts';
import type { IdOf } from '@apackdev/sdk/define';
import { create, query, write } from '#generated/ears.ts';
import type { ArtifactType } from '../types.ts';

/** A thread's artifacts, the newest first */
export function threadArtifacts(threadId: IdOf): ArtifactItem[] {
  return query('Artifact')
    .linkedWith(threadId)
    .pick(['title', 'content', 'artifactType', 'createdAt', 'color'])
    .map(({ id, title = '', content, artifactType, createdAt, color }) => ({
      id,
      type: artifactType || 'text',
      title,
      content,
      ...(color && { color }),
      metadata: { createdAt },
    }))
    .sort((a, b) => b.metadata.createdAt - a.metadata.createdAt);
}

export interface NewArtifact {
  artifactType: ArtifactType;
  title: string;
  content: unknown;
  threadId?: IdOf;
  color?: string;
}

export function createArtifact({ threadId, color, ...artifact }: NewArtifact): { artifactId: IdOf } {
  const artifactId: IdOf = create('Artifact', { ...artifact, ...(color && { color }) }).id();
  if (threadId) {
    write(threadId).link('has', artifactId);
    write(artifactId).link('relates_to', threadId);
  }
  return { artifactId };
}

/** Changes an artifact's title, its content or both */
export function updateArtifact(artifactId: IdOf, { title, content }: { title?: string; content?: unknown }): void {
  write(artifactId).setMany({ title, content });
}
