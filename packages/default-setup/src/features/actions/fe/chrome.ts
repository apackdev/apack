import type { Value } from '@apackdev/state';
import type { SurfaceChrome } from '@apackdev/sdk/fe';
import { Trash2 } from 'lucide-vue-next';
import type { ActionsShape } from './state.ts';

const actionsChrome: SurfaceChrome<Value<ActionsShape>> = {
  default: { label: 'Actions', target: 'list' },
  states: {
    list: {
      breadcrumb: { label: 'Actions', target: 'list' },
    },
    create: {
      breadcrumb: { label: 'New Action', target: 'create' },
    },
    detail: {
      breadcrumb: ({ data }) => ({
        label: data.selectedLabel || data.selectedActionId || '',
        target: 'detail',
      }),
      menu: ({ data }) => [
        {
          label: 'Delete Action',
          icon: Trash2,
          event: { type: 'ACTION.DELETE' as const, actionId: data.selectedActionId! },
          iconColor: 'text-red-400',
          confirm: `Are you sure you want to delete "${data.selectedLabel || 'this action'}"?`,
        },
      ],
    },
  },
};

export default actionsChrome;
