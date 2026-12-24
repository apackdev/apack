import type { TemplateInput } from '@apackdev/sdk';
import type { IdOf } from '@apackdev/sdk/define';
import { state } from '#generated/state.ts';

export type CodePromptsEvent =
  /** The panel's edits, which the prompts surface has its system make */
  | { type: 'codePrompts.UPDATE_INPUTS'; promptId: string; inputs: Record<string, TemplateInput> }
  | { type: 'codePrompts.UPDATE_LABEL'; promptId: string; label: string }
  | { type: 'codePrompts.DELETE'; promptId: IdOf }
  | { type: 'codePrompts.CREATE_INLINE'; label: string; templateFn: string; inputs: Record<string, TemplateInput> };

export const promptsState = state<{}, CodePromptsEvent>()({
  on: {
    'codePrompts.UPDATE_INPUTS': ({ promptId, inputs }, { tell }) => {
      tell({ surface: 'prompts' }, { type: 'PROMPT.UPDATE_INPUTS', promptId, inputs });
    },
    'codePrompts.UPDATE_LABEL': ({ promptId, label }, { tell }) => {
      tell({ surface: 'prompts' }, { type: 'PROMPT.UPDATE_LABEL', promptId, label });
    },
    'codePrompts.DELETE': ({ promptId }, { tell }) => {
      tell({ surface: 'prompts' }, { type: 'PROMPT.DELETE', promptId });
    },
    'codePrompts.CREATE_INLINE': ({ label, templateFn, inputs }, { tell }) => {
      tell({ surface: 'prompts' }, { type: 'PROMPT.CREATE_INLINE', label, templateFn, inputs });
    },
  },
});
