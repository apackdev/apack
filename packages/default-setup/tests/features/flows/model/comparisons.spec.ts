import type { FlowCondition } from '@apackdev/sdk/define';
import { expect, it } from 'vitest';
import { conditionInWords } from '#features/flows/model/comparisons.ts';

it.each<[string, FlowCondition]>([
  [
    '{status} is failed and {count} is more than 5',
    {
      all: [
        { path: '$.event.status', op: 'equals', value: 'failed' },
        { path: '$.event.count', op: 'greater', value: 5 },
      ],
    },
  ],
  [
    '{title} is empty or {title} is {before}',
    {
      any: [
        { path: '$.event.title', op: 'empty', value: 'left over' },
        { path: '$.event.title', op: 'equals', value: '$.event.before' },
      ],
    },
  ],
  ['event.tags.length > 2 && last', { code: 'event.tags.length > 2\n  && last' }],
  ['… is …', { all: [{ path: '', op: 'equals' }] }],
  ['…', { all: [] }],
  ['…', { code: '' }],
])('a condition is said as %s', (words, when) => expect(conditionInWords(when)).toBe(words));
