import type { FlowDefinition, FlowStep } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import { flowFile, flowsIn } from '#features/flows/model/transfer.ts';

const says = (id: string): FlowStep => ({ id, type: 'action', action: 'my-pack/say', params: { text: '$.last' } });

/** One of everything a flow can hold */
const flow: FlowDefinition = {
  id: 'my-pack/everything',
  label: 'Everything',
  description: 'All there is',
  triggers: [
    {
      id: 'opened',
      on: { event: 'page.created' },
      overlap: 'skip',
      steps: [
        {
          id: 'choose',
          type: 'branch',
          branches: [
            { label: 'Long', when: { all: [{ path: '$.event.size', op: 'greater', value: 10 }] }, steps: [says('a1'), says('a2')] },
            { when: { any: [{ path: '$.event.title', op: 'empty' }] }, steps: [says('b1'), says('b2')] },
            { when: { code: 'event.tags.length > 2' }, steps: [] },
          ],
          else: [says('e1'), { id: 'inner', type: 'branch', branches: [{ when: { code: 'true' }, steps: [says('deep')] }] }],
          elseLabel: 'Short',
        },
        {
          id: 'after',
          label: 'After it all',
          type: 'model',
          prompt: 'my-pack/ask',
          params: { n: 1 },
          fallbacks: { n: 2 },
          onError: 'continue',
        },
        { id: 'typed', type: 'model', model: 'anthropic:x', text: 'Hi', system: 'Be brief', temperature: 0, maxTokens: 10 },
        { id: 'code', type: 'action', code: 'return 1;' },
        { id: 'other', type: 'run-flow', flow: 'Flow-2', trigger: 'start', event: { size: '$.event.size' } },
        { id: 'waits', type: 'my-pack/wait', params: { seconds: 5 } },
      ],
    },
    { id: 'morning', on: { schedule: '0 9 * * 1-5' }, steps: [] },
  ],
};

describe('a flow as a file', () => {
  it('comes back as it went, each step in the branch it was in', () => {
    expect(flowsIn(flowFile(flow))).toEqual([flow]);
  });

  it('holds nothing of what the app knows of it beside', () => {
    const item = { ...flow, enabled: true, revision: 3, rowId: 'Flow-1', origin: 'edited' };
    expect(flowsIn(flowFile(item))).toEqual([flow]);
    expect(flowsIn(JSON.stringify([item, { ...item, id: 'Flow-9' }]))).toEqual([flow, { ...flow, id: 'Flow-9' }]);
  });

  const broken = (change: (file: Record<string, any>) => void): string => {
    const file = JSON.parse(flowFile(flow)) as Record<string, any>;
    change(file);
    return JSON.stringify(file);
  };

  it.each<[string, string, string]>([
    ['no JSON', 'label: Everything', 'Not valid JSON'],
    ['an empty file', '', 'Not valid JSON'],
    ['an empty list', '[]', 'The list is empty'],
    ['a text', '"flow"', 'The file should be an object'],
    ['a list with something else in it', `[${flowFile(flow)}, 5]`, 'Item 2 should be an object'],
    ['a script', broken((file) => (file.code = 'return 1;')), 'This is a script. Import it in Scripts'],
    ['nothing to know it by', broken((file) => delete file.id), 'id is missing'],
    ['the id of something else', broken((file) => (file.id = 'Script-1')), 'id should be "Flow-…"'],
    ['no name', broken((file) => (file.label = ' ')), 'label is empty'],
    ['no triggers', broken((file) => delete file.triggers), 'triggers is missing'],
    ['a trigger that nothing starts', broken((file) => (file.triggers[1].on = {})), 'triggers[1].on.event is missing'],
    ['a step without a type', broken((file) => delete file.triggers[0].steps[1].type), 'triggers[0].steps[1].type is missing'],
    [
      'a step there is none of',
      broken((file) => (file.triggers[0].steps[0].branches[0].steps[1].type = 'query')),
      `triggers[0].steps[0].branches[0].steps[1].type is "query", which isn't a kind of step`,
    ],
    [
      'an unknown comparison',
      broken((file) => (file.triggers[0].steps[0].branches[0].when.all[0].op = '>')),
      'triggers[0].steps[0].branches[0].when.all[0].op should be one of equals, not-equals,',
    ],
    [
      'a wrong value',
      broken((file) => (file.triggers[0].steps[2].maxTokens = 'many')),
      'triggers[0].steps[2].maxTokens should be a number',
    ],
    ['two steps of one id', broken((file) => (file.triggers[0].steps[3].id = 'deep')), 'Two of its triggers or steps have the ID "deep"'],
  ])('is refused with %s, saying where', (_what, text, problem) => {
    expect(() => flowsIn(text)).toThrow(problem);
  });
});
