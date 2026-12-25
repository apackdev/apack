// The app's own state: one AppState row the host declares and alone reads and writes. Packs never read
// it; they learn whether the user onboarded through services.onboarding, and the renderer through the
// application surface's CLIENT_CONNECTED. Resetting the user's settings doesn't touch it; resetting the
// app (appData.reset()) empties it with everything else.
import { type Ears } from '@elmdb/ears';
import { untypedUpsert, untypedQuery } from '@apackdev/sdk/ears';
import type { EARS } from '@apackdev/sdk';
import { SAVED_QUERY_ENTITY } from '../features/developer/be/saved-queries.ts';
import { SETTINGS_ENTITY } from '../features/settings/be/store.ts';
import type { Uses } from '../features/application/uses.ts';
import { APPLIED_CONTENT_ENTITY } from './applied-content.ts';

export { appliedContent, type AppliedContent } from './applied-content.ts';

/** The entity type of the one row that holds it */
const APP_STATE_ENTITY = 'AppState';

/**
 * The entity types the host declares — its state, the settings row, each pack's applied content, and the queries kept
 * in its Developer screen; no pack may declare them.
 */
export const HOST_ENTITY_TYPES: readonly string[] = [APP_STATE_ENTITY, SETTINGS_ENTITY, APPLIED_CONTENT_ENTITY, SAVED_QUERY_ENTITY];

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

const FIELDS = [
  'hasOnboarded',
  'version',
  'packVersions',
  'surfaceVisibility',
  'lastActiveSurface',
  'uses',
] as const satisfies readonly (keyof AppState)[];

/**
 * `FIELDS` is what `stored()` reads back, so a field the interface has and this list lacks is written and
 * then always reads as its default — no type error, and only a round-trip test would notice. This makes
 * the omission a build failure naming the field.
 */
type UnreadField = Exclude<keyof AppState, (typeof FIELDS)[number]>;
const _everyFieldIsRead: [UnreadField] extends [never] ? true : UnreadField = true;
void _everyFieldIsRead;

type StoredAppState = Partial<AppState>;

/** App state on a specific engine; the default instance follows the installed app engine. */
export function createAppState(ears: Pick<Ears, 'query' | 'upsert'>) {
  function stored(): StoredAppState | undefined {
    return (ears.query.ids(APP_STATE_ID).pickOne([...FIELDS]) as StoredAppState | undefined) ?? undefined;
  }

  return {
    /** Whether the row exists: data from before AppState, or no data at all, has none */
    exists: (): boolean => stored() !== undefined,

    /** The app's state; fields never written read as their defaults */
    get: (): AppState => {
      const row = stored() ?? {};
      return {
        hasOnboarded: row.hasOnboarded ?? false,
        ...(row.version !== undefined && { version: row.version }),
        packVersions: row.packVersions ?? {},
        surfaceVisibility: row.surfaceVisibility ?? {},
        ...(row.lastActiveSurface != null && { lastActiveSurface: row.lastActiveSurface }),
        uses: row.uses ?? {},
      };
    },

    /** Writes the given fields, creating the row on the first write */
    update: (changes: Partial<AppState>): void => {
      // A field given as undefined is left alone, as setMany leaves one
      ears.upsert(APP_STATE_ENTITY, { id: APP_STATE_ID, ...changes });
    },
  };
}

export const appState = createAppState({ query: untypedQuery, upsert: untypedUpsert });
