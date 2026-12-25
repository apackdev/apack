// Pages as a pack declares them, for what is tried on rows of a pack's own type
import type { TestRuntimeStartOptions } from '@apackdev/sdk/testing';
import { HOST_ENTITY_TYPES } from '../../../src/app-state/index.ts';

export const PAGES = {
  entityTypes: [...HOST_ENTITY_TYPES, 'Document'],
  relationKinds: ['has_page'],
  rowRules: { Document: { required: ['title', 'content'] } },
  rowDefaults: { Document: { content: '' } },
  relationRules: { has_page: { acyclic: true, weighted: true } },
} satisfies TestRuntimeStartOptions;
