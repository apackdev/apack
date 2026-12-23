import { defineStep } from '@apackdev/sdk/define';

export const __CAMEL__Step = defineStep({
  node: { label: '__LABEL__', defaultLabel: 'On __TYPE__', defaults: { source: 'change me' } },
  trigger: {
    // A flow's source starts on it with this field: `{ __CAMEL__: 'change me', exits: [ … ] }`
    trackField: '__CAMEL__',
    compile: (track, id, createdAt, trackKey) => ({
      id,
      entityType: 'Node',
      createdAt,
      nodeType: '__TYPE__',
      label: track.label ?? '__LABEL__',
      trackKey,
      source: track.__CAMEL__,
    }),
    decompile: (node) => ({ __CAMEL__: node.source }),
    validate: ({ source }) =>
      typeof source === 'string' && source.trim() ? { valid: true, errors: [] } : { valid: false, errors: ['Missing required field: source'] },
  },
  fe: {
    colorKey: 'blue',
    nodeConfig: { icon: 'Radio', connectionRules: { inputs: 0, outputs: -1 }, category: 'trigger', isImplemented: true },
    components: { form: './form.vue' },
  },
});
