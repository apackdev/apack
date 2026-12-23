// What was made in a thread: all of it as a list names it, and one whole. Only what is looked at is read whole.
import type { ArtifactItem } from '@apackdev/sdk/artifacts';
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';

/** One as a list names it */
export type ArtifactRow = Pick<ArtifactItem, 'id' | 'type' | 'title' | 'color'>;

const NAMED = ['title', 'artifactType', 'color', 'createdAt'] as const;

/** What was made in a thread, the latest first */
export const listArtifacts = (threadId: IdOf): ArtifactRow[] =>
  query('Artifact')
    .linkedWith(threadId)
    .pick(NAMED)
    .toSorted((a, b) => b.createdAt - a.createdAt)
    .map(rowOf);

/** One of them whole, `null` once it is gone */
export function readArtifact(id: IdOf): ArtifactItem | null {
  const artifact = query
    .ids(id)
    .ofType('Artifact')
    .pickOne([...NAMED, 'content'] as const);
  return artifact ? { ...rowOf(artifact), content: artifact.content, metadata: { createdAt: artifact.createdAt } } : null;
}

const rowOf = ({ id, title, artifactType, color }: { id: string; title?: string; artifactType?: string; color?: string }): ArtifactRow => ({
  id,
  type: artifactType || 'text',
  title: title ?? '',
  ...(color && { color }),
});
