// The scripts there are now: what the running packs ship, under what the user made of it.
import type { ScriptServices } from '@apackdev/sdk/define';
import { getShippedScripts } from '@apackdev/sdk/framework';
import { scriptServices } from '@apackdev/sdk/services';
import { query } from '#generated/ears.ts';
import { packId } from '#generated/ref.ts';
import { scriptItems, type ScriptItem } from './model/items.ts';

export const findScripts = (): ScriptItem[] => scriptItems(getShippedScripts(), query('Script').pickAll());

/** A script by the id that flows know it by, or by that of the user's row */
export const findScript = (id: string): ScriptItem | undefined => findScripts().find((script) => script.id === id || script.rowId === id);

/** What the app does for a script. `source` is what the app's log, and whoever hears from the script, call it */
export const servicesFor = (source: string): ScriptServices => scriptServices({ from: packId, via: source }) as unknown as ScriptServices;
