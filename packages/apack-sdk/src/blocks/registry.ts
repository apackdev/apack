// The code that the running packs' message blocks have in the backend, by type
import { _boundBackendHost } from '../runtime/backend-port.ts';
import type { BlockDefinition } from './types.ts';

interface BlockRegistry {
  get(type: string): BlockDefinition | undefined;
  has(type: string): boolean;
  all(): BlockDefinition[];
}

export const blockRegistry: BlockRegistry = {
  get: (type) => _boundBackendHost().packs.block(type),
  has: (type) => blockRegistry.get(type) !== undefined,
  all: () => _boundBackendHost().packs.blocks(),
};
