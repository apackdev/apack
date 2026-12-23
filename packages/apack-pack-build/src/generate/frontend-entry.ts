/**
 * `pack-entry-fe.ts`: what the pack registers in a window.
 */
import { _settingsParts, type SettingsDefinition } from '@apackdev/sdk/framework';
import { _declarationRevision, packFeatures } from '@apackdev/pack-format';
import { dataLiteral, propertyKey } from '../code-literals.ts';
import { HEADER, surfaceBinding, toImportPath } from './output.ts';
import { artifactDefinitionsFE, blockDefinitionsFE, frontendBindings, stepDefinitionsFor } from './contributions.ts';
import { componentFile, valueExport } from './targets.ts';
import type { GenerationContext } from './context.ts';

export function generateFrontendEntry(context: GenerationContext): string {
  const { manifest, root } = context;
  const features = packFeatures(manifest);
  const surfaceFeatures = features.filter((f) => f.surface);
  const groups = Object.entries(manifest.extensions?.settings ?? {});
  const settingsComponents = new Map<string, string>();
  const settingsComponent = (path: string) => {
    const local = settingsComponents.get(path) ?? `__settings_${settingsComponents.size}`;
    settingsComponents.set(path, local);
    return local;
  };
  const settingsForm = ({ form }: SettingsDefinition) => (typeof form === 'string' ? settingsComponent(form) : undefined);
  const settingsParts = (definition: SettingsDefinition) => {
    const parts = _settingsParts(definition).map((path) => `${dataLiteral(path)}: ${settingsComponent(path)}`);
    return parts.length ? `{ ${parts.join(', ')} }` : undefined;
  };

  const surfaceImports: string[] = [];
  const surfaceDefinitions: string[] = [];
  for (const feature of surfaceFeatures) {
    const surface = feature.surface!;
    const binding = frontendBindings(context, surfaceBinding(feature.id), `features.${feature.id}.surface`);
    const { target, component } = binding;
    const properties = [`label: ${dataLiteral(surface.label)}`, `state: ${target(surface.state)}`];
    if (surface.chrome) properties.push(`chrome: ${target(surface.chrome, 'chrome')}`);
    if (surface.icon) properties.push(`icon: ${binding.icon(surface.icon)}`);
    if (surface.canvas !== undefined) {
      const canvas = surface.canvas;
      properties.push(
        `canvas: ${
          typeof canvas === 'object' && 'routes' in canvas
            ? `{ ${Object.entries(canvas.routes)
                .map(([route, reference]) => `${propertyKey(route)}: ${component(reference)}`)
                .join(', ')} }`
            : component(canvas)
        }`,
      );
    }
    for (const field of ['panel', 'chat'] as const) if (surface[field]) properties.push(`${field}: ${component(surface[field])}`);
    for (const field of ['isPinned', 'hotkeys', 'options'] as const)
      if (surface[field] !== undefined) properties.push(`${field}: ${dataLiteral(surface[field])}`);
    if (surface.fallbackPanel)
      properties.push(
        `fallbackPanel: { label: ${dataLiteral(surface.fallbackPanel.label)}, toggle: ${dataLiteral(surface.fallbackPanel.toggle)}, isShown: ${target(surface.fallbackPanel.isShown, 'fallbackPanel.isShown')} }`,
      );
    surfaceImports.push(...binding.imports);
    surfaceDefinitions.push(`const ${surfaceBinding(feature.id)} = { ${properties.join(', ')} } satisfies SurfaceDefinition;`);
  }
  // The feature whose surface claims it, and no fallback: `features` is a map, so "the pack's first" would
  // be whatever key order JSON tooling left behind. A pack claiming none has no default surface, which the
  // shell handles (`defaultSurface: null`, `wantsDefaultSurface`)
  const defaultFeature = surfaceFeatures.find((f) => f.surface?.default);
  // A designated feature with no surface is listed for its role, so a frontend send to that role resolves
  const featureEntries = features
    .filter((f) => f.surface || f.designation || f.settings?.form || _settingsParts(f.settings).length || f.references)
    .map((f) => {
      const parts = f.surface ? [`surface: ${surfaceBinding(f.id)}`] : [];
      if (f.designation) parts.push(`designation: '${f.designation}'`);
      if (f === defaultFeature) parts.push('default: true');
      const form = f.settings && settingsForm(f.settings);
      if (form) parts.push(`settingsForm: ${form}`);
      const formParts = f.settings && settingsParts(f.settings);
      if (formParts) parts.push(`settingsParts: ${formParts}`);
      if (f.references) parts.push(`references: FEATURE_REFERENCES[${dataLiteral(f.id)}]!`);
      return `    '${f.id}': { ${parts.join(', ')} },\n`;
    })
    .join('');

  const frontend = manifest.extensions ?? {};

  const blocks = blockDefinitionsFE(context);
  const artifacts = artifactDefinitionsFE(context);
  const steps = stepDefinitionsFor(context, 'frontend');

  const extraImports: string[] = [];
  if (features.some((feature) => feature.references)) extraImports.push("import { FEATURE_REFERENCES } from './references.ts';");
  let nextEditorBinding = 0;
  const editorBinding = (label: string, target: string, callable = false) => {
    const { source, exportName, value } = valueExport(context, label, target);
    const expected = callable ? 'function' : 'object';
    if (value !== expected) throw new Error(`${label}: expected an ${callable ? 'exported function' : 'exported extension object'}`);
    const local = `__editor_${nextEditorBinding++}`;
    extraImports.push(`import { ${exportName} as ${local} } from '${toImportPath(root, source)}';`);
    return local;
  };
  const contributions = Object.entries(frontend.textEditor ?? {}).map(([id, contribution]) => {
    const label = `extensions.textEditor.${id}`;
    const parts: string[] = [];
    if (contribution.extensions)
      parts.push(
        `extensions: { ${Object.entries(contribution.extensions)
          .map(([name, target]) => `${propertyKey(name)}: ${editorBinding(`${label}.extensions.${name}`, target)}`)
          .join(', ')} }`,
      );
    if (contribution.popups)
      parts.push(
        `popups: { ${Object.entries(contribution.popups)
          .map(([name, target]) => {
            const local = `__editor_${nextEditorBinding++}`;
            extraImports.push(`import ${local} from '${toImportPath(root, componentFile(context, `${label}.popups.${name}`, target))}';`);
            return `${propertyKey(name)}: ${local}`;
          })
          .join(', ')} }`,
      );
    if (contribution.isSuggestionActive)
      parts.push(`isSuggestionActive: ${editorBinding(`${label}.isSuggestionActive`, contribution.isSuggestionActive, true)}`);
    return `${propertyKey(id)}: { ${parts.join(', ')} }`;
  });
  extraImports.push(...steps.imports, ...artifacts.imports, ...blocks.imports);
  const appExt = Object.entries(frontend.appExtensions ?? {});
  for (const [key, extPath] of appExt) {
    extraImports.push(`import __appExtension_${key} from '${toImportPath(root, extPath)}';`);
  }

  const regProps: string[] = [];
  for (const [field, of] of [
    ['settingsForms', settingsForm],
    ['settingsParts', settingsParts],
  ] as const) {
    const entries = groups.flatMap(([id, definition]) => {
      const value = of(definition);
      return value ? [`'${id}': ${value}`] : [];
    });
    if (entries.length) regProps.push(`  ${field}: { ${entries.join(', ')} },`);
  }
  if (steps.literal) regProps.push(`  steps: ${steps.literal},`);
  if (contributions.length) regProps.push(`  textEditor: { ${contributions.join(', ')} },`);
  if (appExt.length) {
    const extObj = appExt.map(([key]) => `${propertyKey(key, key)}: __appExtension_${key}`).join(', ');
    regProps.push(`  appExtensions: { ${extObj} },`);
  }
  if (artifacts.literal) regProps.push(`  artifacts: ${artifacts.literal},`);
  if (blocks.literal) regProps.push(`  blocks: ${blocks.literal},`);

  const settingsImports = [...settingsComponents].map(([path, local]) => `import ${local} from '${toImportPath(root, path)}';`);

  return `${HEADER}
import type { PackFERegistration${surfaceFeatures.length ? ', SurfaceDefinition' : ''} } from '@apackdev/sdk/fe';
import { bindSettings } from './settings-fe.ts';
${[...new Set([...surfaceImports, ...settingsImports, ...extraImports])].join('\n')}
${surfaceDefinitions.join('\n')}

export default {
  id: '${manifest.id}',
  declarationRevision: '${_declarationRevision(manifest)}',
  bindSettings,
  features: {${featureEntries ? `\n${featureEntries}  ` : ''}},
${regProps.join('\n')}
} satisfies PackFERegistration;
`;
}
