// Which row of the palette Enter chooses, while the list changes under it.
import type { PaletteGroup } from './groups.ts';

export interface PaletteSelection {
  /** By its key. None, while nothing is listed */
  readonly row?: string;
  readonly group?: string;
  /** Whether the person moved it there */
  readonly isMoved: boolean;
}

const topOf = (group: PaletteGroup | undefined): PaletteSelection => ({ row: group?.rows[0]?.key, group: group?.key, isMoved: false });

/** At the top of the list, which is where every new text puts it */
export const selectTop = (groups: readonly PaletteGroup[]): PaletteSelection => topOf(groups[0]);

/**
 * The selection once more of the same list has come, or some of it went. A row the person moved to stays selected as long
 * as it is there. Until they move, it is the first of the group it began in: a feature that answers late, and is listed
 * above the others, puts nothing else under Enter.
 */
export function keepSelection(groups: readonly PaletteGroup[], { row, group, isMoved }: PaletteSelection): PaletteSelection {
  const holder = isMoved && groups.find(({ rows }) => rows.some(({ key }) => key === row));
  if (holder) return { row, group: holder.key, isMoved };
  return topOf(groups.find(({ key }) => key === group) ?? groups[0]);
}

export function selectRow(groups: readonly PaletteGroup[], row: string): PaletteSelection {
  return keepSelection(groups, { row, isMoved: true });
}

/** The next row or the one before. Past either end is the other one */
export function moveSelection(groups: readonly PaletteGroup[], { row }: PaletteSelection, by: 1 | -1): PaletteSelection {
  const keys = groups.flatMap(({ rows }) => rows.map(({ key }) => key));
  if (keys.length === 0) return selectTop(groups);
  const at = keys.indexOf(row!) + by;
  return selectRow(groups, keys.at(at % keys.length)!);
}
