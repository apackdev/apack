import type { ActionParameter } from '@apackdev/sdk';
import type { Held } from '@apackdev/sdk/define';
import type { settings } from '../settings.ts';

// ── This feature's settings ───────────────────────────────────────────────
// Its own shape, which the app stores without knowing: the app owns the document, each feature its slice.
export interface Category {
  name: string;
  color: string; // Hex color value
}

export type ActionsSettings = Held<typeof settings>;

/**
 * A window's writes to its actions, each answered once: that it landed, or why it was refused. What a write changed
 * reaches every window through the views.
 */
export type ActionAsks = {
  CREATE_ACTION: {
    args: {
      label: string;
      input: Record<string, ActionParameter>;
      actionFn: string;
      output?: unknown;
      description?: string;
      category?: string;
    };
  };
  UPDATE_ACTION: {
    args: {
      actionId: string;
      label?: string;
      input?: Record<string, ActionParameter>;
      actionFn?: string;
      /** `null` takes the action's output schema away */
      output?: unknown;
      description?: string;
      category?: string;
    };
  };
  DELETE_ACTION: { args: { actionId: string } };
  /** Imported with what could not be, unless nothing could, which fails */
  IMPORT_ACTIONS: { args: { actions: unknown }; answer: { count: number; errors?: string[] }; refuses: { invalid: {} } };
  EXPORT_ACTIONS: { args: { directory: string }; answer: { filePath: string; actionCount: number } };
};

/** The actions system sends no window anything of its own: the actions are its views, and each ask is answered */
export type OutgoingActionEvents = never;
