// How a pack is written: what it stores, what it does and what it shows, each said once in TypeScript.
//
// `pack.ts` lists the features, and each feature is `src/features/<id>/feature.ts`. Everything here only describes: it
// imports nothing at run time, so any module of a pack may use it, backend or frontend.
export { bool, choice, id, json, list, nullable, number, object, optional, record, text } from './fields.ts';
export type { Field, Fields, Held, IdOf, JsonSchema } from './fields.ts';
export { entity, relation } from './entity.ts';
export type { ChangesOf, Entity, EntityOptions, NewOf, Relation, RowOf } from './entity.ts';
export { defineArtifacts, defineBlocks, defineFeature, defineStep } from './feature.ts';
export type {
  AnyFeature,
  Feature,
  FeatureAsks,
  FeatureDefinition,
  FeatureEvents,
  MachineSurface,
  PageSurface,
  ServicesOf,
  SettingsOf,
  SettingsPart,
  ViewsOf,
} from './feature.ts';
export { definePack } from './pack.ts';
export type {
  ContentFormat,
  ContentSource,
  EditorLanguage,
  Migration,
  Pack,
  PackDefinition,
  SettingsGroup,
  TextEditorParts,
} from './pack.ts';
export type { FilePath } from './source.ts';
export type { CommandScope } from '../framework/commands.ts';
