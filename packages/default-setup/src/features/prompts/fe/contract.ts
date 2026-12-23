// The prompts surface's contract: the state it publishes and what other surfaces may send it.
//
// A leaf: it imports no machine and no other feature. `#generated/state` takes it from here, and the type of every machine
// is worked out from that.
//
// What the surface publishes is what the user is doing: which prompt is open, how far down the list they've read, the
// form they're filling. The machine follows the feature's views (`be/views.ts`) directly via `follows`, keeping the
// fetched rows in internal machine data rather than exposing copies on the public contract.
import type { SurfaceInbox } from '@apackdev/sdk/fe';
import type { TemplateInput } from '@apackdev/sdk';
import type { IdOf } from '@apackdev/sdk/define';

export interface PromptsContext {
  /** The prompt open in the detail view */
  selectedPromptId?: IdOf;
  /** The open prompt's label, for the breadcrumb, as its view last read it */
  selectedLabel?: string;
  /** The prompt the form was filled from, so its view changing doesn't overwrite what the user has typed */
  formFor?: IdOf;
  /** How many prompts the list shows: a page more each time the user scrolls to its end */
  listLimit: number;
  selectedCategories: string[]; // Filter state
  /** Why the last of this window's writes was refused, until the user dismisses it */
  writeError: string | null;

  // Form data for create/edit
  formData: {
    label: string;
    description?: string;
    category?: string;
    inputs: Record<string, TemplateInput>;
    templateFn: string;
    outputSchema?: unknown;
    inputsExpanded?: boolean;
    outputExpanded?: boolean;
    metadataExpanded?: boolean;
  };
}

/** Editing, which the code surface's prompts panel asks of it */
export type PromptsInboxEvent =
  | { type: 'PROMPT.UPDATE_INPUTS'; promptId: string; inputs: Record<string, TemplateInput> }
  | { type: 'PROMPT.UPDATE_LABEL'; promptId: string; label: string }
  | { type: 'PROMPT.DELETE'; promptId: IdOf }
  | { type: 'PROMPT.CREATE_INLINE'; label: string; templateFn: string; inputs: Record<string, TemplateInput> }
  | { type: 'PROMPT.SELECT'; promptId: IdOf };

export type Contract = {
  state: PromptsContext;
  inbox: SurfaceInbox<{ pack: PromptsInboxEvent }>;
};
