import { computed } from 'vue';
import { useState } from '#generated/fe.ts';
import { shownOf, type Deletion, type Write } from './discussion.ts';
import { commentDrafts } from './drafts.ts';
import { usePullRequest } from './usePullRequest.ts';

/** What the parts of the comments' view read of the pull request shown, and what they write of it */
export function useDiscussion() {
  const { part } = usePullRequest();
  const { state, send } = useState(() => part('discussion'));

  const said = computed(() => state.value && shownOf(state.value.data));
  /** What is being written of it, and GitHub does not have */
  const drafts = computed(() => commentDrafts(state.value?.data.url ?? '').value);
  /** What was written and GitHub has not answered. Nothing else is sent until it has, so that nothing is sent twice */
  const writes = computed(() => Object.values(state.value?.data.writes ?? {}));

  const write = (what: Write) => send({ type: 'WRITE', write: what });
  /** Asks the person first */
  const remove = (what: Deletion) => send({ type: 'DELETE', write: what });

  return { said, drafts, writes, write, remove };
}
