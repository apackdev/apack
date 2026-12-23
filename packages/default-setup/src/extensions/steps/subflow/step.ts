import { defineStep } from '@apackdev/sdk/define';
import { compile, decompile, getLabel, validate } from './build.ts';

export const subflowStep = defineStep({
  node: { label: 'Flow', defaultLabel: 'Handle flow', defaults: { propagateCtx: true } },
  build: { compile, validate, getLabel, decompile },
  runtime: { spawnsSubflow: true },
  dsl: { primaryField: 'flow', references: { flow: 'flows' } },
  fe: {
    colorKey: 'purple',
    nodeConfig: {
      icon: 'Workflow',
      connectionRules: { inputs: 1, outputs: 1 },
      category: 'logic',
      isImplemented: true,
    },
    components: { form: './form.vue' },
  },
});
