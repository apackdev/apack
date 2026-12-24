import { defineArtifacts } from '@apackdev/sdk/define';

export const artifacts = defineArtifacts({
  text: { icon: 'FileText', fe: './viewers/text-artifact.vue' },
  markdown: { icon: 'BookText', fe: './viewers/markdown-artifact.vue' },
  diff: { icon: 'GitBranch', fe: './viewers/diff-artifact.vue' },
  plan: { icon: 'ClipboardList', fe: './viewers/plan-artifact.vue' },
  page: { icon: 'NotebookText', fe: './viewers/page-artifact.vue' },
});
