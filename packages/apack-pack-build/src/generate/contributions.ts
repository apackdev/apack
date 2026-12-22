/**
 * What the two pack entries register besides features: blocks, steps, artifacts, migrations, views and projections.
 */
import type { StepDefinition } from '@apackdev/sdk/steps';
import { _parseModuleReference, _stepBackendParts, type ComponentTarget, MIGRATION_LINES } from '@apackdev/sdk/framework';
import { dataLiteral, propertyKey } from '../code-literals.ts';
import { findSourceModule } from '../source-module.ts';
import { packFeatures, type StepEntry } from '@apackdev/pack-format';
import { compareVersions } from '@apackdev/sdk/utils/pure';
import { componentFile, exportOf, sourceFileOf, valueExport } from './targets.ts';
import { HEADER, toImportPath } from './output.ts';
import type { GenerationContext, StepDeclaration } from './context.ts';

/**
 * The facets a *registration* can carry. `kind` rides on every literal and `dsl` drives flow helpers and build-only reference inspection
 * rather than runtime registrations, so neither is one of these.
 */
const STEP_FACETS = ['node', 'build', 'trigger', 'runtime', 'fe'] as const satisfies readonly (keyof StepDefinition)[];

type StepFacetName = (typeof STEP_FACETS)[number];

/** A part of `StepDefinition` that is not a routed facet, each for a reason stated above */
type UnroutedPart = Exclude<keyof StepDefinition, 'type' | 'kind' | 'dsl' | StepFacetName>;

const _everyPartIsAFacetOrExcluded: [UnroutedPart] extends [never] ? true : UnroutedPart = true;
void _everyPartIsAFacetOrExcluded;

/**
 * **Which facets each target carries, said once.**
 *
 * A step's facets go to three places and each takes a different subset: the backend registration runs the
 * step, the frontend registration draws it, and the generated build module is what a *dependent* pack's
 * `apack pack build` validates its flows with. Three emitters each rebuilding the literal from its own chain of
 * `if`s is how a facet comes to reach two of the three and not the third — which is exactly what happened
 * to `node`, whose label and field defaults the backend needed and silently never got.
 *
 * `node` is in two targets and not the build module: a dependent's build compiles and validates flows, and
 * never creates a node.
 */
const FACET_TARGETS = {
  backend: ['node', 'build', 'trigger', 'runtime'],
  frontend: ['node', 'fe'],
  buildModule: ['build', 'trigger'],
} as const satisfies Record<string, readonly StepFacetName[]>;

type FacetTarget = keyof typeof FACET_TARGETS;

/** A facet no target carries reaches no registration, which is the failure this table exists to prevent */
type UnroutedFacet = Exclude<StepFacetName, (typeof FACET_TARGETS)[FacetTarget][number]>;

const _everyFacetIsRouted: [UnroutedFacet] extends [never] ? true : UnroutedFacet = true;
void _everyFacetIsRouted;

/**
 * The blocks a manifest declares, for the backend registration: the type is the map's key and the kind is
 * plain data, so the literal is written out rather than imported from a barrel. Only the backend facet is
 * a reference, and it is the half a backend process can run.
 */
export function blockDefinitions(context: GenerationContext): { imports: string[]; literal: string } {
  const { manifest, root } = context;
  const imports: string[] = [];
  const items = Object.entries(manifest.extensions?.blocks ?? {}).map(([type, entry], index) => {
    const parts = [`type: '${type}'`];
    if (entry.kind) parts.push(`kind: '${entry.kind}'`);
    if (entry.be) {
      const { source, exportName } = valueExport(context, `Block "${type}": be`, entry.be);
      const local = `__blockBE_${index}`;
      imports.push(`import { ${exportName} as ${local} } from '${toImportPath(root, source)}';`);
      parts.push(`be: ${local}`);
    }
    return `    { ${parts.join(', ')} },`;
  });
  return { imports, literal: items.length ? `[\n${items.join('\n')}\n  ]` : '' };
}

