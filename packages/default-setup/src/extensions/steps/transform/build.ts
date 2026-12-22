import type {
  StepCompileResult,
  StepValidationError,
  StepValidationContext,
  StepCompileContext,
  StepDecompileContext,
} from '@apackdev/sdk/steps';
import { EARS } from '@apackdev/sdk';
import { expandRecord, collapseRecord, mapProblems } from '@apackdev/sdk/steps';
import type { FieldMapping, MapEntry } from '@apackdev/sdk/steps';

export function compile(node: Record<string, unknown>, nodeId: string, ts: number, _ctx: StepCompileContext): StepCompileResult {
  return {
    entity: {
      id: nodeId,
      entityType: EARS.Entity.Node,
      createdAt: ts,
      nodeType: 'transform',
      label: (node.label as string) || 'Transform',
      description: node.description,
      script: node.script,
      outputType: (node.outputType as string) || 'json',
      fieldMappings: expandRecord(node.map as Record<string, MapEntry> | undefined),
      final: node.final,
    },
    relations: [],
  };
}

export function validate(s: Record<string, unknown>, path: string, _ctx: StepValidationContext): StepValidationError[] {
  const errors: StepValidationError[] = [];
  if (!s.script || typeof s.script !== 'string') {
    errors.push({ path, message: 'Transform step must have a "script" string' });
  }
  if (s.outputType !== undefined && !['json', 'text', 'custom'].includes(s.outputType as string)) {
    errors.push({ path: `${path}.outputType`, message: '"outputType" must be "json", "text", or "custom"' });
  }
  return [...errors, ...mapProblems(s.map, `${path}.map`)];
}

export function getLabel(step: Record<string, unknown>, index: number): string {
  if (typeof step.label === 'string') return step.label;
  return `Transform ${index}`;
}

export function decompile(node: Record<string, unknown>, _ctx: StepDecompileContext): Record<string, unknown> {
  const dsl: Record<string, unknown> = { type: 'transform', script: node.script };
  if (node.label) dsl.label = node.label;
  if (node.description) dsl.description = node.description;
  if (node.final) dsl.final = true;
  if (node.outputType && node.outputType !== 'json') dsl.outputType = node.outputType;
  const map = collapseRecord(node.fieldMappings as FieldMapping[] | undefined);
  if (map) dsl.map = map;
  return dsl;
}
