import { defineFlow } from '@apackdev/sdk/define';

export const noteTheDay = defineFlow({
  id: 'note-the-day',
  label: 'Note the day',
  triggers: [
    {
      id: 'weekdays-at-eight',
      on: { schedule: '0 8 * * 1-5' },
      steps: [{ id: 'write', type: 'action', action: 'bundled-ui-fixture/write-scribble', params: { title: 'Today' } }],
    },
  ],
});
