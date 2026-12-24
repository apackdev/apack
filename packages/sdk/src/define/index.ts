// How a pack is written: what it stores, what it does and what it shows, each said once in TypeScript.
//
// `pack.ts` lists the features, and each feature is `src/features/<id>/feature.ts`. Everything here only describes: it
// imports nothing at run time, so any module of a pack may use it, backend or frontend.
import type { HostServices } from '../services/index.ts';

export { bool, choice, id, json, list, nullable, number, object, optional, record, text } from './fields.ts';
export type { Field, Fields, Held, IdOf, JsonSchema } from './fields.ts';
export { entity, relation } from './entity.ts';
export type { ChangesOf, Entity, EntityOptions, NewOf, Relation, RowOf } from './entity.ts';
export { defineArtifacts, defineBlocks, defineFeature } from './feature.ts';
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
  SystemOf,
  ViewsOf,
} from './feature.ts';
export type { IconName } from './icon.ts';
export type { AttentionItem, AttentionReason, Mark, OpenEvent, PaletteEntry, SearchArgs, SearchHit } from './offers.ts';
export { COMPARISONS, defineFlow } from './flow.ts';
export type {
  ActionStep,
  BranchStep,
  FlowBranch,
  FlowComparison,
  FlowCondition,
  FlowDefinition,
  FlowDocument,
  FlowStep,
  FlowStepBase,
  FlowTrigger,
  ModelStep,
  PackStep,
  RunFlowStep,
} from './flow.ts';
export { definePack } from './pack.ts';
export type {
  ContentFormat,
  ContentSource,
  EditorLanguage,
  PackBuildSettings,
  Migration,
  Pack,
  PackDefinition,
  SettingsGroup,
  TextEditorParts,
} from './pack.ts';
export { defineStep, type StepDefinition } from './step.ts';
export { defineAction, definePrompt, outputSchema, paramsSchema } from './script.ts';
export { SCRIPT_NAMES } from './script-text.ts';
export type { ParamSchema, ParamsSchema, PromptAnswer, PromptMessage, ScriptDefinition, ScriptScope } from './script.ts';
export type { FilePath } from './source.ts';
export type { CommandScope } from '../framework/commands.ts';

/**
 * What a script calls as `services`: the app's, and what the packs give scripts of their own. A pack says what it gives by
 * adding to this, so the scripts it ships know those too. The app's editor knows the app's, and those of the pack that brings
 * the editor:
 *
 * ```ts
 * declare module '@apackdev/sdk/define' {
 *   interface ScriptServices extends ServicesOf<typeof notes> {}
 * }
 * ```
 */
export interface ScriptServices extends Omit<HostServices, 'logger'> {}

// What a pack and a feature are called, and what names one from elsewhere
export {
  FEATURE_ID_PATTERN,
  HOST_PACK_ID,
  PACK_ID_PATTERN,
  resolveName,
  resolveRegistered,
  splitRef,
  type FeatureRef,
  type RefLookup,
} from '../ids/index.ts';
