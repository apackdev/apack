import type { Value } from '@apackdev/state';
import type { SurfaceChrome } from '@apackdev/sdk/fe';
import { Trash2 } from 'lucide-vue-next';
import type { PromptsShape } from './state.ts';

const promptsChrome: SurfaceChrome<Value<PromptsShape>> = {
  default: { label: 'Prompts', target: 'list' },
  states: {
    list: {
      breadcrumb: { label: 'Prompts', target: 'list' },
    },
    create: {
      breadcrumb: { label: 'New Prompt', target: 'create' },
    },
    detail: {
      breadcrumb: ({ data }) => ({
        label: data.selectedLabel || data.selectedPromptId || '',
        target: 'detail',
      }),
      menu: ({ data }) => [
        {
          label: 'Delete Prompt',
          icon: Trash2,
          event: { type: 'PROMPT.DELETE' as const, promptId: data.selectedPromptId! },
          iconColor: 'text-red-400',
          confirm: `Are you sure you want to delete "${data.selectedLabel || 'this prompt'}"?`,
        },
      ],
    },
  },
};

export default promptsChrome;
