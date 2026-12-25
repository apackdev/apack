import { defineFlow } from '@apackdev/sdk/define';

export const __CAMEL__ = defineFlow({
  id: '__NAME__',
  label: '__LABEL__',
  triggers: [
    {
      id: 'start',
      // Every weekday at nine. A flow also starts on something that happens: `{ event: 'thread.created' }`
      on: { schedule: '0 9 * * 1-5' },
      // A step reads what came before it: `$.event.title`, `$.steps.write.text`
      steps: [{ id: 'write', type: 'model', text: 'Write one sentence to start the day with.' }],
    },
  ],
});
