import type { ActionParameter } from '@apackdev/sdk';
import type { IdOf } from '@apackdev/sdk/define';
import { state } from '#generated/state.ts';

export type CodeActionsEvent =
  /** The panel's edits, which the actions surface has its system make */
  | { type: 'codeActions.UPDATE_INPUT'; actionId: string; input: Record<string, ActionParameter> }
  | { type: 'codeActions.UPDATE_LABEL'; actionId: string; label: string }
  | { type: 'codeActions.DELETE'; actionId: IdOf }
  | { type: 'codeActions.CREATE_INLINE'; label: string; actionFn: string; input: Record<string, ActionParameter> };

export const actionsState = state<{}, CodeActionsEvent>()({
  on: {
    'codeActions.UPDATE_INPUT': ({ actionId, input }, { tell }) => {
      tell({ surface: 'actions' }, { type: 'ACTION.UPDATE_INPUT', actionId, input });
    },
    'codeActions.UPDATE_LABEL': ({ actionId, label }, { tell }) => {
      tell({ surface: 'actions' }, { type: 'ACTION.UPDATE_LABEL', actionId, label });
    },
    'codeActions.DELETE': ({ actionId }, { tell }) => {
      tell({ surface: 'actions' }, { type: 'ACTION.DELETE', actionId });
    },
    'codeActions.CREATE_INLINE': ({ label, actionFn, input }, { tell }) => {
      tell({ surface: 'actions' }, { type: 'ACTION.CREATE_INLINE', label, actionFn, input });
    },
  },
});
