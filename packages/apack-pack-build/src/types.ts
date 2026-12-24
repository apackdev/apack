import type { ResolvedContentSource } from './content/resolve.ts';

/** Loads executable pack build code from an absolute module path. */
export type PackModuleLoader = (file: string) => Promise<Record<string, unknown>>;

/** A pack's content sources, as `compilePack` compiles them (built from apack.json by buildPackConfigFromManifest) */
export interface PackConfig {
  name: string;
  /** `content.sources`, each entry resolved to its path, applier, or format settings */
  sources: Record<string, ResolvedContentSource>;
}

export interface CompilePackOptions {
  packDir: string;
  outputDir: string;
  packConfig?: PackConfig;
  /** Loads the modules that compile a format; defaults to native import(). */
  importModule?: PackModuleLoader;
  /** Progress lines (the pack and each key's item count); defaults to console.log */
  log?: (message: string) => void;
}

export interface CompilePackResult {
  /** Items compiled per content key */
  counts: Record<string, number>;
  warnings: string[];
}
