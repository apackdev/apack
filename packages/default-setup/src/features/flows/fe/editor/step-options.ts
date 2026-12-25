import type { SelectItems, SelectOption } from '@apackdev/ui/design/Picker';
import type { FlowCatalog } from '../../model/catalog.ts';
import type { NewStep } from '../../model/edits.ts';
import { iconOfStep } from '../icons.ts';

/** A step to add, and what its id is made of, which later steps read its result by */
export interface AddedStep {
  step: NewStep;
  name: string;
}

/** What a comparison is before anything is said of it */
export const NEW_COMPARISON = { path: '', op: 'equals' } as const;

/** Every step there is to add: the kinds of step first, then the actions by category */
export function stepOptions({ actions, steps }: FlowCatalog): SelectItems<AddedStep> {
  const option = (step: NewStep, name: string, label: string, description?: string): SelectOption<AddedStep> => ({
    value: { step, name },
    label,
    icon: iconOfStep(step),
    ...(description && { description }),
  });
  return [
    { heading: 'Steps' },
    option({ type: 'model', text: '' }, 'answer', 'Ask a model', 'Have it write, summarize or decide something'),
    option(
      { type: 'branch', branches: [{ when: { all: [NEW_COMPARISON] }, steps: [] }], else: [] },
      'choice',
      'Choose a branch',
      'Take one path or another, depending on conditions',
    ),
    option({ type: 'run-flow' }, 'flow', 'Run a flow', 'Run the steps of another flow, and wait for them'),
    option({ type: 'action', code: '' }, 'code', 'Run code', 'A few lines of JavaScript, for this flow only'),
    ...steps.map(({ type, label, description }) => option({ type }, label, label, description)),
    ...[...Map.groupBy(actions, ({ category }) => category)]
      .toSorted(([a], [b]) => a.localeCompare(b))
      .flatMap(([category, scripts]) => [
        { heading: category },
        ...scripts.map(({ id, label, description }) => option({ type: 'action', action: id }, label, label, description)),
      ]),
  ];
}
