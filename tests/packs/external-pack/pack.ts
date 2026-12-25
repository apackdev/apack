import { definePack } from '@apackdev/sdk/define';
import { compileQuickMemos } from './src/content/compilers/quick-memos.ts';
import { faults } from './src/features/faults/feature.ts';
import { onInit, onShutdown } from './src/features/hooks.ts';
import { memos } from './src/features/memos/feature.ts';
import { pages } from './src/features/pages/feature.ts';
import { stampFlow } from './src/flows/stamp.ts';
import { addMemo } from './src/scripts/add-memo.ts';
import { assistant } from './src/settings.ts';

export default definePack({
  id: 'e2e-fixture',
  name: 'E2E Fixture',
  description: 'Something of nearly everything a pack can have.',
  hostVersion: '>=0.3.0',
  features: { memos, pages, faults },
  settings: {
    assistant: {
      title: 'Fixture Assistant',
      fields: assistant,
      form: './src/extensions/settings/assistant.vue',
    },
  },
  scripts: [addMemo],
  flows: [stampFlow],
  content: {
    memos: {
      path: './src/content/memos',
      format: {
        format: 'markdown-tree',
        entity: 'Memo',
        identity: ['title'],
        fields: {
          title: { from: 'frontmatter.title', default: 'filename', type: 'string' },
          text: { from: 'body' },
        },
      },
    },
    'quick-memos': {
      path: './src/content/quick-memos.txt',
      format: { entity: 'Memo', identity: ['title'], compile: compileQuickMemos },
    },
  },
  documents: './src/content/pages',
  help: './src/extensions/help',
  build: { workers: { wordCount: './src/features/memos/be/word-count.worker.ts' } },
  onInit,
  onShutdown,
});