/**
 * The same blocks for the frontend registration, carrying the component each declares instead of the
 * backend facet. A component is taken by its default export, as a surface's entry is, so the manifest
 * names a file rather than a `"path#export"` target.
 */
export function blockDefinitionsFE(context: GenerationContext): { imports: string[]; literal: string } {
  const { manifest, root } = context;
  const imports: string[] = [];
  const items = Object.entries(manifest.extensions?.blocks ?? {}).map(([type, entry], index) => {
    const parts = [`type: '${type}'`];
    if (entry.kind) parts.push(`kind: '${entry.kind}'`);
    if (entry.fe) {
      const local = `__blockFE_${index}`;
      imports.push(`import ${local} from '${toImportPath(root, componentFile(context, `Block "${type}": fe`, entry.fe))}';`);
      parts.push(`fe: { component: ${local} }`);
    }
    return `    { ${parts.join(', ')} },`;
  });
  return { imports, literal: items.length ? `[\n${items.join('\n')}\n  ]` : '' };
}

/**
 * A step's facets, each as an import and a member of the literal codegen writes. Three callers want
 * three subsets — the backend registration (build or trigger, plus runtime), the generated build module
 * a dependent pack loads (build or trigger alone) and the frontend registration (fe) — so each facet is
 * emitted once here and picked there.
 *
 * `handler` and `register` are wrapped in a lazy import rather than imported: a step's runtime module is
 * what reaches models, the filesystem and the terminal, and it is loaded on the step's first run. The
 * flags beside it are data, because the brain reads them before deciding how to run the step.
 */
function stepFacet(context: GenerationContext, label: string, target: string, local: string): { import: string; expr: string } {
  const { root } = context;
  const { source, exportName } = valueExport(context, label, target);
  return { import: `import { ${exportName} as ${local} } from '${toImportPath(root, source)}';`, expr: local };
}

/** A function reached through `await import(...)`, so its module loads when the step first needs it */
function lazyCall(context: GenerationContext, label: string, target: string, args: string): string {
  const { root } = context;
  const { source, exportName } = valueExport(context, label, target);
  return `async (${args}) => (await import('${toImportPath(root, source)}')).${exportName}(${args})`;
}

/**
 * An import local for one of a step's facets, named after the **step type** rather than its position.
 * An index was what the three emitters used, and the frontend one indexed after filtering out the steps
 * with no `fe` — so `__stepFE_3` and `__stepBuild_3` named different steps as soon as one lacked a facet.
 */
function facetLocal(type: string, facet: string): string {
  return `__step_${type.replace(/[^A-Za-z0-9]/g, '_')}_${facet}`;
}

/** What one facet contributes to a step's literal: the imports it needs and the `name: expr` member */
interface FacetEmission {
  imports: string[];
  member: string;
}

function stepBackend(
  context: GenerationContext,
  step: StepDeclaration,
  facet: 'build' | 'trigger',
  target: FacetTarget,
): FacetEmission | null {
  const parts = _stepBackendParts(step.entry)[facet];
  if (!parts) return null;
  const imports: string[] = [];
  const members = Object.entries(parts.data).map(([key, value]) => `${propertyKey(key, key)}: ${dataLiteral(value)}`);
  for (const [name, reference] of Object.entries(parts.callbacks)) {
    if (!reference || (name === 'register' && target !== 'backend')) continue;
    const label = `Step "${step.type}": ${facet}.${name}`;
    const { value } = valueExport(context, label, reference);
    if (value !== 'function') throw new Error(`${label}: expected an exported function`);
    if (name === 'register') members.push(`register: ${lazyCall(context, label, reference, 'node, ctx')}`);
    else {
      const binding = stepFacet(context, label, reference, facetLocal(step.type, `${facet}_${name}`));
      imports.push(binding.import);
      members.push(`${name}: ${binding.expr}`);
    }
  }
  return { imports, member: `${facet}: { ${members.join(', ')} }` };
}

