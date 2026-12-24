import { within, type Value } from '@apackdev/state';
import type { SurfaceChrome } from '@apackdev/sdk/fe';
import { nameOf } from './thread-actions.ts';
import type { ThreadsShape } from './state.ts';

const threadsChrome: SurfaceChrome<Value<ThreadsShape>> = {
  default: { label: 'Threads', target: 'list' },
  states: {
    list: {
      breadcrumb: { label: 'Threads', target: 'list' },
    },
    dashboard: {
      breadcrumb: ({ data: { openId, opened } }) => ({
        label: openId && opened ? nameOf(opened) : 'Artifacts',
        target: 'dashboard',
      }),
    },
    kanban: {
      breadcrumb: { label: 'Board', target: 'kanban' },
    },
    create: {
      breadcrumb: { label: 'New thread', target: 'create' },
    },
    view: {
      breadcrumb: (snap) => ({
        label: within(snap, 'view') && snap.data.viewed ? nameOf(snap.data.viewed) : 'Thread',
        target: 'view',
      }),
    },
  },
};

export default threadsChrome;
