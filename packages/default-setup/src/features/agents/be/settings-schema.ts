// An agent's settings as data: JSON Schema, with the keywords the app's settings forms are drawn from.

export interface SettingsSchema {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, SettingSchema>>;
}

/** One setting. With no `default` it is unset until the user sets it, and the agent decides */
export interface SettingSchema {
  readonly type: 'string' | 'boolean';
  readonly title: string;
  readonly description?: string;
  readonly default?: string | boolean;
  readonly enum?: readonly string[];
  /** What each value of `enum` is shown as */
  readonly 'x-labels'?: Readonly<Record<string, string>>;
  readonly 'x-control'?: 'segmented';
  readonly 'x-placeholder'?: string;
  /** It is chosen under the message, so the session panel leaves it out */
  readonly 'x-under-message'?: true;
}

/** Every setting's value: what was changed, over the schema's defaults */
export function settingsOf(schema: SettingsSchema, changed: Record<string, unknown> = {}): Record<string, unknown> {
  const defaults = Object.entries(schema.properties).flatMap(([key, { default: value }]) => (value === undefined ? [] : [[key, value]]));
  return { ...Object.fromEntries(defaults), ...changed };
}

/** Why a change is not one the schema takes, or nothing when it is. `null` as a value goes back to the default */
export function refusalOfChange(schema: SettingsSchema, change: Record<string, unknown>): string | undefined {
  for (const [key, value] of Object.entries(change)) {
    const setting = Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined;
    if (!setting) return `There's no setting "${key}"`;
    if (value === null) continue;
    if (typeof value !== setting.type) return `${setting.title} must be a ${setting.type}`;
    if (setting.enum && !setting.enum.includes(value as string)) return `${setting.title} must be one of ${setting.enum.join(', ')}`;
  }
  return undefined;
}
