import { defineStep } from '@apackdev/sdk/define';
import { compile, decompile, getLabel, validate } from './build.ts';
import { handler } from './runtime.ts';

export const createStep = defineStep({
  node: { label: 'Create', defaultLabel: 'Create entity', defaults: { inferLabel: true } },
  build: { compile, validate, getLabel, decompile },
  runtime: { handler, isAsync: true },
  dsl: { primaryField: 'entity' },
  fe: {
    colorKey: 'purple',
    nodeConfig: {
      icon: 'Plus',
      connectionRules: { inputs: 1, outputs: 1 },
      category: 'data',
      isImplemented: true,
    },
    components: { form: './form.vue' },
  },
});
