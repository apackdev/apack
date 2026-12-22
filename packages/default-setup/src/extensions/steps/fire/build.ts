import type {
  StepCompileResult,
  StepCompileContext,
  StepValidationError,
  StepValidationContext,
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
      nodeType: 'fire',
      label: (node.label as string) || (node.event as string),
      description: node.description,
      eventType: node.event,
      scope: (node.scope as string) || 'local',
      payload: node.payload,
      fieldMappings: expandRecord(node.map as Record<string, MapEntry> | undefined),
      final: node.final,
    },
    relations: [],
  };
}

export function validate(s: Record<string, unknown>, path: string, _ctx: StepValidationContext): StepValidationError[] {
  const errors: StepValidationError[] = [];
  if (!s.event || typeof s.event !== 'string') {
    errors.push({ path, message: 'Fire step must have an "event" string' });
  }
  if (s.scope !== undefined && !['local', 'global'].includes(s.scope as string)) {
    errors.push({ path: `${path}.scope`, message: '"scope" must be "local" or "global"' });
  }
  return [...errors, ...validateFields(s, path)];
}

export function getLabel(step: Record<string, unknown>, index: number): string {
  if (typeof step.label === 'string') return step.label;
  return (step.event as string) || `Fire ${index}`;
}

export function decompile(node: Record<string, unknown>, _ctx: StepDecompileContext): Record<string, unknown> {
  const dsl: Record<string, unknown> = { type: 'fire', event: node.eventType };
  if (node.label && node.label !== node.eventType) dsl.label = node.label;
  if (node.description) dsl.description = node.description;
  if (node.final) dsl.final = true;
  if (node.scope && node.scope !== 'local') dsl.scope = node.scope;
  if (node.payload !== undefined) dsl.payload = node.payload;
  const map = collapseRecord(node.fieldMappings as FieldMapping[] | undefined);
  if (map) dsl.map = map;
  return dsl;
}
