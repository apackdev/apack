// How a condition compares two values, in the words a person picks from. `run/conditions.ts` does it.
import type { FlowComparison } from '@apackdev/sdk/define';

export type Comparison = FlowComparison['op'];

/** What each comparison is called between the two values, and whether there is a second one */
export const COMPARISON_WORDS: Readonly<Record<Comparison, { label: string; alone?: true }>> = {
  'equals': { label: 'is' },
  'not-equals': { label: 'is not' },
  'greater': { label: 'is more than' },
  'less': { label: 'is less than' },
  'at-least': { label: 'is at least' },
  'at-most': { label: 'is at most' },
  'contains': { label: 'contains' },
  'not-contains': { label: 'does not contain' },
  'starts-with': { label: 'starts with' },
  'ends-with': { label: 'ends with' },
  'matches': { label: 'matches the pattern' },
  'empty': { label: 'is empty', alone: true },
  'not-empty': { label: 'is not empty', alone: true },
  'missing': { label: 'is missing', alone: true },
};
