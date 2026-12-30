import type { Ref } from 'vue';
import { surfaceDrafts, useSurfaceDraft } from '@apackdev/sdk/fe';
import { ref as featureRef } from '#generated/ref.ts';

/** What a person has chosen or written in a block and not sent yet. It is there again whenever they come back to it */
export const useBlockDraft = <T>(blockId: string, name: string, initial: T): Ref<T> =>
  useSurfaceDraft(featureRef('threads'), `block:${blockId}:${name}`, initial);

/** Lets go of all that was chosen or written in a block, once nobody waits for an answer any more */
export function letGoOfBlock(blockId: string): void {
  const drafts = surfaceDrafts(featureRef('threads'));
  for (const name of drafts.names()) if (name.startsWith(`block:${blockId}:`)) drafts.set(name, undefined);
}
