import type { Value } from '@apackdev/state';
import type { SurfaceChrome } from '@apackdev/sdk/fe';
import { Edit, Trash2 } from 'lucide-vue-next';
import type { FlowsShape } from './state.ts';

const flowsChrome: SurfaceChrome<Value<FlowsShape>> = {
  default: { label: 'Flows', target: 'list' },
  states: {
    list: {
      breadcrumb: { label: 'Flows', target: 'list' },
    },
    view: {
      breadcrumb: ({ data }) => {
        if (!data.selectedFlowId) return { label: '', target: 'view' };
        const label = data.flowLabels[data.selectedFlowId];
        const text =
          label !== undefined && data.rootFlowId === data.selectedFlowId ? `${label || 'Flow'} (Root)` : label || data.selectedFlowId;
        return { label: text, target: 'view' };
      },
      menu: ({ data }) => {
        const isRoot = data.selectedFlowId === data.rootFlowId;
        return [
          { label: 'Edit Label', icon: Edit, event: { type: 'FLOW.REQUEST_EDIT_LABEL' }, iconColor: 'text-primary-400' },
          ...(!isRoot
            ? [
                {
                  separator: true as const,
                  label: 'Delete Flow',
                  icon: Trash2,
                  event: { type: 'FLOW.REQUEST_DELETE' as const },
                  iconColor: 'text-red-400',
                },
              ]
            : []),
        ];
      },
    },
  },
};

export default flowsChrome;
