import { defineStep } from '@apackdev/sdk/define';
import { compile, decompile, getLabel, validate } from './build.ts';
import { handler } from './runtime.ts';

export const llmStep = defineStep({
  node: {
    label: 'LLM',
    defaultLabel: 'Generate text',
    defaults: { model: 'anthropic:claude-opus-5', maxTokens: 1000 },
  },
  build: {
    compile,
    validate,
    getLabel,
    decompile,
    relation: { field: 'promptTemplateId', targetEntity: 'Prompt' },
  },
  runtime: { handler, isAsync: true },
  dsl: { primaryField: 'prompt', references: { prompt: 'prompts' } },
  fe: {
    colorKey: 'indigo',
    nodeConfig: {
      icon: 'Sparkle',
      connectionRules: { inputs: 1, outputs: 1 },
      category: 'ai',
      isImplemented: true,
      isDisabled: true,
    },
    components: { form: './form.vue' },
  },
});
