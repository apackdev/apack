import { defineStep } from '@apackdev/sdk/define';
import { compile, getLabel, validate } from './build.ts';
import { handler } from './runtime.ts';

export const stampStep = defineStep({
  node: { label: 'Stamp', defaultLabel: 'Stamp a memo', defaults: { note: 'stamped' } },
  build: { compile, validate, getLabel },
  runtime: { handler },
  dsl: { primaryField: 'note' },
  fe: {
    colorKey: 'purple',
    nodeConfig: {
      icon: 'Stamp',
      connectionRules: { inputs: 1, outputs: 1 },
      category: 'action',
      isImplemented: true,
    },
  },
});
