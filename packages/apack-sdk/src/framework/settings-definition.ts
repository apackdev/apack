import type { SettingsPart } from '../define/feature.ts';

/** JSON Schema draft-07 describing effective values, never sparse overrides. */
export type SettingsSchema = Record<string, unknown>;

/** The same data contract for host app, pack group and feature preferences. Forms remain custom. */
export interface SettingsDefinition {
  schema: SettingsSchema;
  defaults: Record<string, unknown>;
  title?: string;
  description?: string;
  /** The page in parts, in this order. Without one, every setting in the order it is declared */
  layout?: readonly SettingsPart[];
  /** The module of a component that draws the whole page, or `true` where only the frontend says which */
  form?: string | true;
  /** Owning packs and their dependents share access by default; owner restricts mutation. */
  access?: 'shared' | 'owner';
}

export interface SettingsProblem {
  path: readonly string[];
  message: string;
  keyword: string;
}

export interface SettingsValidator {
  validate(value: unknown): SettingsProblem[];
}
