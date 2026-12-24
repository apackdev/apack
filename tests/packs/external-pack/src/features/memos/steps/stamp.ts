// A kind of step for flows: it writes a memo with the pack's own code, which an action, being text, couldn't import.
import { defineStep, text } from '@apackdev/sdk/define';
import { memoStamp } from '../be/stamp-service.ts';

export const stamp = defineStep({
  label: 'Stamp a memo',
  icon: 'Stamp',
  params: { note: text({ default: 'stamped', label: 'Note' }) },
  output: { id: text() },
  run: ({ params }) => ({ id: memoStamp.write(params.note).id }),
});
