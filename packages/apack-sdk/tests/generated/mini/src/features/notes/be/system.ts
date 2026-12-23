import type { SystemOf } from '../../../../../../../src/define/index.ts';
import type { ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '../../../../../../../src/events/index.ts';
import type { HostLifecycleEvents } from '../../../../../../../src/framework/index.ts';
import { query } from '../../../__generated__/ears.ts';
import { ask, broadcast, tell } from '../../../__generated__/events.ts';
import { settingsOf } from '../../../__generated__/settings.ts';
import { state } from '../../../__generated__/state.ts';
import type { Contract } from './contract.ts';

export const notesSystem: SystemOf<Contract> = state<
  { data: { seen: number } },
  IncomingOnlyEventsOf<Contract> | Extract<HostLifecycleEvents, { type: 'FEATURE_SETTINGS_UPDATED' }>,
  NormalizeAsks<ContractAsks<Contract>>
>()({
  data: { seen: 0 },
  on: {
    // A handler whose answer is a door's own is what makes a machine go round in circles when its type isn't stated
    'NOTE.OPEN': (_event, { tell }) => tell('notes', { type: 'NOTE.OPEN', id: 'a-b' }),
    'NOTE.CLOSE': () => {
      broadcast('notes', { type: 'NOTE.RENAMED', id: 'a-b' });
      tell('host/bus', { type: 'PACK_CHANGED', packId: 'mini' });
    },
    FEATURE_SETTINGS_UPDATED: () => ({ data: { seen: settingsOf('notes').get().recentLimit } }),
  },
  answers: {
    rename: async ({ id, title }, { refuse }) => {
      const note = query.ids(id).pickOne();
      if (!note) throw refuse('not-found', 'gone', { id });
      const saved = await ask('memos', 'rename', { id: 'x-y', label: title });
      if (!saved.ok) throw new Error(saved.failure.message);
      return note;
    },
    count: () => query('Note').count(),
    export: async (_args, { progress }) => {
      progress({ done: 1 });
    },
  },
});
