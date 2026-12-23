import { defineStep } from '@apackdev/sdk/define';
import { compile, decompile, getLabel, validate } from './build.ts';
import { handler } from './runtime.ts';

export const keepAliveStep = defineStep({
  node: { label: 'Keep alive', defaultLabel: 'Keep alive' },
  build: { compile, validate, getLabel, decompile },
  runtime: { handler, waits: true },
  dsl: {},
  fe: {
    colorKey: 'emerald',
    nodeConfig: {
      icon: 'Activity',
      connectionRules: { inputs: 1, outputs: 0 },
      category: 'logic',
      isImplemented: true,
    },
  },
});
