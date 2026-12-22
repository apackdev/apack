/**
 * What every generated module is written with: the header, the files' names, and the spellings of import paths and
 * local names.
 */
import { SCRIPT_MODULE_EXTENSIONS } from '../source-module.ts';
import { extname, join, relative, resolve } from 'path';
import { existsSync } from 'fs';

export const HEADER = `// @generated from apack.json — do not edit by hand
// Regenerate: apack pack generate-entries\n`;

/** Generated data read by the build, never an executable pack module. */
export const GENERATED_ENTITY_DESTINATIONS_FILE = 'src/__generated__/entity-destinations.json';

/** Generated endpoint data shared by the snapshot producer and source runtime harness. */
export const GENERATED_EVENT_CONTRACTS_FILE = 'src/__generated__/event-contracts.json';

/**
 * The module codegen writes the build-time step facets into, which `apack pack build` bundles to
 * `dist/build/steps.build.mjs` — what a dependent pack's build validates its flows with.
 */
export const STEPS_BUILD_MODULE = 'src/__generated__/steps-build.ts';

/** The directory under a pack's runtime directory that `apack pack build` writes its `build.workers` entries to */
export const WORKERS_DIR = 'workers';

/** The type-bundle key in a pack's snapshot facades, written by `apack pack build` */
export const PACK_TYPES_FACADE = 'pack-types';

/**
 * A dependency's facade types in a pack, relative to the pack root.
 *
 * @internal Host-only: apack CLI build tooling.
 */
export function _depTypesFile(depId: string): string {
  return `src/__generated__/deps/${depId}.d.ts`;
}

export const FLOW_HELPERS_SUFFIX = '.flow-helpers';

/** A dependency's flow helpers module (`.js`) or its declarations (`.d.ts`) in a pack, relative to the pack root */
export function depFlowHelpersFile(depId: string, extension: '.js' | '.d.ts'): string {
  return `src/__generated__/deps/${depId}${FLOW_HELPERS_SUFFIX}${extension}`;
}

/** The line naming the dependency version a facade types file was generated from */
export function depTypesHeader(depId: string, version: string): string {
  return `// ${depId}@${version} facade types\n`;
}

/**
 * The dependency version a facade types file was generated from (its depTypesHeader line).
 *
 * @internal Host-only: apack CLI build tooling.
 */
export function _depTypesVersion(content: string, depId: string): string | undefined {
  const prefix = `// ${depId}@`;
  const suffix = ' facade types';
  const line = content.split('\n').find((l) => l.startsWith(prefix) && l.endsWith(suffix));
  return line?.slice(prefix.length, -suffix.length);
}

/** Extensions a manifest path can name a module by; anything else (`memo.types`) is part of the name */
const MODULE_EXTENSIONS = new Set([...SCRIPT_MODULE_EXTENSIONS, '.vue', '.json', '.css']);

/**
 * Specifier from src/__generated__ to a manifest path (relative to the pack root), naming the file that is
 * there.
 *
 * Explicit, because no runtime resolves an extensionless specifier in ESM — and the extension the module
 * *has*, never the `.js` a build would emit for a `.ts` file. A pack is bundled rather than emitted as
 * individual modules, its tsconfig sets `allowImportingTsExtensions`, and every tool in its toolchain
 * resolves `.ts`: `tsc` and `vue-tsc` under `bundler` resolution, Vite, and esbuild. Its hand-written code
 * names `.ts` too, as the `@apackdev` packages' own source does (`check:specifiers`, `findJsSpecifiers`).
 */
export function toImportPath(root: string, manifestPath: string): string {
  const normalized = manifestPath.split('\\').join('/');
  const fromGenerated = relative(join(root, 'src', '__generated__'), resolve(root, normalized))
    .split('\\')
    .join('/');
  const rel = fromGenerated.startsWith('.') ? fromGenerated : `./${fromGenerated}`;
  if (MODULE_EXTENSIONS.has(extname(rel))) return rel;
  if (!existsSync(join(root, `${normalized}.ts`)) && existsSync(join(root, normalized, 'index.ts'))) {
    return `${rel}/index.ts`;
  }
  return `${rel}.ts`;
}

/** A local name for a type imported from a dependency, unique per dependency */
export function depAlias(depId: string, name: string): string {
  return `__dep_${depId.replace(/[^A-Za-z0-9_$]/g, '_')}_${name}`;
}

export function toIdentifier(key: string): string {
  return key.replace(/\W/g, '_');
}

export function toPascalCase(id: string): string {
  return id.replace(/(^|-)(\w)/g, (_, _sep, c) => c.toUpperCase());
}

/** A step type or track field as a helper name: `-` and `_` separate words (`keep_alive`, `keep-alive` → `keepAlive`) */
export function toCamelCase(s: string): string {
  return s.replace(/[-_]+([A-Za-z0-9])/g, (_, c: string) => c.toUpperCase());
}

// Local bindings for a feature's default exports start with `__`, which a feature id can't, so they don't
// collide with generated names (`specs`, `ref`, `<feature>Entry`).
export const systemBinding = (id: string) => `__system_${id}`;

export const surfaceBinding = (id: string) => `__surface_${id}`;
