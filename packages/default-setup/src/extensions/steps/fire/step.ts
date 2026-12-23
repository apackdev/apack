import { defineStep } from '@apackdev/sdk/define';
import { compile, decompile, getLabel, validate } from './build.ts';
import { handler } from './runtime.ts';

export const fireStep = defineStep({
  node: { label: 'Fire', defaultLabel: 'Fire event', defaults: { scope: 'local' } },
  build: { compile, validate, getLabel, decompile },
  runtime: { handler },
  dsl: { primaryField: 'event' },
  fe: {
    colorKey: 'amber',
    nodeConfig: {
      icon: 'Zap',
      connectionRules: { inputs: 1, outputs: 0 },
      category: 'action',
      isImplemented: true,
    },
    components: { form: './form.vue' },
    layout: './layout.ts',
  },
});
