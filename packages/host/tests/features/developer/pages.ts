// Pages as a pack declares them, for what is tried on rows of a pack's own type
import type { TestRuntimeStartOptions } from '@apackdev/sdk/testing';
import { HOST_ENTITIES } from '../../../src/app-state/index.ts';

export const PAGES = {
  relationKinds: ['has_page'],
  rowRules: {
    ...HOST_ENTITIES,
    Document: {
      fields: {
        title: { type: 'string' },
        content: { type: 'string' },
        icon: { type: 'string', optional: true, nullable: true },
      },
    },
  },
  rowDefaults: { Document: { content: '' } },
  relationRules: { has_page: { acyclic: true, weighted: true } },
} satisfies TestRuntimeStartOptions;
