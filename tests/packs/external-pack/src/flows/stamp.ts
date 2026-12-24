import { defineFlow } from '@apackdev/sdk/define';

/** Of nothing but what this pack declares: what it starts on, its step and its action */
export const stampFlow = defineFlow({
  id: 'stamp',
  label: 'Stamp each memo',
  triggers: [
    {
      id: 'added',
      on: { event: 'memo.added' },
      steps: [
        { id: 'stamp', type: 'e2e-fixture/stamp', params: { note: 'stamped by the shipped flow' } },
        { id: 'add', type: 'action', action: 'e2e-fixture/add-memo', params: { text: '$.event.text' } },
      ],
    },
  ],
});
