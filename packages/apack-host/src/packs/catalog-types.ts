import type {
  HelpDocument,
  NativePackDeclaration,
  PackEventContracts,
  PackManifest,
  PackSnapshot,
  SettingsDefinition,
  SurfaceDeclaration,
} from '@apackdev/sdk/framework';
import type { PaletteEntry } from '@apackdev/sdk/define';
import type { FeatureRef } from '@apackdev/sdk/ids';
import type { PackIntegrity } from '@apackdev/pack-format';

export type CatalogData<T> = T extends object ? { readonly [K in keyof T]: CatalogData<T[K]> } : T;

/** An app's offered default, not an installed or active settings owner. */
export interface AppPackSource {
  readonly id: string;
  readonly dir: string;
  readonly snapshot: PackSnapshot;
  readonly files: Readonly<Record<string, string>>;
  readonly sourceRevision: string;
}

export interface AppPackSourceProblem {
  readonly id: string;
  readonly dir: string;
  readonly message: string;
}

export interface AppPackSources {
  readonly sources: readonly AppPackSource[];
  readonly problems: readonly AppPackSourceProblem[];
}

/** An installed build's declarations and host-owned enablement, independent of activation. */
export interface PackCatalogEntry {
  readonly snapshot: CatalogData<PackSnapshot>;
  readonly dir: string;
  readonly enabled: boolean;
  /** Verified installed asset receipt; source/dependency data projections do not manufacture one. */
  readonly integrity?: CatalogData<PackIntegrity>;
  readonly buildRevision?: string;
}

export interface PackCatalogSource {
  snapshot: unknown;
  dir: string;
  enabled: boolean;
  integrity?: PackIntegrity;
}

/** Source authoring declares its manifest before a bundle exists; this is not installed admission. */
export interface SourcePackDeclaration {
  readonly manifest: CatalogData<PackManifest>;
  readonly dir: string;
  readonly declarationRevision: string;
  readonly help?: CatalogData<HelpDocument[]>;
  readonly eventContracts?: CatalogData<PackEventContracts>;
}

/** Known surface data; availability and accepted executable bindings are separate. */
export interface SurfaceCatalogEntry {
  readonly featureRef: FeatureRef;
  readonly packId: string;
  readonly origin: 'native' | 'installed' | 'source';
  readonly declaration: CatalogData<SurfaceDeclaration>;
  /** What its feature is for, in its pack's words */
  readonly description?: string;
  /** Compiled claims; absent on authoring-source previews that have no built contracts. */
  readonly opens?: readonly string[];
  readonly declarationRevision?: string;
  readonly enabled?: boolean;
  readonly buildRevision?: string;
}

/** What a feature offers outside its own pages (`surface.palette`, `search` and `attention` of its definition) */
export interface FeatureOffers {
  readonly ref: FeatureRef;
  /** Its surface's name, and its own id where it draws none */
  readonly label: string;
  readonly palette: readonly PaletteEntry[];
  /** It answers the command `search` */
  readonly isSearched: boolean;
  /** It has the view `attention` */
  readonly hasAttention: boolean;
}

/** A visible installed directory whose candidate declarations could not be accepted. */
export interface PackCatalogProblem {
  readonly id: string;
  readonly dir: string;
  readonly enabled: boolean;
  readonly message: string;
}

export interface PackCatalogSnapshot {
  readonly revision: number;
  readonly appSettings: CatalogData<SettingsDefinition>;
  readonly packs: readonly PackCatalogEntry[];
  readonly problems: readonly PackCatalogProblem[];
  readonly native: readonly CatalogData<NativePackDeclaration>[];
  readonly sourcePacks: readonly SourcePackDeclaration[];
  readonly appPackSources: readonly CatalogData<AppPackSource>[];
  readonly appPackSourceProblems: readonly CatalogData<AppPackSourceProblem>[];
}

/** The built text of the types that a script of each kind may name, by pack and kind */
export type DslDefinitions = Readonly<Record<string, Readonly<Record<string, string>>>>;

/**
 * The declarations everything a window looks up is found in, whichever part of the catalog it came from. The files of an
 * installed build and their hashes are nothing a window asks for: `buildRevision` names the build
 */
export interface DeclaredPacks extends Pick<PackCatalogSnapshot, 'native' | 'problems' | 'sourcePacks'> {
  readonly packs: readonly Omit<PackCatalogEntry, 'integrity'>[];
}
