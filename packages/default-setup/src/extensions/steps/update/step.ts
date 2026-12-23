import { defineStep } from '@apackdev/sdk/define';
import { compile, decompile, getLabel, validate } from './build.ts';
import { handler } from './runtime.ts';

export const updateStep = defineStep({
  node: { label: 'Update', defaultLabel: 'Update entity', defaults: { onMissing: 'fail' } },
  build: { compile, validate, getLabel, decompile },
  runtime: { handler, isAsync: true },
  dsl: { primaryField: 'target' },
  fe: {
    colorKey: 'purple',
    nodeConfig: {
      icon: 'RefreshCw',
      connectionRules: { inputs: 1, outputs: 1 },
      category: 'data',
      isImplemented: true,
    },
    components: { form: './form.vue' },
  },
});
