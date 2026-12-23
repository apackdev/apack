import { defineStep } from '@apackdev/sdk/define';
import { compile, decompile, getLabel, validate } from './build.ts';
import { handler } from './runtime.ts';

export const killStep = defineStep({
  node: { label: 'Kill', defaultLabel: 'Kill flow' },
  build: { compile, validate, getLabel, decompile },
  runtime: { handler },
  dsl: { defaultLabel: 'Kill Flow' },
  fe: {
    colorKey: 'red',
    nodeConfig: {
      icon: 'Plug',
      connectionRules: { inputs: 1, outputs: 0 },
      category: 'logic',
      isImplemented: true,
    },
  },
});
