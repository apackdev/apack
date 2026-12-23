/**
 * `flow-helpers.ts` and `step-types.ts`: what flows call for each step.
 */
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import { dataLiteral } from '../code-literals.ts';
import type { GenerationContext, StepDeclaration } from './context.ts';
import { FLOW_HELPERS_SUFFIX, HEADER, toCamelCase, toImportPath, toPascalCase } from './output.ts';
import { exportOf } from './targets.ts';

/** A step's helper: its name and code, or a re-export of its custom helpers module */
function emitStepHelper(
  context: GenerationContext,
  step: StepDeclaration,
): { name?: string; imports: string[]; helper?: string; reExport?: string } | null {
  const { root } = context;
  if (!step.dsl) return null;
  const dsl = step.dsl;
  const name = toCamelCase(step.type);

  if (step.helpers !== undefined) {
    return { imports: [], reExport: `export * from '${toImportPath(root, step.helpers)}';` };
  }

  if (dsl.primaryField) {
    if (step.types === undefined) throw new Error(`Step "${step.type}": dsl.primaryField requires a declared types module`);
    const content = readFileSync(join(root, step.types), 'utf-8');
    const dslMatch = content.match(/export\s+interface\s+(DSL\w+Node)\b/);
    if (!dslMatch) {
      throw new Error(`Step "${step.type}": no DSL*Node interface found in ${step.types}`);
    }
    const dslTypeName = dslMatch[1];
    return {
      name,
      imports: [`import type { ${dslTypeName} } from '${toImportPath(root, step.types)}';`],
      // Omit would drop the node's fields: DSLNodeBase's index signature makes keyof every string
      helper: `export function ${name}(${dsl.primaryField}: string, opts?: { [K in keyof ${dslTypeName} as K extends 'type' | '${dsl.primaryField}' ? never : K]: ${dslTypeName}[K] }): DSLStepNode {\n  return { type: '${step.type}', ${dsl.primaryField}, ...opts };\n}`,
    };
  }

  if (dsl.defaultLabel) {
    return {
      name,
      imports: [],
      helper: `export function ${name}(label: string = ${dataLiteral(dsl.defaultLabel)}): DSLStepNode {\n  return { type: '${step.type}', label };\n}`,
    };
  }

  return {
    name,
    imports: [],
    helper: `export function ${name}(label?: string): DSLStepNode {\n  return { type: '${step.type}', ...(label && { label }) };\n}`,
  };
}

function emitTriggerTrackBuilder(step: StepDeclaration): { name: string; helper: string } | null {
  if (step.kind !== 'trigger') return null;
  const trackField = step.entry.trigger?.trackField;
  if (!trackField) return null;
  if (trackField === 'event') return null;
  const name = toCamelCase(trackField);
  return {
    name,
    helper: `export function ${name}(${trackField}: string, exits: DSLStepNode[][], label?: string): Track {\n  return { ${trackField}, label: label ?? \`${toPascalCase(trackField)} (\${${trackField}})\`, exits };\n}`,
  };
}

/**
 * This pack's flow helpers: one per step it defines (custom steps re-export their helpers module),
 * its trigger track builders, and its dependencies' flow helpers, re-exported from the modules
 * their snapshots carry (the helpers and option types each dependency generated for itself). A
 * name this pack or an earlier dependency exports isn't re-exported again.
 */
export function generateFlowHelpers(context: GenerationContext): string {
  const { stepDefinitions, root, depSnapshots } = context;
  const imports: string[] = [];
  const helpers: string[] = [];
  const customReExports: string[] = [];
  const customModules: string[] = [];
  const names = new Set(['entry', 'on']);
  const seenTypes = new Set<string>();

  for (const step of stepDefinitions) {
    if (seenTypes.has(step.type)) continue;
    seenTypes.add(step.type);

    const result = emitStepHelper(context, step);
    if (result) {
      imports.push(...result.imports);
      if (result.name) names.add(result.name);
      if (result.helper) helpers.push(result.helper);
      if (result.reExport) customReExports.push(result.reExport);
      if (step.helpers !== undefined) customModules.push(resolve(root, step.helpers));
    }

    const track = emitTriggerTrackBuilder(step);
    if (track) {
      names.add(track.name);
      helpers.push(track.helper);
    }
  }

  const depReExports: string[] = [];
  for (const [depId, snap] of depSnapshots) {
    if (!snap.flowHelpers) continue;
    const reExported = snap.flowHelpers.exports.filter(
      (name) => !names.has(name) && !customModules.some((file) => exportOf(context, file, name)),
    );
    for (const name of reExported) names.add(name);
    if (reExported.length > 0) {
      depReExports.push(`// ${depId}\nexport { ${reExported.join(', ')} } from './deps/${depId}${FLOW_HELPERS_SUFFIX}.js';`);
    }
  }

  const sections = [
    ["import type { DSLStepNode, Track } from '@apackdev/sdk/build';", "export { entry, on } from '@apackdev/sdk/build';", ...imports].join(
      '\n',
    ),
    ...helpers,
    customReExports.join('\n'),
    ...depReExports,
  ].filter(Boolean);
  return `${HEADER}\n${sections.join('\n\n')}\n`;
}

export function generateStepTypes(context: GenerationContext): string {
  const { stepDefinitions, root } = context;
  if (!stepDefinitions.length) return '';
  const sources = [...new Set(stepDefinitions.flatMap((step) => (step.types === undefined ? [] : [step.types])))];
  const reExports = sources.map((source) => `export type * from '${toImportPath(root, source)}';`);
  if (!reExports.length) return '';
  return `${HEADER}\n${reExports.join('\n')}\n`;
}
