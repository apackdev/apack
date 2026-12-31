// What the parts of a request's block share: what is on its way to the agent, and who the agent is.
import { computed, type ComputedRef } from 'vue';
import type { IdOf } from '@apackdev/sdk/define';
import { useFeature } from '#generated/fe.ts';
import type { AgentInfo } from '#features/agents/be/views.ts';
import type { RequestAnswer } from '#features/agents/be/types.ts';

/** What is on its way: an answer, or that there will be none */
export type Sending = RequestAnswer | 'nothing';

/** What the agent is told once an answer had it stop */
export interface Instead {
  text: string;
  /** Who asked, by its id: the thread may be set to talk to another agent since */
  agent?: string;
}

/** The agent that waits for the answer to a block, and in which thread, once that is known */
export function useAsker(blockId: string): ComputedRef<{ agent: AgentInfo; threadId: IdOf } | undefined> {
  const waiting = useFeature('agents').view.waiting();
  const agents = useFeature('agents').view.agents();
  return computed(() => {
    const asked = waiting.data?.find((request) => request.blockId === blockId);
    const agent = agents.data?.find(({ id }) => id === asked?.agent);
    return asked && agent && { agent, threadId: asked.threadId };
  });
}
