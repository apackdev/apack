import { definePack } from '@apackdev/sdk/define';
import { agents } from './src/features/agents/feature.ts';
import { browser } from './src/features/browser/feature.ts';
import { code } from './src/features/code/feature.ts';
import { flows } from './src/features/flows/feature.ts';
import { onInit, onShutdown } from './src/features/hooks.ts';
import { pages } from './src/features/pages/feature.ts';
import { pullRequests } from './src/features/pullRequests/feature.ts';
import { scripts } from './src/features/scripts/feature.ts';
import { sourceControl } from './src/features/sourceControl/feature.ts';
import { terminal } from './src/features/terminal/feature.ts';
import { threads } from './src/features/threads/feature.ts';
import { flows as shippedFlows } from './src/flows/index.ts';
import { scripts as shippedScripts } from './src/scripts/index.ts';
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
    pullRequests,
    terminal,
    pages,
    browser,
    flows,
    scripts,
  },
  settings: { assistant: { title: 'Assistant', fields: assistant } },
  scripts: shippedScripts,
  flows: shippedFlows,
  documents: './src/content/pages',
  help: './src/extensions/help',
  dsl: {
    script: {
      entry: './src/defs/script.ts',
      inline: ['ai', '@ai-sdk/provider', '@ai-sdk/provider-utils', '@ai-sdk/gateway', '@standard-schema/spec', 'json-schema', 'zod'],
      globals: {
        services: 'typeof _dsl.services',
        signal: 'typeof _dsl.signal',
        progress: 'typeof _dsl.progress',
        log: 'typeof _dsl.log',
      },
    },
    database: {
      entry: './src/defs/database.ts',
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
  onInit,
  onShutdown,
});
