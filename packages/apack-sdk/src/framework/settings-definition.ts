/** JSON Schema draft-07 describing effective values, never sparse overrides. */
export type SettingsSchema = Record<string, unknown>;

/** The same data contract for host app, pack group and feature preferences. The page is drawn from the schema, unless `form` draws it. */
export interface SettingsDefinition {
  schema: SettingsSchema;
  defaults: Record<string, unknown>;
  title?: string;
  description?: string;
  /**
   * The page in parts, in this order: some of the settings by name, or a component for what the schema can't say, with the
   * names of the settings it draws. A setting in none of them comes last
   */
  layout?: readonly ({ title?: string; fields: readonly string[] } | { title?: string; component: string; fields?: readonly string[] })[];
  form?: string;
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
