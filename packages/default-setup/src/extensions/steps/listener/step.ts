import { defineStep } from '@apackdev/sdk/define';
import { compile, decompile } from './build.ts';

export const listenerStep = defineStep({
  node: { label: 'Listener', defaultLabel: 'On event', defaults: { scope: 'global', eventType: '' } },
  trigger: {
    trackField: 'event',
    compile,
    decompile,
    persistent: false,
    queryFields: ['eventType', 'scope'],
  },
  fe: {
    nodeConfig: {
      icon: 'Radio',
      connectionRules: { inputs: 0, outputs: -1 },
      category: 'trigger',
      isImplemented: true,
    },
    colorKey: 'blue',
    components: { form: './form.vue' },
  },
});
