import type { Contract } from './contract.ts';
import { state } from '#generated/state.ts';
import type { IncomingOnlyEventsOf } from '@apackdev/sdk/events';
import type { HostLifecycleEvents, StateMatchesContract } from '@apackdev/sdk/framework';

import { repository } from '#generated/repository.ts';

type MemosEvent = IncomingOnlyEventsOf<Contract> | Extract<HostLifecycleEvents, { type: 'SEND_STATE' }>;

export const memosSystem = state<{}, MemosEvent>()({
  on: {
    SEND_STATE: (_event, { broadcast }) => {
      broadcast('memos', { type: 'MEMOS_CONNECTED', memos: repository.memoQueries.all() });
    },
    ADD_MEMO: ({ text }, { broadcast }) => {
      broadcast('memos', { type: 'MEMO_ADDED', memo: repository.memoCommands.add(text) });
    },
  },
});

const _contractMatches: StateMatchesContract<typeof memosSystem, Contract> = true;
void _contractMatches;

export default memosSystem;
