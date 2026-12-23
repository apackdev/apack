import type { SettingSchema } from '#features/agents/be/settings-schema.ts';

/** What a value of an agent's setting is called where the user chooses it */
export function nameOfValue(setting: SettingSchema, value: unknown): string {
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  return setting['x-labels']?.[String(value)] ?? String(value);
}
