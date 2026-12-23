import { defineStep } from '@apackdev/sdk/define';
import { compile, decompile, validate, validateTrack } from './build.ts';
import { register } from './runtime.ts';

export const scheduleStep = defineStep({
  node: { label: 'Schedule', defaultLabel: 'On schedule', defaults: { cronExpression: '0 * * * *' } },
  trigger: {
    trackField: 'schedule',
    compile,
    decompile,
    persistent: true,
    queryFields: ['cronExpression'],
    validateTrack,
    validate,
    register,
  },
  fe: {
    nodeConfig: { icon: 'Clock', connectionRules: { inputs: 0, outputs: -1 }, category: 'trigger' },
    colorKey: 'cyan',
    components: { form: './form.vue' },
  },
});
