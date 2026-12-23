import { defineStep } from '@apackdev/sdk/define';
import { branches, compile, decompile, getLabel, validate } from './build.ts';
import { handler } from './runtime.ts';

export const switchStep = defineStep({
  node: { label: 'Switch', defaultLabel: 'Choose path', defaults: { conditions: [{ label: 'Else' }] } },
  build: { compile, validate, getLabel, decompile, branches },
  runtime: { handler },
  dsl: {},
  fe: {
    colorKey: 'yellow',
    nodeConfig: {
      icon: 'Split',
      connectionRules: { inputs: 1, outputs: -1 },
      category: 'logic',
      isImplemented: true,
    },
    handlePrefix: 'branch',
    components: { node: './node.vue', form: './form.vue' },
    layout: './layout.ts',
  },
});
