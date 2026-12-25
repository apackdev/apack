import type { Contract } from './contract.ts';
import { emitFlowEvent } from '#generated/events.ts';
import { state } from '#generated/state.ts';
import type { ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '@apackdev/sdk/events';
import type { HostLifecycleEvents } from '@apackdev/sdk/framework';

import { memoQueries, memoCommands } from './repository.ts';
import { countWords } from './word-count.ts';
import type { SystemOf } from '@apackdev/sdk/define';

type MemosEvent = IncomingOnlyEventsOf<Contract> | Extract<HostLifecycleEvents, { type: 'SEND_STATE' }>;

export const memosSystem: SystemOf<Contract> = state<{}, MemosEvent, NormalizeAsks<ContractAsks<Contract>>>()({
  on: {
    SEND_STATE: (_event, { broadcast }) => {
      broadcast('memos', { type: 'MEMOS_CONNECTED', memos: memoQueries.all() });
    },
    ADD_MEMO: ({ text }, { broadcast }) => {
      broadcast('memos', { type: 'MEMO_ADDED', memo: memoCommands.add(text) });
      emitFlowEvent('memo.added', { text });
    },
  },
  answers: {
    COUNT_WORDS: async ({ text }) => ({ words: await countWords(text) }),
  },
});
