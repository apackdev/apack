// The threads surface's contract: the state it publishes and what other surfaces may send it.
//
// A leaf: it imports no machine and no other feature. `#generated/state` takes it from here, and the type of every machine
// is worked out from that.
import type { Simplify } from '@apackdev/sdk/helpers';
import type { HotkeysMap, NavHistory, SurfaceInbox } from '@apackdev/sdk/fe';
import type { ThreadEntity } from '../be/types.ts';

export type ThreadListItem = Simplify<
  ThreadEntity & {
    tags?: string[];
    isNew?: boolean;
    parentId?: string;
  }
>;

export type ChatState = 'idle' | 'working' | 'paused' | 'error' | 'success';

export interface ThreadsContext {
  navHistory: NavHistory<string>;
  hotkeys: HotkeysMap;
}

/** What the artifact viewers, the dashboard and the tiptap command items ask of the threads surface */
export type ThreadsInboxEvent =
  | { type: 'SELECT_ARTIFACT'; artifactId: string }
  | { type: 'OPEN_THREAD_CHAT'; threadId: string }
  | { type: 'VIEW_THREAD'; threadId: string }
  | { type: 'SELECT_THREAD'; id: string }
  | { type: 'VIEW_DASHBOARD' };

export type Contract = {
  state: ThreadsContext;
  inbox: SurfaceInbox<{ pack: ThreadsInboxEvent }>;
};
