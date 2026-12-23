// The memos surface's contract: the state it publishes and what another surface may send it.
//
// A leaf: it imports no machine and no other feature. `#generated/state` takes it from here, and the type of every machine
// is worked out from that.
import type { SurfaceInbox } from '@apackdev/sdk/fe';
import type { MemoDTO } from '../be/types.ts';

export interface MemosContext {
  memos: MemoDTO[];
  highlighted: string | null;
}

/** What another feature may send this surface */
export type MemosInbox = { type: 'MEMO.HIGHLIGHT'; memoId: string };

export type Contract = {
  state: MemosContext;
  inbox: SurfaceInbox<{ public: MemosInbox }>;
};
