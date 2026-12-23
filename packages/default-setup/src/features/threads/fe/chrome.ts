import { within, type Value } from '@apackdev/state';
import type { SurfaceChrome } from '@apackdev/sdk/fe';
import { Archive, Copy, Pin, Trash2 } from 'lucide-vue-next';
import type { ThreadsShape } from './state.ts';

const threadsChrome: SurfaceChrome<Value<ThreadsShape>> = {
  default: { label: 'Threads', target: 'list' },
  states: {
    list: {
      breadcrumb: { label: 'Threads', target: 'list' },
    },
    dashboard: {
      breadcrumb: { label: 'Dashboard', target: 'dashboard' },
    },
    kanban: {
      breadcrumb: { label: 'Board', target: 'kanban' },
    },
    create: {
      breadcrumb: { label: 'New Thread', target: 'create' },
    },
    view: {
      breadcrumb: (snap) => ({
        label: (within(snap, 'view') ? snap.data.viewHeader.topic : '') || 'Untitled Thread',
        target: 'view',
      }),
      menu: (snap) => {
        if (!within(snap, 'view') || !snap.data.viewHeader.id) return [];
        const { viewHeader } = snap.data;
        return [
          ...(viewHeader.pinned
            ? [
                {
                  label: 'Unpin Thread',
                  icon: Pin,
                  event: { type: 'THREAD_ACTION' as const, action: 'unpin' as const, threadId: viewHeader.id },
                },
              ]
            : [
                {
                  label: 'Pin Thread',
                  icon: Pin,
                  event: { type: 'THREAD_ACTION' as const, action: 'pin' as const, threadId: viewHeader.id },
                },
              ]),
          ...(viewHeader.archived
            ? [
                {
                  label: 'Unarchive Thread',
                  icon: Archive,
                  event: { type: 'THREAD_ACTION' as const, action: 'unarchive' as const, threadId: viewHeader.id },
                },
              ]
            : !viewHeader.pinned
              ? [
                  {
                    label: 'Archive Thread',
                    icon: Archive,
                    event: { type: 'THREAD_ACTION' as const, action: 'archive' as const, threadId: viewHeader.id },
                    confirm: `Archive thread "${viewHeader.topic || 'Untitled'}"? It will be hidden from all lists.`,
                  },
                ]
              : []),
          ...(!viewHeader.pinned
            ? [
                {
                  label: 'Delete Thread',
                  icon: Trash2,
                  event: { type: 'THREAD_ACTION' as const, action: 'delete' as const, threadId: viewHeader.id },
                  iconColor: 'text-red-400',
                  confirm: `Are you sure you want to delete thread "${viewHeader.topic || 'Untitled'}"? This will permanently delete all messages and other data associated.`,
                },
              ]
            : []),
          {
            label: 'Copy Id',
            icon: Copy,
            event: { type: 'APP_COPY_TO_CLIPBOARD' as const, text: viewHeader.id },
            separator: true,
          },
        ];
      },
    },
  },
};

export default threadsChrome;
