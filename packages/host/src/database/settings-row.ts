// The one row that holds what the person chose, under the store that writes it (`features/settings/be/store.ts`): the start
// reads it before any pack is loaded, and a tool without the store.
import type { EarsEngine } from '@elmdb/ears';
import type { Ears, EARS } from '@apackdev/sdk/ears';

export const SETTINGS_ENTITY = 'Settings';
export const SETTINGS_ROW = `${SETTINGS_ENTITY}-app` as EARS.EntityId;

/** What the person chose, as it is stored */
export function storedSettings(ears: Pick<Ears, 'getField'>): unknown {
  const data = ears.getField(SETTINGS_ROW, 'data');
  return data === undefined ? {} : data;
}

/** Has `check` called in each unit that writes the stored settings, before it commits. When it throws, nothing of the unit is written */
export function beforeSettingsCommit(engine: EarsEngine, check: () => void): void {
  engine.beforeCommit([SETTINGS_ENTITY], ({ entities }) => {
    if (entities.some(({ id }) => id === SETTINGS_ROW)) check();
  });
}
