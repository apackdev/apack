import { defineStep } from '@apackdev/sdk/define';
import { compile, decompile, getLabel, validate } from './build.ts';
import { handler } from './runtime.ts';

export const transformStep = defineStep({
  node: { label: 'Transform', defaultLabel: 'Transform output', defaults: { outputType: 'json' } },
  build: { compile, validate, getLabel, decompile },
  runtime: { handler, isAsync: true },
  dsl: { primaryField: 'script' },
  fe: {
    colorKey: 'emerald',
    nodeConfig: {
      icon: 'Shuffle',
      connectionRules: { inputs: 1, outputs: 1 },
      category: 'data',
      isImplemented: true,
    },
    components: { form: './form.vue' },
  },
});
