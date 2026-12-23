import { defineStep } from '@apackdev/sdk/define';
import { compile, decompile, getLabel, validate } from './build.ts';
import { handler } from './runtime.ts';

export const actionStep = defineStep({
  node: { label: 'Action', defaultLabel: 'Do action' },
  build: {
    compile,
    validate,
    getLabel,
    decompile,
    relation: { field: 'actionId', targetEntity: 'Action' },
  },
  runtime: { handler, isAsync: true },
  dsl: { references: { action: 'actions' } },
  fe: {
    colorKey: 'neutral',
    nodeConfig: {
      icon: 'Play',
      connectionRules: { inputs: -1, outputs: -1 },
      category: 'action',
      isImplemented: true,
    },
    components: { form: './form.vue' },
  },
});
