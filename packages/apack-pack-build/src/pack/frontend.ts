// The two generated modules of a pack's frontend: `fe.ts`, the door its components go through, and `pack-entry-fe.ts`,
// the entry of its bundle. Both need the paths its definition names, so they are written once that has been read.
import * as path from 'node:path';
import { iconsOf, type BuiltPackManifest as PackManifest, type FrontendModule } from '@apackdev/sdk/framework';
import { propertyKey } from '../code-literals.ts';
import { HEADER, generatedFile } from './doors.ts';

export const FRONTEND_ENTRY = generatedFile('pack-entry-fe.ts');

/** Where a module a definition names is, from the pack's root */
export function moduleFile(root: string, { at, path: named, file }: FrontendModule): string {
  if (file === undefined) throw new Error(`${at.join('.')} was not read from a file, so ${named} is relative to nothing`);
  return path
    .relative(root, path.resolve(root, path.dirname(file), named))
    .split(path.sep)
    .join('/');
}

/** The frontend's generated modules, by path from the pack's root */
export function frontendModules(root: string, manifest: PackManifest, modules: readonly FrontendModule[]): Record<string, string> {
  const named = modules.map(({ at, onDemand, ...module }) => ({
    at,
    onDemand,
    from: `'${path.posix.relative(path.posix.dirname(FRONTEND_ENTRY), moduleFile(root, { at, onDemand, ...module }))}'`,
  }));
  return {
    [generatedFile('fe.ts')]: `${HEADER}${windowDoor(manifest, named)}`,
    [FRONTEND_ENTRY]: `${HEADER}${frontendEntry(manifest, named)}`,
  };
}

/** A module as a generated one names it: `from` is a string literal */
interface NamedModule {
  readonly at: readonly string[];
  readonly from: string;
  readonly onDemand: boolean;
}

function windowDoor({ features }: PackManifest, modules: readonly NamedModule[]): string {
  const machines = modules.filter(({ at: [, , part, module] }) => part === 'surface' && module === 'state');
  const surfaces = Object.keys(features).filter((id) => features[id].surface);
  return `import { packWindow } from '@apackdev/sdk/fe';
import type { MachinesIn, OpenedWith, PackWindow } from '@apackdev/sdk/generated';
import { packId, type PackFeatures } from './ref.ts';
import type { FeatureSettings, SettingsGroups } from './settings.ts';
import type { PackNet } from './state.ts';

/** The surfaces a machine runs */
interface SurfaceModules {
${machines.map(({ at: [, id], from }) => `  ${id}: typeof import(${from});\n`).join('')}}
interface Parts {
  features: PackFeatures;
  machines: MachinesIn<SurfaceModules>;
  settings: FeatureSettings;
  settingsGroups: SettingsGroups;
  opened: OpenedWith<${surfaces.map((id) => `'${id}'`).join(' | ') || 'never'}, PackNet>;
}

/** What a component of this pack reads and asks, by the names of its features */
export const { useFeature, useState, provide, useSettings, usePackSettings, useAppSettings, openSurface }: PackWindow<Parts> =
  packWindow<Parts>(packId);
`;
}

function frontendEntry(manifest: PackManifest, modules: readonly NamedModule[]): string {
  const imports = modules.flatMap(({ from, onDemand }, index) => (onDemand ? [] : [`import module${index} from ${from};\n`]));
  const onDemand = modules.some((module) => module.onDemand);
  const icons = iconsOf(manifest);
  const placed: Placed = {};
  modules.forEach(({ at, from, onDemand }, index) =>
    place(placed, at, onDemand ? `defineAsyncComponent(() => import(${from}))` : `module${index}`),
  );
  return `${onDemand ? "import { defineAsyncComponent } from 'vue';\n" : ''}import type { PackFrontend } from '@apackdev/sdk/fe';
${icons.length > 0 ? `import { ${icons.join(', ')} } from 'lucide-vue-next';\n` : ''}${imports.join('')}
/** The modules the pack's definition names, each where it names it */
export default {
  id: '${manifest.id}',
  icons: { ${icons.join(', ')} },
${Object.entries(placed)
  .map(([key, value]) => `  ${key}: ${literal(value, '  ')},\n`)
  .join('')}} satisfies PackFrontend;
`;
}

/** Expressions, under the names the definition gives them */
interface Placed {
  [key: string]: Placed | string;
}

function place(into: Placed, [key, ...rest]: readonly string[], expression: string): void {
  if (rest.length === 0) into[key] = expression;
  else place((into[key] ??= {}) as Placed, rest, expression);
}

function literal(value: Placed | string, indent: string): string {
  if (typeof value === 'string') return value;
  const inner = `${indent}  `;
  const entries = Object.entries(value).map(([key, item]) => `${inner}${propertyKey(key)}: ${literal(item, inner)},\n`);
  return `{\n${entries.join('')}${indent}}`;
}
