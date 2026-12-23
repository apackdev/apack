import { defineStep } from '@apackdev/sdk/define';

export const __CAMEL__Step = defineStep({
  node: { label: '__LABEL__' },
  // From a flow's source to its nodes
  build: {
    compile: (step, id, createdAt) => ({
      entity: { id, entityType: 'Node', createdAt, nodeType: '__TYPE__', label: step.label ?? '__LABEL__' },
      relations: [],
    }),
    validate: () => [],
    getLabel: (step, index) => (typeof step.label === 'string' ? step.label : `__LABEL__ ${index}`),
  },
  fe: {
    colorKey: 'indigo',
    nodeConfig: { icon: 'Box', connectionRules: { inputs: -1, outputs: -1 }, category: 'logic', isImplemented: true },
    components: { form: './form.vue' },
  },
});