/** Shared component binding grammar for feature surfaces and step presentation. */
export function frontendBindings(context: GenerationContext, prefix: string, owner: string) {
  const { root } = context;
  const imports: string[] = [];
  let nextBinding = 0;
  function reference(target: string, label = owner) {
    const parsed = _parseModuleReference(target, label, 'default');
    if (parsed.source.endsWith('.vue')) {
      if (parsed.exportName !== 'default') throw new Error(`${label}: Vue components use their default export`);
      if (!findSourceModule(root, parsed.source, ['.vue'], label)) throw new Error(`${label}: no component found at ${parsed.source}`);
    } else {
      const file = sourceFileOf(root, parsed.source, label);
      if (!file) throw new Error(`${label}: no module found at ${parsed.source}`);
      if (!exportOf(context, file, parsed.exportName)?.value)
        throw new Error(`${label}: ${parsed.source} doesn't export ${parsed.exportName} as a value`);
    }
    return parsed;
  }
  function target(value: string, field?: string): string {
    const { source, exportName } = reference(value, field ? `${owner}.${field}` : owner);
    const binding = `${prefix}_${nextBinding++}`;
    const from = dataLiteral(toImportPath(root, source));
    imports.push(exportName === 'default' ? `import ${binding} from ${from};` : `import { ${exportName} as ${binding} } from ${from};`);
    return binding;
  }
  function component(value: ComponentTarget): string {
    if (typeof value === 'string' || value.load !== 'lazy') return target(typeof value === 'string' ? value : value.entry);
    const { source, exportName } = reference(value.entry);
    imports.push("import { defineAsyncComponent } from 'vue';");
    return `defineAsyncComponent(() => import(${dataLiteral(toImportPath(root, source))}).then(module => module.${exportName}))`;
  }
  function icon(value: NonNullable<StepEntry['fe']>['nodeConfig']['icon']): string {
    if (typeof value !== 'string') return component(value);
    const binding = `${prefix}_icon`;
    imports.push(`import { ${value} as ${binding} } from 'lucide-vue-next';`);
    return binding;
  }
  function callable(value: string): string {
    const { value: kind } = valueExport(context, owner, value);
    if (kind !== 'function') throw new Error(`${owner}: expected an exported function`);
    return target(value);
  }
  return { imports, target, component, icon, callable };
}

function stepFrontend(context: GenerationContext, step: StepDeclaration): FacetEmission | null {
  const declaration = step.entry.fe;
  if (!declaration) return null;
  const binding = frontendBindings(context, facetLocal(step.type, 'fe'), `Step "${step.type}": fe`);
  const { icon, ...config } = declaration.nodeConfig;
  const parts = [`nodeConfig: { ...${dataLiteral(config)}, icon: ${binding.icon(icon)} }`];
  for (const key of ['colorKey', 'handlePrefix'] as const) {
    if (declaration[key] !== undefined) parts.push(`${propertyKey(key, key)}: ${dataLiteral(declaration[key])}`);
  }
  if (declaration.components !== undefined)
    parts.push(
      `components: { ${Object.entries(declaration.components)
        .map(([key, value]) => `${propertyKey(key, key)}: ${binding.component(value)}`)
        .join(', ')} }`,
    );
  if (declaration.layout !== undefined)
    parts.push(
      `layout: { ${Object.entries(declaration.layout)
        .map(([key, value]) => `${propertyKey(key, key)}: ${typeof value === 'string' ? binding.callable(value) : dataLiteral(value)}`)
        .join(', ')} }`,
    );
  return { imports: binding.imports, member: `fe: { ${parts.join(', ')} }` };
}

/**
 * How each facet is emitted. The table above says *which* target carries a facet; this says *how* it is
 * written, and is the one place a facet's emission lives. A facet absent from the entry emits nothing.
 */
const FACET_EMITTERS: Record<
  StepFacetName,
  (context: GenerationContext, step: StepDeclaration, target: FacetTarget) => FacetEmission | null
