import { defineStep } from '@apackdev/sdk/define';
import { compile, decompile, validate } from './trigger.ts';

export const pulseStep = defineStep({
  node: { label: 'Pulse', defaultLabel: 'On pulse', defaults: { interval: '5m' } },
  trigger: { trackField: 'pulse', compile, decompile, persistent: true, queryFields: ['interval'], validate },
  fe: {
    colorKey: 'blue',
    nodeConfig: {
      icon: 'Radio',
      connectionRules: { inputs: 0, outputs: -1 },
      category: 'trigger',
      isImplemented: true,
    },
  },
});
