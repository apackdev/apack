import type { SystemOf } from '@apackdev/sdk/define';
import type { HostLifecycleEvents } from '@apackdev/sdk/framework';
import { state } from '#generated/state.ts';
import { tellOf } from './changes.ts';
import type { PageId } from './entities.ts';
import { followPacks } from './pack-pages.ts';
import { emptyOfOld } from './trash.ts';

/** What the feature tells it of itself (`userChanged`) */
export type PagesIncoming = { type: 'USER_CHANGED'; id: PageId };

type Events = PagesIncoming | Extract<HostLifecycleEvents, { type: 'PACK_CHANGED' | 'DATA_REPLACED' }>;

/** How long the user has to leave a page alone for the flows to hear that it was changed */
const LEFT_ALONE_MS = 30_000;

/**
 * What the pages need done though nobody asks: the trash is cleared of what is too old each time the app starts, those that
 * packs ship follow the packs, and the flows hear of a page that was changed
 */
export const pagesSystem: SystemOf<{ incoming: PagesIncoming }> = state<
  { loads: { shipped: 'single' }; arms: { leftAlone: 'each' } },
  Events
>()({
  run: () => {
    emptyOfOld();
  },
  arms: ({ each }) => ({
    leftAlone: each({
      after: LEFT_ALONE_MS,
      expired: ({ key }) => {
        tellOf('page.changed', key as PageId);
      },
    }),
  }),
  loads: (load) => ({
    shipped: load({ work: (_args, { signal }) => followPacks(signal), done: () => {} }),
  }),
  on: {
    USER_CHANGED: ({ id }, { arm }) => {
      arm('leftAlone', id);
    },
    PACK_CHANGED: (_event, { reload }) => {
      reload('shipped');
    },
    // The data that is here now may know nothing of those that packs ship, nor of what the user changed before
    DATA_REPLACED: (_event, { disarm, reload }) => {
      disarm('leftAlone');
      reload('shipped');
    },
  },
});
