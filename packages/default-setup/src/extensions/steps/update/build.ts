import type {
  StepCompileResult,
  StepValidationError,
  StepValidationContext,
  StepCompileContext,
  StepDecompileContext,
} from '@apackdev/sdk/steps';
import { EARS } from '@apackdev/sdk';
import { expandRecord, collapseRecord } from '@apackdev/sdk/steps';
import type { FieldMapping, MapEntry } from '@apackdev/sdk/steps';
import { validateFields } from '../create/build.ts';

export function compile(node: Record<string, unknown>, nodeId: string, ts: number, _ctx: StepCompileContext): StepCompileResult {
  return {
    entity: {
      id: nodeId,
      entityType: EARS.Entity.Node,
      createdAt: ts,
      nodeType: 'update',
      label: (node.label as string) || 'Update',
      description: node.description,
      target: node.target,
      params: node.params,
      fieldMappings: expandRecord(node.map as Record<string, MapEntry> | undefined),
      onMissing: node.onMissing,
      entityTypeTarget: node.entity,
      final: node.final,
    },
    relations: [],
  };
}

export function validate(s: Record<string, unknown>, path: string, _ctx: StepValidationContext): StepValidationError[] {
  const errors: StepValidationError[] = [];
  if (!s.target || typeof s.target !== 'string') {
    errors.push({ path, message: 'Update step must have a "target" string (an entity id, or a $. path to one)' });
  }
  if (s.onMissing !== undefined && !['fail', 'ignore', 'create'].includes(s.onMissing as string)) {
    errors.push({ path: `${path}.onMissing`, message: '"onMissing" must be "fail", "ignore", or "create"' });
  }
  if (s.entity !== undefined && (typeof s.entity !== 'string' || !s.entity)) {
    errors.push({ path: `${path}.entity`, message: '"entity" must be an entity type string' });
  } else if (s.onMissing === 'create' && !s.entity) {
    errors.push({ path: `${path}.entity`, message: '"onMissing: \'create\'" needs "entity", the entity type to create' });
  }
  return [...errors, ...validateFields(s, path)];
}

export function getLabel(step: Record<string, unknown>, index: number): string {
  if (typeof step.label === 'string') return step.label;
  return `Update ${index}`;
}

export function decompile(node: Record<string, unknown>, _ctx: StepDecompileContext): Record<string, unknown> {
  const dsl: Record<string, unknown> = { type: 'update', target: node.target };
  if (node.label) dsl.label = node.label;
  if (node.description) dsl.description = node.description;
  if (node.final) dsl.final = true;
  const map = collapseRecord(node.fieldMappings as FieldMapping[] | undefined);
  if (map) dsl.map = map;
  if (node.params && Object.keys(node.params as object).length > 0) dsl.params = node.params;
  if (node.onMissing) dsl.onMissing = node.onMissing;
  if (node.entityTypeTarget) dsl.entity = node.entityTypeTarget;
  return dsl;
}
