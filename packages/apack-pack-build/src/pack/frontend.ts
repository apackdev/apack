// The two generated modules of a pack's frontend: `fe.ts`, the door its components go through, and `pack-entry-fe.ts`,
// the entry of its bundle. Both need the paths its definition names, so they are written once that has been read.
import * as path from 'node:path';
import { iconsOf, type BuiltPackManifest as PackManifest, type FrontendModule } from '@apackdev/sdk/framework';
import { dataLiteral, propertyKey } from '../code-literals.ts';
import { HEADER, generatedFile } from './doors.ts';
import { moduleFile } from './paths.ts';

export const FRONTEND_ENTRY = generatedFile('pack-entry-fe.ts');

/** The frontend's generated modules, by path from the pack's root. A pack that draws nothing, not even an icon, has no frontend to enter */
export function frontendModules(root: string, manifest: PackManifest, modules: readonly FrontendModule[]): Record<string, string> {
  const named = modules.map(({ at, onDemand, ...module }) => ({
    at,
    onDemand,
    from: `'${path.posix.relative(path.posix.dirname(FRONTEND_ENTRY), moduleFile(root, { at, onDemand, ...module }))}'`,
  }));
  return {
    [generatedFile('fe.ts')]: `${HEADER}${windowDoor(manifest, named)}`,
    ...((named.length > 0 || iconsOf(manifest).length > 0) && { [FRONTEND_ENTRY]: `${HEADER}${frontendEntry(manifest, named)}` }),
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
  const icons = iconsOf(manifest).join(', ');
  const palette = paletteEntries(manifest, modules);
  const imports = [
    modules.some(({ onDemand }) => onDemand) && "import { defineAsyncComponent } from 'vue';",
    "import type { PackFrontend } from '@apackdev/sdk/fe';",
    palette.length > 0 && "import type { PaletteEntryOf } from '@apackdev/sdk/generated';",
    icons && `import { ${icons} } from 'lucide-vue-next';`,
    ...modules.map(({ from, onDemand }, index) => !onDemand && `import module${index} from ${from};`),
  ];
  const placed: Placed = {};
  modules.forEach(({ at, from, onDemand }, index) =>
    place(placed, at, onDemand ? `defineAsyncComponent(() => import(${from}))` : `module${index}`),
  );
  return `${imports.filter(Boolean).join('\n')}

/** The modules the pack's definition names, each where it names it */
export default {
  id: '${manifest.id}',
  icons: { ${icons} },
${Object.entries(placed)
  .map(([key, value]) => `  ${key}: ${literal(value, '  ')},\n`)
  .join('')}} satisfies PackFrontend;
${palette.length > 0 ? paletteTypes(palette) : ''}`;
}

const paletteTypes = (entries: readonly string[]) => `
/** What the palette lists of the surfaces a machine runs, each entry held against the machine that has to know what it names */
export type Palette = [
${entries.map((entry) => `  ${entry},\n`).join('')}];
`;

/** Each of those entries as a type, which is an error where the machine lacks what it names */
const paletteEntries = ({ features }: PackManifest, modules: readonly NamedModule[]): string[] =>
  modules.flatMap(({ at: [, id, part, module] }, index) => {
    if (part !== 'surface' || module !== 'state') return [];
    return (features[id].surface?.palette ?? []).map(({ event, released, when }) => {
      const sent = [event, ...(released ? [released] : [])].map(dataLiteral).join(' | ');
      return `PaletteEntryOf<typeof module${index}, { event: ${sent}${when === undefined ? '' : `; when: ${dataLiteral(when)}`} }>`;
    });
  });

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
