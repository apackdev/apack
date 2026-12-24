import { defineFeature } from '@apackdev/sdk/define';
import { attentionOf } from './be/attention.ts';
import { terminalSystem } from './be/system.ts';
import { Terminal } from './entities.ts';
import { flowEvents } from './flow-events.ts';

export const terminal = defineFeature({
  description: 'The terminals of the Code surface: their shells, what they say and what is kept of them.',
  entities: { Terminal },
  system: terminalSystem,
  flowEvents,
  // Only once all of them are back: a program that waited before the backend started again waits still
  attention: ({ at, data }) => (at === 'idle' ? attentionOf(data.terminals) : undefined),
});
