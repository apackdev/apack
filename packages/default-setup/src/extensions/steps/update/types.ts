import type { NodeBase } from '@apackdev/sdk';
import type { DSLNodeBase } from '@apackdev/sdk/build';
import type { FieldMapping, MapEntry } from '@apackdev/sdk/steps';

export type UpdateOnMissing = 'fail' | 'ignore' | 'create';

export interface DSLUpdateNode extends DSLNodeBase {
  type: 'update';
  /** The entity's id: a `$.` path resolved when the step runs (`$.lastStep.result.id`), or a literal id */
  target: string;
  /** Fields to write: `{ field: source }`, resolved as mappings when the step runs */
  map?: Record<string, MapEntry>;
  /** Literal fields to write; mapped fields win */
  params?: Record<string, unknown>;
  /** When no entity has the target id: `fail` (default) errors, `ignore` completes, `create` creates one of `entity` */
  onMissing?: UpdateOnMissing;
  /** The entity type `onMissing: 'create'` creates */
  entity?: string;
}

export interface UpdateNode extends NodeBase {
  nodeType: 'update';
  target: string;
  params?: Record<string, unknown>;
  fieldMappings?: FieldMapping[];
  onMissing?: UpdateOnMissing;
  // Any text, as the create step's
  entityTypeTarget?: string;
}