> = {
  node: (_context, step) => ({ imports: [], member: `node: JSON.parse(${dataLiteral(JSON.stringify(step.entry.node))})` }),
  build: (context, step, target) => stepBackend(context, step, 'build', target),
  fe: (context, step) => stepFrontend(context, step),

  trigger: (context, step, target) => stepBackend(context, step, 'trigger', target),

  runtime: (context, step) => {
    const runtime = step.entry.runtime;
    if (!runtime) return null;
    const imports: string[] = [];
    const parts: string[] = [];
    if (runtime.handler) {
      const label = `Step "${step.type}": runtime.handler`;
      if (runtime.sync) {
        // The one case the module is imported with the entry: the handler's sends have to land in the
        // brain's own dispatch, and `await import(...)` puts them a tick too late
        const facet = stepFacet(context, label, runtime.handler, facetLocal(step.type, 'handler'));
        imports.push(facet.import);
        parts.push(`handler: ${facet.expr}`);
      } else {
        parts.push(`handler: ${lazyCall(context, label, runtime.handler, 'runNode, node, ctx, actor')}`);
      }
    }
    for (const flag of ['isAsync', 'waits', 'spawnsSubflow'] as const) {
      if (runtime[flag]) parts.push(`${flag}: true`);
    }
    return parts.length ? { imports, member: `runtime: { ${parts.join(', ')} }` } : null;
  },
};

/**
 * The steps a manifest declares, as the literal one target carries: `type`, `kind`, and each facet
 * `FACET_TARGETS` routes there. One builder for all three targets, so a facet cannot reach two of them
 * and be forgotten in the third.
 */
function stepLiterals(context: GenerationContext, target: FacetTarget, indent: string): { imports: string[]; items: string[] } {
  const { stepDefinitions } = context;
  const imports: string[] = [];
  const items: string[] = [];
  for (const step of stepDefinitions) {
    const parts = [`type: '${step.type}'`];
    if (step.kind) parts.push(`kind: '${step.kind}'`);
    if (target === 'buildModule' && step.dsl?.references) parts.push(`dsl: ${dataLiteral({ references: step.dsl.references })}`);
    for (const facet of FACET_TARGETS[target]) {
      const emitted = FACET_EMITTERS[facet](context, step, target);
      if (!emitted) continue;
      imports.push(...emitted.imports);
      parts.push(emitted.member);
    }
    // A step the target carries nothing of is not registered there: the frontend skips one with no `fe`
    if (parts.length === 1) continue;
    items.push(`${indent}{ ${parts.join(', ')} },`);
  }
  return { imports, items };
}

/** Metadata comes from declarations; exported functions supply only behavior. */
export function migrationEntries(context: GenerationContext): { imports: string[]; literal: string } {
  const { manifest, root } = context;
  const imports: string[] = [];
  const lines = MIGRATION_LINES.flatMap((line) => {
    const entries = Object.entries(manifest.migrations?.[line] ?? {}).sort(([a], [b]) => compareVersions(a, b));
    if (entries.length === 0) return [];
    const items = entries.map(([version, target]) => {
      const label = `Migration "${line}/${version}"`;
      const local = `__migration_${line}_${version.replace(/[^A-Za-z0-9]/g, '_')}`;
      const { source, exportName, value } = valueExport(context, label, target.up);
      if (value !== 'function') throw new Error(`${label}: "${exportName}" in ${source} must export an up function`);
      imports.push(`import { ${exportName} as ${local} } from '${toImportPath(root, source)}';`);
      return `      { target: '${version}', description: ${dataLiteral(target.description)}, up: ${local} },`;
    });
    return [`    ${line}: [\n${items.join('\n')}\n    ],`];
  });
  if (lines.length === 0) return { imports: [], literal: '' };
  return { imports, literal: `{\n${lines.join('\n')}\n  }` };
}

/** The steps for a registration literal, or no literal at all when the target carries none */
export function stepDefinitionsFor(context: GenerationContext, target: FacetTarget): { imports: string[]; literal: string } {
  const { imports, items } = stepLiterals(context, target, '    ');
  return { imports, literal: items.length ? `[\n${items.join('\n')}\n  ]` : '' };
}

