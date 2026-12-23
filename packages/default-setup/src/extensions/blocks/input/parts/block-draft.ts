import type { Ref } from 'vue';
import { useSurfaceDraft } from '@apackdev/sdk/fe';
import { ref as featureRef } from '#generated/ref.ts';

/** What a person has chosen or written in a block and not sent yet. It is there again when they come back from another page */
export const useBlockDraft = <T>(blockId: string, name: string, initial: T): Ref<T> =>
  useSurfaceDraft(featureRef('threads'), `block:${blockId}:${name}`, initial);
