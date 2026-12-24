import type { SystemOf } from '@apackdev/sdk/define';
import { transact } from '#generated/ears.ts';
import { state } from '#generated/state.ts';
import { followPacks } from './pack-pages.ts';
import { emptyOfOld } from './trash.ts';

/** What the app tells it. Nothing else sends it anything */
type Events = { type: 'PACK_CHANGED'; packId: string } | { type: 'DATA_REPLACED' };

/**
 * What the pages need done though nobody asks: the trash is cleared of what is too old each time the app starts, and those
 * that packs ship follow the packs
 */
export const pagesSystem: SystemOf<{}> = state<{ loads: { shipped: 'single' } }, Events>()({
  run: () => transact(emptyOfOld),
  loads: (load) => ({
    shipped: load({ work: (_args, { signal }) => followPacks(signal), done: () => {} }),
  }),
  on: {
    PACK_CHANGED: (_event, { reload }) => reload('shipped'),
    // The data that is here now may know nothing of them
    DATA_REPLACED: (_event, { reload }) => reload('shipped'),
  },
});
