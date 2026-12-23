import { defineFeature } from '@apackdev/sdk/define';
import { attentionOf } from './be/attention.ts';
import { terminalSystem } from './be/system.ts';
import { Terminal } from './entities.ts';

export const terminal = defineFeature({
  description: 'The terminals of the Code surface: their shells, what they say and what is kept of them.',
  entities: { Terminal },
  system: terminalSystem,
  attention: ({ data }) => attentionOf(data.terminals),
});
