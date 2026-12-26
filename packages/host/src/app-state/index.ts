// The app's own state: one AppState row the host declares and alone reads and writes. Packs never read
// it; they learn whether the user onboarded through services.onboarding, and the renderer through the
// application surface's CLIENT_CONNECTED. Resetting the user's settings doesn't touch it; resetting the
// app (appData.reset()) empties it with everything else.
import { untypedUpsert, untypedQuery, type EARS, type Ears, type FieldRule, type RowRules } from '@apackdev/sdk/ears';
import { SETTINGS_ENTITY } from '../database/settings-row.ts';
import { SAVED_QUERY_ENTITY, SAVED_QUERY_FIELDS } from '../features/developer/be/saved-queries.ts';
import type { Uses } from '../features/application/uses.ts';
import { APPLIED_CONTENT_ENTITY, APPLIED_CONTENT_FIELDS } from './applied-content.ts';

export { appliedContent, type AppliedContent } from './applied-content.ts';

/** The entity type of the one row that holds it */
const APP_STATE_ENTITY = 'AppState';

const APP_STATE_ID = `${APP_STATE_ENTITY}-app` as EARS.EntityId;

export interface AppState {
  /** Whether the user finished onboarding */
  hasOnboarded: boolean;
  /** The app version the data was last migrated to; absent until the first migrations run records it */
  version?: string;
  /**
   * The version that each pack's own migrations last ran to, by pack id, for the packs that have any.
   *
   * Kept when the pack is uninstalled, as its applied content is: these say what has been done to the
   * data, and uninstalling a pack deletes its directory, not its entities. Forgetting them would run a
   * reinstalled pack's migrations again over data they have already moved. A pack reinstalled at the
   * version it was therefore neither migrates nor re-applies. If its entities really are gone, "Import pack
   * content" in Settings brings back those that it ships.
   */
  packVersions: Record<string, string>;
  /**
   * The surfaces whose sidebar tab the user showed or hid, by ref. A surface not here shows as its feature declares
   * (its surface's `defaultVisible`), so a pack's default reaches everyone who never touched its tab.
   */
  surfaceVisibility: Record<string, boolean>;
  /** The surface the user last had open, by ref; a window opens on it once it connects */
  lastActiveSurface?: string;
  /** What they chose in the palette, which lists what they use first */
  uses: Uses;
}

/** What the row holds. Every field is absent until it is first written */
const FIELDS = {
  hasOnboarded: { type: 'boolean', optional: true },
  version: { type: 'string', optional: true },
  packVersions: { type: 'any', optional: true },
  surfaceVisibility: { type: 'any', optional: true },
  lastActiveSurface: { type: 'string', optional: true },
  uses: { type: 'any', optional: true },
} as const satisfies Record<keyof AppState, FieldRule>;

/**
 * The entities the host declares, which no pack may: its state, the settings row, each pack's applied content, and the
 * queries kept in its Developer screen
 */
export const HOST_ENTITIES: Readonly<Record<string, RowRules>> = {
  [APP_STATE_ENTITY]: { fields: FIELDS },
  // What may be in it is what each pack's settings say, which the settings store checks
  [SETTINGS_ENTITY]: { fields: { data: { type: 'any', nullable: true } } },
  [APPLIED_CONTENT_ENTITY]: { fields: APPLIED_CONTENT_FIELDS },
  [SAVED_QUERY_ENTITY]: { fields: SAVED_QUERY_FIELDS },
};

type StoredAppState = Partial<AppState>;

/** App state in specific data; the default instance follows what is bound */
export function createAppState(ears: Pick<Ears, 'query' | 'upsert'>) {
  const stored = () => ears.query.ids(APP_STATE_ID).first() as StoredAppState | null;

  return {
    /** Whether the row exists: data from before AppState, or no data at all, has none */
    exists: (): boolean => stored() !== null,

    /** The app's state; fields never written read as their defaults */
    get: (): AppState => {
      const row = stored() ?? {};
      return {
        hasOnboarded: row.hasOnboarded ?? false,
        ...(row.version !== undefined && { version: row.version }),
        packVersions: row.packVersions ?? {},
        surfaceVisibility: row.surfaceVisibility ?? {},
        ...(row.lastActiveSurface !== undefined && { lastActiveSurface: row.lastActiveSurface }),
        uses: row.uses ?? {},
      };
    },

    /** Writes the given fields, creating the row on the first write */
    update: (changes: Partial<AppState>): void => {
      // A field given as undefined is left alone
      ears.upsert(APP_STATE_ENTITY, { id: APP_STATE_ID, ...changes });
    },
  };
}

export const appState = createAppState({ query: untypedQuery, upsert: untypedUpsert });
