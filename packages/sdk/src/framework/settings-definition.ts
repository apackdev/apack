/** JSON Schema, draft 7, of settings as they apply. What a user set is only a part of them, and isn't checked against it */
export type SettingsSchema = Record<string, unknown>;

/** The settings of the app, of one feature, or a group of a pack's own */
export interface SettingsDefinition {
  /** What the values are checked against, and the page is drawn from */
  readonly schema: SettingsSchema;
  readonly defaults: Readonly<Record<string, unknown>>;
  /** What the page is called: by the surface of the feature, or else by the feature */
  readonly title: string;
  /**
   * The page in parts, in this order: some of the settings by name, or a component for what the schema can't say, by the path
   * that the frontend has it under and with the names of the settings it draws. A setting in none of them comes last
   */
  readonly layout?: readonly (
    | { readonly title?: string; readonly fields: readonly string[] }
    | { readonly title?: string; readonly component: string; readonly fields?: readonly string[] }
  )[];
  /** The frontend has a component for the whole page */
  readonly form?: true;
  /** What the page of a feature without a surface is listed with, by the name the frontend has the icon under */
  readonly icon?: string;
}

export interface SettingsProblem {
  path: readonly string[];
  message: string;
  keyword: string;
}

export interface SettingsValidator {
  validate(value: unknown): SettingsProblem[];
}