/**
 * The module a dependent pack's `apack pack build` loads to validate its flows: the build-time facets alone,
 * with no runtime handler and nothing frontend. It is generated from the same manifest entries and the
 * same builder the registrations are, so the two cannot name different facets — which is what the
 * hand-written second barrel could do and what `build-barrel.spec.ts` existed to catch.
 */
export function generateStepsBuild(context: GenerationContext): string {
  const { stepDefinitions } = context;
  if (stepDefinitions.length === 0) return '';
  const { imports, items } = stepLiterals(context, 'buildModule', '  ');
  return `${HEADER}
import type { StepDefinition } from '@apackdev/sdk/steps';
${imports.join('\n')}

export const steps: StepDefinition[] = [
${items.join('\n')}
];
`;
}

/**
 * The artifact types a manifest declares, for the backend registration: the type alone, since both facets
 * an artifact has are frontend ones. This is what keeps `lucide-vue-next` out of the pack's backend
 * bundle, where a barrel of `fe: { icon }` literals put the whole icon set.
 */
export function artifactDefinitions(context: GenerationContext): string {
  const { manifest } = context;
  const items = Object.keys(manifest.extensions?.artifacts ?? {}).map((type) => `    { type: '${type}' },`);
  return items.length ? `[\n${items.join('\n')}\n  ]` : '';
}

/**
 * The same artifacts for the frontend registration, each with the icon it names and the viewer it
 * declares. The icons are one import from `lucide-vue-next`, which the host provides the frontend.
 */
export function artifactDefinitionsFE(context: GenerationContext): { imports: string[]; literal: string } {
  const { manifest, root } = context;
  const entries = Object.entries(manifest.extensions?.artifacts ?? {});
  if (entries.length === 0) return { imports: [], literal: '' };
  const icons = [...new Set(entries.map(([, entry]) => entry.icon))].sort();
  const imports = [`import { ${icons.join(', ')} } from 'lucide-vue-next';`];
  const items = entries.map(([type, entry], index) => {
    const facet = [`icon: ${entry.icon}`];
    if (entry.fe) {
      const local = `__artifactFE_${index}`;
      imports.push(`import ${local} from '${toImportPath(root, componentFile(context, `Artifact "${type}": fe`, entry.fe))}';`);
      facet.push(`component: ${local}`);
    }
    return `    { type: '${type}', fe: { ${facet.join(', ')} } },`;
  });
  return { imports, literal: `[\n${items.join('\n')}\n  ]` };
}

/** The local name a feature's views are imported as, in the pack entry and in `fe.ts` */
export const viewsBinding = (featureId: string) => `__views_${featureId}`;

/** Each feature's views (`features.<id>.views`): the object `defineViews` returned, checked to be one */
export function viewEntries(context: GenerationContext): Array<{ featureId: string; source: string; exportName: string }> {
  const { manifest } = context;
  return packFeatures(manifest).flatMap((f) => {
    if (!f.views) return [];
    const label = `Feature "${f.id}": views`;
    const { source, exportName, value } = valueExport(context, label, f.views);
    if (value !== 'object')
      throw new Error(
        `${label}: "${exportName}" in ${source} must export the object defineViews returns (export const ${exportName} = defineViews({ … }))`,
      );
    return [{ featureId: f.id, source, exportName }];
  });
}

/** The local name a feature's projections are imported as, in the pack entry */
export const projectionsBinding = (featureId: string) => `__projections_${featureId}`;

/** Each feature's projections (`features.<id>.projections`): the object `defineProjections` returned, checked to be one */
export function projectionEntries(context: GenerationContext): Array<{ featureId: string; source: string; exportName: string }> {
  const { manifest } = context;
  return packFeatures(manifest).flatMap((f) => {
    if (!f.projections) return [];
    const label = `Feature "${f.id}": projections`;
    const { source, exportName, value } = valueExport(context, label, f.projections);
    if (value !== 'object') throw new Error(`${label}: "${exportName}" in ${source} must export the object defineProjections returns`);
    return [{ featureId: f.id, source, exportName }];
  });
}
