import { definePack } from '@apackdev/sdk/define';
import { noteWriter } from './src/content/writers/notes.ts';
import { actions } from './src/features/actions/feature.ts';
import { agents } from './src/features/agents/feature.ts';
import { brain } from './src/features/brain/feature.ts';
import { browser } from './src/features/browser/feature.ts';
import { code } from './src/features/code/feature.ts';
import { database } from './src/features/database/feature.ts';
import { flows } from './src/features/flows/feature.ts';
import { onInit, onShutdown } from './src/features/hooks.ts';
import { library } from './src/features/library/feature.ts';
import { logs } from './src/features/logs/feature.ts';
import { notes } from './src/features/notes/feature.ts';
import { prompts } from './src/features/prompts/feature.ts';
import { sourceControl } from './src/features/sourceControl/feature.ts';
import { terminal } from './src/features/terminal/feature.ts';
import { threads } from './src/features/threads/feature.ts';
import { assistant } from './src/settings.ts';

export default definePack({
  id: 'default-setup',
  name: 'Default Setup',
  description:
    'The official apack starter pack. Provides core entity types, backend systems, services, frontend surfaces, artifacts, content data, message blocks, and default settings.',
  hostVersion: '>=0.3.0',
  features: {
    threads,
    agents,
    code,
    sourceControl,
    terminal,
    notes,
    browser,
    library,
    flows,
    actions,
    prompts,
    brain,
    database,
    logs,
  },
  settings: {
    assistant: { title: 'Assistant', fields: assistant, form: './src/extensions/settings/assistant.vue' },
  },
  content: {
    actions: { path: './src/content/actions', onUserEdit: 'offer' },
    prompts: { path: './src/content/prompts', onUserEdit: 'offer' },
    flows: { path: './src/content/flows', onUserEdit: 'offer' },
    notes: {
      path: './src/content/notes',
      format: {
        format: 'markdown-tree',
        entity: 'Note',
        identity: ['title', 'parent'],
        tree: { branch: 'index.md', relKind: 'contains' },
        fields: {
          title: { from: 'frontmatter.title', default: 'filename', type: 'string' },
          noteType: { from: 'frontmatter.type' },
          icon: { from: 'frontmatter.icon', default: null, type: 'string' },
          favorite: { from: 'frontmatter.favorite' },
          hideCompletedChildren: { from: 'frontmatter.hideCompletedChildren' },
          completed: { from: 'frontmatter.completed' },
          content: { from: 'body' },
        },
      },
    },
    commands: { path: './src/content/commands', onUserEdit: 'offer' },
  },
  contentWriters: { Note: noteWriter },
  help: './src/extensions/help',
  dsl: {
    action: {
      entry: './src/defs/action.ts',
      targets: ['monaco'],
      prefix: 'action:',
      inline: ['ai', '@ai-sdk/provider', '@ai-sdk/provider-utils', '@ai-sdk/gateway', '@standard-schema/spec', 'json-schema', 'zod'],
      globals: { services: 'typeof _dsl.services', z: 'typeof _dsl.z', flowId: 'string' },
    },
    prompt: {
      entry: './src/defs/prompt.ts',
      targets: ['monaco'],
      prefix: 'prompt:',
      globals: { usePrompt: 'typeof _dsl.usePrompt' },
    },
    database: {
      entry: './src/defs/database.ts',
      targets: ['monaco'],
      prefix: 'database:',
      globals: {
        EARS: 'typeof _dsl.EARS',
        catalog: 'typeof _dsl.catalog',
        query: 'typeof _dsl.query',
        getRow: 'typeof _dsl.getRow',
        getAttr: 'typeof _dsl.getAttr',
        getRoles: 'typeof _dsl.getRoles',
        getRelation: 'typeof _dsl.getRelation',
        findRelations: 'typeof _dsl.findRelations',
        getSchemaStats: 'typeof _dsl.getSchemaStats',
        engineCalls: 'typeof _dsl.engineCalls',
        create: 'typeof _dsl.create',
        upsert: 'typeof _dsl.upsert',
        write: 'typeof _dsl.write',
        removeRelation: 'typeof _dsl.removeRelation',
      },
    },
  },
  textEditor: {
    suggestions: {
      extensions: {
        referenceSuggestion: './src/extensions/tiptap/reference-suggestion.ts',
        commandViewerDecoration: './src/extensions/tiptap/command-viewer-decoration.ts',
      },
      popups: { references: './src/extensions/tiptap/ReferenceSuggestionPopup.vue' },
      isSuggestionActive: './src/extensions/tiptap/active-suggestions.ts',
    },
  },
  appExtensions: { welcome: './src/extensions/app/Welcome.vue' },
  build: { opaqueDeps: ['elkjs'] },
  onInit,
  onShutdown,
});
