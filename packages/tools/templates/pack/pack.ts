// What this pack is made of. `apack pack add` writes in here as well.
import { definePack } from '@apackdev/sdk/define';

export default definePack({
  id: '__NAME__',
  name: '__LABEL__',
  hostVersion: '>=0.3.0',
  features: {},
  content: {
    // Each Markdown file in this folder is an item the app adds when the pack is installed
    examples: {
      path: './src/content/examples',
      format: {
        format: 'markdown-tree',
        entity: '__ENTITY__',
        identity: ['title'],
        fields: {
          title: { from: 'frontmatter.title', default: 'filename', type: 'string' },
          body: { from: 'body' },
        },
      },
    },
  },
});
